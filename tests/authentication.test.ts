import "dotenv/config";
import assert from "node:assert/strict";
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { test } from "node:test";
import { createServer } from "node:net";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { URI, TOTP } from "otpauth";
import { NextRequest } from "next/server";
import { GET, POST, PUT, DELETE } from "../src/app/api/v1/[...segments]/route";
import { enrollAdministrator } from "../src/server/admin-enrollment";
import { deliverAuthMail, smtpSender, type AuthMessage } from "../src/server/auth-mail";
import { createDb, getDb } from "../src/server/db";
import { authenticate, sessionCookie } from "../src/server/identity";
import { publishedMemberProfile } from "../src/server/member-profile";
import { sha256 } from "../src/server/validation";

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith("_test")) throw new Error("Use a migrated disposable _test database.");
process.env.DATABASE_URL = url;
process.env.APP_ORIGIN = "https://afghanscholar.test";
process.env.AUTH_ENCRYPTION_KEY = "aa".repeat(32);
const origin = process.env.APP_ORIGIN;
const db = createDb(url);
const suffix = randomUUID().slice(0, 12);
const firstPassword = "A blue window above the library";
const nextPassword = "A silver moon above the library";
const baseOrcid = String(randomInt(1_000_000_000, 9_999_999_999)).padStart(15, "0");
const orcidChecksum = (12 - [...baseOrcid].reduce((n, digit) => (n + Number(digit)) * 2, 0) % 11) % 11;
const testOrcid = (baseOrcid + (orcidChecksum === 10 ? "X" : orcidChecksum)).match(/.{4}/g)!.join("-");

