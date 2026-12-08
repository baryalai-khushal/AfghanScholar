import { z } from "zod";
import { Prisma } from "../generated/prisma/client";
import { decodeCursor, paginate } from "./cursors";
import type { Database } from "./db";
import { sourceRecordEvidence } from "./providers/service";
import { missing } from "./errors";
import { check, normalize, slug, take, uuid } from "./validation";

const observationSelect = {
  where: { source: { slug: "openalex" } },
  take: 1,
  orderBy: { observedAt: "desc" },
  select: { count: true, observedAt: true, source: { select: { name: true } } },
} satisfies NonNullable<Prisma.WorkSelect["observations"]>;

const authorPreview = {
  orderBy: { position: "asc" },
  select: { byline: true, author: { select: { researcher: { select: { id: true, slug: true, isPublic: true, ownerId: true,
    owner: { select: { status: true, verifiedAt: true } },
  } } } } },
} satisfies NonNullable<Prisma.WorkSelect["authors"]>;

export const workSummarySelect = {
  id: true, slug: true, title: true, language: true, type: true,
  publicationYear: true, publicationMonth: true, publicationDay: true, venue: true, access: true,
  titles: { orderBy: [{ language: "asc" }, { normalizedHash: "asc" }], select: { language: true, title: true } },
  identifiers: { where: { scheme: "doi" }, select: { displayValue: true } },
  authors: { ...authorPreview, take: 3 },
  observations: observationSelect,
} satisfies Prisma.WorkSelect;

function visibleResearcherLink(researcher: { isPublic: boolean; ownerId: string | null; owner: { status: string; verifiedAt: Date | null } | null } | null) {
  return Boolean(researcher?.isPublic && (!researcher.ownerId || (researcher.owner?.status === "ACTIVE" && researcher.owner.verifiedAt)));
}

export function workSummary(work: Prisma.WorkGetPayload<{ select: typeof workSummarySelect }>) {
  const observed = work.observations.find(({ source }) => source.name === "OpenAlex") ?? work.observations[0];
  return {
    id: work.id, slug: work.slug, title: work.title, titles: work.titles, language: work.language, type: work.type.toLowerCase(),
    publicationDate: work.publicationYear ? { year: work.publicationYear, month: work.publicationMonth, day: work.publicationDay } : null,
    venue: work.venue ? { name: work.venue } : null,
    authors: work.authors.map(({ byline, author: { researcher } }) => ({
      displayName: byline, researcherId: visibleResearcherLink(researcher) ? researcher?.id ?? null : null,
      researcherSlug: visibleResearcherLink(researcher) ? researcher?.slug ?? null : null,
    })),
    access: work.access.toLowerCase(), doi: work.identifiers[0]?.displayValue ?? null,
    citationCount: observed ? { value: observed.count, provider: observed.source.name, observedAt: observed.observedAt } : null,
  };
}

const detailSelect = {
  ...workSummarySelect,
  abstract: true, publisher: true, series: true, editors: true, volume: true, issue: true, pages: true,
  authors: { ...authorPreview, select: { ...authorPreview.select, citationName: true, author: { select: { ...authorPreview.select.author.select, corporate: true } }, affiliations: {
    where: { institution: { isPublic: true, status: { not: "SUSPENDED" } } },
    select: { institution: { select: { id: true, slug: true, displayName: true } },
      department: { select: { id: true, slug: true, name: true } } },
  } } },
  titles: { orderBy: [{ language: "asc" }, { normalizedHash: "asc" }], select: { language: true, title: true } },
  locations: { where: { active: true }, orderBy: [{ access: "asc" }, { id: "asc" }], select: { url: true, access: true, license: true } },
  categories: { select: { category: { select: { id: true, slug: true, name: true } } } },
  keywords: { select: { keyword: { select: { id: true, label: true } } } },
  sourceRecords: { where: { tombstonedAt: null, publicDisplay: true }, orderBy: [{ canonical: "desc" }, { retrievedAt: "desc" }], select: {
    source: { select: { slug: true, name: true, homepage: true } }, retrievedAt: true, originalUrl: true, evidence: true,
  } },
  revisions: { where: { status: "APPROVED", pdf: { isNot: null } }, orderBy: { reviewedAt: "desc" },
    select: { pdf: { select: { id: true, filename: true, sizeBytes: true } } } },
  observations: { where: { source: { kind: { not: "SEMANTIC_SCHOLAR" } } }, distinct: ["sourceId"], orderBy: { observedAt: "desc" },
    select: observationSelect.select },
  _count: { select: { incoming: { where: { citing: { status: "PUBLISHED" } } } } },
} satisfies Prisma.WorkSelect;

