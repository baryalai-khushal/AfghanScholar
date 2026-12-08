-- CreateEnum
CREATE TYPE "SubmissionStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'CHANGES_REQUESTED', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "DepositStatus" AS ENUM ('PENDING', 'REGISTERED');

-- AlterEnum
ALTER TYPE "SourceKind" ADD VALUE 'SEMANTIC_SCHOLAR';

-- AlterEnum
ALTER TYPE "WorkType" ADD VALUE 'OTHER';

-- AlterTable
ALTER TABLE "source_records" ADD COLUMN     "canonical" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "evidence" JSONB,
ADD COLUMN     "original_url" VARCHAR(2048),
ADD COLUMN     "public_display" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "paper_submissions" (
    "id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "work_id" UUID,
    "base_version" INTEGER,
    "metadata" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "status" "SubmissionStatus" NOT NULL DEFAULT 'DRAFT',
    "reviewer_id" UUID,
    "review_note" VARCHAR(500),
    "reviewed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "paper_submissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "submission_pdfs" (
    "id" UUID NOT NULL,
    "submission_id" UUID NOT NULL,
    "filename" VARCHAR(250) NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "bytes" BYTEA NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "rights" VARCHAR(1000) NOT NULL,
    "scanned_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "submission_pdfs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doi_deposits" (
    "work_id" UUID NOT NULL,
    "doi" VARCHAR(512) NOT NULL,
    "license_mode" VARCHAR(16) NOT NULL,
    "lease_until" TIMESTAMPTZ(3),
    "metadata" JSONB NOT NULL,
    "status" "DepositStatus" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "doi_deposits_pkey" PRIMARY KEY ("work_id")
);

ALTER TABLE "paper_submissions" ADD CONSTRAINT "paper_submissions_valid_revision" CHECK (base_version IS NULL OR (base_version > 0 AND work_id IS NOT NULL));
ALTER TABLE "submission_pdfs" ADD CONSTRAINT "submission_pdfs_valid_content" CHECK (size_bytes BETWEEN 1 AND 8388608 AND size_bytes = octet_length(bytes) AND sha256 ~ '^[0-9a-f]{64}$');
ALTER TABLE "doi_deposits" ADD CONSTRAINT "doi_deposits_valid_mode" CHECK (license_mode IN ('test', 'production'));

-- CreateIndex
CREATE INDEX "paper_submissions_owner_id_updated_at_id_idx" ON "paper_submissions"("owner_id", "updated_at", "id");

-- CreateIndex
CREATE INDEX "paper_submissions_status_updated_at_id_idx" ON "paper_submissions"("status", "updated_at", "id");

-- CreateIndex
CREATE INDEX "paper_submissions_work_id_idx" ON "paper_submissions"("work_id");

-- CreateIndex
CREATE INDEX "paper_submissions_reviewer_id_idx" ON "paper_submissions"("reviewer_id");

-- CreateIndex
CREATE UNIQUE INDEX "submission_pdfs_submission_id_key" ON "submission_pdfs"("submission_id");

-- CreateIndex
CREATE UNIQUE INDEX "doi_deposits_doi_key" ON "doi_deposits"("doi");

-- AddForeignKey
ALTER TABLE "paper_submissions" ADD CONSTRAINT "paper_submissions_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "paper_submissions" ADD CONSTRAINT "paper_submissions_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "paper_submissions" ADD CONSTRAINT "paper_submissions_work_id_fkey" FOREIGN KEY ("work_id") REFERENCES "works"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "submission_pdfs" ADD CONSTRAINT "submission_pdfs_submission_id_fkey" FOREIGN KEY ("submission_id") REFERENCES "paper_submissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doi_deposits" ADD CONSTRAINT "doi_deposits_work_id_fkey" FOREIGN KEY ("work_id") REFERENCES "works"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
