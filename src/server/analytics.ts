import { Prisma } from "../generated/prisma/client";
import type { Database } from "./db";
import { workSummary, workSummarySelect } from "./catalog-read";

type Group = { id?: string; slug?: string; label: string; count: number };
export type CatalogAnalytics = {
  total: number; undated: number; years: { year: number; count: number }[];
  categories: Group[]; institutions: Group[]; topics: Group[];
  citations: { source: string; workCount: number; count: number }[];
};
type Scope = { institutionId: string } | { researcherId: string };
let cached: { db: Database; expires: number; value: CatalogAnalytics } | undefined;
let pending: { db: Database; result: Promise<CatalogAnalytics> } | undefined;

export function catalogAnalytics(db: Database, scope?: Scope) {
  if (scope) return queryAnalytics(db, scope);
  if (cached?.db === db && cached.expires > Date.now()) return Promise.resolve(cached.value);
  if (pending?.db === db) return pending.result;
  const result = queryAnalytics(db).then((value) => {
    cached = { db, value, expires: Date.now() + 60_000 };
    return value;
  }).finally(() => { if (pending?.db === db) pending = undefined; });
  pending = { db, result };
  return result;
}

async function queryAnalytics(db: Database, scope?: Scope) {
  const filter = !scope ? Prisma.empty : "institutionId" in scope ? Prisma.sql`AND EXISTS (
    SELECT 1 FROM work_institutions wi JOIN institutions i ON i.id=wi.institution_id AND i.is_public AND i.status<>'SUSPENDED'
    WHERE wi.work_id=w.id AND wi.institution_id=${scope.institutionId}::uuid)` : Prisma.sql`AND EXISTS (
    SELECT 1 FROM paper_authors pa JOIN authors a ON a.id=pa.author_id JOIN researchers r ON r.id=a.researcher_id
    LEFT JOIN users u ON u.id=r.owner_id WHERE pa.work_id=w.id AND r.id=${scope.researcherId}::uuid AND r.is_public
      AND (r.owner_id IS NULL OR (u.status='ACTIVE' AND u.verified_at IS NOT NULL)))`;
  const [row] = await db.$queryRaw<CatalogAnalytics[]>`
    WITH catalog AS MATERIALIZED (
      SELECT w.id,w.publication_year FROM works w WHERE w.status='PUBLISHED' ${filter}
    ), years AS (
      SELECT publication_year AS year, count(*)::int AS count FROM catalog WHERE publication_year IS NOT NULL
      GROUP BY publication_year ORDER BY publication_year DESC LIMIT 100
    ), categories AS (
      SELECT c.id,c.slug,c.name AS label,count(*)::int AS count
      FROM catalog w JOIN work_categories wc ON wc.work_id=w.id JOIN categories c ON c.id=wc.category_id
      GROUP BY c.id ORDER BY count DESC,c.id LIMIT 12
    ), institutions AS (
      SELECT i.id,i.slug,i.display_name AS label,count(*)::int AS count
      FROM catalog w JOIN work_institutions wi ON wi.work_id=w.id JOIN institutions i ON i.id=wi.institution_id
      WHERE i.is_public AND i.status<>'SUSPENDED' GROUP BY i.id ORDER BY count DESC,i.id LIMIT 12
    ), topics AS (
      SELECT k.id,k.label,count(*)::int AS count FROM catalog w
      JOIN work_keywords wk ON wk.work_id=w.id JOIN keywords k ON k.id=wk.keyword_id
      GROUP BY k.id ORDER BY count DESC,k.id LIMIT 16
    ), latest AS (
      SELECT DISTINCT ON (o.work_id,o.source_id) o.work_id,o.source_id,o.count FROM citation_observations o
      JOIN catalog w ON w.id=o.work_id
      JOIN external_sources s ON s.id=o.source_id AND s.kind<>'SEMANTIC_SCHOLAR'
      ORDER BY o.work_id,o.source_id,o.observed_at DESC
    ), citation_totals AS (
      SELECT s.name AS source,count(*)::int AS "workCount",sum(latest.count)::double precision AS count
      FROM latest JOIN external_sources s ON s.id=latest.source_id GROUP BY s.id ORDER BY s.name,s.id
    )
    SELECT count(*)::int AS total,count(*) FILTER (WHERE publication_year IS NULL)::int AS undated,
      COALESCE((SELECT jsonb_agg(years ORDER BY year) FROM years),'[]') AS years,
      COALESCE((SELECT jsonb_agg(categories ORDER BY count DESC,id) FROM categories),'[]') AS categories,
      COALESCE((SELECT jsonb_agg(institutions ORDER BY count DESC,id) FROM institutions),'[]') AS institutions,
      COALESCE((SELECT jsonb_agg(topics ORDER BY count DESC,id) FROM topics),'[]') AS topics,
      COALESCE((SELECT jsonb_agg(citation_totals ORDER BY source) FROM citation_totals),'[]') AS citations
    FROM catalog
  `;
  return row;
}

