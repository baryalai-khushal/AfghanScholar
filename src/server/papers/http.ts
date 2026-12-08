import type { NextRequest } from "next/server";
import { z } from "zod";
import type { Database } from "../db";
import { AppError, invalid } from "../errors";
import { apiResult, emptyResult, jsonBody, optionalNumber } from "../http";
import { requirePermission, type Actor } from "../identity";
import { check, nonempty } from "../validation";
import { externalLookup, externalSearch, importExternalWork, providerCatalog, providerId } from "../providers/service";
import { registerPaperDoi } from "./doi";
import { pdfResponse, readPdfUpload, removeSubmissionPdf, storeSubmissionPdf, submissionPdf } from "./pdf";
import { editableStatuses, editSubmission, getSubmission, importedDrafts, listSubmissions, openSubmission, paperForRevision,
  publishExternalDraft, reviewSubmission, submitPaper } from "./workflow";

function decodeHeader(request: Request, name: string) {
  try { return decodeURIComponent(request.headers.get(name) ?? ""); }
  catch { throw invalid("The PDF file details are invalid."); }
}

export async function paperRequest(db: Database, request: NextRequest, actor: Actor, segments: string[]) {
  const [area, section, id, action] = segments;
  const admin = area === "admin";
  const query = request.nextUrl.searchParams;
  const method = request.method;
  if ((admin || area === "me") && section === "submissions" && segments.length <= 4) {
    if (!id && method === "GET") return apiResult(await listSubmissions(db, actor, {
      limit: optionalNumber(query.get("limit")), cursor: query.get("cursor") ?? undefined,
    }, admin));
    if (!id && !admin && method === "POST") return apiResult({ data: await openSubmission(db, actor, await jsonBody(request, 150000)) }, 201);
    if (!id) return;
    if (!action && method === "GET") return apiResult({ data: await getSubmission(db, actor, id, admin) });
    if (!action && !admin && method === "PUT") return apiResult({ data: await editSubmission(db, actor, id, await jsonBody(request, 150000)) });
    if (action === "submit" && !admin && method === "POST") return apiResult({ data: await submitPaper(db, actor, id, await jsonBody(request, 1024)) });
    if (action === "decision" && admin && method === "POST") return apiResult({ data: await reviewSubmission(db, actor, id, await jsonBody(request, 4096)) });
    if (action === "pdf" && method === "GET") return pdfResponse(await submissionPdf(db, actor, id, admin), query.get("download") === "true");
    if (action === "pdf" && !admin && method === "PUT") {
      const submission = await getSubmission(db, actor, id);
      const version = Number(request.headers.get("X-Paper-Version"));
      if (!editableStatuses.some((status) => status === submission.status) || submission.version !== version) {
        throw new AppError(412, "STALE_VERSION", "The submission has changed. Reload before continuing.");
      }
      const data = await storeSubmissionPdf(db, actor, id, {
        version, attested: request.headers.get("X-PDF-Rights-Attested") === "1", filename: decodeHeader(request, "X-PDF-Name"), rights: decodeHeader(request, "X-PDF-Rights"),
      }, await readPdfUpload(request));
      return apiResult({ data });
    }
    if (action === "pdf" && !admin && method === "DELETE") {
      await removeSubmissionPdf(db, actor, id, Number(query.get("version")));
      return emptyResult();
    }
  }
  if (area === "me" && section === "works" && id && action === "revision" && segments.length === 4 && method === "GET") {
    return apiResult({ data: await paperForRevision(db, actor, id) });
  }
  if (admin && section === "imported-works" && segments.length === 2 && method === "GET") {
    return apiResult(await importedDrafts(db, actor, { cursor: query.get("cursor") ?? undefined, limit: optionalNumber(query.get("limit")) }));
  }
  if (admin && section === "works" && id && segments.length === 4 && method === "POST") {
    if (action === "publish-import") {
      await publishExternalDraft(db, actor, id, await jsonBody(request, 4096));
      return emptyResult();
    }
    if (action === "doi") return apiResult({ data: await registerPaperDoi(db, actor, id) });
  }
  if (admin && section === "providers" && segments.length <= 4) {
    await requirePermission(db, actor, "SOURCE_MANAGE", undefined, method !== "GET");
    if (!id && method === "GET") return apiResult({ data: await externalSearch({
      provider: query.get("provider") ?? undefined, q: query.get("q"), limit: optionalNumber(query.get("limit")),
    }) });
    if (!id) return;
    const provider = check(providerId, id);
    if (!action && method === "GET") return apiResult(await externalLookup(provider, query.get("id")));
    if (action === "import" && method === "POST") {
      const body = check(z.strictObject({ id: nonempty(512) }), await jsonBody(request, 4096));
      const fetched = await externalLookup(provider, body.id);
      if (fetched.stale) throw new AppError(503, "PROVIDER_STALE", "Wait for a fresh record before importing.");
      const data = await importExternalWork(db, fetched.data, actor.userId);
      return apiResult({ data }, data.created ? 201 : 200);
    }
    if (action === "enabled" && method === "PUT") {
      const { enabled } = check(z.strictObject({ enabled: z.boolean() }), await jsonBody(request, 1024));
      await db.$transaction(async (tx) => {
        const source = await tx.externalSource.upsert({ where: { slug: provider },
          create: { ...providerCatalog[provider], slug: provider, enabled }, update: { enabled }, select: { id: true },
        });
        await tx.auditEvent.create({ data: { actorId: actor.userId, targetId: source.id, action: enabled ? "source.enable" : "source.disable" } });
      });
      return emptyResult();
    }
  }
}
