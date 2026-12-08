import { z } from "zod";
import { Prisma } from "../../generated/prisma/client";
import { workSummary, workSummarySelect } from "../catalog-read";
import { decodeCursor, encodeCursor } from "../cursors";
import type { Database } from "../db";
import { missing } from "../errors";
import { normalizeDoi, uuid } from "../validation";
import type { SearchEngine, SearchQuery, Suggestion } from "./contract";

const position = z.tuple([z.enum(["after", "before"]), z.number().int(), z.number().int(), uuid]);
type Ranked = { id: string; score: number; dateKey: number };
type SearchDb = Pick<Database, "work" | "$queryRaw">;

async function loadWorks(db: SearchDb, ids: string[]) {
  if (!ids.length) return [];
  const records = await db.work.findMany({
    where: { status: "PUBLISHED", id: { in: ids } }, select: workSummarySelect,
  });
  const byId = new Map(records.map((work) => [work.id, work]));
  return ids.flatMap((id) => {
    const work = byId.get(id);
    return work ? [workSummary(work)] : [];
  });
}

function exactPhrases(value: string, entire: boolean) {
  const text = value.replace(/[“”«»]/g, '"');
  if (entire) return [text];
  return Array.from(text.matchAll(/"([^"]+)"/g), ([, phrase]) => phrase);
}

export class PostgresSearch implements SearchEngine {
  constructor(private readonly db: Database) {}

