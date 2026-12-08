import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { PDFDocument } from "pdf-lib";
import { GET, POST, PUT } from "../src/app/api/v1/[...segments]/route";
import { findPublicWork } from "../src/server/catalog-read";
import { createDb, getDb } from "../src/server/db";
import { AppError } from "../src/server/errors";
import { csrfToken } from "../src/server/http";
import { authenticate, grantRole, issueVerifiedSession, registerVerifiedUser, sessionCookie } from "../src/server/identity";
import { registerPaperDoi } from "../src/server/papers/doi";
import { pdfResponse, publicPdf, storeSubmissionPdf, submissionPdf, validatePdf } from "../src/server/papers/pdf";
import { editSubmission, getSubmission, listSubmissions, openSubmission, paperForRevision, publishExternalDraft,
  reviewSubmission, submitPaper } from "../src/server/papers/workflow";
import { importExternalWork, providerCatalog } from "../src/server/providers/service";
import type { ExternalWork, ProviderId } from "../src/server/providers/types";
import { searchWorks } from "../src/server/search";

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith("_test")) throw Error("Point TEST_DATABASE_URL at an isolated database ending in _test.");
process.env.DATABASE_URL = url;
process.env.API_CURSOR_SECRET = "paper-integration-test-cursor-key-only";
process.env.APP_ORIGIN = "https://afghanscholar.test";
const rejected = (status: number) => (error: unknown) => error instanceof AppError && error.status === status;
const scan = async () => {};

