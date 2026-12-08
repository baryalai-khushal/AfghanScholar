import { createHmac, randomBytes } from "node:crypto";
import { TOTP, Secret } from "otpauth";
import { z } from "zod";
import type { Database } from "./db";
import type { Prisma } from "../generated/prisma/client";
import { AppError } from "./errors";
import { hashPassword, seal, unseal, verifyPassword } from "./auth-crypto";
import { persistSession, sessionHash, tokenPattern } from "./identity";
import { check, emailAddress, nonempty, sha256 } from "./validation";
import type { AuthMessage } from "./auth-mail";
import { isLocale } from "../lib/i18n";

const emailInput = z.strictObject({ email: emailAddress, locale: z.string().refine(isLocale).default("en") });
export const displayNameInput = nonempty(120).refine((value) => !/[\u0000-\u001f\u007f]/.test(value));
const passwordInput = z.string().max(128).refine((value) => [...value].length >= 15);
const tokenInput = z.string().regex(tokenPattern);
const invalidLink = () => new AppError(400, "INVALID_LINK", "This link is invalid or has expired.");
const invalidCredentials = () => new AppError(401, "INVALID_CREDENTIALS", "Check your sign-in details and try again.");

async function throttle(db: Database, bucket: string, identifier: string, limit: number, window: number) {
  const key = createHmac("sha256", process.env.AUTH_ENCRYPTION_KEY ?? "unconfigured").update(bucket + ":" + identifier).digest("hex");
  const [row] = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO auth_throttles (key, count, expires_at) VALUES (${key}, 1, now() + ${window}::int * interval '1 second')
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN auth_throttles.expires_at <= now() THEN 1 ELSE LEAST(auth_throttles.count + 1, ${limit + 1}::int) END,
      expires_at = CASE WHEN auth_throttles.expires_at <= now() THEN EXCLUDED.expires_at ELSE auth_throttles.expires_at END
    RETURNING count
  `;
  if (row.count > limit) throw new AppError(429, "TRY_LATER", "Too many attempts. Try again later.");
}

function origin() {
  const raw = process.env.APP_ORIGIN;
  if (!raw) throw new AppError(503, "AUTH_UNAVAILABLE", "Authentication is temporarily unavailable.");
  const url = new URL(raw);
  if (url.origin !== raw || !["http:", "https:"].includes(url.protocol) ||
      (process.env.NODE_ENV === "production" && url.protocol !== "https:")) {
    throw new AppError(503, "AUTH_UNAVAILABLE", "Authentication is temporarily unavailable.");
  }
  return raw;
}

type Purpose = "REGISTER" | "RESET_PASSWORD";
const mailCopy = {
  en: { REGISTER: "Verify your AfghanScholar email", RESET_PASSWORD: "Reset your AfghanScholar password", ignore: "If you did not request this, you can ignore this email." },
  "fa-AF": { REGISTER: "تأیید ایمیل افغان اسکالر", RESET_PASSWORD: "بازنشانی رمز عبور افغان اسکالر", ignore: "اگر این درخواست را نداده‌اید، این پیام را نادیده بگیرید." },
  "ps-AF": { REGISTER: "د افغان سکالر برېښنالیک تایید", RESET_PASSWORD: "د افغان سکالر پټنوم بیا ټاکل", ignore: "که دا غوښتنه مو نه وي کړې، دا پیغام له پامه وغورځوئ." },
} as const;

export async function requestAccountLink(db: Database, raw: unknown, purpose: Purpose) {
  const { email: address, locale } = check(emailInput, raw);
  const email = address.toLowerCase();
  const base = origin();
  await throttle(db, purpose, "global", 200, 60);
  // An address quota silently absorbs excess requests to avoid revealing account state.
  try { await throttle(db, purpose, email, 3, 900); }
  catch (error) { if (error instanceof AppError && error.status === 429) return; throw error; }

  const random = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + (purpose === "REGISTER" ? 60 : 30) * 60000);
  const path = purpose === "REGISTER" ? "verify" : "reset";
  const copy = mailCopy[locale as keyof typeof mailCopy];
  const subject = copy[purpose];
  const message: AuthMessage = { to: email, subject, text: subject + "\n\n" +
      base + "/" + locale + "/auth/" + path + "#token=" + random + "\n\n" + copy.ignore };
  const payload = seal(JSON.stringify(message), "auth-mail");

  await db.$transaction(async (tx) => {
    await lockEmail(tx, email);
    const account = await tx.user.findUnique({ where: { normalizedEmail: email },
      select: { verifiedAt: true, status: true, passwordHash: true } });
    const eligible = purpose === "REGISTER" ? (!account || Boolean(account.verifiedAt && account.status === "ACTIVE" && !account.passwordHash)) :
      Boolean(account?.verifiedAt && account.status === "ACTIVE" && account.passwordHash);
    if (!eligible) return;
    await tx.accountToken.create({ data: { digest: sha256(random), email, purpose, expiresAt } });
    await tx.authMail.create({ data: { payload, expiresAt } });
  });
}

async function lockEmail(tx: Prisma.TransactionClient, email: string) {
  await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtextextended(${email}, 923751))) AS account_lock`;
}

