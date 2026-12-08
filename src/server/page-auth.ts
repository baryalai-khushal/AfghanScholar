import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AppError } from "./errors";
import { getDb } from "./db";
import { authenticate, requirePermission, sessionCookie, type Actor } from "./identity";
import { pathFor, type Locale } from "../lib/i18n";

export const pageActor = cache(async () => {
  const token = (await cookies()).get(sessionCookie)?.value;
  if (!token || !process.env.DATABASE_URL) return null;
  try { return await authenticate(getDb(), token); }
  catch (error) {
    if (error instanceof AppError && error.status === 401) return null;
    throw error;
  }
});

export async function requirePageActor(locale: Locale) {
  const actor = await pageActor();
  if (!actor) redirect(pathFor(locale, "/auth/login"));
  return actor;
}

export async function isAdministrator(actor: Actor) {
  if (!actor.mfaVerifiedAt) return false;
  try { await requirePermission(getDb(), actor, "PLATFORM_GRANT_MANAGE"); return true; }
  catch (error) {
    if (error instanceof AppError && error.status === 403) return false;
    throw error;
  }
}

export async function requireAdminPage(locale: Locale) {
  const actor = await requirePageActor(locale);
  if (!(await isAdministrator(actor))) redirect(pathFor(locale, "/account?restricted=1"));
  return actor;
}