export function findPublicWork(db: Database, id: string) {
  return publishedWork(db, { id: check(uuid, id) });
}

export function findPublicWorkBySlug(db: Database, value: string) {
  return publishedWork(db, { slug: check(slug, value) });
}

async function publishedWork(db: Database, lookup: { id: string } | { slug: string }) {
  const work = await db.work.findFirst({ where: { ...lookup, status: "PUBLISHED" }, select: detailSelect });
  if (!work) throw missing();
  return {
    ...workSummary(work), abstract: work.abstract, publisher: work.publisher, series: work.series, editors: work.editors, volume: work.volume, issue: work.issue, pages: work.pages,
    authors: work.authors.map(({ byline, citationName, author: { researcher, corporate }, affiliations }) => ({
      displayName: byline, citationName, corporate, researcherId: visibleResearcherLink(researcher) ? researcher?.id ?? null : null,
      researcherSlug: visibleResearcherLink(researcher) ? researcher?.slug ?? null : null, affiliations,
    })),
    titles: work.titles, locations: work.locations.map(({ access, ...location }) => ({ ...location, access: access.toLowerCase() })),
    categories: work.categories.map(({ category }) => category), keywords: work.keywords.map(({ keyword }) => keyword),
    sources: work.sourceRecords.map(({ source, retrievedAt, originalUrl, evidence }) => ({
      ...source, retrievedAt, originalUrl, affiliations: sourceRecordEvidence(evidence),
    })),
    citationMetrics: work.observations.map(({ count, observedAt, source }) => ({ value: count, observedAt, provider: source.name })),
    localCitations: work._count.incoming,
    documents: work.revisions.flatMap(({ pdf }) => pdf ? [pdf] : []),
  };
}

const listInput = z.object({ q: z.string().trim().max(200).default(""), limit: take, cursor: z.string().max(1500).optional(),
  country: z.string().regex(/^[A-Z]{2}$/).optional(), region: z.enum(["afghan", "international"]).optional(),
  institutionId: uuid.optional(), verified: z.boolean().optional(),
});
const directoryPosition = z.tuple([z.string().max(250), uuid]);
const order = [{ normalizedName: "asc" }, { id: "asc" }] as const;

function directoryScope(name: string, raw: unknown) {
  const { q, limit, cursor, ...filters } = check(listInput, raw);
  const term = normalize(q, "fa-AF").replace(/[\\%_]/g, "\\$&");
  const scope = [name, term, filters];
  const after = decodeCursor(cursor, scope, directoryPosition);
  const seek = after ? [{ OR: [{ normalizedName: { gt: after[0] } }, { normalizedName: after[0], id: { gt: after[1] } }] }] : [];
  return { term, limit, scope, seek, ...filters };
}

export const publicInstitution = { isPublic: true, status: { not: "SUSPENDED" } } satisfies Prisma.InstitutionWhereInput;
const institutionSelect = { id: true, slug: true, displayName: true, normalizedName: true, country: true, province: true, website: true,
  ror: true, status: true, aliases: { select: { name: true, language: true } },
} satisfies Prisma.InstitutionSelect;
export const publicResearcher = { isPublic: true, OR: [{ ownerId: null }, { owner: { status: "ACTIVE", verifiedAt: { not: null } } }] } satisfies Prisma.ResearcherWhereInput;
const researcherSelect = { id: true, slug: true, displayName: true, normalizedName: true, orcid: true, publicBio: true, verifiedAt: true,
  institution: { select: { id: true, slug: true, displayName: true, isPublic: true, status: true } } } satisfies Prisma.ResearcherSelect;

function directoryDto<T extends { normalizedName: string }>({ normalizedName: _, ...row }: T) { return row; }

