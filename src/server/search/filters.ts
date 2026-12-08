import type { Database } from "../db";

export async function searchOptions(db: Database) {
  const [universities, categories] = await Promise.all([
    db.institution.findMany({ where: { isPublic: true, status: { not: "SUSPENDED" } }, orderBy: [{ normalizedName: "asc" }, { id: "asc" }],
      select: { id: true, slug: true, displayName: true, aliases: { select: { name: true, language: true } } } }),
    db.category.findMany({ orderBy: [{ name: "asc" }, { id: "asc" }], select: { id: true, slug: true, name: true } }),
  ]);
  return { universities, categories };
}
