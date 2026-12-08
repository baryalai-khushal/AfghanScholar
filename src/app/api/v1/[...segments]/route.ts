import type { NextRequest } from "next/server";
import { memberProfileAction, publicAccountAction } from "@/server/account-http";
import { z } from "zod";
import { citationDownloads, citationFormats } from "@/lib/citation-formats";
import { catalogAnalytics, recommendWorks } from "@/server/analytics";
import { changeCollection, changeCollectionItem, collectionWorks, createCollection, exportCollection, listCollections } from "@/server/collections";
import { reviewInstitution, reviewResearcher } from "@/server/directory-admin";
import { orcidRequest } from "@/server/orcid";
import { createInstitution, createDepartment } from "@/server/catalog-write";
import { findInstitution, findPublicWork, findResearcher, listCitations, listInstitutions, listResearchers } from "@/server/catalog-read";
import { relatedWorks, searchWorks, suggestWorks } from "@/server/search";
import { searchOptions } from "@/server/search/filters";
import { clearSearchHistory, recordSearch, searchHistory } from "@/server/search/history";
import { createWork, suppressWork } from "@/server/catalog-write";
import { getDb, type Database } from "@/server/db";
import { listUploadedDocuments } from "@/server/documents";
import { AppError, missing } from "@/server/errors";
import { apiResult, csrfToken, emptyResult, errorResult, jsonBody, optionalNumber, verifyBrowserWrite } from "@/server/http";
import { authenticate, requirePermission, revokeSession, sessionCookie } from "@/server/identity";
import { bookmarkStates, clearReadingHistory, deletePersonalWork, listPersonalWorks, writePersonalWork } from "@/server/library";
import { paperRequest } from "@/server/papers/http";
import { pdfResponse, publicPdf } from "@/server/papers/pdf";
import { check, slug, uuid, workInput } from "@/server/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ segments: string[] }> };
type Method = "GET" | "POST" | "PUT" | "DELETE";

function listParams(query: URLSearchParams) {
  return { limit: optionalNumber(query.get("limit")), cursor: query.get("cursor") ?? undefined };
}

function searchParams(query: URLSearchParams) {
  return {
    ...listParams(query), q: query.get("q") ?? undefined, author: query.get("author") ?? undefined,
    phrase: query.get("phrase") === "1", fromYear: optionalNumber(query.get("fromYear")),
    toYear: optionalNumber(query.get("toYear")), fromDate: query.get("fromDate") || undefined,
    toDate: query.get("toDate") || undefined, sort: query.get("sort") ?? undefined,
    types: query.getAll("type").map((value) => value.toUpperCase()), languages: query.getAll("language"),
    access: query.get("access")?.toUpperCase(), institutionId: query.get("institutionId") ?? undefined,
    researcherId: query.get("researcherId") ?? undefined, categoryId: query.get("categoryId") ?? undefined,
  };
}

async function publicGet(db: Database, segments: string[], query: URLSearchParams) {
  const [resource, id, nested] = segments;
  const paging = listParams(query);
  const verified = query.get("verified");
  const listing = { ...paging, q: query.get("q") ?? undefined, region: query.get("region") || undefined,
    country: query.get("country") || undefined, institutionId: query.get("institutionId") || undefined,
    verified: verified === null || verified === "" ? undefined : check(z.enum(["true", "false"]), verified) === "true" };
  if (resource === "analytics" && segments.length === 1) return apiResult({ data: await catalogAnalytics(db) });
  if (segments.length === 1 && resource === "search") return apiResult(await searchWorks(db, searchParams(query)));
  if (resource === "search" && segments.length === 2 && id === "suggestions") return apiResult({ data: await suggestWorks(db, query.get("q") ?? "") });
  if (resource === "search" && segments.length === 2 && id === "filters") return apiResult({ data: await searchOptions(db) });
  if (resource === "works" && id && nested === "documents" && segments.length === 4) {
    return pdfResponse(await publicPdf(db, id, segments[3]), query.get("download") === "true");
  }
  if (resource === "works" && id && segments.length <= 3) {
    if (!nested) return apiResult({ data: await findPublicWork(db, id) });
    if (nested === "recommendations") { const work = await findPublicWork(db, id); return apiResult({ data: await recommendWorks(db, { workId: work.id }) }); }
    if (nested === "related") return apiResult({ data: await relatedWorks(db, id) });
    if (nested === "citations") return apiResult(await listCitations(db, id, { ...paging, direction: query.get("direction") ?? undefined }));
    if (nested === "citation") {
      const format = check(z.enum(citationFormats).default("apa"), query.get("format") ?? undefined);
      const { citationExport, citationMissing } = await import("@/server/citation-export");
      const work = await findPublicWork(db, id);
      const text = citationExport(work, format);
      if ((format === "bibtex" || format === "ris") && query.get("download") === "true") {
        const file = citationDownloads[format];
        return new Response(text, { headers: {
          "Content-Type": file.mediaType + "; charset=utf-8", "Content-Disposition": 'attachment; filename="' + work.slug + '.' + file.extension + '"',
          "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
        } });
      }
      return apiResult({ data: { format, text, missing: citationMissing(work) } });
    }
  }
  if (resource === "institutions" && segments.length <= 3) {
    if (!id) return apiResult(await listInstitutions(db, listing));
    if (!nested) return apiResult({ data: await findInstitution(db, id) });
    if (nested === "researchers") { const row = await findInstitution(db, id); return apiResult(await listResearchers(db, { ...listing, institutionId: row.id })); }
    if (nested === "analytics") { const row = await findInstitution(db, id); return apiResult({ data: await catalogAnalytics(db, { institutionId: row.id }) }); }
    if (nested === "works") {
      const row = await findInstitution(db, id);
      return apiResult(await searchWorks(db, { ...searchParams(query), institutionId: row.id }));
    }
  }
  if (resource === "researchers" && segments.length <= 3) {
    if (!id) return apiResult(await listResearchers(db, listing));
    if (!nested) return apiResult({ data: await findResearcher(db, id) });
    if (nested === "analytics") { const row = await findResearcher(db, id); return apiResult({ data: await catalogAnalytics(db, { researcherId: row.id }) }); }
    if (nested === "works") {
      const row = await findResearcher(db, id);
      return apiResult(await searchWorks(db, { ...searchParams(query), researcherId: row.id }));
    }
  }
  if (resource === "health" && id === "ready" && segments.length === 2) {
    await db.$queryRaw`SELECT EXISTS (SELECT 1 FROM research_collections LIMIT 1)`;
    return apiResult({ status: "ready" });
  }
  throw missing();
}

