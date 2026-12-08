import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { cpSync, mkdirSync, readFileSync } from "node:fs";
import { request } from "node:http";
import { createServer } from "node:https";
import { createServer as netServer } from "node:net";
import { test } from "node:test";
import { chromium } from "playwright";
import { createDb } from "../src/server/db";
import { createDepartment, createInstitution, createResearcher, createSource, createWork } from "../src/server/catalog-write";
import { issueVerifiedSession, registerVerifiedUser, sessionCookie } from "../src/server/identity";
import { discoveryCopy } from "../src/lib/discovery-copy";
import { t, locales } from "../src/lib/i18n";
import { problemCopy } from "../src/lib/problem-copy";

const database = process.env.TEST_DATABASE_URL;
const keyFile = process.env.QA_TLS_KEY;
const certFile = process.env.QA_TLS_CERT;
const build = process.env.NEXT_PILOT_DIST_DIR === ".next-pilot" ? ".next-pilot" : ".next";
const standalone = build + "/standalone";
if (!database || !new URL(database).pathname.endsWith("_test") || !keyFile || !certFile) {
  throw Error("Set an isolated TEST_DATABASE_URL and the QA_TLS_KEY and QA_TLS_CERT paths for localhost.");
}

test("production browser routes in English, Dari and Pashto and private library tools", async () => {
  const unique = randomUUID().slice(0, 8);
  const probe = netServer();
  probe.listen(0, "127.0.0.1");
  await once(probe, "listening");
  const reserved = probe.address();
  assert(reserved && typeof reserved !== "string");
  const upstream = "http://127.0.0.1:" + reserved.port;
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  const db = createDb(database);
  const title = "د اوبو څېړنه " + unique;
  const slug = "browser-catalog-" + unique;
  const institution = await createInstitution(db, { slug: "browser-campus-" + unique, displayName: "Browser Campus " + unique,
    description: "Campus profile fixture", country: "AF", isPublic: true });
  const researcher = await createResearcher(db, { slug: "browser-author-" + unique, displayName: "لیلا احمدی " + unique,
    publicBio: "Researcher profile fixture", isPublic: true });
  const department = await createDepartment(db, { institutionId: institution.id, slug: "water-resources", name: "Water Resources" });
  const source = await createSource(db, { slug, name: "Browser QA fixture", kind: "MANUAL", enabled: true });
  const work = await createWork(db, { slug, type: "ARTICLE", title, language: "ps-AF", summary: "Browser test abstract.",
    venue: "Browser test journal", doi: "10.1000/" + unique, publicationDate: { year: 2025 },
    authors: [{ name: "لیلا احمدی", researcherId: researcher.id, affiliations: [{ institutionId: institution.id, departmentId: department.id }] }], source: { sourceId: source.id, externalRecordId: unique }, publish: true });
  const user = await registerVerifiedUser(db, slug + "@example.test");
  const token = (await issueVerifiedSession(db, user.id)).token;

  mkdirSync(standalone + "/" + build, { recursive: true });
  cpSync(build + "/static", standalone + "/" + build + "/static", { recursive: true });
  cpSync("public", standalone + "/public", { recursive: true });
  const proxy = createServer({ key: readFileSync(keyFile), cert: readFileSync(certFile) }, (incoming, outgoing) => {
    function badGateway() {
      if (outgoing.destroyed || outgoing.writableEnded) return;
      if (!outgoing.headersSent) outgoing.writeHead(502);
      outgoing.end();
    }
    const forward = request(upstream + incoming.url, { method: incoming.method, headers: { ...incoming.headers, "x-forwarded-proto": "https" } }, (response) => {
      response.on("error", badGateway);
      if (outgoing.destroyed || outgoing.writableEnded || outgoing.headersSent) { response.resume(); return; }
      outgoing.writeHead(response.statusCode ?? 502, response.headers);
      response.pipe(outgoing);
    });
    forward.on("error", badGateway);
    outgoing.on("close", () => { if (!outgoing.writableEnded) forward.destroy(); });
    incoming.pipe(forward);
  });
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  const listener = proxy.address();
  assert(listener && typeof listener !== "string");
  const root = "https://localhost:" + listener.port;
  const next = spawn(process.execPath, [standalone + "/server.js"], {
    stdio: ["ignore", "inherit", "inherit"], windowsHide: true,
    env: { ...process.env, NODE_ENV: "production", HOSTNAME: "127.0.0.1", PORT: String(reserved.port), DATABASE_URL: database,
      APP_ORIGIN: root, API_CURSOR_SECRET: "browser-cursor-key-test-only-value" },
  });
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    let running = false;
    for (let attempt = 0; attempt < 35; attempt++) {
      if (next.exitCode !== null) throw Error("Preview failed to start");
      if ((await fetch(upstream + "/api/v1/health/ready").catch(() => null))?.ok) { running = true; break; }
      await new Promise((ready) => setTimeout(ready, 350));
    }
    assert(running, "The isolated preview became ready");
    browser = await chromium.launch({ headless: true, executablePath: process.env.QA_CHROME_PATH });
    for (const locale of locales) for (const width of [390, 768, 1280]) {
      const ctx = await browser.newContext({ viewport: { width, height: 900 }, ignoreHTTPSErrors: true });
      const page = await ctx.newPage();
      page.setDefaultTimeout(10000);
      const issues: string[] = [];
      page.on("pageerror", (error) => issues.push(error.message));
      page.on("console", (message) => { if (/content security policy/i.test(message.text()) && message.type() === "error") issues.push(message.text()); });
      const c = discoveryCopy(locale);
      const response = await page.goto(root + "/" + locale + "/search?q=" + encodeURIComponent(title));
      assert.equal(response?.status(), 200);
      assert.match((await response?.allHeaders())?.["content-security-policy"] ?? "", /script-src[^;]*'nonce-/);
      assert.equal(await page.locator("html").getAttribute("lang"), locale);
      assert.equal(await page.locator("html").getAttribute("dir"), locale === "en" ? "ltr" : "rtl");
      await page.getByRole("link", { name: title, exact: true }).first().waitFor();
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "search width " + locale + "/" + width);

      const trigger = page.locator(".language-trigger");
      await page.waitForLoadState("networkidle");
      await trigger.press("Enter");
      await page.locator(".language-menu[open]").waitFor();
      await page.keyboard.press("Escape");
      await page.locator(".language-menu[open]").waitFor({ state: "detached" });
      assert(await trigger.evaluate((element) => document.activeElement === element));
      await trigger.press("Enter");
      const target = locales[(locales.indexOf(locale) + 1) % locales.length];
      await page.locator('.language-options a[hreflang="' + target + '"]').click();
      await page.waitForURL((url) => url.pathname === "/" + target + "/search" && url.searchParams.get("q") === title);

      await page.goto(root + "/" + locale + "/institutions");
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "directory width " + locale + "/" + width);
      await page.goto(root + "/" + locale + "/institutions/" + institution.slug);
      await page.getByText("Campus profile fixture", { exact: true }).waitFor();
      await page.getByText("Water Resources", { exact: true }).waitFor();
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "university width " + locale + "/" + width);
      await page.goto(root + "/" + locale + "/researchers/" + researcher.slug);
      await page.getByText("Researcher profile fixture", { exact: true }).waitFor();
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "researcher width " + locale + "/" + width);
      await page.goto(root + "/" + locale + "/analytics");
      await page.getByRole("heading", { name: c.analytics }).waitFor();
      await page.locator(".recharts-surface").first().waitFor();
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "analytics width " + locale + "/" + width);
      await page.goto(root + "/" + locale + "/auth/login");
      const email = page.locator('input[name="email"]');
      await page.locator(".auth-form button[type=submit]").click();
      assert.equal(await email.evaluate((input) => (input as HTMLInputElement).validationMessage), problemCopy(locale, "required"));
      assert.deepEqual(issues, []);
      await ctx.close();
    }
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, acceptDownloads: true });
    await ctx.addCookies([{ name: sessionCookie, value: token, url: root + "/", secure: true, httpOnly: true }]);
    await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: root });
    const page = await ctx.newPage();
    await page.goto(root + "/en/account/library?tab=collections");
    await page.getByLabel("Collection name").fill("Browser papers " + unique);
    await page.getByRole("button", { name: "Create collection" }).click();
    await page.waitForURL(/tab=collections&id=/);
    await page.goto(root + "/en/works/" + slug);
    await page.getByRole("button", { name: "Record as read" }).click();
    await page.getByRole("button", { name: "Add to collection", exact: true }).click();
    await page.getByLabel("Collections").selectOption({ label: "Browser papers " + unique });
    await page.locator(".collection-picker").getByRole("button", { name: "Add to collection", exact: true }).last().click();
    await page.locator(".collection-picker").getByRole("status").filter({ hasText: "Saved" }).waitFor();
    await page.getByRole("button", { name: "Share publication link" }).click();
    await page.getByRole("dialog").getByRole("button", { name: t("en").copy }).click();
    await page.getByRole("dialog").getByRole("status").filter({ hasText: t("en").copied }).waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), root + "/en/works/" + slug);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: t("en").cite }).click();
    for (const [label, ext] of [["RIS", ".ris"], ["BibTeX", ".bib"]]) {
      await page.getByLabel(label, { exact: true }).check();
      const downloadEvent = page.waitForEvent("download");
      await page.getByRole("dialog").getByRole("button", { name: t("en").download }).click();
      const download = await downloadEvent;
      assert.equal(download.suggestedFilename(), slug + ext);
      assert.match(readFileSync(await download.path(), "utf8"), /لیلا احمدی/);
    }
    assert.equal(await db.bookmark.count({ where: { userId: user.id, workId: work.id } }), 1);
    assert.equal(await db.readingHistory.count({ where: { userId: user.id, workId: work.id } }), 1);
  } finally {
    await browser?.close();
    await new Promise<void>((resolve) => {
      proxy.close(() => resolve());
      proxy.closeAllConnections();
    });
    if (next.exitCode === null) {
      const exited = once(next, "exit");
      next.kill();
      await exited;
    }
    await db.$disconnect();
  }
});