test("paper lifecycle and provider persistence in PostgreSQL", async () => {
  const db = createDb(url);
  const key = randomUUID().split("-")[0];
  let workId: string | undefined;
  let pdfId: string | undefined;
  try {
    async function account(name: string, kind: "STUDENT" | "RESEARCHER", admin = false) {
      const user = await registerVerifiedUser(db, name + key + "@example.test");
      await db.user.update({ where: { id: user.id }, data: { memberKind: kind, displayName: name } });
      if (admin) await grantRole(db, { roleKey: "ADMIN", userId: user.id });
      const session = await issueVerifiedSession(db, user.id, admin ? new Date() : undefined);
      return { actor: await authenticate(db, session.token), token: session.token };
    }
    const [author, stranger, student, reviewer] = await Promise.all([
      account("Author", "RESEARCHER"), account("Stranger", "RESEARCHER"),
      account("Student", "STUDENT"), account("Reviewer", "RESEARCHER", true),
    ]);
    const metadata = { title: "Hydrology workflow " + key, language: "en", type: "ARTICLE", publicationDate: { year: 2024 },
      authors: [{ name: "Test Byline" }], summary: "Original abstract", keywords: ["Irrigation"] };
    function route(segments: string[], token?: string, method = "GET", body?: unknown, authorized = true) {
      const headers = new Headers();
      if (token) headers.set("cookie", sessionCookie + "=" + token);
      if (method !== "GET") {
        headers.set("Origin", process.env.APP_ORIGIN!);
        if (token && authorized) headers.set("X-CSRF-Token", csrfToken(token));
      }
      if (body) headers.set("Content-Type", "application/json");
      const request = new NextRequest(process.env.APP_ORIGIN + "/api/v1/" + segments.join("/"), { method, headers,
        body: body ? JSON.stringify(body) : undefined });
      return ({ GET, POST, PUT } as const)[method as "GET" | "POST" | "PUT"](request, { params: Promise.resolve({ segments }) });
    }
    assert.equal((await route(["me", "submissions"], student.token, "POST", { metadata })).status, 403);
    assert.equal((await route(["me", "submissions"], author.token, "POST", { metadata }, false)).status, 403);
    assert.equal((await route(["admin", "providers"], author.token)).status, 403);
    const openedResponse = await route(["me", "submissions"], author.token, "POST", { metadata });
    assert.equal(openedResponse.status, 201);
    const { id } = (await openedResponse.json()).data;
    await assert.rejects(() => getSubmission(db, stranger.actor, id), rejected(404));
    await assert.rejects(() => editSubmission(db, stranger.actor, id, { version: 1, metadata }), rejected(404));
    await assert.rejects(() => editSubmission(db, author.actor, id, { version: 2, metadata }), rejected(412));
    const scannedPdf = await PDFDocument.create();
    scannedPdf.addPage();
    const bytes = await scannedPdf.save();
    await assert.rejects(() => validatePdf(new Uint8Array([65, 66]), scan), rejected(422));
    const activePdf = await PDFDocument.create();
    activePdf.addPage();
    activePdf.addJavaScript("active", "1 + 1");
    const activeBytes = await activePdf.save();
    await assert.rejects(() => validatePdf(activeBytes, scan), rejected(422));
    const fileInfo = { filename: "manuscript.pdf", rights: "Test fixture uses author-owned material", attested: true, version: 1 };
    await assert.rejects(() => storeSubmissionPdf(db, stranger.actor, id, fileInfo, bytes, scan), rejected(404));
    await assert.rejects(() => storeSubmissionPdf(db, author.actor, id, { ...fileInfo, attested: false }, bytes, scan), rejected(422));
    const pdf = await storeSubmissionPdf(db, author.actor, id, fileInfo, bytes, scan);
    pdfId = pdf.id;
    assert.equal((await submissionPdf(db, author.actor, id)).id, pdf.id);
    await assert.rejects(() => publicPdf(db, randomUUID(), pdf.id), rejected(404));
    const submitted = await submitPaper(db, author.actor, id, { version: 2 });
    assert.equal(submitted.status, "SUBMITTED");
    assert.equal((await listSubmissions(db, reviewer.actor, {}, true)).data.some((item) => item.id === id), true);
    assert.equal((await searchWorks(db, { q: key })).data.length, 0);
    await assert.rejects(() => reviewSubmission(db, author.actor, id, { version: 3, action: "APPROVED", note: "Denied" }), rejected(403));
    const approved = await reviewSubmission(db, reviewer.actor, id, { version: 3, action: "APPROVED", note: "Checked metadata and rights" });
    assert(approved.workId);
    workId = approved.workId;
    const live = await findPublicWork(db, workId);
    assert.equal(live.title, metadata.title);
    assert.equal(live.sources[0].slug, "afghanscholar-submission");
    assert.equal(live.documents[0].id, pdf.id);
    assert.equal((await searchWorks(db, { q: key })).data.some((item) => item.id === workId), true);
    const full = await route(["works", workId, "documents", pdf.id]);
    assert.equal(full.status, 200);
    assert.equal(full.headers.get("Content-Type"), "application/pdf");
    assert.match(full.headers.get("Content-Disposition") ?? "", /^inline/);
    assert.deepEqual(new Uint8Array(await full.arrayBuffer()), bytes);
    const download = pdfResponse(await publicPdf(db, workId, pdf.id), true);
    assert.match(download.headers.get("Content-Disposition") ?? "", /^attachment/);
    await assert.rejects(() => paperForRevision(db, stranger.actor, workId!), rejected(403));

    process.env.DATACITE_MODE = "production";
    process.env.DATACITE_PREFIX = "10.56789";
    process.env.DATACITE_REPOSITORY = "fixture.repository";
    process.env.DATACITE_PASSWORD = "fixture-password";
    process.env.DATACITE_PUBLISHER = "Fixture university";
    const doi = await registerPaperDoi(db, reviewer.actor, workId, async (_input, init) => {
      if (init?.method !== "POST") return new Response(null, { status: 404 });
      const metadata = JSON.parse(String(init.body)).data.attributes;
      assert.equal(metadata.publicationYear, 2024);
      return Response.json({ data: { id: metadata.doi, attributes: { url: metadata.url, state: "findable" } } });
    });
    assert.equal((await findPublicWork(db, workId)).doi, doi.doi);

    const revision = await openSubmission(db, author.actor, { targetWorkId: workId, metadata: {
      ...await paperForRevision(db, author.actor, workId), summary: "Corrected abstract",
    } });
    const waiting = await submitPaper(db, author.actor, revision.id, { version: revision.version });
    assert.equal((await findPublicWork(db, workId)).abstract, "Original abstract");
    const changes = await reviewSubmission(db, reviewer.actor, revision.id, { version: waiting.version, action: "CHANGES_REQUESTED", note: "Verify author order" });
    const updated = await editSubmission(db, author.actor, revision.id, { version: changes.version, metadata: changes.metadata });
    const resubmitted = await submitPaper(db, author.actor, revision.id, { version: updated.version });
    await reviewSubmission(db, reviewer.actor, revision.id, { version: resubmitted.version, action: "APPROVED", note: "Verified author order" });
    assert.equal((await findPublicWork(db, workId)).abstract, "Corrected abstract");

    for (const provider of Object.keys(providerCatalog) as ProviderId[]) {
      await db.externalSource.upsert({ where: { slug: provider },
        create: { ...providerCatalog[provider], slug: provider, enabled: true }, update: { enabled: true } });
    }
    const external: ExternalWork = { provider: "openalex", id: "W" + BigInt("0x" + key), title: "Provider workflow " + key,
      type: "journal-article", doi: "10.1234/" + key, originalUrl: "https://openalex.org/W" + BigInt("0x" + key),
      authors: [{ name: "Provider Author", affiliations: [{ name: "Reported Institution", scope: "publication" }] }],
      keywords: [], abstractAvailable: false, citationCount: 0, references: [{ doi: doi.doi }], year: 2024 };
    const imported = await importExternalWork(db, external, reviewer.actor.userId);
    assert.equal(imported.created, true);
    await assert.rejects(() => findPublicWork(db, imported.id), rejected(404));
    const match = await importExternalWork(db, { ...external, provider: "crossref", id: external.doi!,
      originalUrl: "https://doi.org/" + external.doi, title: "Alternate provider title", citationCount: 12 }, reviewer.actor.userId);
    assert.deepEqual(match, { created: false, id: imported.id });
    const privateData = { ...external, provider: "semantic-scholar" as const, id: key.repeat(5), title: "Restricted title",
      originalUrl: "https://www.semanticscholar.org/paper/" + key.repeat(5) + "?utm_source=api", citationCount: 500 };
    await importExternalWork(db, privateData, reviewer.actor.userId);
    const privateDraft = await importExternalWork(db, { ...privateData, id: key.repeat(4) + "b".repeat(8),
      doi: "10.2345/" + key, title: "Private canonical " + key }, reviewer.actor.userId);
    await assert.rejects(() => publishExternalDraft(db, reviewer.actor, privateDraft.id, { version: 1, note: "Restricted" }), rejected(422));
    await assert.rejects(() => importExternalWork(db, { ...external, id: "W1" + BigInt("0x" + key),
      doi: "10.3456/" + key }, reviewer.actor.userId), rejected(409));
    await publishExternalDraft(db, reviewer.actor, imported.id, { version: 1, note: "Checked provenance" });
    const found = await findPublicWork(db, imported.id);
    assert.equal(found.title, external.title);
    assert.deepEqual(new Set(found.sources.map(({ slug }) => slug)), new Set(["openalex", "crossref"]));
    assert.deepEqual(found.sources[0].affiliations[0].affiliations, ["Reported Institution"]);
    assert.deepEqual(new Set(found.citationMetrics.map(({ value }) => value)), new Set([0, 12]));
    assert.equal((await findPublicWork(db, workId)).localCitations, 1);

    const duplicate = await openSubmission(db, stranger.actor, { metadata });
    const duplicateWaiting = await submitPaper(db, stranger.actor, duplicate.id, { version: duplicate.version });
    await assert.rejects(() => reviewSubmission(db, reviewer.actor, duplicate.id,
      { version: duplicateWaiting.version, action: "APPROVED", note: "Possible duplicate" }), rejected(409));
    assert.equal((await getSubmission(db, stranger.actor, duplicate.id)).status, "SUBMITTED");
    const canonical = await db.work.findUniqueOrThrow({ where: { id: workId }, select: { version: true } });
    await db.work.update({ where: { id: workId, version: canonical.version }, data: { status: "SUPPRESSED" } });
    await assert.rejects(() => publicPdf(db, workId!, pdfId!), rejected(404));
  } finally {
    await db.$disconnect();
    await getDb().$disconnect();
  }
});