const call = (method: "POST" | "GET" | "PUT" | "DELETE", path: string, options: {
  body?: unknown; token?: string; csrf?: string; from?: string;
} = {}) => {
  const headers = new Headers();
  if (options.body !== undefined) headers.set("content-type", "application/json");
  if (options.token) headers.set("cookie", sessionCookie + "=" + options.token);
  if (options.csrf) headers.set("X-CSRF-Token", options.csrf);
  if (method !== "GET") headers.set("origin", options.from ?? origin);
  const request = new NextRequest(origin + "/api/v1/" + path, {
    method, headers, body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  return { GET, POST, PUT, DELETE }[method](request, { params: Promise.resolve({ segments: path.split("?")[0].split("/") }) });
};
const body = (method: "POST" | "PUT", path: string, value: unknown) => call(method, path, { body: value });

async function sentLink(email: string) {
  const captured: AuthMessage[] = [];
  for (let i = 0; i < 50 && await deliverAuthMail(db, async (message) => { captured.push(message); }); i++) { /* drain the test outbox */ }
  const message = captured.find(({ to }) => to === email);
  assert(message, "The queued mail must be deliverable");
  const match = /(#token=)([\w-]{43})/.exec(message.text);
  assert(match);
  assert(match[2]);
  assert(!message.text.includes(firstPassword));
  return match[2];
}

async function login(email: string, password: string, code?: string, oldToken?: string) {
  return call("POST", "auth/login", { body: { email, password, code }, token: oldToken });
}

function cookie(response: Response) {
  const value = response.headers.get("set-cookie") ?? "";
  assert.match(value, /HttpOnly/i);
  assert.match(value, /Secure/i);
  assert.match(value, /SameSite=lax/i);
  const token = /^[^=]+=([\w-]{43});/.exec(value)?.[1];
  assert(token);
  return token;
}

async function csrf(token: string) {
  const response = await call("GET", "auth/csrf", { token });
  assert.equal(response.status, 200);
  return (await response.json()).data.token as string;
}

async function register(email: string, role: "STUDENT" | "RESEARCHER") {
  assert.equal((await body("POST", "auth/register", { email })).status, 202);
  const token = await sentLink(email);
  const response = await body("POST", "auth/verify", { token, password: firstPassword, displayName: "Original Name", role });
  assert.equal(response.status, 204, await response.text());
}

test("registration, verification, profile ownership, logout, reset and administrator MFA", async () => {
  try {
    const student = "student-" + suffix + "@example.test";
    const researcher = "researcher-" + suffix + "@example.test";
    const email = { email: student, locale: "fa-AF" };
    assert.equal((await call("POST", "auth/register", { body: email, from: "https://other.test" })).status, 403);
    assert.equal((await body("POST", "auth/register", { ...email, role: "ADMIN" })).status, 422);
    assert.equal((await body("POST", "auth/register", email)).status, 202);
    assert.equal(await db.user.count({ where: { normalizedEmail: student } }), 0);
    assert.equal((await login(student, firstPassword)).status, 401);
    const firstLink = await sentLink(student);
    assert(await db.accountToken.findUnique({ where: { digest: sha256(firstLink) } }));
    assert.equal(await db.accountToken.findUnique({ where: { digest: firstLink } }), null);
    const registration = { token: firstLink, password: firstPassword, displayName: "Student Name", role: "STUDENT" };
    assert.equal((await body("POST", "auth/verify", { ...registration, role: "ADMIN" })).status, 422);
    assert.equal((await body("POST", "auth/verify", { ...registration, password: "short" })).status, 422);
    const replay = await Promise.all([body("POST", "auth/verify", registration), body("POST", "auth/verify", registration)]);
    assert.deepEqual(replay.map(({ status }) => status).sort(), [204, 400]);
    const stored = await db.user.findUniqueOrThrow({ where: { normalizedEmail: student } });
    assert.match(stored.passwordHash ?? "", /^scrypt-v1\$/);
    assert.equal(stored.memberKind, "STUDENT");
    assert(stored.verifiedAt);
    assert(!stored.passwordHash?.includes(firstPassword));

    const signedIn = await login(student.toUpperCase(), firstPassword);
    assert.equal(signedIn.status, 204, await signedIn.clone().text());
    const beforeRotate = cookie(signedIn);
    const studentToken = cookie(await login(student, firstPassword, undefined, beforeRotate));
    assert.equal((await call("GET", "me", { token: beforeRotate })).status, 401);
    const guard = await csrf(studentToken);
    const viewer = await call("GET", "me", { token: studentToken });
    assert.equal(viewer.status, 200);
    assert(!JSON.stringify(await viewer.json()).includes(stored.passwordHash!));
    assert.equal((await call("PUT", "me/profile", { token: studentToken, body: { displayName: "Changed Name" } })).status, 403);
    assert.equal((await call("PUT", "me/profile", { token: studentToken, csrf: guard, body: { displayName: "Changed Name", role: "ADMIN" } })).status, 422);
    assert.equal((await call("PUT", "me/profile", { token: studentToken, csrf: guard, body: { displayName: "Changed Name" } })).status, 200);
    assert.equal((await call("GET", "me/researcher-profile", { token: studentToken })).status, 403);
    assert.equal((await call("GET", "admin/works/" + randomUUID(), { token: studentToken })).status, 403);

    await register(researcher, "RESEARCHER");
    const researcherToken = cookie(await login(researcher, firstPassword));
    const researcherCsrf = await csrf(researcherToken);
    const institution = await db.institution.create({ data: { slug: "auth-university-" + suffix, displayName: "Example University",
      normalizedName: "example university", country: "AF", isPublic: true } });
    const department = await db.department.create({ data: { institutionId: institution.id, slug: "computing", name: "Computing", normalizedName: "computing" } });
    const profile = { displayName: "Sample Researcher", biography: "Studies inclusive learning.", institutionId: institution.id,
      departmentId: department.id, interests: ["Education", "Education"], orcid: testOrcid,
      publications: [{ label: "Published article", url: "https://example.org/article" }],
      links: [{ label: "Lab", url: "https://example.org/lab" }], isPublic: false };
    const save = (value: unknown) => call("PUT", "me/researcher-profile", { token: researcherToken, csrf: researcherCsrf, body: value });
    assert.equal((await save({ ...profile, departmentId: randomUUID() })).status, 422);
    assert.equal((await save({ ...profile, links: [{ label: "Invalid", url: "javascript:alert(1)" }] })).status, 422);
    assert.equal((await save({ ...profile, ownerId: stored.id })).status, 422);
    const saved = await save(profile);
    assert.equal(saved.status, 200, await saved.clone().text());
    const { slug } = (await saved.json()).data;
    assert.match(slug, /^profile-/);
    await assert.rejects(() => publishedMemberProfile(db, slug));
    await save({ ...profile, isPublic: true });
    const published = await publishedMemberProfile(db, slug);
    assert.equal(published.department, "Computing");
    assert.deepEqual(published.interests, ["Education"]);
    assert.equal(published.publications.length, 1);
    assert(!JSON.stringify(published).includes(researcher));

    const adminUri = await enrollAdministrator(db, student);
    assert.equal((await call("GET", "me", { token: studentToken })).status, 401);
    assert.equal((await login(student, firstPassword)).status, 401);
    const totp = URI.parse(adminUri);
    assert(totp instanceof TOTP);
    const code = totp.generate();
    const administratorToken = cookie(await login(student, firstPassword, code));
    assert((await authenticate(db, administratorToken)).mfaVerifiedAt);
    assert.equal((await call("GET", "admin/works/" + randomUUID(), { token: administratorToken })).status, 404);
    assert.equal((await login(student, firstPassword, code)).status, 401);
    assert.equal((await body("POST", "auth/forgot", { email: researcher })).status, 202);
    assert.equal((await body("POST", "auth/forgot", { email: "unknown-" + suffix + "@example.test" })).status, 202);
    const recovery = await sentLink(researcher);
    assert.equal((await body("POST", "auth/reset", { token: recovery, password: nextPassword })).status, 204);
    assert.equal((await body("POST", "auth/reset", { token: recovery, password: firstPassword })).status, 400);
    assert.equal((await call("GET", "me", { token: researcherToken })).status, 401);
    assert.equal((await login(researcher, firstPassword)).status, 401);
    const replacement = cookie(await login(researcher, nextPassword));
    const own = await call("GET", "me/researcher-profile", { token: replacement });
    assert.equal((await own.json()).data.slug, slug);
    const logout = await call("DELETE", "auth/session", { token: replacement, csrf: await csrf(replacement) });
    assert.equal(logout.status, 204);
    assert.match(logout.headers.get("set-cookie") || "", /Max-Age=0/i);
    assert.equal((await call("GET", "me", { token: replacement })).status, 401);

    const expired = randomBytes(32).toString("base64url");
    await db.accountToken.create({ data: { digest: sha256(expired), email: researcher,
      purpose: "RESET_PASSWORD", expiresAt: new Date(Date.now() - 1000) } });
    assert.equal((await body("POST", "auth/reset", { token: expired, password: nextPassword })).status, 400);
    const result = await call("GET", "researchers?q=Sample%20Researcher");
    assert((await result.json()).data.some((item: { slug: string }) => item.slug === slug));
  } finally {
    await Promise.all([db.$disconnect(), getDb().$disconnect()]);
  }
});

test("SMTP transport hands a message to a controlled local relay", async () => {
  const lines: string[] = [];
  const server = createServer((socket) => {
    let data = false;
    socket.write("220 localhost test SMTP\r\n");
    const reader = createInterface({ input: socket, crlfDelay: Infinity });
    reader.on("line", (line) => {
      if (data && line !== ".") { lines.push(line); return; }
      if (line === ".") { data = false; socket.write("250 accepted\r\n"); }
      else if (line === "DATA") { data = true; socket.write("354 enter data\r\n"); }
      else if (line === "QUIT") socket.end("221 goodbye\r\n");
      else socket.write("250 accepted\r\n");
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  process.env.AUTH_SMTP_URL = "smtp://127.0.0.1:" + address.port;
  process.env.AUTH_MAIL_FROM = "AfghanScholar <sender@example.test>";
  try {
    const info = await smtpSender()({ to: "recipient@example.test", subject: "Verify your email", text: "Test delivery only." });
    assert.deepEqual(info.accepted, ["recipient@example.test"]);
    assert(lines.some((line) => line.includes("Test delivery only.")));
  } finally {
    server.close();
    await once(server, "close");
  }
});
