import { z } from "zod";
import type { Prisma } from "../../generated/prisma/client";
import type { Database } from "../db";
import { AppError, conflict, invalid } from "../errors";
import { persistWork, workFingerprint, type WorkWrite } from "../catalog-write";
import { check, languageTag, nonempty, sha256, workInput } from "../validation";
import { buildProviders } from "./adapters";
import { providerIds, type ExternalWork, type ProviderId } from "./types";

export const providerCatalog = {
  openalex: { name: "OpenAlex", kind: "OPEN_ALEX", homepage: "https://openalex.org/" },
  crossref: { name: "Crossref", kind: "CROSSREF", homepage: "https://www.crossref.org/" },
  "semantic-scholar": { name: "Semantic Scholar", kind: "SEMANTIC_SCHOLAR", homepage: "https://www.semanticscholar.org/?utm_source=api" },
} as const;

const providers = buildProviders({
  openalexKey: process.env.OPENALEX_API_KEY, crossrefEmail: process.env.CROSSREF_MAILTO,
  semanticKey: process.env.SEMANTIC_SCHOLAR_API_KEY, semanticAuthorized: process.env.SEMANTIC_SCHOLAR_AUTHORIZED === "1",
});

export const providerId = z.enum(providerIds);

export async function externalSearch(raw: unknown) {
  const { provider, q, limit } = check(z.strictObject({
    provider: providerId.optional(), q: nonempty(200), limit: z.number().int().min(1).max(15).default(8),
  }), raw);
  const keys = provider ? [provider] : providerIds.filter((id) => id !== "semantic-scholar" || process.env.SEMANTIC_SCHOLAR_AUTHORIZED === "1");
  const grouped = await Promise.all(keys.map(async (key) => {
    try { return { provider: key, ...(await providers[key].search(q, limit)) }; }
    catch (error) {
      if (!(error instanceof AppError)) throw error;
      return { provider: key, data: [], stale: false, error: error.code };
    }
  }));
  return grouped;
}

export function externalLookup(provider: ProviderId, value: unknown) {
  return providers[provider].get(check(nonempty(512), value));
}

const workTypes: Record<string, WorkWrite["type"]> = {
  "journal-article": "ARTICLE", article: "ARTICLE", journalarticle: "ARTICLE",
  "conference-paper": "CONFERENCE_PAPER", conference: "CONFERENCE_PAPER", "proceedings-article": "CONFERENCE_PAPER",
  thesis: "THESIS", dissertation: "DISSERTATION", book: "BOOK", chapter: "CHAPTER", bookchapter: "CHAPTER",
  "book-chapter": "CHAPTER", dataset: "DATASET", report: "REPORT", postedcontent: "PREPRINT", "posted-content": "PREPRINT", preprint: "PREPRINT",
};

