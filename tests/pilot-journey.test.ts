import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import { chromium, type APIRequestContext, type Page } from "playwright";
import records from "./fixtures/pilot-publications.json";
import { authCopy } from "../src/lib/auth-copy";
import { discoveryCopy } from "../src/lib/discovery-copy";
import { locales, t, type Locale } from "../src/lib/i18n";
import { problemCopy } from "../src/lib/problem-copy";
import { createCategory, createDepartment, createInstitution, createResearcher, createSource, createWork } from "../src/server/catalog-write";
import { createDb } from "../src/server/db";
import { grantRole, issueVerifiedSession, registerVerifiedUser, sessionCookie } from "../src/server/identity";

const root = process.env.PILOT_LOCAL_URL ?? "https://localhost:3443";
const inbox = process.env.PILOT_INBOX_URL ?? "http://127.0.0.1:3446";
const database = process.env.PILOT_TEST_DATABASE_URL;
const exportDir = process.env.PILOT_EXPORT_DIR ?? ".npm-cache/pilot/exports";
if (!database || new URL(database).pathname !== "/afghanscholar_pilot_test" ||
    ![root, inbox, database].every((url) => ["localhost", "127.0.0.1"].includes(new URL(url).hostname)) ||
    new URL(root).protocol !== "https:") {
  throw Error("Pilot tests require loopback services, HTTPS, and the dedicated afghanscholar_pilot_test database.");
}

const slug = {
  institution: "pilot-kabul-university",
  scope: "pilot-role-scope",
  researcher: "pilot-zaker-qasemi",
};

async function seed(db: ReturnType<typeof createDb>) {
  const institution = await db.institution.findUnique({ where: { slug: slug.institution } }) ??
    await createInstitution(db, { slug: slug.institution, displayName: "Kabul University", country: "AF", isPublic: true,
      aliases: [{ language: "fa-AF", name: "پوهنتون کابل" }] });
  const scope = await db.institution.findUnique({ where: { slug: slug.scope } }) ??
    await createInstitution(db, { slug: slug.scope, displayName: "Pilot role-scope fixture", country: "AF", isPublic: false });
  await db.institution.update({ where: { id: scope.id }, data: { status: "VERIFIED" } });
  const researcher = await db.researcher.findUnique({ where: { slug: slug.researcher } }) ??
    await createResearcher(db, { slug: slug.researcher, displayName: "ذاکر قاسمی", isPublic: true });
  const [pedagogy, psychology] = await Promise.all(["Pedagogy", "Psychology"].map(async (name) => {
    const key = name.toLowerCase();
    return await db.department.findFirst({ where: { institutionId: institution.id, slug: key } }) ??
      await createDepartment(db, { institutionId: institution.id, slug: key, name });
  }));
  const category = await db.category.findUnique({ where: { slug: "pilot-student-wellbeing" } }) ??
    await createCategory(db, { slug: "pilot-student-wellbeing", name: "Student well-being" });
  const sources = await Promise.all([
    ["pilot-kabul-jss", "Journal of Social Sciences - Kabul University", "https://jss.edu.af/jss"],
    ["pilot-pmlr", "Proceedings of Machine Learning Research", "https://proceedings.mlr.press/"],
  ].map(async ([key, name, homepage]) => await db.externalSource.findUnique({ where: { slug: key } }) ??
    await createSource(db, { slug: key, name, homepage, kind: "MANUAL", enabled: true })));
  const works = [];
  for (const record of records) {
    const journal = record.type === "ARTICLE";
    const source = sources[journal ? 0 : 1];
    const data = await createWork(db, {
      slug: record.slug, title: record.title, type: record.type, language: record.language,
      publicationDate: { year: record.year }, venue: record.venue, publisher: record.publisher, series: record.series, editors: record.editors,
      volume: record.volume, issue: record.issue, pages: record.pages.join("–"), doi: record.doi,
      alternateTitles: record.englishTitle ? [{ language: "en", title: record.englishTitle }] : [],
      authors: record.authors.map((author, index) => ({ name: author.name, citationName: author.citationName,
        researcherId: record.id === "311" && index === 0 ? researcher.id : undefined,
        affiliations: "department" in author ? [{ institutionId: institution.id, departmentId: (author.department === "Pedagogy" ? pedagogy : psychology).id }] : [],
      })),
      keywords: record.keywords, categoryIds: journal ? [category.id] : [],
      locations: [{ url: record.source, access: "UNKNOWN" }],
      source: { sourceId: source.id, externalRecordId: record.id }, publish: true,
    });
    await db.sourceRecord.update({ where: { sourceId_externalRecordId: { sourceId: source.id, externalRecordId: record.id } },
      data: { originalUrl: record.source } });
    works.push({ ...record, workId: data.id });
  }
  await db.institution.update({ where: { id: institution.id }, data: { status: "PENDING" } });
  await db.researcher.update({ where: { id: researcher.id }, data: { verifiedAt: null } });
  return { works, institution, researcher, scope, category };
}