async function privateRequest(db: Database, request: NextRequest, method: Method, segments: string[]) {
  const [resource, section, id, action] = segments;
  const token = request.cookies.get(sessionCookie)?.value;
  const actor = await authenticate(db, token);
  const paging = listParams(request.nextUrl.searchParams);

  if (method !== "GET") verifyBrowserWrite(request, token!);
  const papers = await paperRequest(db, request, actor, segments);
  if (papers) return papers;
  if (resource === "auth" && segments.length === 2 && section === "csrf" && method === "GET") {
    return apiResult({ data: { token: csrfToken(token!) } });
  }
  if (resource === "auth" && segments.length === 2 && section === "session" && method === "DELETE") {
    await revokeSession(db, actor);
    const response = emptyResult();
    response.cookies.set(sessionCookie, "", { path: "/", maxAge: 0, httpOnly: true, secure: true, sameSite: "lax" });
    return response;
  }
  if (resource === "me") {
    if (section === "orcid" && (segments.length === 2 || (segments.length === 3 && id === "callback"))) {
      return orcidRequest(db, request, actor, token!, id === "callback");
    }
    if (section === "recommendations" && segments.length === 2 && method === "GET") {
      const seed = check(z.enum(["bookmarks", "reading-history"]).default("bookmarks"), request.nextUrl.searchParams.get("seed") ?? undefined);
      return apiResult({ data: await recommendWorks(db, { ownerId: actor.userId, seed }) });
    }
    if (section === "collections" && segments.length <= 5) {
      if (!id && method === "GET") return apiResult({ data: await listCollections(db, actor.userId) });
      if (!id && method === "POST") return apiResult({ data: await createCollection(db, actor.userId, await jsonBody(request, 4096)) }, 201);
      if (id && segments.length === 3) {
        if (method === "GET") return apiResult(await collectionWorks(db, actor.userId, id, paging));
        if (method === "PUT" || method === "DELETE") {
          await changeCollection(db, actor.userId, id, method === "PUT" ? await jsonBody(request, 4096) : undefined);
          return emptyResult();
        }
      }
      if (id && action === "export" && segments.length === 4 && method === "GET") {
        const format = check(z.enum(["bibtex", "ris"]).default("bibtex"), request.nextUrl.searchParams.get("format") ?? undefined);
        const file = citationDownloads[format];
        return new Response(await exportCollection(db, actor.userId, id, format), { headers: {
          "Content-Type": file.mediaType + "; charset=utf-8", "Content-Disposition": 'attachment; filename="afghanscholar-collection.' + file.extension + '"',
          "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
        } });
      }
      if (id && action === "works" && segments.length === 5 && (method === "PUT" || method === "DELETE")) {
        await changeCollectionItem(db, actor.userId, id, segments[4], method === "PUT");
        return emptyResult();
      }
    }
    if (section === "search-history" && segments.length === 2) {
      if (method === "GET") return apiResult({ data: await searchHistory(db, actor.userId) });
      if (method === "PUT") { await recordSearch(db, actor.userId, await jsonBody(request, 4096)); return emptyResult(); }
      if (method === "DELETE") { await clearSearchHistory(db, actor.userId); return emptyResult(); }
    }
    const profileResult = await memberProfileAction(db, request, actor, token!, segments.join("/"));
    if (profileResult) return profileResult;
    if (segments.length === 1 && method === "GET") return apiResult({ data: { id: actor.userId, ...actor.user } });
    if (section === "uploads" && segments.length === 2 && method === "GET") {
      return apiResult(await listUploadedDocuments(db, actor.userId, paging));
    }
    if ((section === "bookmarks" || section === "reading-history") && segments.length <= 3) {
      if (!id && method === "GET") {
        const ids = request.nextUrl.searchParams.getAll("id");
        if (section === "bookmarks" && ids.length) return apiResult({ data: await bookmarkStates(db, actor.userId, ids) });
        return apiResult(await listPersonalWorks(db, actor.userId, section, paging));
      }
      if (!id && section === "reading-history" && method === "DELETE") {
        await clearReadingHistory(db, actor.userId);
        return emptyResult();
      }
      let workId = id;
      if (id && section === "bookmarks" && !uuid.safeParse(id).success) {
        const row = await db.work.findUnique({ where: { slug: check(slug, id) }, select: { id: true } });
        if (!row && method === "GET") return apiResult({ data: { saved: false } });
        if (!row && method === "DELETE") return emptyResult();
        if (!row) throw missing();
        workId = row.id;
      }
      if (workId && section === "bookmarks" && method === "GET") {
        const item = await db.bookmark.findUnique({ where: { userId_workId: { userId: actor.userId, workId: check(uuid, workId) } }, select: { workId: true } });
        return apiResult({ data: { saved: Boolean(item) } });
      }
      if (workId && method === "PUT") {
        await writePersonalWork(db, actor.userId, section, workId);
        return emptyResult();
      }
      if (workId && method === "DELETE") {
        await deletePersonalWork(db, actor.userId, section, workId);
        return emptyResult();
      }
    }
  }
  if (resource === "admin" && section === "institutions") {
    if (segments.length === 2 && method === "POST") {
      await requirePermission(db, actor, "INSTITUTION_VERIFY", undefined, true);
      return apiResult({ data: await createInstitution(db, await jsonBody(request, 32000)) }, 201);
    }
    if (segments.length === 3 && id && method === "PUT") {
      await reviewInstitution(db, actor, id, await jsonBody(request, 32000)); return emptyResult();
    }
    if (segments.length === 4 && id && action === "departments" && method === "POST") {
      await requirePermission(db, actor, "INSTITUTION_VERIFY", undefined, true);
      const data = check(z.strictObject({ slug, name: z.string().trim().min(1).max(250) }), await jsonBody(request, 4096));
      return apiResult({ data: await createDepartment(db, { ...data, institutionId: id }) }, 201);
    }
  }
  if (resource === "admin" && section === "researchers" && id && segments.length === 3 && method === "PUT") {
    await reviewResearcher(db, actor, id, await jsonBody(request, 4096)); return emptyResult();
  }
  if (resource === "admin" && section === "works") {
    if (segments.length === 2 && method === "POST") {
      await requirePermission(db, actor, "CATALOG_REVIEW");
      const input = check(workInput, await jsonBody(request));
      if (input.publish) await requirePermission(db, actor, "CATALOG_PUBLISH", undefined, true);
      const result = await createWork(db, input, actor.userId);
      return apiResult({ data: result }, result.created ? 201 : 200);
    }
    if (id && !action && method === "GET") {
      await requirePermission(db, actor, "CATALOG_REVIEW");
      const work = await db.work.findUnique({ where: { id: check(uuid, id) },
        select: { id: true, status: true, title: true, version: true } });
      if (!work) throw missing();
      const response = apiResult({ data: work });
      response.headers.set("ETag", '"' + work.version + '"');
      return response;
    }
    if (id && action === "visibility-decisions" && segments.length === 4 && method === "POST") {
      await requirePermission(db, actor, "CATALOG_PUBLISH", undefined, true);
      const { reason } = check(z.strictObject({ action: z.literal("suppress"), reason: z.string().trim().min(1).max(500) }), await jsonBody(request));
      const etag = request.headers.get("If-Match");
      if (!etag) throw new AppError(428, "PRECONDITION_REQUIRED", "A current If-Match version is required.");
      if (!/^"\d{1,10}"$/.test(etag)) throw new AppError(400, "INVALID_VERSION", "The If-Match version is invalid.");
      await suppressWork(db, id, Number(etag.slice(1, -1)), { userId: actor.userId, reason });
      return emptyResult();
    }
  }
  throw missing();
}

async function dispatch(request: NextRequest, context: Context, method: Method) {
  try {
    const { segments } = await context.params;
    if (method === "GET" && segments.join("/") === "health/live") return apiResult({ status: "live" });
    const db = getDb();
    if (method === "POST" && segments.length === 2 && segments[0] === "auth") {
      const result = await publicAccountAction(db, request, segments[1]);
      if (result) return result;
    }
    if (["me", "auth", "admin"].includes(segments[0])) return await privateRequest(db, request, method, segments);
    if (method === "GET") return await publicGet(db, segments, request.nextUrl.searchParams);
    throw missing();
  } catch (error) {
    return errorResult(error, request);
  }
}

export const GET = (request: NextRequest, context: Context) => dispatch(request, context, "GET");
export const POST = (request: NextRequest, context: Context) => dispatch(request, context, "POST");
export const PUT = (request: NextRequest, context: Context) => dispatch(request, context, "PUT");
export const DELETE = (request: NextRequest, context: Context) => dispatch(request, context, "DELETE");
