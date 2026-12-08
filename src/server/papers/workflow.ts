import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Prisma } from "../../generated/prisma/client";
import type { Database } from "../db";
import { AppError, conflict, denied, invalid, isUniqueError, missing } from "../errors";
import { requirePermission, type Actor } from "../identity";
import { persistWork } from "../catalog-write";
import { check, nonempty, paperMetadataInput, take, uuid, workInput } from "../validation";
import { rejectUncertainDuplicate } from "../providers/service";
import { decodeCursor, paginate } from "../cursors";

export const editableStatuses = ["DRAFT", "CHANGES_REQUESTED"] as const;
const versionInput = z.number().int().min(1).max(2147483646);
const pager = z.object({ cursor: z.string().max(1500).optional(), limit: take });
const versionError = () => new AppError(412, "STALE_VERSION", "The submission has changed. Reload before continuing.");
const detail = {
  id: true, ownerId: true, workId: true, baseVersion: true, metadata: true, status: true, reviewNote: true,
  version: true, updatedAt: true, pdf: { select: { id: true, filename: true, sizeBytes: true, rights: true } },
  work: { select: { slug: true, status: true } },
} satisfies Prisma.PaperSubmissionSelect;

export async function requireSubmitter(db: Database, actor: Actor) {
  if (actor.user.memberKind !== "RESEARCHER") await requirePermission(db, actor, "CATALOG_REVIEW");
}

export async function listSubmissions(db: Database, actor: Actor, input: unknown, admin: boolean) {
  if (admin) await requirePermission(db, actor, "CATALOG_REVIEW");
  else await requireSubmitter(db, actor);
  const { cursor, limit } = check(pager, input);
  const scope = ["paper-submissions", admin ? "admin" : actor.userId];
  const after = decodeCursor(cursor, scope, z.tuple([z.iso.datetime(), uuid]));
  const date = after ? new Date(after[0]) : undefined;
  const rows = await db.paperSubmission.findMany({
    where: { ownerId: admin ? undefined : actor.userId, status: admin ? "SUBMITTED" : undefined,
      OR: after ? [{ updatedAt: { lt: date } }, { updatedAt: date, id: { lt: after[1] } }] : undefined },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }], take: limit + 1, select: detail,
  });
  return paginate(rows, limit, scope, (row) => [row.updatedAt.toISOString(), row.id]);
}

export async function getSubmission(db: Database, actor: Actor, id: string, admin = false) {
  if (admin) await requirePermission(db, actor, "CATALOG_REVIEW");
  else await requireSubmitter(db, actor);
  const row = await db.paperSubmission.findFirst({
    where: { id: check(uuid, id), ownerId: admin ? undefined : actor.userId }, select: detail,
  });
  if (!row) throw missing();
  return row;
}

async function revisionTarget(db: Database, actor: Actor, targetWorkId: string) {
  const work = await db.work.findFirst({
    where: { id: targetWorkId, status: "PUBLISHED" },
    select: { id: true, slug: true, version: true, revisions: { where: {
      ownerId: actor.userId, status: "APPROVED", baseVersion: null,
    }, take: 1, select: { id: true } } },
  });
  if (!work) throw missing();
  if (!work.revisions.length) await requirePermission(db, actor, "CATALOG_REVIEW");
  return work;
}

export async function openSubmission(db: Database, actor: Actor, raw: unknown) {
  await requireSubmitter(db, actor);
  const { targetWorkId, metadata } = check(z.strictObject({ targetWorkId: uuid.optional(), metadata: paperMetadataInput }), raw);
  const target = targetWorkId ? await revisionTarget(db, actor, targetWorkId) : undefined;
  return db.paperSubmission.create({
    data: { ownerId: actor.userId, workId: target?.id, baseVersion: target?.version,
      metadata: JSON.parse(JSON.stringify(metadata)) as Prisma.InputJsonValue },
    select: detail,
  });
}

export async function editSubmission(db: Database, actor: Actor, id: string, raw: unknown) {
  await requireSubmitter(db, actor);
  const { version, metadata } = check(z.strictObject({ version: versionInput, metadata: paperMetadataInput }), raw);
  const row = await db.paperSubmission.updateMany({
    where: { id: check(uuid, id), ownerId: actor.userId, version, status: { in: [...editableStatuses] } },
    data: { metadata: JSON.parse(JSON.stringify(metadata)) as Prisma.InputJsonValue, version: { increment: 1 } },
  });
  if (!row.count) {
    await getSubmission(db, actor, id);
    throw versionError();
  }
  return getSubmission(db, actor, id);
}