function submit(page: Page, endpoint: string, status: number) {
  const response = page.waitForResponse((response) =>
    new URL(response.url()).pathname === "/api/v1/" + endpoint && response.request().method() === "POST");
  return Promise.all([response, page.locator(".auth-form button[type=submit]").click()]).then(([result]) => {
    assert.equal(result.status(), status, endpoint);
  });
}
async function signIn(page: Page, locale: Locale, email: string, password: string) {
  await page.locator('.auth-panel[data-auth-ready="true"]').waitFor();
  await page.locator('[name=email]').fill(email);
  await page.locator('[name=password]').fill(password);
  await submit(page, "auth/login", 204);
  await page.waitForURL(root + "/" + locale + "/account");
}
async function register(page: Page, locale: Locale, role: "STUDENT" | "RESEARCHER") {
  const email = "pilot-" + randomUUID() + "@example.test";
  const password = randomBytes(24).toString("base64url");
  await page.goto(root + "/" + locale + "/auth/register");
  await page.locator('.auth-panel[data-auth-ready="true"]').waitFor();
  await page.locator('[name=email]').fill(email);
  await submit(page, "auth/register", 202);
  await page.getByRole("heading", { name: authCopy(locale).checkEmail }).waitFor();
  let link: string | undefined;
  for (let attempt = 0; attempt < 40 && !link; attempt++) {
    const response = await fetch(inbox + "/message?email=" + encodeURIComponent(email));
    assert.equal(response.status, 200);
    link = (await response.json()).link ?? undefined;
    if (!link) await delay(250);
  }
  assert.ok(link?.startsWith(root + "/" + locale + "/auth/verify#token="), "Received a localized verification link");
  try { await page.goto(link!); }
  catch { throw Error("The local verification link could not be opened."); }
  await page.locator('.auth-panel[data-auth-ready="true"]').waitFor();
  assert.equal(new URL(page.url()).hash, "");
  await page.locator('[name=name]').fill("Private pilot test " + role);
  await page.locator('[name=role]').selectOption(role);
  await page.locator('[name=password]').fill(password);
  await page.locator('[name=confirm]').fill(password);
  await submit(page, "auth/verify", 204);
  await page.waitForURL((url) => url.pathname.endsWith("/auth/login") && url.searchParams.get("done") === "verified");
  await signIn(page, locale, email, password);
  assert.ok((await page.context().cookies()).some((cookie) => cookie.name === sessionCookie && cookie.secure && cookie.httpOnly && cookie.sameSite === "Lax"));
  const me = await page.request.get(root + "/api/v1/me");
  assert.equal(me.status(), 200);
  const account = (await me.json()).data;
  assert.equal(account.memberKind, role);
  assert.ok(account.verifiedAt);
  return { id: account.id as string, email, password };
}

