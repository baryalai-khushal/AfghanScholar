-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "WorkStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'SUPPRESSED', 'MERGED');

-- CreateEnum
CREATE TYPE "WorkType" AS ENUM ('ARTICLE', 'THESIS', 'DISSERTATION', 'CONFERENCE_PAPER', 'BOOK', 'CHAPTER', 'PREPRINT', 'REPORT', 'DATASET');

-- CreateEnum
CREATE TYPE "Access" AS ENUM ('OPEN', 'RESTRICTED', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "AccountStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'CLOSED');

-- CreateEnum
CREATE TYPE "InstitutionStatus" AS ENUM ('PENDING', 'VERIFIED', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "RoleScope" AS ENUM ('PLATFORM', 'INSTITUTION');

-- CreateEnum
CREATE TYPE "RoleKey" AS ENUM ('MODERATOR', 'ADMIN', 'CURATOR', 'INSTITUTION_ADMIN');

-- CreateEnum
CREATE TYPE "PermissionKey" AS ENUM ('CATALOG_REVIEW', 'CATALOG_PUBLISH', 'SOURCE_MANAGE', 'INSTITUTION_VERIFY', 'PLATFORM_GRANT_MANAGE', 'AUDIT_READ', 'INSTITUTION_SUBMIT', 'INSTITUTION_GRANT_MANAGE');

-- CreateEnum
CREATE TYPE "SourceKind" AS ENUM ('OPEN_ALEX', 'CROSSREF', 'DATACITE', 'REPOSITORY', 'PUBLISHER', 'MANUAL');

-- CreateEnum
CREATE TYPE "UploadStatus" AS ENUM ('PENDING', 'CLEAN', 'QUARANTINED', 'DELETED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" VARCHAR(254),
    "normalized_email" VARCHAR(254),
    "verified_at" TIMESTAMPTZ(3),
    "status" "AccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "closed_at" TIMESTAMPTZ(3),

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "mfa_verified_at" TIMESTAMPTZ(3),

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "key" "RoleKey" NOT NULL,
    "scope" "RoleScope" NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "permissions" (
    "key" "PermissionKey" NOT NULL,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "role_key" "RoleKey" NOT NULL,
    "permission_key" "PermissionKey" NOT NULL,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("role_key","permission_key")
);

-- CreateTable
CREATE TABLE "role_grants" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role_key" "RoleKey" NOT NULL,
    "scope" "RoleScope" NOT NULL,
    "institution_id" UUID,
    "granted_by_id" UUID,
    "granted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(3),

    CONSTRAINT "role_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "institutions" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(120) NOT NULL,
    "display_name" VARCHAR(250) NOT NULL,
    "normalized_name" VARCHAR(250) NOT NULL,
    "ror" VARCHAR(9),
    "country" CHAR(2) NOT NULL,
    "province" VARCHAR(120),
    "website" VARCHAR(2048),
    "is_public" BOOLEAN NOT NULL DEFAULT false,
    "status" "InstitutionStatus" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "institutions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "institution_aliases" (
    "institution_id" UUID NOT NULL,
    "language" VARCHAR(35) NOT NULL,
    "name" VARCHAR(250) NOT NULL,
    "normalized_name" VARCHAR(250) NOT NULL,

    CONSTRAINT "institution_aliases_pkey" PRIMARY KEY ("institution_id","language","normalized_name")
);

-- CreateTable
CREATE TABLE "departments" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "slug" VARCHAR(120) NOT NULL,
    "name" VARCHAR(250) NOT NULL,
    "normalized_name" VARCHAR(250) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "departments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "researchers" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(120) NOT NULL,
    "display_name" VARCHAR(250) NOT NULL,
    "normalized_name" VARCHAR(250) NOT NULL,
    "public_bio" VARCHAR(4000),
    "orcid" CHAR(19),
    "is_public" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "researchers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "authors" (
    "id" UUID NOT NULL,
    "researcher_id" UUID,
    "display_name" VARCHAR(250) NOT NULL,
    "corporate" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "authors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "works" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(120) NOT NULL,
    "title" VARCHAR(1000) NOT NULL,
    "abstract" TEXT,
    "language" VARCHAR(35) NOT NULL,
    "type" "WorkType" NOT NULL,
    "status" "WorkStatus" NOT NULL DEFAULT 'DRAFT',
    "publication_year" INTEGER,
    "publication_month" INTEGER,
    "publication_day" INTEGER,
    "venue" VARCHAR(250),
    "volume" VARCHAR(40),
    "issue" VARCHAR(80),
    "pages" VARCHAR(80),
    "access" "Access" NOT NULL DEFAULT 'UNKNOWN',
    "fingerprint" CHAR(64),
    "search_text" TEXT NOT NULL DEFAULT '',
    "version" INTEGER NOT NULL DEFAULT 1,
    "published_at" TIMESTAMPTZ(3),
    "merged_into_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "works_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_identifiers" (
    "scheme" VARCHAR(80) NOT NULL,
    "normalized_value" VARCHAR(512) NOT NULL,
    "display_value" VARCHAR(512) NOT NULL,
    "work_id" UUID NOT NULL,

    CONSTRAINT "work_identifiers_pkey" PRIMARY KEY ("scheme","normalized_value")
);

-- CreateTable
CREATE TABLE "work_titles" (
    "work_id" UUID NOT NULL,
    "language" VARCHAR(35) NOT NULL,
    "title" VARCHAR(1000) NOT NULL,
    "normalized_hash" CHAR(64) NOT NULL,

    CONSTRAINT "work_titles_pkey" PRIMARY KEY ("work_id","language","normalized_hash")
);

-- CreateTable
CREATE TABLE "work_locations" (
    "id" UUID NOT NULL,
    "work_id" UUID NOT NULL,
    "url" VARCHAR(2048) NOT NULL,
    "url_hash" CHAR(64) NOT NULL,
    "access" "Access" NOT NULL,
    "license" VARCHAR(255),
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "work_locations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "paper_authors" (
    "id" UUID NOT NULL,
    "work_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "byline" VARCHAR(250) NOT NULL,
    "citation_name" VARCHAR(250),

    CONSTRAINT "paper_authors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "author_affiliations" (
    "id" UUID NOT NULL,
    "paper_author_id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "department_id" UUID,
    "reported_name" VARCHAR(250),

    CONSTRAINT "author_affiliations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_institutions" (
    "work_id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,

    CONSTRAINT "work_institutions_pkey" PRIMARY KEY ("work_id","institution_id")
);

-- CreateTable
CREATE TABLE "categories" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(120) NOT NULL,
    "name" VARCHAR(160) NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "keywords" (
    "id" UUID NOT NULL,
    "label" VARCHAR(160) NOT NULL,
    "normalized_text" VARCHAR(160) NOT NULL,

    CONSTRAINT "keywords_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_categories" (
    "work_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,

    CONSTRAINT "work_categories_pkey" PRIMARY KEY ("work_id","category_id")
);

-- CreateTable
CREATE TABLE "work_keywords" (
    "work_id" UUID NOT NULL,
    "keyword_id" UUID NOT NULL,

    CONSTRAINT "work_keywords_pkey" PRIMARY KEY ("work_id","keyword_id")
);

-- CreateTable
CREATE TABLE "citations" (
    "citing_work_id" UUID NOT NULL,
    "cited_work_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "citations_pkey" PRIMARY KEY ("citing_work_id","cited_work_id")
);

-- CreateTable
CREATE TABLE "citation_evidence" (
    "citing_work_id" UUID NOT NULL,
    "cited_work_id" UUID NOT NULL,
    "source_id" UUID NOT NULL,
    "observed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "citation_evidence_pkey" PRIMARY KEY ("citing_work_id","cited_work_id","source_id")
);

-- CreateTable
CREATE TABLE "citation_observations" (
    "work_id" UUID NOT NULL,
    "source_id" UUID NOT NULL,
    "count" INTEGER NOT NULL,
    "observed_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "citation_observations_pkey" PRIMARY KEY ("work_id","source_id","observed_at")
);

-- CreateTable
CREATE TABLE "bookmarks" (
    "user_id" UUID NOT NULL,
    "work_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bookmarks_pkey" PRIMARY KEY ("user_id","work_id")
);

-- CreateTable
CREATE TABLE "reading_history" (
    "user_id" UUID NOT NULL,
    "work_id" UUID NOT NULL,
    "last_viewed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reading_history_pkey" PRIMARY KEY ("user_id","work_id")
);

-- CreateTable
CREATE TABLE "uploaded_documents" (
    "id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "work_id" UUID,
    "object_key" VARCHAR(150) NOT NULL,
    "filename" VARCHAR(250) NOT NULL,
    "media_type" VARCHAR(120) NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "status" "UploadStatus" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "uploaded_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "external_sources" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(120) NOT NULL,
    "name" VARCHAR(250) NOT NULL,
    "kind" "SourceKind" NOT NULL,
    "homepage" VARCHAR(2048),
    "institution_id" UUID,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "secret_ref" VARCHAR(250),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "external_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "source_records" (
    "source_id" UUID NOT NULL,
    "external_record_id" VARCHAR(512) NOT NULL,
    "work_id" UUID NOT NULL,
    "retrieved_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tombstoned_at" TIMESTAMPTZ(3),

    CONSTRAINT "source_records_pkey" PRIMARY KEY ("source_id","external_record_id")
);

-- CreateTable
CREATE TABLE "audit_events" (
    "id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "action" VARCHAR(80) NOT NULL,
    "target_id" UUID NOT NULL,
    "reason" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_normalized_email_key" ON "users"("normalized_email");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_token_hash_key" ON "sessions"("token_hash");

-- CreateIndex
CREATE INDEX "sessions_user_id_expires_at_idx" ON "sessions"("user_id", "expires_at");

-- CreateIndex
CREATE INDEX "sessions_expires_at_idx" ON "sessions"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "roles_key_scope_key" ON "roles"("key", "scope");

-- CreateIndex
CREATE INDEX "role_permissions_permission_key_idx" ON "role_permissions"("permission_key");

-- CreateIndex
CREATE INDEX "role_grants_user_id_revoked_at_idx" ON "role_grants"("user_id", "revoked_at");

-- CreateIndex
CREATE INDEX "role_grants_institution_id_revoked_at_idx" ON "role_grants"("institution_id", "revoked_at");

-- CreateIndex
CREATE INDEX "role_grants_role_key_scope_idx" ON "role_grants"("role_key", "scope");

-- CreateIndex
CREATE INDEX "role_grants_granted_by_id_idx" ON "role_grants"("granted_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "institutions_slug_key" ON "institutions"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "institutions_ror_key" ON "institutions"("ror");

-- CreateIndex
CREATE INDEX "institutions_is_public_normalized_name_id_idx" ON "institutions"("is_public", "normalized_name", "id");

-- CreateIndex
CREATE INDEX "institutions_country_province_idx" ON "institutions"("country", "province");

-- CreateIndex
CREATE UNIQUE INDEX "departments_id_institution_id_key" ON "departments"("id", "institution_id");

-- CreateIndex
CREATE UNIQUE INDEX "departments_institution_id_slug_key" ON "departments"("institution_id", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "departments_institution_id_normalized_name_key" ON "departments"("institution_id", "normalized_name");

-- CreateIndex
CREATE UNIQUE INDEX "researchers_slug_key" ON "researchers"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "researchers_orcid_key" ON "researchers"("orcid");

-- CreateIndex
CREATE INDEX "researchers_is_public_normalized_name_id_idx" ON "researchers"("is_public", "normalized_name", "id");

-- CreateIndex
CREATE UNIQUE INDEX "authors_researcher_id_key" ON "authors"("researcher_id");

-- CreateIndex
CREATE UNIQUE INDEX "works_slug_key" ON "works"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "works_fingerprint_key" ON "works"("fingerprint");

-- CreateIndex
CREATE INDEX "works_status_publication_year_publication_month_publication_idx" ON "works"("status", "publication_year", "publication_month", "publication_day", "id");

-- CreateIndex
CREATE INDEX "works_status_type_publication_year_id_idx" ON "works"("status", "type", "publication_year", "id");

-- CreateIndex
CREATE INDEX "works_merged_into_id_idx" ON "works"("merged_into_id");

-- CreateIndex
CREATE INDEX "work_identifiers_work_id_idx" ON "work_identifiers"("work_id");

-- CreateIndex
CREATE UNIQUE INDEX "work_locations_work_id_url_hash_key" ON "work_locations"("work_id", "url_hash");

-- CreateIndex
CREATE INDEX "paper_authors_author_id_work_id_idx" ON "paper_authors"("author_id", "work_id");

-- CreateIndex
CREATE UNIQUE INDEX "paper_authors_work_id_position_key" ON "paper_authors"("work_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "paper_authors_work_id_author_id_key" ON "paper_authors"("work_id", "author_id");

-- CreateIndex
CREATE INDEX "author_affiliations_paper_author_id_idx" ON "author_affiliations"("paper_author_id");

-- CreateIndex
CREATE INDEX "author_affiliations_institution_id_department_id_idx" ON "author_affiliations"("institution_id", "department_id");

-- CreateIndex
CREATE INDEX "work_institutions_institution_id_work_id_idx" ON "work_institutions"("institution_id", "work_id");

-- CreateIndex
CREATE UNIQUE INDEX "categories_slug_key" ON "categories"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "keywords_normalized_text_key" ON "keywords"("normalized_text");

-- CreateIndex
CREATE INDEX "work_categories_category_id_work_id_idx" ON "work_categories"("category_id", "work_id");

-- CreateIndex
CREATE INDEX "work_keywords_keyword_id_work_id_idx" ON "work_keywords"("keyword_id", "work_id");

-- CreateIndex
CREATE INDEX "citations_cited_work_id_citing_work_id_idx" ON "citations"("cited_work_id", "citing_work_id");

-- CreateIndex
CREATE INDEX "citation_evidence_source_id_idx" ON "citation_evidence"("source_id");

-- CreateIndex
CREATE INDEX "citation_observations_source_id_work_id_observed_at_idx" ON "citation_observations"("source_id", "work_id", "observed_at" DESC);

-- CreateIndex
CREATE INDEX "bookmarks_user_id_created_at_work_id_idx" ON "bookmarks"("user_id", "created_at" DESC, "work_id" DESC);

-- CreateIndex
CREATE INDEX "bookmarks_work_id_idx" ON "bookmarks"("work_id");

-- CreateIndex
CREATE INDEX "reading_history_user_id_last_viewed_at_work_id_idx" ON "reading_history"("user_id", "last_viewed_at" DESC, "work_id" DESC);

-- CreateIndex
CREATE INDEX "reading_history_work_id_idx" ON "reading_history"("work_id");

-- CreateIndex
CREATE UNIQUE INDEX "uploaded_documents_object_key_key" ON "uploaded_documents"("object_key");

-- CreateIndex
CREATE INDEX "uploaded_documents_owner_id_created_at_id_idx" ON "uploaded_documents"("owner_id", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "uploaded_documents_work_id_idx" ON "uploaded_documents"("work_id");

-- CreateIndex
CREATE INDEX "uploaded_documents_status_created_at_idx" ON "uploaded_documents"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "external_sources_slug_key" ON "external_sources"("slug");

-- CreateIndex
CREATE INDEX "external_sources_institution_id_idx" ON "external_sources"("institution_id");

-- CreateIndex
CREATE INDEX "source_records_work_id_tombstoned_at_idx" ON "source_records"("work_id", "tombstoned_at");

-- CreateIndex
CREATE INDEX "audit_events_actor_id_created_at_idx" ON "audit_events"("actor_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_events_target_id_created_at_idx" ON "audit_events"("target_id", "created_at");

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_key_fkey" FOREIGN KEY ("role_key") REFERENCES "roles"("key") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_key_fkey" FOREIGN KEY ("permission_key") REFERENCES "permissions"("key") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_grants" ADD CONSTRAINT "role_grants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_grants" ADD CONSTRAINT "role_grants_granted_by_id_fkey" FOREIGN KEY ("granted_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_grants" ADD CONSTRAINT "role_grants_role_key_scope_fkey" FOREIGN KEY ("role_key", "scope") REFERENCES "roles"("key", "scope") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_grants" ADD CONSTRAINT "role_grants_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "institution_aliases" ADD CONSTRAINT "institution_aliases_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "departments" ADD CONSTRAINT "departments_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "authors" ADD CONSTRAINT "authors_researcher_id_fkey" FOREIGN KEY ("researcher_id") REFERENCES "researchers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "works" ADD CONSTRAINT "works_merged_into_id_fkey" FOREIGN KEY ("merged_into_id") REFERENCES "works"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_identifiers" ADD CONSTRAINT "work_identifiers_work_id_fkey" FOREIGN KEY ("work_id") REFERENCES "works"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_titles" ADD CONSTRAINT "work_titles_work_id_fkey" FOREIGN KEY ("work_id") REFERENCES "works"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_locations" ADD CONSTRAINT "work_locations_work_id_fkey" FOREIGN KEY ("work_id") REFERENCES "works"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "paper_authors" ADD CONSTRAINT "paper_authors_work_id_fkey" FOREIGN KEY ("work_id") REFERENCES "works"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "paper_authors" ADD CONSTRAINT "paper_authors_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "authors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "author_affiliations" ADD CONSTRAINT "author_affiliations_paper_author_id_fkey" FOREIGN KEY ("paper_author_id") REFERENCES "paper_authors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "author_affiliations" ADD CONSTRAINT "author_affiliations_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "author_affiliations" ADD CONSTRAINT "author_affiliations_department_id_institution_id_fkey" FOREIGN KEY ("department_id", "institution_id") REFERENCES "departments"("id", "institution_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_institutions" ADD CONSTRAINT "work_institutions_work_id_fkey" FOREIGN KEY ("work_id") REFERENCES "works"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_institutions" ADD CONSTRAINT "work_institutions_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_categories" ADD CONSTRAINT "work_categories_work_id_fkey" FOREIGN KEY ("work_id") REFERENCES "works"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_categories" ADD CONSTRAINT "work_categories_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_keywords" ADD CONSTRAINT "work_keywords_work_id_fkey" FOREIGN KEY ("work_id") REFERENCES "works"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_keywords" ADD CONSTRAINT "work_keywords_keyword_id_fkey" FOREIGN KEY ("keyword_id") REFERENCES "keywords"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "citations" ADD CONSTRAINT "citations_citing_work_id_fkey" FOREIGN KEY ("citing_work_id") REFERENCES "works"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "citations" ADD CONSTRAINT "citations_cited_work_id_fkey" FOREIGN KEY ("cited_work_id") REFERENCES "works"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "citation_evidence" ADD CONSTRAINT "citation_evidence_citing_work_id_cited_work_id_fkey" FOREIGN KEY ("citing_work_id", "cited_work_id") REFERENCES "citations"("citing_work_id", "cited_work_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "citation_evidence" ADD CONSTRAINT "citation_evidence_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "external_sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "citation_observations" ADD CONSTRAINT "citation_observations_work_id_fkey" FOREIGN KEY ("work_id") REFERENCES "works"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "citation_observations" ADD CONSTRAINT "citation_observations_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "external_sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookmarks" ADD CONSTRAINT "bookmarks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookmarks" ADD CONSTRAINT "bookmarks_work_id_fkey" FOREIGN KEY ("work_id") REFERENCES "works"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reading_history" ADD CONSTRAINT "reading_history_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reading_history" ADD CONSTRAINT "reading_history_work_id_fkey" FOREIGN KEY ("work_id") REFERENCES "works"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "uploaded_documents" ADD CONSTRAINT "uploaded_documents_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "uploaded_documents" ADD CONSTRAINT "uploaded_documents_work_id_fkey" FOREIGN KEY ("work_id") REFERENCES "works"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "external_sources" ADD CONSTRAINT "external_sources_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "source_records" ADD CONSTRAINT "source_records_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "external_sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "source_records" ADD CONSTRAINT "source_records_work_id_fkey" FOREIGN KEY ("work_id") REFERENCES "works"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