export async function submitPaper(db: Database, actor: Actor, id: string, raw: unknown) {
  const { version } = check(z.strictObject({ version: versionInput }), raw);
  const row = await getSubmission(db, actor, id);
  const metadata = check(paperMetadataInput, row.metadata);
  if (row.baseVersion !== null && row.workId) await revisionTarget(db, actor, row.workId);
  if (!metadata.authors.length) throw invalid("Include at least one author before submitting.");
  const changed = await db.paperSubmission.updateMany({
    where: { id, ownerId: actor.userId, version, status: { in: [...editableStatuses] } },
    data: { status: "SUBMITTED", version: { increment: 1 }, reviewNote: null },
  });
  if (!changed.count) throw versionError();
  return getSubmission(db, actor, id);
}

export async function paperForRevision(db: Database, actor: Actor, id: string) {
  await requireSubmitter(db, actor);
  await revisionTarget(db, actor, check(uuid, id));
  const work = await db.work.findUniqueOrThrow({
    where: { id }, select: { title: true, language: true, type: true, abstract: true, venue: true, publisher: true, series: true, editors: true, volume: true,
      issue: true, pages: true, publicationYear: true, publicationMonth: true, publicationDay: true,
      identifiers: { where: { scheme: "doi" }, select: { normalizedValue: true } },
      titles: { select: { language: true, title: true } },
      locations: { where: { active: true }, select: { url: true, access: true, license: true } },
      categories: { select: { categoryId: true } }, keywords: { select: { keyword: { select: { label: true } } } },
      authors: { orderBy: { position: "asc" }, select: { byline: true, citationName: true,
        author: { select: { researcherId: true, corporate: true } },
        affiliations: { select: { institutionId: true, departmentId: true, reportedName: true } },
      } },
    },
  });
  return check(paperMetadataInput, {
    title: work.title, language: work.language, type: work.type, summary: work.abstract ?? undefined, venue: work.venue ?? undefined,
    publisher: work.publisher ?? undefined, series: work.series ?? undefined, editors: work.editors,
    volume: work.volume ?? undefined, issue: work.issue ?? undefined, pages: work.pages ?? undefined,
    publicationDate: work.publicationYear ? { year: work.publicationYear, month: work.publicationMonth ?? undefined,
      day: work.publicationDay ?? undefined } : undefined,
    doi: work.identifiers[0]?.normalizedValue,
    alternateTitles: work.titles, locations: work.locations.map((location) => ({ ...location, license: location.license ?? undefined })),
    categoryIds: work.categories.map(({ categoryId }) => categoryId), keywords: work.keywords.map(({ keyword }) => keyword.label),
    authors: work.authors.map(({ byline, citationName, author, affiliations }) => ({
      name: byline, citationName: citationName ?? undefined, corporate: author.corporate, researcherId: author.researcherId ?? undefined,
      affiliations: affiliations.map((item) => ({ ...item, departmentId: item.departmentId ?? undefined, reportedName: item.reportedName ?? undefined })),
    })),
  });
}