const api = (path: string) => root + "/api/v1/" + path;
async function get<T>(client: APIRequestContext, path: string) {
  const response = await client.get(api(path));
  assert.equal(response.status(), 200, path);
  return (await response.json()).data as T;
}
async function write(client: APIRequestContext, path: string, method: string, data?: unknown) {
  const { token } = await get<{ token: string }>(client, "auth/csrf");
  return client.fetch(api(path), { method, data, headers: { Origin: root, "X-CSRF-Token": token } });
}

test("isolated pilot: source records, live mail and member journeys, permissions, locales, analytics", { timeout: 300000 }, async (test) => {
  const db = createDb(database);
  const browser = await chromium.launch({ headless: true, executablePath: process.env.QA_CHROME_PATH });
  const newContext = (width = 1280) => browser.newContext({ viewport: { width, height: 900 }, ignoreHTTPSErrors: true, acceptDownloads: true });
  const visitor = await newContext();
  const reader = await newContext();
  const researcherUser = await newContext(390);
  try {
    const { works, institution, researcher, scope } = await seed(db);
    const [journal, related, conference] = works;
    const page = await reader.newPage();
    const second = await researcherUser.newPage();
    page.setDefaultTimeout(10000);
    second.setDefaultTimeout(10000);
    await mkdir(exportDir, { recursive: true });

    await test.test("two members register, verify by local mail, and log in from browser forms", async () => {
      const first = await register(page, "en", "STUDENT");
      const other = await register(second, "fa-AF", "RESEARCHER");
      assert.notEqual(first.id, other.id);
      await second.goto(root + "/ps-AF/auth/login");
      await signIn(second, "ps-AF", other.email, other.password);
      assert.equal((await get<{ id: string }>(second.request, "me")).id, other.id);
    });

    await test.test("publisher metadata, mixed directions, keyboard, and validation across six viewports", async () => {
      for (const locale of locales) for (const width of [390, 1280]) {
        const ctx = await newContext(width);
        try {
          const tab = await ctx.newPage();
          tab.setDefaultTimeout(10000);
          const c = discoveryCopy(locale);
          const base = root + "/" + locale;
          await tab.goto(base + "/institutions?q=" + encodeURIComponent("پوهنتون کابل"));
          await tab.locator('a[href$="/institutions/' + slug.institution + '"]').first().click();
          await tab.waitForURL(base + "/institutions/" + slug.institution);
          await tab.getByText("Pedagogy", { exact: true }).first().waitFor();
          assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth), locale + " institution " + width);
          await tab.goto(base + "/researchers?q=" + encodeURIComponent("ذاکر قاسمی"));
          await tab.locator('a[href$="/researchers/' + slug.researcher + '"]').first().click();
          await tab.waitForURL(base + "/researchers/" + slug.researcher);
          await tab.getByText(c.unverified, { exact: true }).first().waitFor();
          await tab.goto(base + "/search?q=" + encodeURIComponent(journal.title));
          await tab.locator('a[href$="/works/' + journal.slug + '"]').first().click();
          await tab.waitForURL(base + "/works/" + journal.slug);
          await tab.locator(".doi-link").waitFor();
          assert.equal(await tab.locator("html").getAttribute("lang"), locale);
          assert.equal(await tab.locator("html").getAttribute("dir"), locale === "en" ? "ltr" : "rtl");
          assert.equal(await tab.locator("h1 bdi").textContent(), locale === "en" ? journal.englishTitle : journal.title);
          if (locale === "en") assert.equal(await tab.locator(".alternate-title bdi").textContent(), journal.title);
          await tab.getByText(c.category, { exact: true }).first().waitFor();
          await tab.locator(".author-list").getByText(journal.authors[0].name, { exact: true }).first().waitFor();
          assert.equal(await tab.locator(".doi-link").getAttribute("dir"), "ltr");
          assert.equal(await tab.locator(".doi-link").textContent(), journal.doi);
          assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth), locale + " work " + width);
          const language = tab.locator(".language-trigger");
          await tab.waitForLoadState("networkidle");
          await language.press("Enter");
          await tab.locator(".language-menu[open]").waitFor();
          await tab.keyboard.press("Escape");
          await tab.locator(".language-menu[open]").waitFor({ state: "detached" });
          assert.ok(await language.evaluate((element) => document.activeElement === element));
          await language.press("Enter");
          const target = locales[(locales.indexOf(locale) + 1) % locales.length];
          await tab.locator('.language-options a[hreflang="' + target + '"]').press("Enter");
          await tab.waitForURL(root + "/" + target + "/works/" + journal.slug);
          await tab.goto(base + "/auth/login");
          await tab.locator('.auth-panel[data-auth-ready="true"]').waitFor();
          await tab.locator(".auth-form button[type=submit]").press("Enter");
          assert.equal(await tab.locator('[name=email]').evaluate((element) => (element as HTMLInputElement).validationMessage), problemCopy(locale, "required"));
        } finally { await ctx.close(); }
      }
      for (const work of works) {
        const details = await get<{ title: string; authors: { displayName: string }[]; sources: { originalUrl: string }[]; doi: string | null; citationMetrics: unknown[] }>(visitor.request, "works/" + work.workId);
        assert.equal(details.title, work.title);
        assert.deepEqual(details.authors.map(({ displayName }) => displayName), work.authors.map(({ name }) => name));
        assert.equal(details.doi, work.doi ?? null);
        assert.equal(details.sources[0].originalUrl, work.source);
        assert.deepEqual(details.citationMetrics, []);
      }
    });

    let collection = "";
    await test.test("bookmarks, collection, reading history, four clipboard styles and two browser downloads", async () => {
      const conferenceParts: Record<string, [string, string]> = {
        apa: ["Buolamwini, J., & Gebru, T. (2018).", "In S. A. Friedler & C. Wilson (Eds.), " + conference.venue + " (Vol. 81, pp. 77–91). PMLR."],
        ieee: ["J. Buolamwini and T. Gebru,", "in " + conference.venue + ", vol. 81, S. A. Friedler and C. Wilson, Eds., PMLR, 2018, pp. 77–91."],
        mla: ["Buolamwini, Joy, and Timnit Gebru.", "edited by Sorelle A. Friedler and Christo Wilson, vol. 81, PMLR, 2018, pp. 77–91"],
        chicago: ["Buolamwini, Joy, and Timnit Gebru.", "In " + conference.venue + ", edited by Sorelle A. Friedler and Christo Wilson, Proceedings of Machine Learning Research 81, PMLR, 2018."],
      };
      const journalStarts: Record<string, [string, string]> = {
        apa: ["قاسمی, ذ., & طاهر, م. (2025).", "رضایی, م., سادات, س. ا., & انوری, ع. (2025)."],
        ieee: ["ذ. قاسمی and م. طاهر,", "م. رضایی, س. ا. سادات, and ع. انوری,"],
        mla: ["قاسمی, ذاکر, and محمدطاهر طاهر.", "رضایی, مصطفی, et al."],
        chicago: ["قاسمی, ذاکر, and محمدطاهر طاهر.", "رضایی, مصطفی, سید الیاس سادات, and عبدالراشد انوری."],
      };
      const c = discoveryCopy("en");
      const m = t("en");
      await reader.grantPermissions(["clipboard-read", "clipboard-write"], { origin: root });
      await page.goto(root + "/en/account/library?tab=collections");
      await page.getByLabel(c.collectionName).fill("Verified pilot reading");
      await page.getByRole("button", { name: c.create }).click();
      await page.waitForURL(/tab=collections&id=/);
      collection = new URL(page.url()).searchParams.get("id") ?? "";
      assert.ok(collection);
      for (const [index, paper] of [journal, conference, related].entries()) {
        await page.goto(root + "/en/works/" + paper.slug);
        await page.locator(".save-control button:not([disabled])").waitFor();
        if (index === 0) {
          const bookmark = page.locator(".work-actions button[aria-pressed=false]").first();
          const response = page.waitForResponse((reply) => reply.request().method() === "PUT" && reply.url().includes("/me/bookmarks/"));
          await bookmark.click();
          assert.equal((await response).status(), 204);
          await page.locator(".work-actions button[aria-pressed=true]").first().waitFor();
          const readResponse = page.waitForResponse((reply) => reply.request().method() === "PUT" && reply.url().includes("/me/reading-history/"));
          await page.getByRole("button", { name: c.addHistory }).click();
          assert.equal((await readResponse).status(), 204);
        }
        if (paper !== related) {
          await page.getByRole("button", { name: c.addCollection, exact: true }).click();
          await page.locator('.collection-inline select[name="collection"]').selectOption(collection);
          await page.locator(".collection-inline").getByRole("button", { name: c.addCollection }).click();
          await page.locator(".collection-picker").getByRole("status").filter({ hasText: c.saved }).waitFor();
        }
        await page.getByRole("button", { name: m.cite }).click();
        for (const [format, label] of [["apa", "APA 7"], ["ieee", "IEEE"], ["mla", "MLA 9"], ["chicago", "Chicago"]]) {
          const result = await get<{ text: string; missing: string[] }>(visitor.request, "works/" + paper.workId + "/citation?format=" + format);
          await page.getByLabel(label, { exact: true }).check();
          await page.getByRole("dialog").getByRole("button", { name: m.copy }).click();
          await page.getByRole("dialog").getByRole("status").filter({ hasText: m.copied }).waitFor();
          assert.equal(await page.evaluate(() => navigator.clipboard.readText()), result.text);
          assert.ok(result.text.includes(paper.title) && result.text.includes(paper.venue) && result.text.includes(String(paper.year)));
          assert.ok(result.text.includes(paper.doi ?? paper.source));
          assert.deepEqual(result.missing, paper === conference ? ["doi"] : []);
          if (paper === conference) {
            const [byline, container] = conferenceParts[format];
            assert.ok(result.text.startsWith(byline) && result.text.includes(container), format + " proceedings structure");
          } else {
            assert.ok(result.text.startsWith(journalStarts[format][paper === journal ? 0 : 1]), format + " journal byline");
            assert.ok(result.text.includes(paper.pages.join("–")), format + " journal page range");
          }
        }
        for (const [label, extension] of [["BibTeX", "bib"], ["RIS", "ris"]]) {
          await page.getByLabel(label, { exact: true }).check();
          const download = page.waitForEvent("download");
          await page.getByRole("dialog").getByRole("button", { name: m.download }).click();
          const file = await download;
          assert.equal(file.suggestedFilename(), paper.slug + "." + extension);
          await file.saveAs(join(exportDir, file.suggestedFilename()));
        }
        await page.keyboard.press("Escape");
      }
      for (const tab of ["history", "bookmarks", "collections&id=" + collection]) {
        await page.goto(root + "/en/account/library?tab=" + tab);
        await page.locator('a[href$="/works/' + journal.slug + '"]').first().waitFor();
      }
      for (const [format, extension] of [["bibtex", "bib"], ["ris", "ris"]]) {
        const download = page.waitForEvent("download");
        await page.locator('a[href$="/export?format=' + format + '"]').click();
        const file = await download;
        assert.equal(file.suggestedFilename(), "afghanscholar-collection." + extension);
        await file.saveAs(join(exportDir, file.suggestedFilename()));
      }
    });

    await test.test("private library and citation actions are usable in every locale on desktop and mobile", async () => {
      const storageState = await reader.storageState();
      for (const locale of locales) for (const width of [390, 1280]) {
        const c = discoveryCopy(locale);
        const m = t(locale);
        const context = await browser.newContext({ storageState, ignoreHTTPSErrors: true, viewport: { width, height: 900 } });
        try {
          const tab = await context.newPage();
          tab.setDefaultTimeout(10000);
          const library = root + "/" + locale + "/account/library";
          await tab.goto(library);
          for (const label of [c.bookmarks, c.history, c.collections, c.recommendation]) {
            await tab.getByRole("navigation", { name: m.library }).getByRole("link", { name: label, exact: true }).waitFor();
          }
          await tab.goto(library + "?tab=history");
          await tab.locator('a[href$="/works/' + journal.slug + '"]').first().waitFor();
          await tab.goto(library + "?tab=collections&id=" + collection);
          await tab.locator('a[href$="/export?format=bibtex"]').waitFor();
          await tab.locator('a[href$="/export?format=ris"]').waitFor();
          assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth), locale + " library " + width);
          await tab.goto(root + "/" + locale + "/works/" + conference.slug);
          await tab.locator(".save-control button:not([disabled])").waitFor();
          await tab.getByRole("button", { name: m.cite }).press("Enter");
          const dialog = tab.getByRole("dialog");
          await dialog.getByRole("button", { name: m.copy }).waitFor();
          await dialog.getByText(c.missingDoi, { exact: true }).waitFor();
          await tab.keyboard.press("Escape");
          await dialog.waitFor({ state: "hidden" });
          await tab.getByRole("button", { name: c.addCollection, exact: true }).press("Enter");
          await tab.locator(".collection-inline select").waitFor();
        } finally { await context.close(); }
      }
    });

    await test.test("private data ownership, CSRF and evidence-backed discovery", async () => {
      const routes = ["me/reading-history", "me/bookmarks", "me/collections", "me/recommendations?seed=bookmarks"];
      for (const path of routes) {
        assert.equal((await visitor.request.get(api(path))).status(), 401);
        assert.deepEqual(await get(researcherUser.request, path), []);
      }
      for (const path of ["me/collections/" + collection, "me/collections/" + collection + "/export?format=bibtex",
        "me/collections/" + collection + "/export?format=ris"]) {
        assert.equal((await visitor.request.get(api(path))).status(), 401);
        assert.equal((await researcherUser.request.get(api(path))).status(), 404);
        assert.equal((await reader.request.get(api(path))).status(), 200);
      }
      assert.equal((await write(researcherUser.request, "me/collections/" + collection + "/works/" + journal.workId, "DELETE")).status(), 404);
      assert.equal((await reader.request.delete(api("me/reading-history"), { headers: { Origin: root } })).status(), 403);
      assert.equal((await write(researcherUser.request, "me/reading-history", "DELETE")).status(), 204);
      assert.deepEqual((await get<{ workId: string }[]>(reader.request, "me/reading-history")).map(({ workId }) => workId), [journal.workId]);
      for (const [client, path] of [
        [visitor.request, "works/" + journal.workId + "/recommendations"],
        [reader.request, "me/recommendations?seed=bookmarks"],
        [reader.request, "me/recommendations?seed=reading-history"],
      ] as const) {
        const results = await get<{ work: { slug: string }; reasons: string[] }[]>(client, path);
        assert.deepEqual(results.map(({ work, reasons }) => [work.slug, reasons]), [[related.slug, ["category"]]]);
      }
      assert.deepEqual(await get(researcherUser.request, "me/recommendations?seed=reading-history&userId=other"), []);
      const analytics = await get<{ total: number; undated: number; citations: unknown[]; years: { year: number; count: number }[] }>(visitor.request, "analytics");
      assert.equal(analytics.total, 3);
      assert.equal(analytics.undated, 0);
      assert.deepEqual(analytics.years, [{ year: 2018, count: 1 }, { year: 2025, count: 2 }]);
      assert.deepEqual(analytics.citations, []);
      for (const locale of locales) {
        const c = discoveryCopy(locale);
        await second.goto(root + "/" + locale + "/analytics");
        await second.getByText(c.scope, { exact: true }).waitFor();
        await second.getByText(c.citationUnavailable, { exact: true }).waitFor();
        assert.ok(await second.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      }
    });

    await test.test("administrative roles, MFA step-up and audited verification", async () => {
      const [university, profile] = await Promise.all([
        db.institution.findUniqueOrThrow({ where: { id: institution.id } }),
        db.researcher.findUniqueOrThrow({ where: { id: researcher.id } }),
      ]);
      const universityPath = "admin/institutions/" + institution.id;
      const profilePath = "admin/researchers/" + researcher.id;
      const universityPayload = { status: "VERIFIED", note: "Pilot authorization check", updatedAt: university.updatedAt.toISOString() };
      const profilePayload = { verified: true, note: "Pilot authorization check", updatedAt: profile.updatedAt.toISOString() };
      for (const client of [reader.request, researcherUser.request]) {
        assert.equal((await write(client, universityPath, "PUT", universityPayload)).status(), 403);
        assert.equal((await write(client, profilePath, "PUT", profilePayload)).status(), 403);
      }
      assert.equal((await visitor.request.put(api(universityPath), { data: universityPayload })).status(), 401);
      for (const role of ["MODERATOR", "CURATOR", "INSTITUTION_ADMIN", "ADMIN"] as const) {
        const { id } = await registerVerifiedUser(db, "pilot-" + role.toLowerCase() + "-" + randomUUID() + "@example.test");
        const global = role === "ADMIN" || role === "MODERATOR";
        await grantRole(db, { userId: id, roleKey: role, institutionId: global ? undefined : scope.id });
        const staff = await newContext();
        try {
          const session = await issueVerifiedSession(db, id, new Date());
          await staff.addCookies([{ name: sessionCookie, value: session.token, url: root + "/", secure: true, httpOnly: true }]);
          const client = staff.request;
          assert.equal((await client.get(api("admin/works/" + journal.workId))).status(), global ? 200 : 403, role);
          assert.equal((await client.get(api("me/collections/" + collection + "/export?format=bibtex"))).status(), 404);
          assert.deepEqual(await get(client, "me/reading-history"), []);
          assert.deepEqual(await get(client, "me/recommendations"), []);
          if (role === "ADMIN") {
            const stale = await issueVerifiedSession(db, id);
            await staff.addCookies([{ name: sessionCookie, value: stale.token, url: root + "/", secure: true, httpOnly: true }]);
            assert.equal((await write(client, profilePath, "PUT", profilePayload)).status(), 403);
            await staff.addCookies([{ name: sessionCookie, value: session.token, url: root + "/", secure: true, httpOnly: true }]);
          }
          const expected = role === "ADMIN" ? 204 : 403;
          assert.equal((await write(client, universityPath, "PUT", universityPayload)).status(), expected, role);
          const profileExpected = global ? 204 : 403;
          assert.equal((await write(client, profilePath, "PUT", profilePayload)).status(), profileExpected, role);
          if (role === "MODERATOR") {
            const audit = await db.auditEvent.findFirst({ where: { actorId: id, targetId: researcher.id, action: "researcher.verify" } });
            assert.ok(audit);
            await db.researcher.update({ where: { id: researcher.id }, data: { verifiedAt: null, updatedAt: profile.updatedAt } });
          }
          if (role === "ADMIN") {
            assert.equal((await write(client, profilePath, "PUT", profilePayload)).status(), 412);
            const audits = await db.auditEvent.findMany({ where: { actorId: id }, select: { action: true }, orderBy: { action: "asc" } });
            assert.deepEqual(audits.map(({ action }) => action), ["institution.verified", "researcher.verify"]);
          }
        } finally { await staff.close(); }
      }
      assert.equal((await db.institution.findUniqueOrThrow({ where: { id: institution.id } })).status, "VERIFIED");
      assert.ok((await db.researcher.findUniqueOrThrow({ where: { id: researcher.id } })).verifiedAt);
      assert.equal((await write(reader.request, "auth/session", "DELETE")).status(), 204);
      assert.equal((await reader.request.get(api("me"))).status(), 401);
      assert.equal((await researcherUser.request.get(api("me"))).status(), 200);
    });
  } finally {
    await browser.close();
    await db.$disconnect();
  }
});