export async function listInstitutions(db: Database, input: unknown = {}) {
  const { term, limit, scope, seek, country, region, verified } = directoryScope("institutions", input);
  const rows = await db.institution.findMany({
    where: { ...publicInstitution, status: verified === true ? "VERIFIED" : verified === false ? "PENDING" : publicInstitution.status, AND: seek,
      country: country ?? (region === "afghan" ? "AF" : region === "international" ? { not: "AF" } : undefined),
      OR: term ? [{ normalizedName: { contains: term } }, { aliases: { some: { normalizedName: { contains: term } } } },
        { province: { contains: term, mode: "insensitive" } }] : undefined },
    orderBy: [...order], take: limit + 1, select: institutionSelect,
  });
  const page = paginate(rows, limit, scope, (row) => [row.normalizedName, row.id]);
  return { ...page, data: page.data.map(directoryDto) };
}

export async function findInstitution(db: Database, id: string) {
  const row = await db.institution.findFirst({ where: { ...(uuid.safeParse(id).success ? { id } : { slug: check(slug, id) }), ...publicInstitution },
    select: { ...institutionSelect, description: true, departments: { orderBy: [{ normalizedName: "asc" }, { id: "asc" }],
      select: { id: true, slug: true, name: true } } },
  });
  if (!row) throw missing();
  return directoryDto(row);
}

export async function listResearchers(db: Database, input: unknown = {}, managedOnly = false) {
  const { term, limit, scope, seek, institutionId, verified } = directoryScope(managedOnly ? "member-researchers" : "researchers", input);
  const filters: Prisma.ResearcherWhereInput[] = [...seek];
  if (term) filters.push({ OR: [{ normalizedName: { contains: term } }, { orcid: { contains: term, mode: "insensitive" } }] });
  if (institutionId) filters.push({ OR: [
    { institutionId, institution: publicInstitution },
    { author: { papers: { some: { work: { status: "PUBLISHED" }, affiliations: { some: { institutionId, institution: publicInstitution } } } } } },
  ] });
  const rows = await db.researcher.findMany({
    where: { ...publicResearcher, AND: filters, ownerId: managedOnly ? { not: null } : undefined,
      verifiedAt: verified === undefined ? undefined : verified ? { not: null } : null },
    orderBy: [...order], take: limit + 1, select: researcherSelect,
  });
  const page = paginate(rows, limit, scope, (row) => [row.normalizedName, row.id]);
  return { ...page, data: page.data.map(researcherDto) };
}

function researcherDto<T extends { normalizedName: string; institution: { isPublic: boolean; status: string } | null }>(row: T) {
  const data = directoryDto(row);
  return { ...data, institution: data.institution?.isPublic && data.institution.status !== "SUSPENDED" ? data.institution : null };
}

export async function findResearcher(db: Database, id: string) {
  const row = await db.researcher.findFirst({
    where: { ...(uuid.safeParse(id).success ? { id } : { slug: check(slug, id) }), ...publicResearcher },
    select: { ...researcherSelect, ownerId: true, orcidAuthenticatedAt: true, interests: true, department: { select: { name: true } } },
  });
  if (!row) throw missing();
  const { ownerId, ...data } = researcherDto(row);
  return { ...data, selfReported: ownerId !== null, department: data.institution ? row.department : null };
}

export async function listCitations(db: Database, workId: string, input: unknown = {}) {
  const { direction, cursor, limit } = check(z.object({ direction: z.enum(["incoming", "outgoing"]).default("outgoing"),
    cursor: z.string().max(1500).optional(), limit: take }), input);
  const id = check(uuid, workId);
  if (!(await db.work.findFirst({ where: { id, status: "PUBLISHED" }, select: { id: true } }))) throw missing();
  const scope = ["citations", id, direction];
  const after = decodeCursor(cursor, scope, uuid);
  const links = direction === "incoming" ?
    (await db.citation.findMany({ where: { citedWorkId: id, citingWorkId: after ? { gt: after } : undefined,
      cited: { status: "PUBLISHED" }, citing: { status: "PUBLISHED" } },
      orderBy: { citingWorkId: "asc" }, take: limit + 1, select: { citing: { select: workSummarySelect } },
    })).map(({ citing }) => citing) :
    (await db.citation.findMany({ where: { citingWorkId: id, citedWorkId: after ? { gt: after } : undefined,
      cited: { status: "PUBLISHED" }, citing: { status: "PUBLISHED" } },
      orderBy: { citedWorkId: "asc" }, take: limit + 1, select: { cited: { select: workSummarySelect } },
    })).map(({ cited }) => cited);
  const result = paginate(links, limit, scope, ({ id }) => id);
  return { data: result.data.map(workSummary), meta: { ...result.meta, coverage: "local" } };
}