export async function reviewSubmission(db: Database, actor: Actor, id: string, raw: unknown) {
  check(uuid, id);
  const { version, action, note } = check(z.strictObject({
    version: versionInput, action: z.enum(["APPROVED", "REJECTED", "CHANGES_REQUESTED"]), note: nonempty(500),
  }), raw);
  await requirePermission(db, actor, action === "APPROVED" ? "CATALOG_PUBLISH" : "CATALOG_REVIEW", undefined, true);
  try {
    return await db.$transaction(async (tx) => {
      if (action === "APPROVED") await tx.$executeRaw`SELECT pg_advisory_xact_lock(591287342)`;
      const row = await tx.paperSubmission.findUnique({ where: { id }, select: detail });
      if (!row) throw missing();
      if (row.ownerId === actor.userId) throw denied();
      const changed = await tx.paperSubmission.updateMany({
        where: { id, version, status: "SUBMITTED" },
        data: { status: action, reviewerId: actor.userId, reviewNote: note, reviewedAt: new Date(), version: { increment: 1 } },
      });
      if (!changed.count) throw versionError();
      if (action === "APPROVED") {
        const metadata = check(paperMetadataInput, row.metadata);
        const edit = row.workId && row.baseVersion !== null ? { id: row.workId, version: row.baseVersion } : undefined;
        await rejectUncertainDuplicate(tx, metadata.title, metadata.publicationDate?.year, edit?.id);
        const source = await tx.externalSource.upsert({ where: { slug: "afghanscholar-submission" },
          create: { slug: "afghanscholar-submission", name: "AfghanScholar submission", kind: "MANUAL", enabled: true },
          update: {}, select: { id: true },
        });
        const data = check(workInput, { ...metadata, slug: "paper-" + randomUUID(), publish: true,
          source: { sourceId: source.id, externalRecordId: id } });
        const work = await persistWork(tx, data, { actorId: actor.userId, edit });
        await tx.paperSubmission.update({ where: { id }, data: { workId: work.id }, select: { id: true } });
        if (await tx.submissionPdf.count({ where: { submission: { workId: work.id, status: "APPROVED" } } })) {
          await tx.work.update({ where: { id: work.id }, data: { access: "OPEN" } });
        }
      }
      await tx.auditEvent.create({ data: { actorId: actor.userId, targetId: id, action: "submission." + action.toLowerCase(), reason: note } });
      return tx.paperSubmission.findUniqueOrThrow({ where: { id }, select: detail });
    });
  } catch (error) { if (isUniqueError(error)) throw conflict(); throw error; }
}

export async function publishExternalDraft(db: Database, actor: Actor, id: string, raw: unknown) {
  check(uuid, id);
  const { version, note } = check(z.strictObject({ version: versionInput, note: nonempty(500) }), raw);
  await requirePermission(db, actor, "CATALOG_PUBLISH", undefined, true);
  return db.$transaction(async (tx) => {
    const original = await tx.sourceRecord.findFirst({
      where: { workId: id, canonical: true, publicDisplay: true, tombstonedAt: null, source: { kind: { in: ["OPEN_ALEX", "CROSSREF"] } } },
      select: { evidence: true },
    });
    const evidence = z.object({ withdrawn: z.boolean().optional() }).safeParse(original?.evidence);
    if (!original || !evidence.success || evidence.data.withdrawn) throw invalid("This draft does not have eligible publication evidence.");
    const updated = await tx.work.updateMany({
      where: { id, status: "DRAFT", version, sourceRecords: { none: { canonical: true, publicDisplay: false } } },
      data: { status: "PUBLISHED", publishedAt: new Date(), version: { increment: 1 } },
    });
    if (!updated.count) throw versionError();
    await tx.auditEvent.create({ data: { actorId: actor.userId, targetId: id, action: "work.publish", reason: note } });
  });
}

export async function importedDrafts(db: Database, actor: Actor, input: unknown = {}) {
  await requirePermission(db, actor, "CATALOG_REVIEW");
  const { cursor, limit } = check(pager, input);
  const scope = ["imported-drafts", actor.userId];
  const after = decodeCursor(cursor, scope, z.tuple([z.iso.datetime(), uuid]));
  const date = after ? new Date(after[0]) : undefined;
  const rows = await db.work.findMany({
    where: { status: "DRAFT", sourceRecords: { some: { canonical: true, source: { kind: { in: ["OPEN_ALEX", "CROSSREF", "SEMANTIC_SCHOLAR"] } } } },
      OR: after ? [{ createdAt: { lt: date } }, { createdAt: date, id: { lt: after[1] } }] : undefined },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: limit + 1,
    select: { id: true, title: true, version: true, createdAt: true, abstract: true, venue: true, publicationYear: true,
      identifiers: { where: { scheme: "doi" }, select: { displayValue: true } },
      authors: { orderBy: { position: "asc" }, select: { byline: true } },
      sourceRecords: { where: { canonical: true }, select: {
        originalUrl: true, publicDisplay: true, source: { select: { name: true } },
      } },
    },
  });
  return paginate(rows, limit, scope, (row) => [row.createdAt.toISOString(), row.id]);
}
