import { z } from "zod";
import type { Prisma } from "../generated/prisma/client";
import type { Database } from "./db";
import { Access, SourceKind } from "../generated/prisma/enums";
import { AppError, conflict, invalid, isUniqueError, missing } from "./errors";
import { check, languageTag, nonempty, normalize, optionalText, orcid, safeUrl, sha256, slug, uuid, workInput } from "./validation";

const institutionInput = z.strictObject({
  slug, displayName: nonempty(250), country: z.string().regex(/^[A-Z]{2}$/), province: optionalText(120),
  description: optionalText(10000), website: safeUrl.optional(), ror: nonempty(40).transform((value) => value.replace(/^https:\/\/ror\.org\//i, "").toLowerCase())
    .pipe(z.string().regex(/^0[a-hj-km-np-tv-z0-9]{6}[0-9]{2}$/)).optional(),
  isPublic: z.boolean().default(false),
  aliases: z.array(z.strictObject({ language: languageTag, name: nonempty(250) })).max(20).default([]),
});
const departmentInput = z.strictObject({ institutionId: uuid, slug, name: nonempty(250) });
const researcherInput = z.strictObject({
  slug, displayName: nonempty(250), orcid: orcid.optional(), publicBio: optionalText(4000), isPublic: z.boolean().default(false),
});
const categoryInput = z.strictObject({ slug, name: nonempty(160) });
const sourceInput = z.strictObject({
  slug, name: nonempty(250), kind: z.enum(SourceKind), homepage: safeUrl.optional(), institutionId: uuid.optional(),
  enabled: z.boolean().default(false), secretRef: optionalText(250),
});

export function createInstitution(db: Database, input: unknown) {
  const { aliases, ...data } = check(institutionInput, input);
  return db.institution.create({
    data: { ...data, normalizedName: normalize(data.displayName, "fa-AF"),
      aliases: { createMany: { data: aliases.map((alias) => ({ ...alias, normalizedName: normalize(alias.name, "fa-AF") })), skipDuplicates: true } } },
    select: { id: true, slug: true },
  });
}

export function createDepartment(db: Database, input: unknown) {
  const data = check(departmentInput, input);
  return db.department.create({ data: { ...data, normalizedName: normalize(data.name) }, select: { id: true, slug: true } });
}

export function createResearcher(db: Database, input: unknown) {
  const data = check(researcherInput, input);
  return db.researcher.create({ data: { ...data, normalizedName: normalize(data.displayName, "fa-AF") }, select: { id: true, slug: true } });
}

export function createCategory(db: Database, input: unknown) {
  return db.category.create({ data: check(categoryInput, input), select: { id: true, slug: true } });
}

export function createSource(db: Database, input: unknown) {
  return db.externalSource.create({ data: check(sourceInput, input), select: { id: true, slug: true } });
}

function aggregateAccess(locations: { access: Access }[]) {
  const choices = locations.map(({ access }) => access);
  return choices.includes(Access.OPEN) ? Access.OPEN : choices.includes(Access.RESTRICTED) ? Access.RESTRICTED : Access.UNKNOWN;
}

export type WorkWrite = z.output<typeof workInput>;
type SourceEvidence = { originalUrl?: string; evidence?: Prisma.InputJsonValue; publicDisplay?: boolean; canonical?: boolean };

export function workFingerprint(record: WorkWrite) {
  const title = normalize(record.title, record.language);
  if (!title) throw invalid("The title must contain searchable text.");
  const authors = record.authors.map(({ name }) => normalize(name, record.language));
  return record.publicationDate && authors[0] ?
    sha256(JSON.stringify([title, record.publicationDate.year, record.type, authors, normalize(record.venue ?? "")])) : undefined;
}

export async function persistWork(tx: Prisma.TransactionClient, data: WorkWrite, options: {
  actorId?: string; edit?: { id: string; version: number }; source?: SourceEvidence;
} = {}) {
  const { authors, alternateTitles, categoryIds, keywords, locations, source, publicationDate: date, ...record } = data;
  const { actorId, edit } = options;
  if (record.publish && !edit && !source) throw invalid("Publication requires a catalog source.");
  if (source) {
    const registry = await tx.externalSource.findFirst({ where: { id: source.sourceId, enabled: true }, select: { kind: true } });
    if (!registry) throw invalid("Choose an enabled academic source.");
    if (registry.kind === "SEMANTIC_SCHOLAR" && (record.publish || options.source?.publicDisplay !== false)) {
      throw invalid("Semantic Scholar data requires a restricted provider import.");
    }
  }
  const fingerprint = workFingerprint(data);
  const institutionIds = [...new Set(authors.flatMap(({ affiliations }) => affiliations.map(({ institutionId }) => institutionId)))];
  const categories = await tx.category.findMany({ where: { id: { in: categoryIds } }, select: { id: true } });
  if (categories.length !== new Set(categoryIds).size) throw invalid("Choose existing categories.");
  const keywordMap = new Map(keywords.map((keyword) => [normalize(keyword, record.language), keyword]));
  if ([...keywordMap.keys()].some((keyword) => !keyword || keyword.length > 160)) throw invalid("Invalid normalized keyword.");
  const keywordIds: string[] = [];
  for (const [normalizedText, label] of [...keywordMap].sort(([left], [right]) => left.localeCompare(right))) {
    const word = await tx.keyword.upsert({ where: { normalizedText }, create: { label, normalizedText },
      update: { normalizedText }, select: { id: true } });
    keywordIds.push(word.id);
  }

  const fields = {
    title: record.title, abstract: record.summary ?? null, language: record.language, type: record.type,
    publicationYear: date?.year ?? null, publicationMonth: date?.month ?? null, publicationDay: date?.day ?? null,
    publisher: record.publisher ?? null, series: record.series ?? null, editors: record.editors,
    venue: record.venue ?? null, volume: record.volume ?? null, issue: record.issue ?? null, pages: record.pages ?? null,
    fingerprint: fingerprint ?? null, access: aggregateAccess(locations),
  };
  const parts = {
    titles: { createMany: { data: alternateTitles.map(({ title, language }) => ({
      title, language, normalizedHash: sha256(normalize(title, language)),
    })) } },
    locations: { createMany: { data: locations.map((location) => ({ ...location, urlHash: sha256(location.url) })) } },
    categories: { createMany: { data: categories.map(({ id }) => ({ categoryId: id })) } },
    keywords: { createMany: { data: keywordIds.map((id) => ({ keywordId: id })) } },
    institutions: { createMany: { data: institutionIds.map((institutionId) => ({ institutionId })) } },
  };
  let work: { id: string };
  if (edit) {
    await tx.$queryRaw`SELECT id FROM works WHERE id = ${edit.id}::uuid FOR UPDATE`;
    const current = await tx.work.findUnique({ where: { id: edit.id }, select: { publishedAt: true, identifiers: {
      where: { scheme: "doi" }, select: { normalizedValue: true },
    }, doiDeposit: { select: { status: true } }, sourceRecords: { where: { canonical: true }, select: { publicDisplay: true } } } });
    if (!current) throw missing();
    if (current.doiDeposit?.status === "PENDING") throw invalid("Resolve the pending DOI registration before editing this work.");
    if (record.publish && current.sourceRecords.some(({ publicDisplay }) => !publicDisplay)) throw invalid("The original source does not permit public redistribution.");
    if (current.identifiers[0] && record.doi && record.doi !== current.identifiers[0].normalizedValue) {
      throw invalid("An assigned DOI cannot be replaced by a paper revision.");
    }
    const changed = await tx.work.updateMany({
      where: { id: edit.id, version: edit.version, status: { in: ["DRAFT", "PUBLISHED"] } },
      data: { ...fields, version: { increment: 1 },
        status: record.publish ? "PUBLISHED" : undefined,
        publishedAt: record.publish && !current.publishedAt ? new Date() : undefined },
    });
    if (!changed.count) throw new AppError(412, "STALE_VERSION", "The canonical record changed after this revision began.");
    const old = await tx.paperAuthor.findMany({ where: { workId: edit.id }, select: { authorId: true } });
    await tx.paperAuthor.deleteMany({ where: { workId: edit.id } });
    await tx.author.deleteMany({ where: { id: { in: old.map(({ authorId }) => authorId) }, researcherId: null, papers: { none: {} } } });
    await tx.workTitle.deleteMany({ where: { workId: edit.id } });
    await tx.workLocation.deleteMany({ where: { workId: edit.id } });
    await tx.workCategory.deleteMany({ where: { workId: edit.id } });
    await tx.workKeyword.deleteMany({ where: { workId: edit.id } });
    await tx.workInstitution.deleteMany({ where: { workId: edit.id } });
    work = await tx.work.update({ where: { id: edit.id }, data: parts, select: { id: true } });
    if (!current.identifiers.length && record.doi) await tx.workIdentifier.create({
      data: { scheme: "doi", normalizedValue: record.doi, displayValue: record.doi, workId: work.id },
    });
  } else {
    work = await tx.work.create({ data: {
      ...fields, ...parts, slug: record.slug, status: record.publish ? "PUBLISHED" : "DRAFT",
      publishedAt: record.publish ? new Date() : undefined,
      identifiers: record.doi ? { create: { scheme: "doi", normalizedValue: record.doi, displayValue: record.doi } } : undefined,
    }, select: { id: true } });
  }
  if (source) await tx.sourceRecord.create({
    data: { ...source, ...options.source, canonical: options.source?.canonical ?? !edit, workId: work.id },
  });

  const linked = authors.flatMap((author) => author.researcherId ?
    [{ researcherId: author.researcherId, displayName: author.name }] : []).sort((a, b) => a.researcherId.localeCompare(b.researcherId));
  if (linked.length) await tx.author.createMany({ data: linked, skipDuplicates: true });
  const linkedIds = new Map((await tx.author.findMany({ where: { researcherId: { in: linked.map(({ researcherId }) => researcherId) } },
    select: { researcherId: true, id: true } })).map(({ researcherId, id }) => [researcherId, id]));
  for (const [index, author] of authors.entries()) {
    const authorId = author.researcherId ? linkedIds.get(author.researcherId) :
      (await tx.author.create({ data: { displayName: author.name, corporate: author.corporate }, select: { id: true } })).id;
    if (!authorId) throw conflict();
    await tx.paperAuthor.create({ data: {
      workId: work.id, authorId, position: index + 1, byline: author.name, citationName: author.citationName,
      affiliations: { createMany: { data: author.affiliations, skipDuplicates: true } },
    } });
  }
  if (actorId) await tx.auditEvent.create({
    data: { actorId, targetId: work.id, action: edit ? "work.revise" : record.publish ? "work.publish" : "work.create" },
  });
  await tx.$executeRaw`SELECT afghan_refresh_work_search(${work.id}::uuid)`;
  return work;
}

export async function createWork(db: Database, input: unknown, actorId?: string) {
  const data = check(workInput, input);
  async function existingImport() {
    if (!data.source) return null;
    const row = await db.sourceRecord.findUnique({ where: { sourceId_externalRecordId: data.source },
      select: { workId: true, tombstonedAt: true } });
    if (row?.tombstonedAt) throw conflict();
    return row;
  }
  const existing = await existingImport();
  if (existing) return { id: existing.workId, created: false };
  try {
    const work = await db.$transaction((tx) => persistWork(tx, data, { actorId }));
    return { ...work, created: true };
  } catch (error) {
    if (!isUniqueError(error)) throw error;
    const retry = await existingImport();
    if (retry) return { id: retry.workId, created: false };
    throw conflict();
  }
}

const citationInput = z.strictObject({ citingWorkId: uuid, citedWorkId: uuid, sourceId: uuid, observedAt: z.date().default(() => new Date()) })
  .refine(({ citingWorkId, citedWorkId }) => citingWorkId !== citedWorkId, { path: ["citedWorkId"] });

export async function addCitation(db: Database, input: unknown) {
  const { sourceId, observedAt, ...edge } = check(citationInput, input);
  return db.$transaction(async (tx) => {
    await tx.citation.createMany({ data: edge, skipDuplicates: true });
    await tx.citationEvidence.createMany({ data: { ...edge, sourceId, observedAt }, skipDuplicates: true });
    return edge;
  });
}

export async function recordCitationCount(db: Database, input: unknown) {
  const data = check(z.strictObject({ workId: uuid, sourceId: uuid, count: z.number().int().min(0).max(2147483647), observedAt: z.date() }), input);
  const { count, ...key } = data;
  await db.citationObservation.createMany({ data, skipDuplicates: true });
  const stored = await db.citationObservation.findUniqueOrThrow({ where: { workId_sourceId_observedAt: key }, select: { count: true } });
  if (stored.count !== count) throw conflict();
  return stored;
}

export async function suppressWork(db: Database, id: string, expectedVersion: number, actor: { userId: string; reason: string }) {
  check(uuid, id);
  check(z.number().int().positive().max(2147483646), expectedVersion);
  return db.$transaction(async (tx) => {
    const result = await tx.work.updateMany({
      where: { id, status: "PUBLISHED", version: expectedVersion, OR: [
        { doiDeposit: null }, { doiDeposit: { leaseUntil: null } }, { doiDeposit: { leaseUntil: { lt: new Date() } } },
      ] },
      data: { status: "SUPPRESSED", version: { increment: 1 } },
    });
    if (result.count) {
      await tx.auditEvent.create({ data: { actorId: check(uuid, actor.userId), targetId: id, action: "work.suppress", reason: check(nonempty(500), actor.reason) } });
      return;
    }
    const current = await tx.work.findUnique({ where: { id }, select: { version: true } });
    if (!current) throw missing();
    if (current.version !== expectedVersion) throw new AppError(412, "STALE_VERSION", "The record has changed.");
    throw conflict();
  });
}