function snapshot(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

async function providerSource(tx: Prisma.TransactionClient, provider: ProviderId) {
  const details = providerCatalog[provider];
  return tx.externalSource.upsert({ where: { slug: provider },
    create: { slug: provider, ...details, enabled: false }, update: {}, select: { id: true, enabled: true } });
}

async function normalizedWork(tx: Prisma.TransactionClient, work: ExternalWork, sourceId: string) {
  const rors = [...new Set(work.authors.flatMap(({ affiliations }) =>
    affiliations.flatMap(({ ror, scope }) => ror && scope === "publication" ? [ror] : [])))];
  const institutions = await tx.institution.findMany({ where: { ror: { in: rors }, isPublic: true },
    select: { id: true, ror: true } });
  const byRor = new Map(institutions.map(({ ror, id }) => [ror, id]));
  const landingUrl = work.landingUrl ?? work.originalUrl;
  return check(workInput, {
    slug: work.provider + "-" + sha256(work.id.toLowerCase()).slice(0, 32),
    title: work.title, summary: work.abstract, language: languageTag.safeParse(work.language).data ?? "und",
    type: workTypes[work.type?.toLowerCase() ?? ""] ?? "OTHER",
    publicationDate: work.year ? { year: work.year, month: work.month, day: work.day } : undefined,
    venue: work.venue, publisher: work.publisher, volume: work.volume, issue: work.issue, pages: work.pages, doi: work.doi, keywords: work.keywords,
    authors: work.authors.map(({ name, citationName, affiliations }) => ({
      name, citationName, affiliations: affiliations.flatMap(({ name: reportedName, ror, scope }) => {
        const institutionId = scope === "publication" && ror ? byRor.get(ror) : undefined;
        return institutionId ? [{ institutionId, reportedName }] : [];
      }),
    })),
    locations: landingUrl ? [{ url: landingUrl, access: work.landingUrl ? work.access ?? "UNKNOWN" : "UNKNOWN", license: work.license }] : [],
    source: { sourceId, externalRecordId: work.id },
  });
}

async function establishCitations(tx: Prisma.TransactionClient, work: ExternalWork, workId: string, sourceId: string) {
  // Restricted provider data stays in private provenance and cannot feed public counts or links.
  if (work.provider === "semantic-scholar") return;
  if (work.citationCount !== undefined) {
    const latest = await tx.citationObservation.findFirst({ where: { workId, sourceId }, orderBy: { observedAt: "desc" }, select: { count: true } });
    if (latest?.count !== work.citationCount) await tx.citationObservation.createMany({
      data: { workId, sourceId, count: work.citationCount, observedAt: new Date() }, skipDuplicates: true,
    });
  }
  const doiIds = work.references.flatMap(({ doi }) => doi ? [doi] : []);
  const externalIds = work.references.flatMap(({ id }) => id ? [id] : []);
  const fromDois = await tx.workIdentifier.findMany({ where: { scheme: "doi", normalizedValue: { in: doiIds } }, select: { workId: true } });
  const fromSource = await tx.sourceRecord.findMany({ where: { sourceId, externalRecordId: { in: externalIds },
    publicDisplay: true, tombstonedAt: null }, select: { workId: true } });
  const targets = [...new Set([...fromDois, ...fromSource].map(({ workId }) => workId))].filter((id) => id !== workId);
  const edges = targets.map((citedWorkId) => ({ citingWorkId: workId, citedWorkId }));
  if (edges.length) {
    await tx.citation.createMany({ data: edges, skipDuplicates: true });
    await tx.citationEvidence.createMany({ data: edges.map((edge) => ({ ...edge, sourceId })), skipDuplicates: true });
  }
}

export async function importExternalWork(db: Database, work: ExternalWork, actorId: string) {
  if (work.withdrawn) throw invalid("The source reports this record as withdrawn or retracted.");
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(591287342)`;
    const source = await providerSource(tx, work.provider);
    if (!source.enabled) throw new AppError(409, "PROVIDER_IMPORT_DISABLED", "Enable imports for this source first.");
    const key = { sourceId: source.id, externalRecordId: work.id };
    const existingSource = await tx.sourceRecord.findUnique({ where: { sourceId_externalRecordId: key },
      select: { workId: true, tombstonedAt: true } });
    if (existingSource?.tombstonedAt) throw conflict();

    const record = await normalizedWork(tx, work, source.id);
    const fingerprint = workFingerprint(record);
    const byDoi = record.doi ? await tx.workIdentifier.findUnique({ where: { scheme_normalizedValue: { scheme: "doi", normalizedValue: record.doi } },
      select: { workId: true } }) : null;
    const byFingerprint = fingerprint ? await tx.work.findUnique({ where: { fingerprint },
      select: { id: true, identifiers: { where: { scheme: "doi" }, select: { normalizedValue: true } } } }) : null;
    if ((byDoi && byFingerprint && byFingerprint.id !== byDoi.workId) ||
      (record.doi && byFingerprint?.identifiers.some(({ normalizedValue }) => normalizedValue !== record.doi)) ||
      (existingSource && byDoi && existingSource.workId !== byDoi.workId)) throw duplicateConflict();
    const matched = existingSource?.workId ?? byDoi?.workId ?? byFingerprint?.id;
    if (!matched) await rejectUncertainDuplicate(tx, record.title, record.publicationDate?.year);
    const evidence = { originalUrl: work.originalUrl, evidence: snapshot(work), publicDisplay: work.provider !== "semantic-scholar" };
    let workId: string;
    if (matched) {
      workId = matched;
      await tx.sourceRecord.upsert({ where: { sourceId_externalRecordId: key },
        create: { ...key, ...evidence, canonical: false, workId },
        update: { ...evidence, retrievedAt: new Date() } });
      await tx.auditEvent.create({ data: { actorId, targetId: workId, action: "work.source.link" } });
    } else {
      const row = await persistWork(tx, record, { actorId, source: evidence });
      workId = row.id;
    }
    await establishCitations(tx, work, workId, source.id);
    return { id: workId, created: !matched };
  });
}

export function duplicateConflict() {
  return new AppError(409, "POSSIBLE_DUPLICATE", "A similar record already exists. Review the existing catalog record before creating another.");
}

export async function rejectUncertainDuplicate(tx: Prisma.TransactionClient, title: string, year?: number, exceptId?: string) {
  const row = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM works
    WHERE status IN ('DRAFT', 'PUBLISHED', 'SUPPRESSED')
      AND (${exceptId ?? null}::uuid IS NULL OR id <> ${exceptId ?? null}::uuid)
      AND (${year ?? null}::int IS NULL OR publication_year IS NULL OR publication_year = ${year ?? null}::int)
      AND afghan_search_normalize(title) = afghan_search_normalize(${title})
    LIMIT 1
  `;
  if (row.length) throw duplicateConflict();
}

export function sourceRecordEvidence(value: unknown) {
  const data = z.object({ provider: providerId, authors: z.array(z.object({ name: z.string(), affiliations: z.array(z.object({
    name: z.string(), scope: z.enum(["publication", "author-profile"]),
  })) })) }).safeParse(value);
  if (!data.success) return [];
  return data.data.authors.filter(({ affiliations }) => affiliations.some(({ scope }) => scope === "publication"))
    .map(({ name, affiliations }) => ({ name, affiliations: affiliations.filter(({ scope }) => scope === "publication").map((item) => item.name) }));
}
