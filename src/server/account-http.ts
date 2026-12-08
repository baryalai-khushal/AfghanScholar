import type { NextRequest } from "next/server";
import { apiResult, emptyResult, jsonBody, verifyBrowserWrite, verifyOrigin } from "./http";
import type { Database } from "./db";
import { sessionCookie, type Actor } from "./identity";
import { completeAccountLink, loginWithPassword, requestAccountLink } from "./password-auth";
import { ownResearcher, saveResearcher, updateMember } from "./member-profile";

export async function publicAccountAction(db: Database, request: NextRequest, action: string) {
  if (!["register", "verify", "forgot", "reset", "login"].includes(action)) return null;
  verifyOrigin(request);
  const body = await jsonBody(request, 4096);
  if (action === "register" || action === "forgot") {
    await requestAccountLink(db, body, action === "register" ? "REGISTER" : "RESET_PASSWORD");
    return emptyResult(202);
  }
  if (action === "verify" || action === "reset") {
    await completeAccountLink(db, body, action === "verify" ? "REGISTER" : "RESET_PASSWORD");
    return emptyResult();
  }
  const result = await loginWithPassword(db, body, request.cookies.get(sessionCookie)?.value);
  const response = emptyResult();
  response.cookies.set(sessionCookie, result.token, {
    path: "/", expires: result.expiresAt, httpOnly: true, secure: true, sameSite: "lax",
  });
  return response;
}

export async function memberProfileAction(db: Database, request: NextRequest, actor: Actor, token: string, path: string) {
  if (path === "me/profile" && request.method === "PUT") {
    verifyBrowserWrite(request, token);
    return apiResult({ data: await updateMember(db, actor, await jsonBody(request, 2048)) });
  }
  if (path === "me/researcher-profile") {
    if (request.method === "GET") return apiResult({ data: await ownResearcher(db, actor) });
    if (request.method === "PUT") {
      verifyBrowserWrite(request, token);
      return apiResult({ data: await saveResearcher(db, actor, await jsonBody(request, 32768)) });
    }
  }
  return null;
}
