import { randomUUID } from "node:crypto";
import nodemailer from "nodemailer";
import type { Database } from "./db";
import { searchHistoryCutoff } from "./search/history";
import { unseal } from "./auth-crypto";

export type AuthMessage = { to: string; subject: string; text: string };

export function smtpSender() {
  const raw = process.env.AUTH_SMTP_URL;
  const from = process.env.AUTH_MAIL_FROM;
  if (!raw || !from) throw new Error("Configure AUTH_SMTP_URL and AUTH_MAIL_FROM");
  const url = new URL(raw);
  if (!["smtp:", "smtps:"].includes(url.protocol)) throw new Error("Use smtp or smtps for auth mail");
  const local = process.env.NODE_ENV !== "production" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  const transport = nodemailer.createTransport({
    host: url.hostname, port: Number(url.port) || (url.protocol === "smtps:" ? 465 : 587),
    secure: url.protocol === "smtps:", requireTLS: !local && url.protocol === "smtp:",
    auth: url.username ? { user: decodeURIComponent(url.username), pass: decodeURIComponent(url.password) } : undefined,
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
    disableFileAccess: true, disableUrlAccess: true,
  });
  return (message: AuthMessage) => transport.sendMail({ from, ...message });
}

export async function deliverAuthMail(db: Database, send: (message: AuthMessage) => Promise<unknown>) {
  const leaseId = randomUUID();
  const [job] = await db.$queryRaw<{ id: string; payload: string; attempts: number }[]>`
    UPDATE auth_mail SET lease_until = now() + interval '2 minutes', lease_id = ${leaseId}::uuid, attempts = attempts + 1
    WHERE id = (SELECT id FROM auth_mail WHERE available_at <= now() AND expires_at > now()
      AND (lease_until IS NULL OR lease_until < now()) ORDER BY available_at, id LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING id, payload, attempts
  `;
  if (!job) return false;
  const key = { id: job.id, leaseId };
  try {
    await send(JSON.parse(unseal(job.payload, "auth-mail")) as AuthMessage);
    await db.authMail.deleteMany({ where: key });
  } catch {
    if (job.attempts >= 5) {
      await db.authMail.deleteMany({ where: key });
      console.error("auth_mail_delivery_exhausted");
    } else {
      await db.authMail.updateMany({ where: key, data: {
        leaseUntil: null, leaseId: null, availableAt: new Date(Date.now() + 15000 * 2 ** job.attempts),
      } });
    }
  }
  return true;
}

export async function pruneAuthState(db: Database) {
  const now = new Date();
  await db.authMail.deleteMany({ where: { expiresAt: { lte: now } } });
  await db.accountToken.deleteMany({ where: { expiresAt: { lte: now } } });
  await db.authThrottle.deleteMany({ where: { expiresAt: { lte: now } } });
  await db.session.deleteMany({ where: { expiresAt: { lte: now } } });
  await db.searchHistory.deleteMany({ where: { updatedAt: { lt: searchHistoryCutoff() } } });
}
