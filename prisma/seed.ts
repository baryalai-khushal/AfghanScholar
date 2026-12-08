import "dotenv/config";
import { papers, subjects, universities } from "../src/lib/catalog-data";
import { createDb } from "../src/server/db";
import { createCategory, createDepartment, createInstitution, createResearcher, createSource, createWork, addCitation } from "../src/server/catalog-write";
import { registerVerifiedUser } from "../src/server/identity";

async function seed() {
  if (process.env.NODE_ENV === "production" || process.env.SEED_DEVELOPMENT !== "1") {
    throw new Error("Development seeding requires SEED_DEVELOPMENT=1 outside production.");
  }
  const db = createDb();
  try {
    const institutions = new Map<string, string>();
    for (const item of universities) {
      const row = await db.institution.findUnique({ where: { slug: item.id }, select: { id: true } }) ??
        await createInstitution(db, {
          slug: item.id, displayName: item.name.en, country: "AF", province: item.place.en.split(",")[0], website: item.url,
          isPublic: true, aliases: ["fa-AF", "ps-AF"].map((language) => ({ language, name: item.name[language as "fa-AF" | "ps-AF"] })),
        });
      institutions.set(item.id, row.id);
    }
    const institutionId = institutions.get("kabul-university")!;
    const department = await db.department.findFirst({ where: { institutionId, slug: "civil-engineering" }, select: { id: true } }) ??
      await createDepartment(db, { institutionId, slug: "civil-engineering", name: "Civil Engineering" });
    const categoryNames = { water: "Water & climate", education: "Education", agriculture: "Agriculture", society: "Society & policy" };
    const categories = new Map<string, string>();
    for (const slug of subjects) {
      const row = await db.category.findUnique({ where: { slug }, select: { id: true } }) ??
        await createCategory(db, { slug, name: categoryNames[slug] });
      categories.set(slug, row.id);
    }
    const source = await db.externalSource.findUnique({ where: { slug: "curated-publishers" }, select: { id: true } }) ??
      await createSource(db, { slug: "curated-publishers", kind: "MANUAL", name: "Curated publisher records", enabled: true });
    if (!(await db.externalSource.findUnique({ where: { slug: "openalex" }, select: { id: true } }))) {
      await createSource(db, { slug: "openalex", kind: "OPEN_ALEX", name: "OpenAlex", homepage: "https://openalex.org/" });
    }

    const profiles = new Map<string, string>();
    const works = new Map<string, string>();
    for (const paper of papers) {
      const authors = [];
      for (const author of paper.authors) {
        if (author.id && !profiles.has(author.id)) {
          const researcher = await db.researcher.findUnique({ where: { slug: author.id }, select: { id: true } }) ??
            await createResearcher(db, { slug: author.id, displayName: author.name, isPublic: true });
          profiles.set(author.id, researcher.id);
        }
        const affiliation = author.affiliation && institutions.get(author.affiliation);
        authors.push({
          name: author.name, citationName: author.initialsName, corporate: !author.id,
          researcherId: author.id ? profiles.get(author.id) : undefined,
          affiliations: affiliation ? [{ institutionId: affiliation,
            departmentId: author.id === "ahmad-fawad-ehsas" ? department.id : undefined }] : [],
        });
      }
      const item = await createWork(db, {
        slug: paper.id, title: paper.title, summary: paper.summary, language: paper.language, type: paper.type.toUpperCase(),
        publicationDate: { year: paper.year }, doi: paper.doi, venue: paper.venue, volume: paper.volume, issue: paper.issue, pages: paper.pages,
        authors, alternateTitles: paper.alternateTitle ? [{ title: paper.alternateTitle.text, language: paper.alternateTitle.language }] : [],
        categoryIds: paper.topics.map((topic) => categories.get(topic)!), keywords: paper.topics.map((topic) => categoryNames[topic]),
        locations: [{ url: paper.url, access: paper.access.toUpperCase() }],
        source: { sourceId: source.id, externalRecordId: paper.id }, publish: true,
      });
      works.set(paper.id, item.id);
    }
    await addCitation(db, { citingWorkId: works.get("central-asia-hydrologic-monitoring"),
      citedWorkId: works.get("fldas-central-asia"), sourceId: source.id });
    await registerVerifiedUser(db, "developer@afghanscholar.test");
    console.log("Seeded " + works.size + " source-linked works, directories, categories and a development account.");
  } finally { await db.$disconnect(); }
}

seed().catch((error: unknown) => {
  console.error("Development seed failed", error);
  process.exitCode = 1;
});
