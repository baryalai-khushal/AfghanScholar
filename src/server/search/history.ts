import { z } from "zod";
import type { Database } from "../db";
import { check, normalize, sha256 } from "../validation";

const input = z.strictObject({
  q: z.string().trim().max(200).default(""), author: z.string().trim().max(150).default(""), phrase: z.boolean().default(false),
}).refine(({ q, author }) => Boolean(q || author));
const size = 30;
export const searchHistoryCutoff = () => new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);

export async function recordSearch(db: Database, userId: string, raw: unknown) {
  const { q, author, phrase } = check(input, raw);
  const key = sha256(JSON.stringify([normalize(q), normalize(author), phrase]));
  const row = { userId, key, query: q, author, phrase };
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 50127623))`;
    await tx.searchHistory.upsert({
      where: { userId_key: { userId, key } }, create: row, update: { query: q, author, phrase, updatedAt: new Date() },
    });
    await tx.$executeRaw`
      DELETE FROM search_history WHERE user_id = ${userId}::uuid AND (updated_at < ${searchHistoryCutoff()} OR key IN (
        SELECT key FROM search_history WHERE user_id = ${userId}::uuid ORDER BY updated_at DESC, key OFFSET ${size}
      ))
    `;
  });
}

export function searchHistory(db: Database, userId: string) {
  return db.searchHistory.findMany({
    where: { userId, updatedAt: { gte: searchHistoryCutoff() } }, orderBy: [{ updatedAt: "desc" }, { key: "asc" }], take: size,
    select: { query: true, author: true, phrase: true, updatedAt: true, key: true },
  });
}

export async function clearSearchHistory(db: Database, userId: string) {
  await db.searchHistory.deleteMany({ where: { userId } });
}
