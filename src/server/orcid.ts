import { randomBytes, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { isLocale, pathFor } from "../lib/i18n";
import type { Database } from "./db";
import { AppError, denied, invalid, missing } from "./errors";
import { apiResult, csrfToken, jsonBody } from "./http";
import type { Actor } from "./identity";
import { check, orcid } from "./validation";

const stateCookie = "__Host-afghanscholar_orcid";
const stateDuration = 10 * 60;
const bad = () => new AppError(502, "ORCID_FAILED", "ORCID could not confirm the link.");
function configuration() {
  const { APP_ORIGIN, ORCID_CLIENT_ID: clientId, ORCID_CLIENT_SECRET: secret, ORCID_MODE: mode } = process.env;
  if (!clientId || !secret || !APP_ORIGIN?.startsWith("https://") || !["test", "production"].includes(mode ?? "")) {
    throw new AppError(503, "ORCID_DISABLED", "ORCID linking is unavailable.");
  }
  return { clientId, secret, mode, root: mode === "test" ? "https://sandbox.orcid.org" : "https://orcid.org",
    site: new URL(APP_ORIGIN).origin, callback: new URL("/api/v1/me/orcid/callback", APP_ORIGIN).href };
}

export async function exchangeOrcidCode(config: ReturnType<typeof configuration>, code: string, send: typeof fetch = fetch) {
  let response: Response;
  try {
    response = await send(config.root + "/oauth/token", {
      method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(6000),
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({ client_id: config.clientId, client_secret: config.secret,
        grant_type: "authorization_code", redirect_uri: config.callback, code }),
    });
    if (!response.ok) { await response.body?.cancel(); throw bad(); }
    const text = await response.text();
    if (text.length > 16000) throw bad();
    return orcid.parse(JSON.parse(text).orcid);
  } catch { throw bad(); }
}

export async function orcidRequest(db: Database, request: NextRequest, actor: Actor, token: string, callback: boolean) {
  if (actor.user.memberKind !== "RESEARCHER") throw denied();
  const config = configuration();
  if (!callback && request.method === "POST") {
    const { locale } = check(z.strictObject({ locale: z.string().refine(isLocale) }), await jsonBody(request, 1024));
    if (!(await db.researcher.findUnique({ where: { ownerId: actor.userId }, select: { id: true } }))) throw missing();
    const state = randomBytes(32).toString("base64url");
    const url = new URL("/oauth/authorize", config.root);
    url.search = new URLSearchParams({ client_id: config.clientId, response_type: "code", scope: "/authenticate",
      redirect_uri: config.callback, state }).toString();
    const response = apiResult({ data: { url: url.href } });
    const payload = [state, locale, String(Date.now())].join(".");
    response.cookies.set(stateCookie, payload + "." + csrfToken(token + ":" + payload), {
      path: "/", secure: true, sameSite: "lax", httpOnly: true, maxAge: stateDuration,
    });
    return response;
  }
  if (!callback || request.method !== "GET") throw missing();
  const [state, locale, issued, signature, extra] = (request.cookies.get(stateCookie)?.value ?? "").split(".");
  const payload = [state, locale, issued].join(".");
  const expected = csrfToken(token + ":" + payload);
  if (extra || !/^[\w-]{43}$/.test(state ?? "") || !locale || !isLocale(locale) ||
      !signature || signature.length !== expected.length || !/^[\w-]{43}$/.test(signature) ||
      !timingSafeEqual(Buffer.from(signature), Buffer.from(expected)) ||
      Date.now() - Number(issued) > stateDuration * 1000 || !/^\d{13}$/.test(issued) ||
      request.nextUrl.searchParams.get("state") !== state) throw invalid("The ORCID link request expired or was invalid.");
  let outcome = "failed";
  const code = request.nextUrl.searchParams.get("code");
  if (code && code.length <= 250) {
    try {
      const id = await exchangeOrcidCode(config, code);
      if (config.mode === "test") outcome = "test-linked";
      else await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM users WHERE id = ${actor.userId}::uuid FOR UPDATE`;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(721038912)`;
        const claimed = await tx.researcher.findUnique({ where: { orcid: id }, select: { id: true, ownerId: true, orcidAuthenticatedAt: true } });
        if (claimed && claimed.ownerId !== actor.userId) {
          if (claimed.orcidAuthenticatedAt) throw bad();
          await tx.researcher.update({ where: { id: claimed.id }, data: { orcid: null, verifiedAt: null } });
        }
        await tx.researcher.update({ where: { ownerId: actor.userId },
          data: { orcid: id, orcidAuthenticatedAt: new Date(), verifiedAt: null }, select: { id: true } });
      });
      if (config.mode === "production") outcome = "linked";
    } catch { /* Return a stable result without exposing provider credentials or submitted OAuth codes. */ }
  }
  const target = new URL(pathFor(locale, "/account/researcher?orcid=" + outcome), config.site);
  const response = NextResponse.redirect(target, { status: 303, headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
  response.cookies.set(stateCookie, "", { path: "/", secure: true, sameSite: "lax", httpOnly: true, maxAge: 0 });
  return response;
}