  async search({ cursor, limit, ...filters }: SearchQuery) {
    const scope = ["search-v2", { ...filters, types: [...new Set(filters.types)].sort(), languages: [...new Set(filters.languages)].sort() }];
    const after = decodeCursor(cursor, scope, position);
    const term = filters.q;
    const doi = normalizeDoi(term.replace(/^[“"]|[”"]$/g, ""));
    const conditions = [Prisma.sql`w.status = 'PUBLISHED'::"WorkStatus"`];

    const normalized = Prisma.sql`afghan_search_normalize(${term})`;
    const simple = Prisma.sql`plainto_tsquery('simple', ${normalized})`;
    const english = Prisma.sql`plainto_tsquery('english', ${normalized})`;
    const simpleVector = Prisma.sql`afghan_search_vector('simple', d.title_text, d.author_text, d.keyword_text, d.abstract_text, d.metadata_text)`;
    const englishVector = Prisma.sql`afghan_search_vector('english', d.title_text, d.author_text, d.keyword_text, d.abstract_text, d.metadata_text)`;
    let textRank = Prisma.sql`0`;
    const exactDoi = /^10\.\d{4,9}\/\S+$/.test(doi);
    if (exactDoi) {
      conditions.push(Prisma.sql`EXISTS (SELECT 1 FROM work_identifiers i WHERE i.work_id = w.id AND i.scheme = 'doi' AND i.normalized_value = ${doi})`);
    } else if (term) {
      const phrases = exactPhrases(term, filters.phrase);
      const isEnglish = Prisma.sql`(w.language = 'en' OR w.language LIKE 'en-%')`;
      conditions.push(Prisma.sql`(${simpleVector} @@ ${simple} OR (${isEnglish} AND ${englishVector} @@ ${english}))`);
      // Match a phrase literally inside one field, even when unquoted English terms stem.
      for (const phrase of phrases) {
        const literal = Prisma.sql`afghan_search_normalize(${phrase})`;
        conditions.push(Prisma.sql`(${literal} <> '' AND EXISTS (SELECT 1 FROM unnest(d.phrase_fields) AS field
          WHERE strpos(' ' || field || ' ', ' ' || ${literal} || ' ') > 0))`);
      }
      const titleBoost = Prisma.sql`CASE WHEN strpos(' ' || d.title_text || ' ', ' ' || ${normalized} || ' ') > 0 THEN 0.22 ELSE 0 END`;
      const lexical = (vector: Prisma.Sql, query: Prisma.Sql) =>
        Prisma.sql`(0.72 * ts_rank(${vector}, ${query}, 32) + 0.28 * ts_rank_cd(${vector}, ${query}, 32))`;
      textRank = Prisma.sql`(GREATEST(${lexical(simpleVector, simple)},
        CASE WHEN ${isEnglish} THEN ${lexical(englishVector, english)} ELSE 0 END) + ${titleBoost})`;
    }

    if (filters.author) {
      const authorQuery = Prisma.sql`plainto_tsquery('simple', afghan_search_normalize(${filters.author}))`;
      conditions.push(Prisma.sql`to_tsvector('simple', d.author_text) @@ ${authorQuery}`);
      conditions.push(Prisma.sql`EXISTS (SELECT 1 FROM paper_authors author_row WHERE author_row.work_id = w.id
        AND to_tsvector('simple', afghan_search_normalize(author_row.byline)) @@ ${authorQuery})`);
      textRank = Prisma.sql`(${textRank} + CASE WHEN strpos(' ' || d.author_text || ' ', ' ' || afghan_search_normalize(${filters.author}) || ' ') > 0 THEN 0.12 ELSE 0 END)`;
    }

    if (filters.fromYear) conditions.push(Prisma.sql`w.publication_year >= ${filters.fromYear}`);
    if (filters.toYear) conditions.push(Prisma.sql`w.publication_year <= ${filters.toYear}`);
    if (filters.fromDate) conditions.push(Prisma.sql`
      (w.publication_year * 10000 + COALESCE(w.publication_month, 12) * 100 + COALESCE(w.publication_day, 31)) >= ${Number(filters.fromDate.replaceAll("-", ""))}`);
    if (filters.toDate) conditions.push(Prisma.sql`
      (w.publication_year * 10000 + COALESCE(w.publication_month, 1) * 100 + COALESCE(w.publication_day, 1)) <= ${Number(filters.toDate.replaceAll("-", ""))}`);
    if (filters.types.length) conditions.push(Prisma.sql`w.type IN (${Prisma.join(filters.types.map((type) => Prisma.sql`${type}::"WorkType"`))})`);
    if (filters.languages.length) {
      const languages = [...new Set(filters.languages.flatMap((language) => {
        const tag = language.toLowerCase();
        if (tag === "fa-af") return ["fa-af", "prs", "prs-af"];
        if (tag === "ps-af") return ["ps-af", "ps"];
        return [tag];
      }))];
      conditions.push(Prisma.sql`lower(w.language) IN (${Prisma.join(languages)})`);
    }
    if (filters.access) conditions.push(Prisma.sql`w.access = ${filters.access}::"Access"`);
    if (filters.institutionId) conditions.push(Prisma.sql`EXISTS (
      SELECT 1 FROM work_institutions wi JOIN institutions i ON i.id = wi.institution_id AND i.is_public AND i.status <> 'SUSPENDED'
      WHERE wi.work_id = w.id AND wi.institution_id = ${filters.institutionId}::uuid)`);
    if (filters.researcherId) conditions.push(Prisma.sql`EXISTS (
      SELECT 1 FROM paper_authors pa JOIN authors a ON a.id = pa.author_id JOIN researchers r ON r.id = a.researcher_id AND r.is_public
      LEFT JOIN users u ON u.id = r.owner_id
      WHERE pa.work_id = w.id AND r.id = ${filters.researcherId}::uuid
        AND (r.owner_id IS NULL OR (u.status = 'ACTIVE' AND u.verified_at IS NOT NULL)))`);
    if (filters.categoryId) conditions.push(Prisma.sql`EXISTS (
      SELECT 1 FROM work_categories wc WHERE wc.work_id = w.id AND wc.category_id = ${filters.categoryId}::uuid)`);

    const useObservations = filters.sort === "citations" || (filters.sort === "relevance" && Boolean(term || filters.author) && !exactDoi);
    const observations = useObservations ? Prisma.sql`LEFT JOIN LATERAL (
      SELECT o.count FROM citation_observations o
      WHERE o.work_id = w.id AND o.source_id = (SELECT id FROM external_sources WHERE slug = 'openalex')
      ORDER BY o.observed_at DESC LIMIT 1) observation ON true` : Prisma.empty;
    let score = Prisma.sql`0`;
    if (filters.sort === "citations") score = Prisma.sql`COALESCE(observation.count, -1)`;
    else if (useObservations) score = Prisma.sql`ROUND(100000 * (${textRank}
      + LEAST(LN(1 + COALESCE(observation.count, 0)::double precision) * 0.003, 0.024)
      + CASE WHEN w.publication_year IS NULL THEN 0 ELSE
        0.016 / (1 + GREATEST(0, EXTRACT(YEAR FROM CURRENT_DATE)::int - w.publication_year)) END
      + CASE WHEN w.venue IS NOT NULL THEN 0.003 ELSE 0 END))::int`;
    const dateKey = filters.sort === "citations" ? Prisma.sql`0` :
      Prisma.sql`(COALESCE(w.publication_year, 0) * 10000 + COALESCE(w.publication_month, 0) * 100 + COALESCE(w.publication_day, 0))`;
    const backwards = after?.[0] === "before";
    const comparison = backwards ? Prisma.sql`>` : Prisma.sql`<`;
    const order = backwards ? Prisma.sql`ASC` : Prisma.sql`DESC`;
    const seek = after ? Prisma.sql`WHERE (score, "dateKey", id) ${comparison} (${after[1]}::int, ${after[2]}::int, ${after[3]}::uuid)` : Prisma.empty;
    const cursorFor = (direction: "after" | "before", row: Ranked) => encodeCursor(scope, [direction, row.score, row.dateKey, row.id]);

    return this.db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Ranked[]>`
        WITH ranked AS (
          SELECT w.id, ${score} AS score, ${dateKey} AS "dateKey"
          FROM works w JOIN work_search_documents d ON d.work_id = w.id ${observations}
          WHERE ${Prisma.join(conditions, " AND ")}
        )
        SELECT id, score, "dateKey" FROM ranked ${seek} ORDER BY score ${order}, "dateKey" ${order}, id ${order} LIMIT ${limit + 1}
      `;
      const page = rows.slice(0, limit);
      if (backwards) page.reverse();
      const first = page[0], last = page.at(-1);
      const previousCursor = first && (backwards ? rows.length > limit : Boolean(after)) ? cursorFor("before", first) : null;
      const nextCursor = last && (backwards ? Boolean(after) : rows.length > limit) ? cursorFor("after", last) : null;
      const data = await loadWorks(tx, page.map(({ id }) => id));
      return { data, meta: { nextCursor, previousCursor, facets: null, facetStatus: "unavailable" as const } };
    }, { isolationLevel: "RepeatableRead" });
  }

  async suggest(prefix: string) {
    return this.db.$queryRaw<Suggestion[]>`
      WITH pattern AS (
        SELECT afghan_search_normalize(${prefix}) AS term
      ), hits AS (
        SELECT 'title' AS kind, w.title AS label, 2 AS priority, afghan_search_normalize(w.title) AS value
        FROM works w, pattern p
        WHERE w.status = 'PUBLISHED' AND char_length(p.term) >= 3 AND afghan_search_normalize(w.title) LIKE '%' || p.term || '%'
        UNION ALL
        SELECT 'author', pa.byline, 1, afghan_search_normalize(pa.byline)
        FROM paper_authors pa JOIN works w ON w.id = pa.work_id, pattern p
        WHERE w.status = 'PUBLISHED' AND char_length(p.term) >= 3 AND afghan_search_normalize(pa.byline) LIKE '%' || p.term || '%'
        UNION ALL
        SELECT 'keyword', k.label, 0, afghan_search_normalize(k.label)
        FROM keywords k, pattern p WHERE char_length(p.term) >= 3 AND afghan_search_normalize(k.label) LIKE '%' || p.term || '%'
          AND EXISTS (SELECT 1 FROM work_keywords wk JOIN works w ON w.id = wk.work_id WHERE wk.keyword_id = k.id AND w.status = 'PUBLISHED')
      ), deduped AS (
        SELECT kind, min(label) AS label, min(priority) AS priority, value FROM hits GROUP BY kind, value
      )
      SELECT kind, label FROM deduped, pattern p
      ORDER BY (value LIKE p.term || '%') DESC, priority, char_length(label), label, kind LIMIT 8
    `;
  }

  async related(workId: string, limit = 5) {
    return this.db.$transaction(async (tx) => {
      if (!(await tx.work.findFirst({ where: { id: workId, status: "PUBLISHED" }, select: { id: true } }))) throw missing();
      const ids = await tx.$queryRaw<{ id: string }[]>`
        WITH signals (id, weight) AS (
          SELECT cited_work_id, 18 FROM citations WHERE citing_work_id = ${workId}::uuid
          UNION ALL SELECT citing_work_id, 18 FROM citations WHERE cited_work_id = ${workId}::uuid
          UNION ALL SELECT other.work_id, 7 FROM work_keywords seed JOIN work_keywords other USING (keyword_id) WHERE seed.work_id = ${workId}::uuid
          UNION ALL SELECT other.work_id, 3 FROM work_categories seed JOIN work_categories other USING (category_id) WHERE seed.work_id = ${workId}::uuid
          UNION ALL SELECT other.work_id, 4 FROM paper_authors seed JOIN paper_authors other USING (author_id) WHERE seed.work_id = ${workId}::uuid
        )
        SELECT w.id FROM signals JOIN works w ON w.id = signals.id
        WHERE w.status = 'PUBLISHED' AND w.id <> ${workId}::uuid
        GROUP BY w.id ORDER BY sum(weight) DESC, w.publication_year DESC NULLS LAST, w.id DESC LIMIT ${limit}
      `;
      return loadWorks(tx, ids.map(({ id }) => id));
    }, { isolationLevel: "RepeatableRead" });
  }
}
