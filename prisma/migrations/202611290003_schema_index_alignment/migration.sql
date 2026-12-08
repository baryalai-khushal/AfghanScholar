-- Keep null and non-null affiliation identities unique with partial indexes.
DROP INDEX "author_affiliation_identity";
CREATE UNIQUE INDEX "author_affiliation_without_department"
  ON "author_affiliations" ("paper_author_id", "institution_id")
  WHERE "department_id" IS NULL;
CREATE UNIQUE INDEX "author_affiliation_with_department"
  ON "author_affiliations" ("paper_author_id", "institution_id", "department_id")
  WHERE "department_id" IS NOT NULL;
