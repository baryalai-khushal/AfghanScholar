-- AlterTable
ALTER TABLE "institutions" ADD COLUMN     "description" TEXT;

-- AlterTable
ALTER TABLE "researchers" ADD COLUMN     "orcid_authenticated_at" TIMESTAMPTZ(3),
ADD COLUMN     "verified_at" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "research_collections" (
    "id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "name_key" VARCHAR(120) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "research_collections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collection_items" (
    "collection_id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "work_id" UUID NOT NULL,
    "added_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "collection_items_pkey" PRIMARY KEY ("collection_id","work_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "research_collections_id_owner_id_key" ON "research_collections"("id", "owner_id");

-- CreateIndex
CREATE UNIQUE INDEX "research_collections_owner_id_name_key_key" ON "research_collections"("owner_id", "name_key");

-- CreateIndex
CREATE INDEX "collection_items_collection_id_added_at_work_id_idx" ON "collection_items"("collection_id", "added_at" DESC, "work_id" DESC);

-- CreateIndex
CREATE INDEX "collection_items_owner_id_work_id_idx" ON "collection_items"("owner_id", "work_id");

-- CreateIndex
CREATE INDEX "work_search_abstract_similarity" ON "work_search_documents" USING GIST ("abstract_text" gist_trgm_ops);

-- AddForeignKey
ALTER TABLE "research_collections" ADD CONSTRAINT "research_collections_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collection_items" ADD CONSTRAINT "collection_items_collection_id_owner_id_fkey" FOREIGN KEY ("collection_id", "owner_id") REFERENCES "research_collections"("id", "owner_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collection_items" ADD CONSTRAINT "collection_items_owner_id_work_id_fkey" FOREIGN KEY ("owner_id", "work_id") REFERENCES "bookmarks"("user_id", "work_id") ON DELETE CASCADE ON UPDATE CASCADE;

