import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { DELETE, GET, POST, PUT } from "../src/app/api/v1/[...segments]/route";
import { catalogAnalytics, recommendWorks } from "../src/server/analytics";
import { findInstitution, findPublicWork, findResearcher, listInstitutions, listResearchers } from "../src/server/catalog-read";
import { createCategory, createDepartment, createInstitution, createResearcher, createSource, createWork, recordCitationCount } from "../src/server/catalog-write";
import { createDb, getDb } from "../src/server/db";
import { reviewInstitution, reviewResearcher } from "../src/server/directory-admin";
import { csrfToken } from "../src/server/http";
import { saveResearcher } from "../src/server/member-profile";
import { authenticate, grantRole, issueVerifiedSession, registerVerifiedUser, sessionCookie } from "../src/server/identity";
import { searchWorks } from "../src/server/search";
import { writePersonalWork } from "../src/server/library";

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith("_test")) throw Error("Point TEST_DATABASE_URL at an isolated database ending in _test.");
process.env.DATABASE_URL = url;
process.env.API_CURSOR_SECRET = "discovery-test-cursor-secret-only";
process.env.APP_ORIGIN = "https://scholar.test";

function api(path: string, token?: string, method: "GET" | "POST" | "PUT" | "DELETE" = "GET", body?: unknown, locale = "en", csrf = true) {
  const headers = new Headers({ Origin: process.env.APP_ORIGIN!, "Accept-Language": locale });
  if (token) {
    headers.set("Cookie", sessionCookie + "=" + token);
    if (csrf) headers.set("X-CSRF-Token", csrfToken(token));
  }
  if (body !== undefined) headers.set("Content-Type", "application/json");
  const segments = path.split("?")[0].split("/");
  return { GET, POST, PUT, DELETE }[method](new NextRequest(process.env.APP_ORIGIN + "/api/v1/" + path, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  }), { params: Promise.resolve({ segments }) });
}

