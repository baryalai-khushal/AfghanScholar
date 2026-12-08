import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { GET, POST, PUT, DELETE } from "../src/app/api/v1/[...segments]/route";
import { findInstitution, findPublicWork, findResearcher, listCitations, listInstitutions, listResearchers } from "../src/server/catalog-read";
import { searchWorks } from "../src/server/search";
import { addCitation, createCategory, createDepartment, createInstitution, createResearcher, createSource, createWork, recordCitationCount, suppressWork } from "../src/server/catalog-write";
import { createDb, getDb } from "../src/server/db";
import { listUploadedDocuments, registerUploadedDocument } from "../src/server/documents";
import { AppError } from "../src/server/errors";
import { authenticate, grantRole, issueVerifiedSession, registerVerifiedUser, requirePermission, revokeRole, sessionCookie } from "../src/server/identity";
import { clearReadingHistory, deletePersonalWork, listPersonalWorks, writePersonalWork } from "../src/server/library";

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith("_test")) throw new Error("Point TEST_DATABASE_URL at an isolated database ending in _test.");
process.env.DATABASE_URL = url;
process.env.API_CURSOR_SECRET = "database-integration-test-cursor-key-only";
process.env.APP_ORIGIN = "https://afghanscholar.test";

const rejected = (status: number) => (error: unknown) => error instanceof AppError && error.status === status;

