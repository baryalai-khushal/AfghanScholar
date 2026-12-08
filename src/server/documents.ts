import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Database } from "./db";
import { decodeCursor, paginate } from "./cursors";
import { check, nonempty, sha256Value, take, uuid } from "./validation";

const upload = z.strictObject({
  filename: nonempty(250).refine((value) => !/[\\/\u0000-\u001f\u007f]/.test(value) && value !== "." && value !== ".."),
  mediaType: z.literal("application/pdf"), sha256: sha256Value, sizeBytes: z.number().int().min(1).max(25 * 1024 * 1024),
  workId: uuid.optional(),
});

const documentSelect = { id: true, workId: true, filename: true, mediaType: true,
  sizeBytes: true, status: true, createdAt: true, updatedAt: true } as const;

export async function registerUploadedDocument(db: Database, ownerId: string, input: unknown) {
  // Trusted storage adapter entry point. Bytes remain in private object storage.
  const metadata = check(upload, input);
  const objectKey = "quarantine/" + randomUUID();
  const document = await db.uploadedDocument.create({ data: { ...metadata, ownerId: check(uuid, ownerId), objectKey }, select: documentSelect });
  return { document, objectKey };
}

export async function listUploadedDocuments(db: Database, ownerId: string, input: unknown = {}) {
  const { limit, cursor } = check(z.object({ limit: take, cursor: z.string().max(1500).optional() }), input);
  const scope = ["uploads", ownerId];
  const after = decodeCursor(cursor, scope, z.tuple([z.iso.datetime(), uuid]));
  const date = after ? new Date(after[0]) : undefined;
  const rows = await db.uploadedDocument.findMany({
    where: { ownerId, status: { not: "DELETED" },
      OR: after ? [{ createdAt: { lt: date } }, { createdAt: date, id: { lt: after[1] } }] : undefined },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: limit + 1, select: documentSelect,
  });
  return paginate(rows, limit, scope, (row) => [row.createdAt.toISOString(), row.id]);
}
