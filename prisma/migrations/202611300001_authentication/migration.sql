-- CreateEnum
CREATE TYPE "MemberKind" AS ENUM ('STUDENT', 'RESEARCHER');

-- CreateEnum
CREATE TYPE "AccountTokenPurpose" AS ENUM ('REGISTER', 'RESET_PASSWORD');

-- AlterTable
ALTER TABLE "researchers" ADD COLUMN     "academic_links" JSONB,
ADD COLUMN     "department_id" UUID,
ADD COLUMN     "institution_id" UUID,
ADD COLUMN     "interests" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "owner_id" UUID,
ADD COLUMN     "publications" JSONB;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "display_name" VARCHAR(120),
ADD COLUMN     "member_kind" "MemberKind" NOT NULL DEFAULT 'STUDENT',
ADD COLUMN     "password_hash" VARCHAR(200);

-- CreateTable
CREATE TABLE "account_tokens" (
    "digest" CHAR(64) NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "purpose" "AccountTokenPurpose" NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "account_tokens_pkey" PRIMARY KEY ("digest")
);

-- CreateTable
CREATE TABLE "auth_mail" (
    "id" UUID NOT NULL,
    "payload" TEXT NOT NULL,
    "available_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "lease_until" TIMESTAMPTZ(3),
    "lease_id" UUID,
    "attempts" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "auth_mail_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_throttles" (
    "key" CHAR(64) NOT NULL,
    "count" INTEGER NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "auth_throttles_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "authenticators" (
    "user_id" UUID NOT NULL,
    "secret" VARCHAR(250) NOT NULL,
    "last_step" BIGINT NOT NULL DEFAULT -1,

    CONSTRAINT "authenticators_pkey" PRIMARY KEY ("user_id")
);

-- CreateIndex
CREATE INDEX "account_tokens_email_purpose_idx" ON "account_tokens"("email", "purpose");

-- CreateIndex
CREATE INDEX "account_tokens_expires_at_idx" ON "account_tokens"("expires_at");

-- CreateIndex
CREATE INDEX "auth_mail_available_at_expires_at_idx" ON "auth_mail"("available_at", "expires_at");

-- CreateIndex
CREATE INDEX "auth_mail_expires_at_idx" ON "auth_mail"("expires_at");

-- CreateIndex
CREATE INDEX "auth_throttles_expires_at_idx" ON "auth_throttles"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "researchers_owner_id_key" ON "researchers"("owner_id");

-- CreateIndex
CREATE INDEX "researchers_institution_id_idx" ON "researchers"("institution_id");

-- CreateIndex
CREATE INDEX "researchers_department_id_institution_id_idx" ON "researchers"("department_id", "institution_id");

-- AddForeignKey
ALTER TABLE "researchers" ADD CONSTRAINT "researchers_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "researchers" ADD CONSTRAINT "researchers_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "researchers" ADD CONSTRAINT "researchers_department_id_institution_id_fkey" FOREIGN KEY ("department_id", "institution_id") REFERENCES "departments"("id", "institution_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "authenticators" ADD CONSTRAINT "authenticators_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