export async function completeAccountLink(db: Database, raw: unknown, purpose: Purpose) {
  const fields = { token: tokenInput, password: passwordInput };
  const registration = purpose === "REGISTER" ?
    check(z.strictObject({ ...fields, displayName: displayNameInput, role: z.enum(["STUDENT", "RESEARCHER"]) }), raw) : null;
  const data = registration ?? check(z.strictObject(fields), raw);
  await throttle(db, "complete", "global", 120, 60);
  const digest = sha256(data.token);
  const link = await db.accountToken.findFirst({ where: { digest, purpose, expiresAt: { gt: new Date() } } });
  if (!link) throw invalidLink();
  const passwordHash = await hashPassword(data.password);
  await db.$transaction(async (tx) => {
    await lockEmail(tx, link.email);
    const deleted = await tx.accountToken.deleteMany({ where: { digest, purpose, expiresAt: { gt: new Date() } } });
    if (deleted.count !== 1) throw invalidLink();
    if (registration) {
      const result = await tx.user.createMany({ data: { email: link.email, normalizedEmail: link.email, verifiedAt: new Date(),
        displayName: registration.displayName, memberKind: registration.role, passwordHash }, skipDuplicates: true });
      if (!result.count) {
        const existing = await tx.user.findFirst({ where: { normalizedEmail: link.email, verifiedAt: { not: null },
          status: "ACTIVE", passwordHash: null }, select: { id: true } });
        if (!existing) throw invalidLink();
        const updated = await tx.user.updateMany({ where: { id: existing.id, status: "ACTIVE", passwordHash: null },
          data: { displayName: registration.displayName, memberKind: registration.role, passwordHash } });
        if (updated.count !== 1) throw invalidLink();
        await tx.session.updateMany({ where: { userId: existing.id, revokedAt: null }, data: { revokedAt: new Date() } });
      }
    } else {
      const user = await tx.user.findFirst({ where: { normalizedEmail: link.email, status: "ACTIVE",
        passwordHash: { not: null }, verifiedAt: { not: null } }, select: { id: true } });
      if (!user) throw invalidLink();
      const updated = await tx.user.updateMany({ where: { id: user.id, status: "ACTIVE" }, data: { passwordHash } });
      if (!updated.count) throw invalidLink();
      await tx.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
    }
    await tx.accountToken.deleteMany({ where: { email: link.email, purpose } });
  });
}

export function makeTotp(secret: string, label?: string) {
  return new TOTP({ issuer: "AfghanScholar", label, secret: Secret.fromBase32(secret), digits: 6, period: 30 });
}

export async function loginWithPassword(db: Database, raw: unknown, oldToken?: string) {
  const { email: entered, password, code } = check(z.strictObject({
    email: emailAddress, password: z.string().min(1).max(128), code: z.string().regex(/^\d{6}$/).optional(),
  }), raw);
  const email = entered.toLowerCase();
  await throttle(db, "login", "global", 240, 60);
  await throttle(db, "login", email, 10, 900);
  const account = await db.user.findUnique({ where: { normalizedEmail: email },
    select: { id: true, passwordHash: true, status: true, verifiedAt: true } });
  const valid = await verifyPassword(password, account?.passwordHash);
  if (!valid || !account?.verifiedAt || account.status !== "ACTIVE") throw invalidCredentials();

  return db.$transaction(async (tx) => {
    const [row] = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM users WHERE id = ${account.id}::uuid AND status = 'ACTIVE' AND verified_at IS NOT NULL
        AND password_hash = ${account.passwordHash} FOR UPDATE
    `;
    if (!row) throw invalidCredentials();
    const staff = await tx.roleGrant.findFirst({ where: { userId: account.id, revokedAt: null }, select: { id: true } });
    let mfaVerifiedAt: Date | undefined;
    if (staff) {
      if (!code) throw new AppError(401, "MFA_REQUIRED", "Enter your authenticator code.");
      const enrolled = await tx.authenticator.findUnique({ where: { userId: account.id } });
      if (!enrolled) throw invalidCredentials();
      const timestamp = Date.now();
      const delta = makeTotp(unseal(enrolled.secret, "totp:" + account.id)).validate({ token: code, window: 1, timestamp });
      if (delta === null) throw invalidCredentials();
      const step = BigInt(Math.floor(timestamp / 30000) + delta);
      const consumed = await tx.authenticator.updateMany({
        where: { userId: account.id, lastStep: { lt: step } }, data: { lastStep: step },
      });
      if (!consumed.count) throw invalidCredentials();
      mfaVerifiedAt = new Date(timestamp);
    }
    if (oldToken && tokenPattern.test(oldToken)) await tx.session.updateMany({
      where: { tokenHash: sessionHash(oldToken), revokedAt: null }, data: { revokedAt: new Date() },
    });
    return persistSession(tx, account.id, mfaVerifiedAt);
  });
}
