import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { GET, PUT, DELETE } from "../src/app/api/v1/[...segments]/route";
import { addCitation, createCategory, createInstitution, createSource, createWork, recordCitationCount, suppressWork } from "../src/server/catalog-write";
import { createDb, getDb } from "../src/server/db";
import { issueVerifiedSession, registerVerifiedUser, sessionCookie } from "../src/server/identity";
import { csrfToken } from "../src/server/http";
import { relatedWorks, searchWorks, suggestWorks } from "../src/server/search";
import { AppError } from "../src/server/errors";

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith("_test")) throw Error("Use a migrated, disposable _test database.");
process.env.DATABASE_URL = url;
process.env.API_CURSOR_SECRET = "search-integration-test-secret-only";
const origin = process.env.APP_ORIGIN = "https://afghanscholar.test";
const rejected = (status: number) => (error: unknown) => error instanceof AppError && error.status === status;

test("academic discovery on PostgreSQL", async (suite) => {
  const db = createDb(url);
  const term = "hydro" + randomUUID().replaceAll("-", "").slice(0, 8);
  const institution = await createInstitution(db, { slug: term, displayName: "Qala " + term, country: "AF", isPublic: true });
  const category = await createCategory(db, { slug: term, name: "Geoscience " + term });
  const source = await createSource(db, { slug: term, name: "Search fixture", kind: "MANUAL", enabled: true });
  const openalex = await db.externalSource.findUnique({ where: { slug: "openalex" } }) ??
    await createSource(db, { slug: "openalex", name: "OpenAlex", kind: "OPEN_ALEX" });
  const common = { language: "en", type: "ARTICLE", publish: true };
  const make = (slug: string, fields: Record<string, unknown>) => createWork(db, {
    ...common, slug: term + "-" + slug, source: { sourceId: source.id, externalRecordId: slug }, ...fields,
  });
  const get = (input: unknown) => searchWorks(db, input);

  try {
    const primary = await make("primary", { title: "Water balance " + term, summary: "Snowmelt at scale.",
      authors: [{ name: "Nadia Safi", affiliations: [{ institutionId: institution.id }] }],
      venue: "Journal of Mountain Science", keywords: ["Runoff" + term], categoryIds: [category.id],
      publicationDate: { year: 2023, month: 3, day: 2 }, doi: "10.54321/" + term, locations: [{ url: "https://example.org/paper", access: "OPEN" }],
    });
    const abstract = await make("abstract", { title: "River systems " + term, summary: "Water balance and terrain",
      authors: [{ name: "Nadia Khan" }, { name: "Ahmad Safi" }], publicationDate: { year: 2025, month: 12 }, categoryIds: [category.id] });
    const reverse = await make("reverse", { title: "Balance for water " + term, publicationDate: { year: 2025, month: 6 }, type: "REPORT" });
    const boundary = await make("boundary", { title: term + " Catchment water", summary: "Balance under pressure", publicationDate: { year: 2024 } });
    const metadata = await make("metadata", { title: "Glacier analysis " + term, venue: "Water balance quarterly", publicationDate: { year: 2020 } });
    const hidden = await make("hidden", { title: "Water balance unpublished " + term, publish: false, categoryIds: [category.id] });
    const dari = await make("dari", { title: "منابع آب کابل " + term, language: "fa-AF", publicationDate: { year: 2024 } });
    const pashto = await make("pashto", { title: "د کابل د اوبو مدیریت " + term, language: "ps-AF", publicationDate: { year: 2024 } });
    await recordCitationCount(db, { workId: abstract.id, sourceId: openalex.id, count: 100000, observedAt: new Date() });
    await addCitation(db, { citingWorkId: primary.id, citedWorkId: reverse.id, sourceId: source.id });

    await suite.test("weighted titles, abstract recall, numeric years, metadata and DOI", async () => {
      const result = await get({ q: "water balance " + term });
      assert.equal(result.data[0].id, primary.id);
      assert(result.data.findIndex(({ id }) => id === abstract.id) < result.data.findIndex(({ id }) => id === metadata.id));
      assert(result.data.some(({ id }) => id === boundary.id));
      assert(!result.data.some(({ id }) => id === hidden.id));
      for (const q of ["snowmelt", "journal mountain science", "2023", "runoff" + term, "geoscience", "qala"]) {
        const rows = await get({ q, fromYear: 2023, toYear: 2023, categoryId: category.id });
        assert.equal(rows.data[0].id, primary.id, q);
      }
      const doi = await get({ q: "https://doi.org/10.54321/" + term.toUpperCase() });
      assert.deepEqual(doi.data.map(({ id }) => id), [primary.id]);
      assert.deepEqual((await get({ q: "منابع آب " + term, languages: ["fa-AF"] })).data.map(({ id }) => id), [dari.id]);
      assert.deepEqual((await get({ q: "کابل اوبو " + term, languages: ["ps-AF"] })).data.map(({ id }) => id), [pashto.id]);
    });

    await suite.test("literal phrases stay within a field and author terms stay within one byline", async () => {
      const result = await get({ q: '"water balance" ' + term });
      assert.deepEqual(new Set(result.data.map(({ id }) => id)), new Set([primary.id, abstract.id, metadata.id]));
      const entire = await get({ q: "Water balance " + term, phrase: true });
      assert.deepEqual(entire.data.map(({ id }) => id), [primary.id]);
      const strictAuthor = await get({ author: "Nadia Safi", q: term });
      assert.deepEqual(strictAuthor.data.map(({ id }) => id), [primary.id]);
      assert.equal((await get({ q: term, author: "Safi" })).data.length, 2);
    });

    await suite.test("combined filters, full-date sorting and private visibility", async () => {
      const combined = await get({ q: term, types: ["ARTICLE"], languages: ["en"], access: "OPEN",
        institutionId: institution.id, categoryId: category.id, fromYear: 2023, toYear: 2024 });
      assert.deepEqual(combined.data.map(({ id }) => id), [primary.id]);
      await assert.rejects(() => get({ fromYear: 2025, toYear: 2021 }), rejected(422));
      await assert.rejects(() => get({ fromDate: "2025-02-29" }), rejected(422));
      assert.deepEqual((await get({ q: term, fromDate: "2025-12-03", toDate: "2025-12-20" })).data.map(({ id }) => id), [abstract.id]);
      assert.deepEqual((await get({ q: term, sort: "newest", fromYear: 2025 })).data.map(({ id }) => id), [abstract.id, reverse.id]);
      await db.institution.update({ where: { id: institution.id }, data: { isPublic: false } });
      assert.equal((await get({ q: "qala " + term })).data.length, 0);
      assert.equal((await get({ q: term, institutionId: institution.id })).data.length, 0);
      await db.institution.update({ where: { id: institution.id }, data: { isPublic: true } });
      assert.equal((await get({ q: "qala " + term })).data[0].id, primary.id);
    });

    await suite.test("signed cursors navigate both ways and preserve date ties", async () => {
      const filters = { q: term, sort: "newest", limit: 2 };
      const whole = (await get({ ...filters, limit: 50 })).data.map(({ id }) => id);
      const ids: string[] = [];
      let cursor: string | null = null;
      let secondBack: string | null = null;
      for (let index = 0; index < 6; index++) {
        const page = await get({ ...filters, cursor: cursor ?? undefined });
        if (index === 1) secondBack = page.meta.previousCursor;
        ids.push(...page.data.map(({ id }) => id));
        cursor = page.meta.nextCursor;
        if (!cursor) break;
      }
      assert.deepEqual(ids, whole);
      assert(secondBack);
      const previous = await get({ ...filters, cursor: secondBack });
      assert.deepEqual(previous.data.map(({ id }) => id), whole.slice(0, 2));
      assert.equal(previous.meta.previousCursor, null);
      await assert.rejects(() => get({ ...filters, q: term + " changed", cursor: secondBack }), rejected(400));
    });

    await suite.test("suggestions, recommendations and suppression", async () => {
      const suggestions = await suggestWorks(db, term);
      assert(suggestions.some(({ kind }) => kind === "title"));
      assert(suggestions.some(({ kind }) => kind === "keyword"));
      assert(!suggestions.some(({ label }) => label.includes("unpublished")));
      assert((await suggestWorks(db, "Nadia")).some(({ kind, label }) => kind === "author" && label === "Nadia Safi"));
      const related = await relatedWorks(db, primary.id);
      assert.equal(related[0].id, reverse.id);
      assert(related.some(({ id }) => id === abstract.id));
      assert(!related.some(({ id }) => id === hidden.id || id === primary.id));
      const moderator = await registerVerifiedUser(db, term + "@example.test");
      await suppressWork(db, reverse.id, 1, { userId: moderator.id, reason: "Search fixture moderation" });
      assert(!(await relatedWorks(db, primary.id)).some(({ id }) => id === reverse.id));
      assert(!(await get({ q: term })).data.some(({ id }) => id === reverse.id));
    });

    await suite.test("history is explicit, scoped, reusable and clearable", async () => {
      const one = await registerVerifiedUser(db, term + "-one@example.test");
      const two = await registerVerifiedUser(db, term + "-two@example.test");
      const oneToken = (await issueVerifiedSession(db, one.id)).token;
      const twoToken = (await issueVerifiedSession(db, two.id)).token;
      const path = "me/search-history";
      const call = (method: "GET" | "PUT" | "DELETE", token?: string, csrf = true) => {
        const headers = new Headers({ origin, "Content-Type": "application/json" });
        if (token) {
          headers.set("Cookie", sessionCookie + "=" + token);
          if (csrf) headers.set("X-CSRF-Token", csrfToken(token));
        }
        return { GET, PUT, DELETE }[method](new NextRequest(origin + "/api/v1/" + path, {
          method, headers, body: method === "PUT" ? JSON.stringify({ q: term, author: "Nadia", phrase: true }) : undefined,
        }), { params: Promise.resolve({ segments: path.split("/") }) });
      };
      assert.equal((await call("GET")).status, 401);
      assert.equal((await call("PUT", oneToken, false)).status, 403);
      assert.equal((await call("PUT", oneToken)).status, 204);
      assert.equal((await call("PUT", oneToken)).status, 204);
      const saved = (await (await call("GET", oneToken)).json()).data;
      assert.equal(saved.length, 1);
      assert.equal(saved[0].query, term);
      assert.equal(saved[0].phrase, true);
      assert.equal((await (await call("GET", twoToken)).json()).data.length, 0);
      assert.equal((await call("DELETE", oneToken)).status, 204);
      assert.equal((await (await call("GET", oneToken)).json()).data.length, 0);
    });
  } finally {
    await Promise.all([db.$disconnect(), getDb().$disconnect()]);
  }
});
