CREATE EXTENSION IF NOT EXISTS pg_trgm;

ALTER TABLE "users" ADD CONSTRAINT "users_email_state"
  CHECK (("email" IS NULL) = ("normalized_email" IS NULL)
    AND ("status" <> 'CLOSED' OR ("closed_at" IS NOT NULL AND "email" IS NULL AND "verified_at" IS NULL))
    AND ("normalized_email" IS NULL OR "normalized_email" = lower(btrim("email"))));
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_valid_token"
  CHECK ("token_hash" ~ '^[a-f0-9]{64}$' AND "expires_at" > "created_at"
    AND ("revoked_at" IS NULL OR "revoked_at" >= "created_at"));
ALTER TABLE "roles" ADD CONSTRAINT "roles_key_scope" CHECK (
  ("scope" = 'PLATFORM' AND "key" IN ('ADMIN','MODERATOR')) OR
  ("scope" = 'INSTITUTION' AND "key" IN ('CURATOR','INSTITUTION_ADMIN'))
);
ALTER TABLE "role_grants" ADD CONSTRAINT "role_grants_correct_scope"
  CHECK (("institution_id" IS NULL) = ("scope" = 'PLATFORM')
    AND ("revoked_at" IS NULL OR "revoked_at" >= "granted_at"));
CREATE UNIQUE INDEX "active_platform_role" ON "role_grants" ("user_id", "role_key")
  WHERE "scope" = 'PLATFORM' AND "revoked_at" IS NULL;
CREATE UNIQUE INDEX "active_institution_membership" ON "role_grants" ("user_id", "institution_id")
  WHERE "scope" = 'INSTITUTION' AND "revoked_at" IS NULL;

ALTER TABLE "institutions" ADD CONSTRAINT "institution_country_format" CHECK ("country" ~ '^[A-Z]{2}$');
ALTER TABLE "authors" ADD CONSTRAINT "authors_person_or_corporate" CHECK (NOT "corporate" OR "researcher_id" IS NULL);
ALTER TABLE "paper_authors" ADD CONSTRAINT "paper_authors_positive_position" CHECK ("position" > 0);
CREATE UNIQUE INDEX "author_affiliation_identity" ON "author_affiliations" ("paper_author_id", "institution_id", "department_id") NULLS NOT DISTINCT;
ALTER TABLE "works" ADD CONSTRAINT "works_valid_publication_date" CHECK (
  ("publication_year" IS NULL OR "publication_year" BETWEEN 1000 AND 9999) AND
  ("publication_month" IS NULL OR ("publication_year" IS NOT NULL AND "publication_month" BETWEEN 1 AND 12)) AND
  ("publication_day" IS NULL OR ("publication_month" IS NOT NULL AND "publication_day" BETWEEN 1 AND
    CASE "publication_month"
      WHEN 2 THEN CASE WHEN "publication_year" % 400 = 0 OR ("publication_year" % 4 = 0 AND "publication_year" % 100 <> 0) THEN 29 ELSE 28 END
      WHEN 4 THEN 30 WHEN 6 THEN 30 WHEN 9 THEN 30 WHEN 11 THEN 30 ELSE 31
    END))
);
ALTER TABLE "works" ADD CONSTRAINT "works_valid_status" CHECK (
  length(btrim("title")) > 0 AND "version" > 0
  AND ("status" <> 'PUBLISHED' OR "published_at" IS NOT NULL)
  AND (("status" = 'MERGED') = ("merged_into_id" IS NOT NULL))
  AND ("merged_into_id" IS NULL OR "merged_into_id" <> "id")
);
ALTER TABLE "work_identifiers" ADD CONSTRAINT "work_identifiers_normalized_doi"
  CHECK ("scheme" <> 'doi' OR ("normalized_value" ~ '^10\.[0-9]{4,9}/[^[:space:]]+$' AND "normalized_value" = lower("normalized_value")));
ALTER TABLE "citations" ADD CONSTRAINT "citations_no_self_reference" CHECK ("citing_work_id" <> "cited_work_id");
ALTER TABLE "citation_observations" ADD CONSTRAINT "citation_count_nonnegative" CHECK ("count" >= 0);
ALTER TABLE "uploaded_documents" ADD CONSTRAINT "uploaded_documents_metadata"
  CHECK ("size_bytes" BETWEEN 1 AND 26214400 AND "sha256" ~ '^[a-f0-9]{64}$' AND "media_type" = 'application/pdf');

CREATE INDEX "works_public_search_simple" ON "works" USING gin (to_tsvector('simple', "search_text")) WHERE "status" = 'PUBLISHED';
CREATE INDEX "works_public_search_english" ON "works" USING gin (to_tsvector('english', "search_text"))
  WHERE "status" = 'PUBLISHED' AND "language" = 'en';
CREATE INDEX "institutions_public_name_trigram" ON "institutions" USING gin ("normalized_name" gin_trgm_ops) WHERE "is_public";
CREATE INDEX "institution_alias_name_trigram" ON "institution_aliases" USING gin ("normalized_name" gin_trgm_ops);
CREATE INDEX "researchers_public_name_trigram" ON "researchers" USING gin ("normalized_name" gin_trgm_ops) WHERE "is_public";

INSERT INTO "roles" ("key", "scope") VALUES
  ('MODERATOR','PLATFORM'), ('ADMIN','PLATFORM'), ('CURATOR','INSTITUTION'), ('INSTITUTION_ADMIN','INSTITUTION');
INSERT INTO "permissions" ("key") SELECT unnest(enum_range(NULL::"PermissionKey"));
INSERT INTO "role_permissions" ("role_key", "permission_key") VALUES
  ('MODERATOR','CATALOG_REVIEW'), ('MODERATOR','CATALOG_PUBLISH'),
  ('ADMIN','CATALOG_REVIEW'), ('ADMIN','CATALOG_PUBLISH'), ('ADMIN','SOURCE_MANAGE'),
  ('ADMIN','INSTITUTION_VERIFY'), ('ADMIN','PLATFORM_GRANT_MANAGE'), ('ADMIN','AUDIT_READ'),
  ('CURATOR','INSTITUTION_SUBMIT'),
  ('INSTITUTION_ADMIN','INSTITUTION_SUBMIT'), ('INSTITUTION_ADMIN','INSTITUTION_GRANT_MANAGE');
