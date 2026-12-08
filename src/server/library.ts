import { z } from "zod";
import { Prisma } from "../generated/prisma/client";
import { workSummary, workSummarySelect } from "./catalog-read";
import { decodeCursor, paginate } from "./cursors";
import type { Database } from "./db";
import { missing } from "./errors";
import { check, slug, take, uuid } from "./validation";

export async function bookmarkStates(db: Database, userId: string, rawIds: string[]) {
  const ids = check(z.array(z.union([uuid, slug])).min(1).max(50), rawIds);
  const uuidIds = ids.filter((id) => uuid.safeParse(id).success);
  const slugs = ids.filter((id) => !uuid.safeParse(id).success);
  const rows = await db.bookmark.findMany({ where: { userId, OR: [{ workId: { in: uuidIds } }, { work: { slug: { in: slugs } } }] },
    select: { workId: true, work: { select: { slug: true } } } });
  const saved = new Set(rows.flatMap(({ workId, work }) => [workId, work.slug]));
  return ids.filter((id) => saved.has(id));
}

type Library = "bookmarks" | "reading-history";
const paging = z.object({ limit: take, cursor: z.string().max(1500).optional() });
const position = z.tuple([z.iso.datetime(), uuid]);

export async function listPersonalWorks(db: Database, userId: string, kind: Library, input: unknown = {}) {
  const { limit, cursor } = check(paging, input);
  const scope = ["library", kind, userId];
  const after = decodeCursor(cursor, scope, position);
  const time = after ? new Date(after[0]) : undefined;
  const rows = kind === "bookmarks"
    ? (await db.bookmark.findMany({ where: { userId,
        OR: after ? [{ createdAt: { lt: time } }, { createdAt: time, workId: { lt: after[1] } }] : undefined },
      orderBy: [{ createdAt: "desc" }, { workId: "desc" }], take: limit + 1,
      select: { workId: true, createdAt: true, work: { select: { ...workSummarySelect, status: true } } },
    })).map(({ createdAt, ...rest }) => ({ ...rest, timestamp: createdAt }))
    : (await db.readingHistory.findMany({ where: { userId,
        OR: after ? [{ lastViewedAt: { lt: time } }, { lastViewedAt: time, workId: { lt: after[1] } }] : undefined },
      orderBy: [{ lastViewedAt: "desc" }, { workId: "desc" }], take: limit + 1,
      select: { workId: true, lastViewedAt: true, work: { select: { ...workSummarySelect, status: true } } },
    })).map(({ lastViewedAt, ...rest }) => ({ ...rest, timestamp: lastViewedAt }));
  const result = paginate(rows, limit, scope, ({ timestamp, workId }) => [timestamp.toISOString(), workId]);
  return { ...result,
    data: result.data.map(({ work, workId, timestamp }) => ({ workId, timestamp,
      work: work.status === "PUBLISHED" ? workSummary(work) : null })),
  };
}

export async function visibleWork(tx: Prisma.TransactionClient, id: string) {
  let workId: string | null = check(uuid, id);
  const seen = new Set<string>();
  while (workId && !seen.has(workId) && seen.size < 12) {
    seen.add(workId);
    const row: { id: string; status: string; mergedIntoId: string | null } | null = await tx.work.findUnique({
      where: { id: workId }, select: { id: true, status: true, mergedIntoId: true },
    });
    if (row?.status === "PUBLISHED") return row.id;
    workId = row?.status === "MERGED" ? row.mergedIntoId : null;
  }
  throw missing();
}

export function writePersonalWork(db: Database, userId: string, kind: Library, id: string) {
  return db.$transaction(async (tx) => {
    const workId = await visibleWork(tx, id);
    const key = { userId, workId };
    if (kind === "bookmarks") {
      await tx.bookmark.createMany({ data: key, skipDuplicates: true });
    } else {
      await tx.$executeRaw`
        INSERT INTO reading_history (user_id, work_id, last_viewed_at)
        VALUES (${userId}::uuid, ${workId}::uuid, statement_timestamp())
        ON CONFLICT (user_id, work_id) DO UPDATE SET last_viewed_at = GREATEST(reading_history.last_viewed_at, EXCLUDED.last_viewed_at)
      `;
    }
  });
}

export async function deletePersonalWork(db: Database, userId: string, kind: Library, workId: string) {
  check(uuid, workId);
  await db.$transaction(async (tx) => {
    const canonical = await visibleWork(tx, workId).catch((error: unknown) => {
      if (error instanceof Error && "status" in error && error.status === 404) return workId;
      throw error;
    });
    const where = { userId, workId: { in: [workId, canonical] } };
    if (kind === "bookmarks") await tx.bookmark.deleteMany({ where });
    else await tx.readingHistory.deleteMany({ where });
  });
}

export async function clearReadingHistory(db: Database, userId: string) {
  await db.readingHistory.deleteMany({ where: { userId } });
}
