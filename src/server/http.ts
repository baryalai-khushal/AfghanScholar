import { randomUUID, createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { localizedProblem, requestLocale } from "../lib/problem-copy";
import { AppError, denied, publicError } from "./errors";

const privateHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

export function apiResult(value: unknown, status = 200) {
  return NextResponse.json(value, { status, headers: privateHeaders });
}

export function emptyResult(status = 204) {
  return new NextResponse(null, { status, headers: privateHeaders });
}

export function errorResult(error: unknown, request?: Request) {
  const locale = requestLocale(request?.headers.get("Accept-Language") ?? null);
  const issue = publicError(error);
  const requestId = randomUUID();
  if (issue.status >= 500) console.error("api_request_failed", { requestId, code: issue.code });
  return NextResponse.json({ type: "about:blank", title: localizedProblem(locale, issue),
    status: issue.status, code: issue.code, fields: issue.fields, requestId },
  { status: issue.status, headers: { ...privateHeaders, "Content-Type": "application/problem+json", "Content-Language": locale, Vary: "Accept-Language" } });
}

export function csrfToken(sessionToken: string) {
  return createHmac("sha256", sessionToken).update("afghanscholar/csrf/v1").digest("base64url");
}

export function verifyOrigin(request: NextRequest) {
  const expectedOrigin = process.env.APP_ORIGIN ?? (process.env.NODE_ENV === "production" ? undefined : request.nextUrl.origin);
  if (!expectedOrigin || request.headers.get("origin") !== expectedOrigin) throw denied();
}

export function verifyBrowserWrite(request: NextRequest, sessionToken: string) {
  verifyOrigin(request);
  const sent = request.headers.get("X-CSRF-Token") ?? "";
  const expected = csrfToken(sessionToken);
  if (!/^[A-Za-z0-9_-]{43}$/.test(sent) || !timingSafeEqual(Buffer.from(expected), Buffer.from(sent))) throw denied();
}

export async function jsonBody(request: NextRequest, maxBytes = 64 * 1024) {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new AppError(415, "UNSUPPORTED_MEDIA_TYPE", "Use application/json.");
  }
  const tooLarge = () => new AppError(413, "PAYLOAD_TOO_LARGE", "The request body is too large.");
  if (Number(request.headers.get("content-length")) > maxBytes) throw tooLarge();
  if (!request.body) throw new AppError(400, "INVALID_JSON", "A JSON body is required.");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (let item = await reader.read(); !item.done; item = await reader.read()) {
      size += item.value.byteLength;
      if (size > maxBytes) { await reader.cancel().catch(() => undefined); throw tooLarge(); }
      chunks.push(item.value);
    }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks))) as unknown;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(400, "INVALID_JSON", "The request body is not valid JSON.");
  } finally {
    reader.releaseLock();
  }
}

export const optionalNumber = (value: string | null) => value === null || value === "" ? undefined : Number(value);