test("AfghanScholar database and API operations against PostgreSQL", async (suite) => {
  const db = createDb(url);
  const label = "test" + randomUUID().replaceAll("-", "").slice(0, 12);
  let person: { id: string };
  let privatePerson: { id: string };
  let institution: { id: string };
  let otherInstitution: { id: string };
  let department: { id: string };
  let otherDepartment: { id: string };
  let category: { id: string };
  let source: { id: string };
  let member: { id: string };
  let secondMember: { id: string };
  let staff: { id: string };
  let first: { id: string };
  let second: { id: string };
  let draft: { id: string };
  let staffToken: string;
  let memberToken: string;

  function workInput(slug: string, title: string, options: Record<string, unknown> = {}) {
    return {
      slug: label + "-" + slug, title: label + " " + title, language: "en", type: "ARTICLE",
      publicationDate: { year: 2024, month: 2, day: 29 },
      authors: [{ researcherId: person.id, name: "Public Researcher", citationName: "Researcher, P.",
        affiliations: [{ institutionId: institution.id, departmentId: department.id }] },
        { researcherId: privatePerson.id, name: "Printed, Private" }],
      keywords: ["Irrigation", "irrigation"],
      categoryIds: [category.id, category.id],
      locations: [{ url: "https://example.org/paper", access: "OPEN" }],
      source: { sourceId: source.id, externalRecordId: label + "-" + slug },
      publish: true,
      ...options,
    };
  }

  try {
    await suite.test("institutions, multilingual aliases, departments, researchers, roles and source registry", async () => {
      institution = await createInstitution(db, { slug: label, displayName: label + " university",
        country: "AF", isPublic: true, aliases: [{ language: "fa-AF", name: "دانشگاه " + label }] });
      otherInstitution = await createInstitution(db, { slug: label + "-other", displayName: label + " other university", country: "AF", isPublic: true });
      department = await createDepartment(db, { institutionId: institution.id, slug: "engineering", name: "Engineering" });
      otherDepartment = await createDepartment(db, { institutionId: otherInstitution.id, slug: "engineering", name: "Engineering" });
      await assert.rejects(() => createDepartment(db, { institutionId: institution.id, slug: "duplicate", name: "ENGINEERING" }));
      assert.equal((await findInstitution(db, institution.id)).departments[0].id, department.id);
      assert.equal((await listInstitutions(db, { q: "دانشگاه " + label })).data[0].id, institution.id);
      const page = await listInstitutions(db, { q: label, limit: 1 });
      assert(page.meta.nextCursor);
      const next = await listInstitutions(db, { q: label, limit: 1, cursor: page.meta.nextCursor });
      assert.notEqual(next.data[0].id, page.data[0].id);

      person = await createResearcher(db, { slug: label, displayName: label + " Public Researcher", isPublic: true });
      privatePerson = await createResearcher(db, { slug: label + "-private", displayName: label + " Private Researcher" });
      await assert.rejects(async () => createResearcher(db, { slug: label + "-invalid-orcid", displayName: "Bad", orcid: "0000-0002-1825-0098" }), rejected(422));
      assert.equal((await findResearcher(db, person.id)).id, person.id);
      assert.equal((await listResearchers(db, { q: label })).data.length, 1);
      await assert.rejects(() => findResearcher(db, privatePerson.id), rejected(404));

      category = await createCategory(db, { slug: label, name: "Irrigation" });
      source = await createSource(db, { slug: label, kind: "REPOSITORY", name: "Fixture repository",
        institutionId: institution.id, enabled: true, secretRef: "providers/test-reference" });
      assert.equal(await db.role.count(), 4);
      assert((await db.permission.count()) > 0);
      const emailRace = await Promise.all([registerVerifiedUser(db, label + "@example.test"),
        registerVerifiedUser(db, label.toUpperCase() + "@example.test")]);
      member = emailRace[0];
      assert.equal(emailRace[1].id, member.id);
      secondMember = await registerVerifiedUser(db, label + "2@example.test");
      staff = await registerVerifiedUser(db, label + "3@example.test");
    });

    await suite.test("transactional catalog writes, database constraints, citations and public keyset search", async () => {
      const input = workInput("first", "Water conservation", { doi: "https://doi.org/10.99999/" + label });
      const race = await Promise.all([createWork(db, input), createWork(db, input)]);
      assert.equal(race[0].id, race[1].id);
      assert.equal(race.filter((row) => row.created).length, 1);
      first = race[0];
      second = await createWork(db, workInput("second", "Irrigation techniques", { publicationDate: { year: 2023 } }));
      draft = await createWork(db, workInput("draft", "Hidden draft", { publish: false }));
      await assert.rejects(() => createWork(db, workInput("duplicate-doi", "Different title", { doi: "10.99999/" + label.toUpperCase() })), rejected(409));
      await assert.rejects(() => createWork(db, workInput("exact-copy", "Irrigation techniques", { publicationDate: { year: 2023 } })), rejected(409));
      await assert.rejects(() => createWork(db, workInput("bad-date", "Bad date", { publicationDate: { year: 2023, month: 2, day: 29 } })), rejected(422));
      await assert.rejects(() => db.work.update({ where: { id: first.id }, data: { publicationYear: 2023 } }));
      await assert.rejects(() => createWork(db, workInput("wrong-department", "Bad relationship", {
        authors: [{ name: "Affiliation", affiliations: [{ institutionId: institution.id, departmentId: otherDepartment.id }] }],
      })));
      assert.equal(await db.work.count({ where: { slug: label + "-wrong-department" } }), 0);
      assert.equal(await db.workKeyword.count({ where: { workId: first.id } }), 1);

      const work = await findPublicWork(db, first.id);
      assert.equal(work.authors[0].affiliations[0].department?.id, department.id);
      assert.equal(work.authors[1].researcherId, null);
      assert.equal(work.sources[0].name, "Fixture repository");
      assert(!JSON.stringify(work).includes("providers/test-reference"));
      await assert.rejects(() => findPublicWork(db, draft.id), rejected(404));
      assert.equal((await searchWorks(db, { q: "doi:10.99999/" + label })).data[0].id, first.id);
      assert.equal((await searchWorks(db, { q: label, types: ["REPORT"] })).data.length, 0);
      assert.equal((await searchWorks(db, { q: label, languages: ["en"], institutionId: institution.id, researcherId: person.id,
        categoryId: category.id, fromYear: 2024, access: "OPEN" })).data[0].id, first.id);

      const page = await searchWorks(db, { q: label, sort: "newest", limit: 1 });
      assert.equal(page.data[0].id, first.id);
      assert(page.meta.nextCursor);
      const next = await searchWorks(db, { q: label, sort: "newest", limit: 1, cursor: page.meta.nextCursor });
      assert.equal(next.data[0].id, second.id);
      await assert.rejects(() => searchWorks(db, { q: "different", sort: "newest", limit: 1, cursor: page.meta.nextCursor }), rejected(400));
      await assert.rejects(() => searchWorks(db, { q: label, cursor: "bogus.signature" }), rejected(400));

      const edge = { citingWorkId: first.id, citedWorkId: second.id, sourceId: source.id };
      await Promise.all([addCitation(db, edge), addCitation(db, edge)]);
      assert.equal(await db.citationEvidence.count({ where: edge }), 1);
      assert.equal((await listCitations(db, second.id, { direction: "incoming" })).data[0].id, first.id);
      assert.equal((await listCitations(db, first.id)).data[0].id, second.id);
      await assert.rejects(() => addCitation(db, { ...edge, citedWorkId: first.id }), rejected(422));
      await assert.rejects(() => db.citation.create({ data: { citingWorkId: first.id, citedWorkId: first.id } }));
      const openAlex = await db.externalSource.findUnique({ where: { slug: "openalex" } }) ??
        await createSource(db, { slug: "openalex", kind: "OPEN_ALEX", name: "OpenAlex" });
      const measure = { workId: second.id, sourceId: openAlex.id, observedAt: new Date(), count: 14 };
      const counts = await Promise.all([recordCitationCount(db, measure), recordCitationCount(db, measure)]);
      assert.deepEqual(counts.map(({ count }) => count), [14, 14]);
      await assert.rejects(() => recordCitationCount(db, { ...measure, count: 18 }), rejected(409));
      assert.equal((await searchWorks(db, { q: label, sort: "citations" })).data[0].citationCount?.value, 14);
    });

    await suite.test("verified sessions, scoped grants, revocation and private persistence", async () => {
      await db.institution.update({ where: { id: institution.id }, data: { status: "VERIFIED" } });
      const curator = await grantRole(db, { roleKey: "CURATOR", userId: member.id, institutionId: institution.id });
      assert.equal((await grantRole(db, { roleKey: "CURATOR", userId: member.id, institutionId: institution.id })).id, curator.id);
      await assert.rejects(() => grantRole(db, { roleKey: "ADMIN", userId: member.id, institutionId: institution.id }), rejected(403));
      const mfa = await issueVerifiedSession(db, member.id, new Date());
      const curatorActor = await authenticate(db, mfa.token);
      await requirePermission(db, curatorActor, "INSTITUTION_SUBMIT", institution.id);
      await assert.rejects(() => requirePermission(db, curatorActor, "INSTITUTION_SUBMIT", otherInstitution.id), rejected(403));
      await revokeRole(db, curator.id);
      await assert.rejects(() => requirePermission(db, curatorActor, "INSTITUTION_SUBMIT", institution.id), rejected(403));
      const soleInstitutionAdmin = await grantRole(db, { roleKey: "INSTITUTION_ADMIN", userId: member.id, institutionId: institution.id });
      await assert.rejects(() => revokeRole(db, soleInstitutionAdmin.id), rejected(409));
      await requirePermission(db, curatorActor, "INSTITUTION_GRANT_MANAGE", institution.id);

      await grantRole(db, { roleKey: "MODERATOR", userId: staff.id });
      const admin = await grantRole(db, { roleKey: "ADMIN", userId: staff.id });
      const backup = await grantRole(db, { roleKey: "ADMIN", userId: secondMember.id });
      await revokeRole(db, backup.id);
      if (await db.roleGrant.count({ where: { roleKey: "ADMIN", revokedAt: null, userId: { not: staff.id } } }) === 0) {
        await assert.rejects(() => revokeRole(db, admin.id), rejected(409));
      }
      staffToken = (await issueVerifiedSession(db, staff.id, new Date())).token;
      memberToken = (await issueVerifiedSession(db, member.id)).token;
      const actor = await authenticate(db, memberToken);
      assert(!JSON.stringify(actor).includes(memberToken));
      assert.notEqual((await db.session.findUnique({ where: { id: actor.id } }))?.tokenHash, memberToken);
      await assert.rejects(() => authenticate(db, "a".repeat(43)), rejected(401));
      await assert.rejects(() => requirePermission(db, actor, "CATALOG_PUBLISH"), rejected(403));

      await Promise.all([writePersonalWork(db, member.id, "bookmarks", first.id), writePersonalWork(db, member.id, "bookmarks", first.id)]);
      await writePersonalWork(db, member.id, "bookmarks", second.id);
      assert.equal((await listPersonalWorks(db, member.id, "bookmarks")).data.length, 2);
      assert.equal((await listPersonalWorks(db, secondMember.id, "bookmarks")).data.length, 0);
      const page = await listPersonalWorks(db, member.id, "bookmarks", { limit: 1 });
      assert(page.meta.nextCursor);
      await assert.rejects(() => listPersonalWorks(db, secondMember.id, "bookmarks", { cursor: page.meta.nextCursor }), rejected(400));
      await deletePersonalWork(db, member.id, "bookmarks", second.id);
      await assert.rejects(() => writePersonalWork(db, member.id, "bookmarks", draft.id), rejected(404));
      await writePersonalWork(db, member.id, "reading-history", second.id);
      await writePersonalWork(db, member.id, "reading-history", second.id);
      assert.equal((await listPersonalWorks(db, member.id, "reading-history")).data.length, 1);
      await deletePersonalWork(db, member.id, "reading-history", second.id);
      await writePersonalWork(db, member.id, "reading-history", first.id);
      await clearReadingHistory(db, member.id);
      assert.equal((await listPersonalWorks(db, member.id, "reading-history")).data.length, 0);

      const uploaded = await registerUploadedDocument(db, member.id, { filename: "manuscript.pdf",
        mediaType: "application/pdf", sha256: "a".repeat(64), sizeBytes: 12, workId: first.id });
      assert.match(uploaded.objectKey, /^quarantine\//);
      assert.equal(uploaded.document.status, "PENDING");
      assert(!JSON.stringify(await listUploadedDocuments(db, member.id)).includes(uploaded.objectKey));
      assert.equal((await listUploadedDocuments(db, secondMember.id)).data.length, 0);
      await assert.rejects(() => registerUploadedDocument(db, member.id, { filename: "../escape.pdf", mediaType: "application/pdf",
        sha256: "a".repeat(64), sizeBytes: 12 }), rejected(422));
    });

    await suite.test("Next.js routes enforce validation, CSRF, safe errors, ownership and visibility", async () => {
      const origin = process.env.APP_ORIGIN!;
      type Handler = typeof GET;
      const call = (handler: Handler, method: string, path: string, options?: { token?: string; csrf?: string; body?: unknown; etag?: string }) => {
        const headers = new Headers();
        if (options?.token) headers.set("cookie", sessionCookie + "=" + options.token);
        if (options?.csrf) { headers.set("origin", origin); headers.set("x-csrf-token", options.csrf); }
        if (options?.body) headers.set("content-type", "application/json");
        if (options?.etag) headers.set("if-match", options.etag);
        const request = new NextRequest(origin + "/api/v1/" + path, { method, headers,
          body: options?.body ? JSON.stringify(options.body) : undefined });
        return handler(request, { params: Promise.resolve({ segments: path.split("?")[0].split("/") }) });
      };

      assert.equal((await call(GET, "GET", "health/ready")).status, 200);
      assert.equal((await call(GET, "GET", "search?limit=51")).status, 422);
      assert.equal((await call(GET, "GET", "works/" + first.id + "/citation?format=bibtex&download=true")).status, 200);
      const guest = await call(GET, "GET", "me/bookmarks");
      assert.equal(guest.status, 401);
      assert.equal(guest.headers.get("content-type"), "application/problem+json");
      const alias = await call(GET, "GET", "institutions/" + institution.id + "/works");
      assert.equal(alias.status, 200);

      const [memberCsrf, staffCsrf] = await Promise.all([memberToken, staffToken].map(async (token) => {
        const response = await call(GET, "GET", "auth/csrf", { token });
        return (await response.json()).data.token as string;
      }));
      assert.equal((await call(PUT, "PUT", "me/bookmarks/" + second.id, { token: memberToken })).status, 403);
      assert.equal((await call(PUT, "PUT", "me/bookmarks/" + second.id, { token: memberToken, csrf: memberCsrf })).status, 204);
      assert.equal((await call(POST, "POST", "admin/works", { token: memberToken, csrf: memberCsrf, body: {} })).status, 403);
      const adminCreate = await call(POST, "POST", "admin/works", {
        token: staffToken, csrf: staffCsrf, body: workInput("from-http", "Admin authored", { publish: false }),
      });
      assert.equal(adminCreate.status, 201, await adminCreate.clone().text());
      const newId: string = (await adminCreate.json()).data.id;
      assert.equal(await db.auditEvent.count({ where: { targetId: newId, action: "work.create" } }), 1);
      const adminRecord = await call(GET, "GET", "admin/works/" + first.id, { token: staffToken });
      assert.equal(adminRecord.headers.get("etag"), '"1"');
      const suppression = await call(POST, "POST", "admin/works/" + first.id + "/visibility-decisions", {
        token: staffToken, csrf: staffCsrf, etag: '"1"', body: { action: "suppress", reason: "Test rights update" },
      });
      assert.equal(suppression.status, 204, await suppression.clone().text());
      await assert.rejects(() => suppressWork(db, first.id, 1, { userId: staff.id, reason: "Old version" }), rejected(412));
      assert.equal(await db.auditEvent.count({ where: { targetId: first.id, action: "work.suppress" } }), 1);
      assert.equal((await call(GET, "GET", "works/" + first.id)).status, 404);
      assert.equal((await listCitations(db, second.id, { direction: "incoming" })).data.length, 0);
      const personal = await listPersonalWorks(db, member.id, "bookmarks");
      assert.equal(personal.data.find((row) => row.workId === first.id)?.work, null);
      await deletePersonalWork(db, member.id, "bookmarks", first.id);
      assert.equal((await call(DELETE, "DELETE", "auth/session", { token: memberToken, csrf: memberCsrf })).status, 204);
      await assert.rejects(() => authenticate(db, memberToken), rejected(401));
    });
  } finally {
    await Promise.all([db.$disconnect(), getDb().$disconnect()]);
  }
});
