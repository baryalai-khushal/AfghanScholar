DROP INDEX "works_public_search_simple";
DROP INDEX "works_public_search_english";
ALTER TABLE "works" DROP COLUMN "search_text";

CREATE TABLE "work_search_documents" (
  "work_id" UUID NOT NULL,
  "title_text" TEXT NOT NULL,
  "author_text" TEXT NOT NULL,
  "keyword_text" TEXT NOT NULL,
  "abstract_text" TEXT NOT NULL,
  "metadata_text" TEXT NOT NULL,
  "phrase_fields" TEXT[],
  CONSTRAINT "work_search_documents_pkey" PRIMARY KEY ("work_id"),
  CONSTRAINT "work_search_documents_work_id_fkey" FOREIGN KEY ("work_id") REFERENCES "works"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "search_history" (
  "user_id" UUID NOT NULL,
  "key" CHAR(64) NOT NULL,
  "query" VARCHAR(200) NOT NULL,
  "author" VARCHAR(150) NOT NULL,
  "phrase" BOOLEAN NOT NULL DEFAULT false,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "search_history_pkey" PRIMARY KEY ("user_id", "key"),
  CONSTRAINT "search_history_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "search_history_user_id_updated_at_key_idx" ON "search_history"("user_id","updated_at" DESC,"key");

CREATE FUNCTION afghan_search_normalize(value text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT btrim(regexp_replace(
    regexp_replace(translate(lower(normalize(value, NFKC)), 'ك۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', 'ک01234567890123456789'),
      '[ً-ٰٟ]', '', 'g'),
    '[[:space:][:punct:]،؛؟‌‍؟–—«»“”‘’]+', ' ', 'g'));
$$;

CREATE FUNCTION afghan_search_vector(config regconfig, title text, authors text, keywords text, abstract text, metadata text)
RETURNS tsvector LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT setweight(to_tsvector(config, title), 'A')
      || setweight(to_tsvector(config, authors), 'B')
      || setweight(to_tsvector(config, keywords), 'B')
      || setweight(to_tsvector(config, abstract), 'C')
      || setweight(to_tsvector(config, metadata), 'D');
$$;

CREATE FUNCTION afghan_refresh_work_search(target uuid) RETURNS void LANGUAGE sql AS $$
  INSERT INTO work_search_documents (work_id, title_text, author_text, keyword_text, abstract_text, metadata_text, phrase_fields)
  SELECT w.id,
    afghan_search_normalize(concat_ws(' ', w.title, array_to_string(titles.items, ' '))),
    afghan_search_normalize(coalesce(array_to_string(authors.items, ' '), '')),
    afghan_search_normalize(coalesce(array_to_string(keywords.items, ' '), '')),
    afghan_search_normalize(coalesce(w.abstract, '')),
    afghan_search_normalize(concat_ws(' ', w.venue, w.publication_year, array_to_string(institutions.items, ' '), array_to_string(categories.items, ' '))),
    ARRAY(SELECT afghan_search_normalize(part)
      FROM unnest(ARRAY[w.title, w.abstract, w.venue, w.publication_year::text]
        || titles.items || authors.items || keywords.items || institutions.items || categories.items) AS part
      WHERE part IS NOT NULL)
  FROM works w
  CROSS JOIN LATERAL (SELECT ARRAY(SELECT wt.title FROM work_titles wt WHERE wt.work_id = w.id ORDER BY wt.language, wt.normalized_hash) AS items) titles
  CROSS JOIN LATERAL (SELECT ARRAY(SELECT pa.byline FROM paper_authors pa WHERE pa.work_id = w.id ORDER BY pa.position) AS items) authors
  CROSS JOIN LATERAL (SELECT ARRAY(SELECT k.label FROM work_keywords wk JOIN keywords k ON k.id = wk.keyword_id WHERE wk.work_id = w.id ORDER BY k.id) AS items) keywords
  CROSS JOIN LATERAL (SELECT ARRAY(
    SELECT n.name FROM work_institutions wi JOIN institutions i ON i.id = wi.institution_id
    CROSS JOIN LATERAL (SELECT i.display_name AS name UNION SELECT a.name FROM institution_aliases a WHERE a.institution_id = i.id) n
    WHERE wi.work_id = w.id AND i.is_public ORDER BY i.id, n.name) AS items) institutions
  CROSS JOIN LATERAL (SELECT ARRAY(SELECT c.name FROM work_categories wc JOIN categories c ON c.id = wc.category_id WHERE wc.work_id = w.id ORDER BY c.id) AS items) categories
  WHERE w.id = target
  ON CONFLICT (work_id) DO UPDATE SET
    title_text = excluded.title_text, author_text = excluded.author_text, keyword_text = excluded.keyword_text,
    abstract_text = excluded.abstract_text, metadata_text = excluded.metadata_text, phrase_fields = excluded.phrase_fields;
$$;

SELECT afghan_refresh_work_search(id) FROM works;

CREATE INDEX "work_search_simple_gin" ON work_search_documents USING gin
  (afghan_search_vector('simple', title_text, author_text, keyword_text, abstract_text, metadata_text));
CREATE INDEX "work_search_english_gin" ON work_search_documents USING gin
  (afghan_search_vector('english', title_text, author_text, keyword_text, abstract_text, metadata_text));
CREATE INDEX "work_search_author_gin" ON work_search_documents USING gin (to_tsvector('simple', author_text));
CREATE INDEX "search_suggestion_titles" ON works USING gin (afghan_search_normalize(title) gin_trgm_ops) WHERE status = 'PUBLISHED';
CREATE INDEX "search_suggestion_authors" ON paper_authors USING gin (afghan_search_normalize(byline) gin_trgm_ops);
CREATE INDEX "search_suggestion_keywords" ON keywords USING gin (afghan_search_normalize(label) gin_trgm_ops);

CREATE FUNCTION afghan_refresh_edited_work_search() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM afghan_refresh_work_search(NEW.id);
  RETURN NEW;
END
$$;
CREATE TRIGGER refresh_edited_work_search AFTER UPDATE OF title, abstract, venue, publication_year ON works
FOR EACH ROW EXECUTE FUNCTION afghan_refresh_edited_work_search();