export type Reason = "keyword" | "category" | "author" | "abstract" | "citation";
type Candidate = { id: string; reasons: Reason[] };
type Anchor = { workId: string } | { ownerId: string; seed: "bookmarks" | "reading-history" };

export async function recommendWorks(db: Database, anchor: Anchor, limit = 6) {
  const seeds = "workId" in anchor
    ? Prisma.sql`SELECT id FROM works WHERE id=${anchor.workId}::uuid AND status='PUBLISHED'`
    : anchor.seed === "bookmarks"
      ? Prisma.sql`SELECT b.work_id AS id FROM bookmarks b JOIN works w ON w.id=b.work_id AND w.status='PUBLISHED'
          WHERE b.user_id=${anchor.ownerId}::uuid ORDER BY b.created_at DESC,b.work_id LIMIT 12`
      : Prisma.sql`SELECT h.work_id AS id FROM reading_history h JOIN works w ON w.id=h.work_id AND w.status='PUBLISHED'
          WHERE h.user_id=${anchor.ownerId}::uuid ORDER BY h.last_viewed_at DESC,h.work_id LIMIT 12`;
  return db.$transaction(async (tx) => {
    const candidates = await tx.$queryRaw<Candidate[]>`
      WITH seeds AS MATERIALIZED (${seeds}), signals(id,reason,weight) AS (
        SELECT b.work_id,'keyword',7 FROM seeds s JOIN work_keywords a ON a.work_id=s.id JOIN work_keywords b USING(keyword_id)
        UNION ALL
        SELECT b.work_id,'category',3 FROM seeds s JOIN work_categories a ON a.work_id=s.id JOIN work_categories b USING(category_id)
        UNION ALL
        SELECT b.work_id,'author',6 FROM seeds s JOIN paper_authors a ON a.work_id=s.id JOIN paper_authors b USING(author_id)
        UNION ALL
        SELECT near.work_id,'abstract',GREATEST(1,ROUND(8 * near.similarity)::int) FROM seeds s
        JOIN work_search_documents d ON d.work_id=s.id
        JOIN LATERAL (
          SELECT b.work_id, similarity(b.abstract_text,d.abstract_text) AS similarity
          FROM work_search_documents b JOIN works w ON w.id=b.work_id AND w.status='PUBLISHED'
          WHERE char_length(d.abstract_text)>=48 AND b.abstract_text % d.abstract_text
            AND NOT EXISTS(SELECT 1 FROM seeds x WHERE x.id=b.work_id)
          ORDER BY b.abstract_text <-> d.abstract_text,b.work_id LIMIT 60
        ) near ON true
        ${"workId" in anchor ? Prisma.sql`UNION ALL SELECT c.cited_work_id,'citation',12 FROM seeds s JOIN citations c ON c.citing_work_id=s.id
          UNION ALL SELECT c.citing_work_id,'citation',12 FROM seeds s JOIN citations c ON c.cited_work_id=s.id` : Prisma.empty}
      )
      SELECT w.id,array_agg(DISTINCT reason ORDER BY reason) AS reasons FROM signals p
      JOIN works w ON w.id=p.id AND w.status='PUBLISHED'
      WHERE NOT EXISTS(SELECT 1 FROM seeds s WHERE s.id=w.id)
        ${"ownerId" in anchor ? Prisma.sql`AND NOT EXISTS(SELECT 1 FROM bookmarks b WHERE b.user_id=${anchor.ownerId}::uuid AND b.work_id=w.id)
           AND NOT EXISTS(SELECT 1 FROM reading_history h WHERE h.user_id=${anchor.ownerId}::uuid AND h.work_id=w.id)` : Prisma.empty}
      GROUP BY w.id ORDER BY SUM(weight) DESC,w.publication_year DESC NULLS LAST,w.id LIMIT ${limit}
    `;
    const rows = await tx.work.findMany({ where: { id: { in: candidates.map(({ id }) => id) }, status: "PUBLISHED" }, select: workSummarySelect });
    const lookup = new Map(rows.map((row) => [row.id, workSummary(row)]));
    return candidates.flatMap(({ id, reasons }) => {
      const work = lookup.get(id);
      return work ? [{ work, reasons }] : [];
    });
  }, { isolationLevel: "RepeatableRead" });
}
