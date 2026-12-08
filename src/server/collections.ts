import { z } from "zod";
import type { Database } from "./db";
import { AppError, missing } from "./errors";
import { check, nonempty, normalize, take, uuid } from "./validation";
import { decodeCursor, paginate } from "./cursors";
import { workSummary, workSummarySelect } from "./catalog-read";
import { citationExport } from "./citation-export";
import { visibleWork } from "./library";

const fields = { id: true, name: true, createdAt: true } as const;

export function listCollections(db: Database, ownerId: string) {
  return db.researchCollection.findMany({ where: { ownerId }, select: fields, orderBy: [{ nameKey: "asc" }, { id: "asc" }] });
}

export async function createCollection(db: Database, ownerId: string, raw: unknown) {
  const { name } = check(z.strictObject({ name: nonempty(100) }), raw);
  const nameKey = check(nonempty(120), normalize(name, "fa-AF"));
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${ownerId}::uuid FOR UPDATE`;
    if (await tx.researchCollection.count({ where: { ownerId } }) >= 100) {
      throw new AppError(409, "COLLECTION_LIMIT", "The collection limit has been reached.");
    }
    return tx.researchCollection.create({ data: { ownerId, name, nameKey }, select: fields });
  });
}

export async function changeCollection(db: Database, ownerId: string, rawId: string, raw?: unknown) {
  const where = { id: check(uuid, rawId), ownerId };
  if (raw === undefined) {
    if (!(await db.researchCollection.deleteMany({ where })).count) throw missing();
    return;
  }
  const { name } = check(z.strictObject({ name: nonempty(100) }), raw);
  const nameKey = check(nonempty(120), normalize(name, "fa-AF"));
  if (!(await db.researchCollection.updateMany({ where, data: { name, nameKey } })).count) throw missing();
}

export async function collectionWorks(db: Database, ownerId: string, id: string, raw: unknown = {}) {
  const collection = await db.researchCollection.findFirst({ where: { id: check(uuid, id), ownerId }, select: fields });
  if (!collection) throw missing();
  const { limit, cursor } = check(z.object({ limit: take, cursor: z.string().max(1500).optional() }), raw);
  const scope = ["collection", ownerId, id];
  const after = decodeCursor(cursor, scope, z.tuple([z.iso.datetime(), uuid]));
  const time = after ? new Date(after[0]) : undefined;
  const rows = await db.collectionItem.findMany({ where: { collectionId: id, ownerId,
    OR: after ? [{ addedAt: { lt: time } }, { addedAt: time, workId: { lt: after[1] } }] : undefined },
    orderBy: [{ addedAt: "desc" }, { workId: "desc" }], take: limit + 1, select: {
      workId: true, addedAt: true, bookmark: { select: { work: { select: { ...workSummarySelect, status: true } } } },
    },
  });
  const page = paginate(rows, limit, scope, ({ addedAt, workId }) => [addedAt.toISOString(), workId]);
  return { collection, meta: page.meta, data: page.data.map(({ addedAt, workId, bookmark: { work } }) => ({
    timestamp: addedAt, workId, work: work.status === "PUBLISHED" ? workSummary(work) : null,
  })) };
}

export async function changeCollectionItem(db: Database, ownerId: string, collectionId: string, workId: string, add: boolean) {
  check(uuid, collectionId);
  check(uuid, workId);
  await db.$transaction(async (tx) => {
    if (!(await tx.researchCollection.findFirst({ where: { id: collectionId, ownerId }, select: { id: true } }))) throw missing();
    if (!add) {
      await tx.collectionItem.deleteMany({ where: { collectionId, ownerId, workId } });
      return;
    }
    const canonical = await visibleWork(tx, workId);
    await tx.bookmark.createMany({ data: { userId: ownerId, workId: canonical }, skipDuplicates: true });
    await tx.collectionItem.createMany({ data: { collectionId, ownerId, workId: canonical }, skipDuplicates: true });
  });
}

export async function exportCollection(db: Database, ownerId: string, id: string, format: "bibtex" | "ris") {
  const collection = await db.researchCollection.findFirst({ where: { id: check(uuid, id), ownerId }, select: { id: true } });
  if (!collection) throw missing();
  const rows = await db.collectionItem.findMany({
    where: { collectionId: id, ownerId, bookmark: { work: { status: "PUBLISHED" } } },
    orderBy: [{ addedAt: "asc" }, { workId: "asc" }], take: 501, select: { bookmark: { select: { work: { select: {
      slug: true, type: true, title: true, publicationYear: true, publicationMonth: true, publicationDay: true,
      venue: true, publisher: true, series: true, editors: true, volume: true, issue: true, pages: true,
      authors: { orderBy: { position: "asc" }, select: { byline: true, citationName: true, author: { select: { corporate: true } } } },
      identifiers: { where: { scheme: "doi" }, take: 1, select: { displayValue: true } },
      locations: { where: { active: true }, orderBy: [{ access: "asc" }, { id: "asc" }], take: 1, select: { url: true } },
    } } } } },
  });
  if (rows.length > 500) throw new AppError(422, "EXPORT_LIMIT", "Export up to 500 published papers at a time.");
  return rows.map(({ bookmark: { work } }) => citationExport({
    ...work, type: work.type.toLowerCase(), doi: work.identifiers[0]?.displayValue ?? null,
    publicationDate: work.publicationYear ? { year: work.publicationYear, month: work.publicationMonth, day: work.publicationDay } : null,
    venue: work.venue ? { name: work.venue } : null,
    authors: work.authors.map(({ byline, citationName, author }) => ({ displayName: byline, citationName, corporate: author.corporate })),
  }, format)).join(format === "bibtex" ? "\n" : "");
}