test("PostgreSQL directory, private library, recommendation explanations and citation download responses", async () => {
  const db = createDb(url);
  const key = randomUUID().split("-")[0];
  try {
    const first = await registerVerifiedUser(db, "first-" + key + "@example.test");
    const second = await registerVerifiedUser(db, "second-" + key + "@example.test");
    const reviewer = await registerVerifiedUser(db, "staff-" + key + "@example.test");
    await grantRole(db, { roleKey: "ADMIN", userId: reviewer.id });
    const one = (await issueVerifiedSession(db, first.id)).token;
    const two = (await issueVerifiedSession(db, second.id)).token;
    const staff = await authenticate(db, (await issueVerifiedSession(db, reviewer.id, new Date())).token);
    const af = await createInstitution(db, { slug: "af-" + key, displayName: "Kabul QA " + key, country: "AF",
      aliases: [{ language: "fa-AF", name: "دانشگاه کابل " + key }, { language: "ps-AF", name: "کابل پوهنتون " + key }],
      isPublic: true, description: "Test institution description" });
    const international = await createInstitution(db, { slug: "intl-" + key, displayName: "International QA " + key, country: "US", isPublic: true });
    const department = await createDepartment(db, { institutionId: af.id, slug: "hydrology", name: "Hydrology" });
    const researcher = await createResearcher(db, { slug: "researcher-" + key, displayName: "لیلا آزمون " + key, isPublic: true, publicBio: "Public biography" });
    assert.equal((await findInstitution(db, af.slug)).departments[0].id, department.id);
    assert.equal((await findInstitution(db, af.slug)).description, "Test institution description");
    assert.deepEqual((await listInstitutions(db, { q: key, region: "international" })).data.map(({ id }) => id), [international.id]);
    assert.deepEqual((await listInstitutions(db, { q: "دانشگاه کابل " + key, region: "afghan" })).data.map(({ id }) => id), [af.id]);
    assert.deepEqual((await listInstitutions(db, { q: "کابل پوهنتون " + key })).data.map(({ id }) => id), [af.id]);
    const institutionVersion = await db.institution.findUniqueOrThrow({ where: { id: af.id }, select: { updatedAt: true } });
    await reviewInstitution(db, staff, af.id, { status: "VERIFIED", note: "Checked institution record",
      updatedAt: institutionVersion.updatedAt.toISOString(), description: "Test institution description" });
    const researcherVersion = await db.researcher.findUniqueOrThrow({ where: { id: researcher.id }, select: { updatedAt: true } });
    await reviewResearcher(db, staff, researcher.id, { verified: true, note: "Checked researcher identity", updatedAt: researcherVersion.updatedAt.toISOString() });
    assert.equal((await listInstitutions(db, { q: key, verified: true })).data[0].id, af.id);
    assert.ok((await findResearcher(db, researcher.slug)).verifiedAt);
    assert.deepEqual((await listResearchers(db, { q: "ليلا آزمون " + key })).data.map(({ id }) => id), [researcher.id]);

    const category = await createCategory(db, { slug: "qa-topic-" + key, name: "Test category " + key });
    const source = await createSource(db, { slug: "qa-" + key, name: "Test citation source " + key, kind: "MANUAL", enabled: true });
    const abstract = ("canal-" + key + " reserves-" + key + " irrigation-" + key + " wetlands-" + key + " mapping-" + key + " ").repeat(2);
    async function paper(label: string, extra: object = {}) {
      return createWork(db, { slug: "discover-" + label + "-" + key, title: "اصلي څېړنه " + label + " " + key, language: "ps-AF",
        type: "ARTICLE", publicationDate: { year: 2024 }, publish: true, venue: "Test Journal " + key,
        alternateTitles: [{ language: "en", title: "Recorded English translation " + label + " " + key }],
        source: { sourceId: source.id, externalRecordId: label + "-" + key }, ...extra });
    }
    const anchor = await paper("anchor", { doi: "10.1000/" + key, summary: abstract, keywords: ["canal-" + key], categoryIds: [category.id],
      authors: [{ name: "لیلا آزمون", researcherId: researcher.id, affiliations: [{ institutionId: af.id, departmentId: department.id }] }] });
    const near = await paper("near", { summary: abstract, keywords: ["canal-" + key], categoryIds: [category.id],
      authors: [{ name: "لیلا آزمون", researcherId: researcher.id, affiliations: [{ institutionId: af.id }] }] });
    const abstractOnly = await paper("abstract-only", { summary: abstract });
    await paper("draft", { publish: false, summary: abstract });
    await recordCitationCount(db, { workId: anchor.id, sourceId: source.id, count: 0, observedAt: new Date("2024-06-01T00:00:00.000Z") });
    await recordCitationCount(db, { workId: anchor.id, sourceId: source.id, count: 8, observedAt: new Date("2024-07-01T00:00:00.000Z") });
    assert.equal((await listResearchers(db, { institutionId: af.id })).data[0].id, researcher.id);
    const stats = await catalogAnalytics(db, { institutionId: af.id });
    assert.equal(stats.total, 2);
    assert.deepEqual(stats.years, [{ year: 2024, count: 2 }]);
    assert.equal(stats.categories[0].id, category.id);
    assert.equal(stats.citations[0].count, 8);
    assert.equal(stats.citations[0].workCount, 1);
    await recordCitationCount(db, { workId: near.id, sourceId: source.id, count: 0, observedAt: new Date("2024-07-01T00:00:00.000Z") });
    assert.equal((await findPublicWork(db, near.id)).citationMetrics[0].value, 0);
    assert.deepEqual((await findPublicWork(db, abstractOnly.id)).citationMetrics, []);
    const updated = await catalogAnalytics(db, { institutionId: af.id });
    assert.deepEqual(updated.citations, [{ source: "Test citation source " + key, workCount: 2, count: 8 }]);
    assert.equal((await catalogAnalytics(db, { researcherId: researcher.id })).total, 2);
    const related = await recommendWorks(db, { workId: anchor.id });
    assert.deepEqual(related.find(({ work }) => work.id === near.id)?.reasons, ["abstract", "author", "category", "keyword"]);
    assert.deepEqual(related.find(({ work }) => work.id === abstractOnly.id)?.reasons, ["abstract"]);
    const original = await findPublicWork(db, anchor.id);
    assert.match(original.title, /^اصلي څېړنه/);
    assert.ok((await searchWorks(db, { q: "Recorded English translation anchor " + key })).data.some(({ id }) => id === anchor.id));
    assert.ok((await searchWorks(db, { q: "اصلي څېړنه anchor " + key })).data.some(({ id }) => id === anchor.id));

    const request = await api("me/collections", one, "POST", { name: "Water " + key });
    assert.equal(request.status, 201);
    const { id } = (await request.json()).data;
    assert.equal((await api("me/collections/" + id, two)).status, 404);
    assert.equal((await api("me/collections/" + id + "/works/" + anchor.id, two, "PUT")).status, 404);
    assert.equal((await api("me/collections/" + id + "/works/" + anchor.id, one, "PUT", undefined, "ps-AF", false)).status, 403);
    assert.equal((await api("me/collections/" + id + "/works/" + anchor.id, one, "PUT")).status, 204);
    assert.equal((await api("me/collections/" + id + "/works/" + anchor.id, one, "PUT")).status, 204);
    assert.equal((await (await api("me/collections/" + id, one)).json()).data.length, 1);
    const bundle = await api("me/collections/" + id + "/export?format=ris", one);
    assert.equal(bundle.status, 200);
    assert.match(await bundle.text(), /DO  - 10\.1000\//);
    assert.equal((await api("me/collections/" + id + "/export", two)).status, 404);
    await assert.rejects(() => db.collectionItem.create({ data: { collectionId: id, ownerId: second.id, workId: anchor.id } }));
    assert.ok((await recommendWorks(db, { ownerId: first.id, seed: "bookmarks" })).some(({ work }) => work.id === near.id));
    assert.deepEqual(await recommendWorks(db, { ownerId: second.id, seed: "bookmarks" }), []);
    await writePersonalWork(db, second.id, "reading-history", anchor.id);
    assert.ok((await recommendWorks(db, { ownerId: second.id, seed: "reading-history" })).some(({ work }) => work.id === near.id));
    await api("me/reading-history", two, "DELETE");
    assert.deepEqual(await recommendWorks(db, { ownerId: second.id, seed: "reading-history" }), []);
    assert.equal((await api("me/bookmarks/" + anchor.id, one, "DELETE")).status, 204);
    assert.equal((await (await api("me/collections/" + id, one)).json()).data.length, 0);

    for (const kind of ["ris", "bibtex"]) {
      const file = await api("works/" + anchor.id + "/citation?format=" + kind + "&download=true");
      assert.equal(file.status, 200);
      assert.match(file.headers.get("Content-Disposition") ?? "", kind === "ris" ? /\.ris"$/ : /\.bib"$/);
      assert.match(await file.text(), /10\.1000/);
    }
    const validation = await api("me/collections", one, "POST", { name: "" }, "fa-AF");
    assert.equal(validation.status, 422);
    assert.equal(validation.headers.get("Content-Language"), "fa-AF");
    assert.match((await validation.json()).title, /نام مجموعه|نام|اطلاعات/);
    const guest = await api("me/recommendations?seed=reading-history", undefined, "GET", undefined, "ps-AF");
    assert.equal(guest.status, 401);
    assert.equal(guest.headers.get("Content-Language"), "ps-AF");

    await db.user.update({ where: { id: first.id }, data: { memberKind: "RESEARCHER" } });
    const owner = await authenticate(db, one);
    const localProfile = await saveResearcher(db, owner, { displayName: "ORCID fixture", interests: [], publications: [], links: [], isPublic: true });
    process.env.ORCID_CLIENT_ID = "qa-orcid-client";
    process.env.ORCID_CLIENT_SECRET = "qa-orcid-secret";
    process.env.ORCID_MODE = "production";
    assert.equal((await api("me/orcid", two, "POST", { locale: "ps-AF" })).status, 403);
    const initiated = await api("me/orcid", one, "POST", { locale: "ps-AF" });
    assert.equal(initiated.status, 200);
    const oauth = new URL((await initiated.json()).data.url);
    assert.equal(oauth.origin, "https://orcid.org");
    assert.equal(oauth.searchParams.get("scope"), "/authenticate");
    const stateCookie = initiated.headers.get("Set-Cookie")!.split(";")[0];
    assert.match(initiated.headers.get("Set-Cookie") ?? "", /Secure; HttpOnly; SameSite=lax/i);
    const callback = (state: string, token = one) => GET(new NextRequest(process.env.APP_ORIGIN +
      "/api/v1/me/orcid/callback?" + new URLSearchParams({ state, code: "qa-code" }), {
      headers: { Cookie: sessionCookie + "=" + token + "; " + stateCookie },
    }), { params: Promise.resolve({ segments: ["me", "orcid", "callback"] }) });
    const digits = BigInt("0x" + randomUUID().replaceAll("-", "")).toString().slice(0, 15);
    const sum = [...digits].reduce((total, value) => (total + Number(value)) * 2, 0);
    const checkDigit = (12 - sum % 11) % 11;
    const testOrcid = (digits + (checkDigit === 10 ? "X" : checkDigit)).match(/.{4}/g)!.join("-");
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = async (url) => {
        assert.equal(url, "https://orcid.org/oauth/token");
        return Response.json({ orcid: testOrcid });
      };
      const state = oauth.searchParams.get("state")!;
      assert.equal((await callback("wrong-state")).status, 422);
      const linked = await callback(state);
      assert.equal(linked.status, 303);
      assert.match(linked.headers.get("Location") ?? "", /\/ps-AF\/account\/researcher\?orcid=linked$/);
      const profile = await findResearcher(db, localProfile.slug);
      assert.equal(profile.orcid, testOrcid);
      assert.ok(profile.orcidAuthenticatedAt);
    } finally { globalThis.fetch = originalFetch; }
  } finally {
    await db.$disconnect();
    await getDb().$disconnect();
  }
});
