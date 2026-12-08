import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { PermissionKey, RoleKey } from "../generated/prisma/enums";
import type { Database } from "./db";
import { AppError, conflict, denied, missing } from "./errors";
import { check, emailAddress, uuid } from "./validation";

export const sessionCookie = "__Host-afghanscholar_session";
export const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const sessionLifetime = 7 * 24 * 60 * 60 * 1000;
export const sessionHash = (token: string) => createHash("sha256").update(token).digest("hex");
const unauthorized = () => new AppError(401, "AUTHENTICATION_REQUIRED", "Sign in to continue.");

export async function registerVerifiedUser(db: Database, input: unknown) {
  // This is a trusted identity-provider entry point after verified email proof.
  const email = check(emailAddress, input);
  const normalizedEmail = email.toLowerCase();
  await db.user.createMany({ data: { email, normalizedEmail, verifiedAt: new Date() }, skipDuplicates: true });
  const account = await db.user.findUniqueOrThrow({ where: { normalizedEmail }, select: { id: true, status: true, verifiedAt: true } });
  if (account.status !== "ACTIVE" || !account.verifiedAt) throw unauthorized();
  return { id: account.id };
}

export async function issueVerifiedSession(db: Database, userId: string, verifiedMfaAt?: Date) {
  // Call only after email proof and, if supplied, fresh MFA proof. Never accept a client-provided timestamp.
  check(uuid, userId);
  const now = new Date();
  if (verifiedMfaAt && !(verifiedMfaAt <= now && now.getTime() - verifiedMfaAt.getTime() <= 5 * 60 * 1000)) throw denied();
  const active = await db.user.findFirst({ where: { id: userId, status: "ACTIVE", verifiedAt: { not: null } }, select: { id: true } });
  if (!active) throw unauthorized();

  return persistSession(db, userId, verifiedMfaAt);
}

export async function persistSession(db: Pick<Database, "session">, userId: string, verifiedMfaAt?: Date) {
  const now = new Date();
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + sessionLifetime);
  await db.session.create({ data: { userId, tokenHash: sessionHash(token), expiresAt, mfaVerifiedAt: verifiedMfaAt }, select: { id: true } });
  return { token, expiresAt };
}

export async function authenticate(db: Database, token: string | undefined) {
  if (!token || !tokenPattern.test(token)) throw unauthorized();
  const session = await db.session.findFirst({
    where: { tokenHash: sessionHash(token), revokedAt: null, expiresAt: { gt: new Date() },
      user: { status: "ACTIVE", verifiedAt: { not: null } } },
    select: { id: true, userId: true, mfaVerifiedAt: true, user: { select: { email: true, verifiedAt: true, displayName: true, memberKind: true } } },
  });
  if (!session) throw unauthorized();
  return session;
}

export type Actor = Awaited<ReturnType<typeof authenticate>>;

export async function revokeSession(db: Database, actor: Actor) {
  await db.session.updateMany({ where: { id: actor.id, userId: actor.userId, revokedAt: null }, data: { revokedAt: new Date() } });
}

export async function requirePermission(db: Database, actor: Actor, permission: PermissionKey, institutionId?: string, stepUp = false) {
  if (!actor.mfaVerifiedAt || (stepUp && Date.now() - actor.mfaVerifiedAt.getTime() > 15 * 60 * 1000)) throw denied();
  const grant = await db.roleGrant.findFirst({
    where: { userId: actor.userId, revokedAt: null, scope: institutionId ? "INSTITUTION" : "PLATFORM",
      user: { status: "ACTIVE", verifiedAt: { not: null } },
      institutionId: institutionId ?? null, institution: institutionId ? { status: "VERIFIED" } : undefined,
      role: { permissions: { some: { permissionKey: permission } } } }, select: { id: true },
  });
  if (!grant) throw denied();
}

const grantInput = z.strictObject({ userId: uuid, roleKey: z.enum(RoleKey), institutionId: uuid.optional(), grantedById: uuid.optional() });

export async function grantRole(db: Database, input: unknown) {
  // Trusted bootstrap and role workflow entry point. HTTP clients cannot call it.
  const { institutionId, ...data } = check(grantInput, input);
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(780486532)) AS role_governance`;
    const role = await tx.role.findUniqueOrThrow({ where: { key: data.roleKey }, select: { scope: true } });
    if ((role.scope === "INSTITUTION") !== Boolean(institutionId)) throw denied();
    if (!(await tx.user.findFirst({ where: { id: data.userId, status: "ACTIVE", verifiedAt: { not: null } }, select: { id: true } }))) throw missing();
    if (institutionId && !(await tx.institution.findFirst({ where: { id: institutionId, status: "VERIFIED" }, select: { id: true } }))) throw denied();
    const current = await tx.roleGrant.findFirst({
      where: { userId: data.userId, revokedAt: null, institutionId: institutionId ?? null,
        roleKey: role.scope === "PLATFORM" ? data.roleKey : undefined },
      select: { id: true, roleKey: true },
    });
    if (current && current.roleKey !== data.roleKey) throw conflict();
    return current ?? tx.roleGrant.create({ data: { ...data, institutionId, scope: role.scope }, select: { id: true, roleKey: true } });
  });
}

export async function revokeRole(db: Database, id: string) {
  check(uuid, id);
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(780486532)) AS role_governance`;
    const grant = await tx.roleGrant.findUnique({ where: { id }, select: { revokedAt: true, roleKey: true, institutionId: true } });
    if (!grant) throw missing();
    if (grant.revokedAt) return;
    if (grant.roleKey === "ADMIN" || grant.roleKey === "INSTITUTION_ADMIN") {
      const other = await tx.roleGrant.findFirst({ where: { id: { not: id }, roleKey: grant.roleKey,
        institutionId: grant.institutionId, revokedAt: null, user: { status: "ACTIVE", verifiedAt: { not: null } } }, select: { id: true } });
      if (!other) throw new AppError(409, "LAST_ADMIN", "The scope must retain an active administrator.");
    }
    await tx.roleGrant.update({ where: { id }, data: { revokedAt: new Date() }, select: { id: true } });
  });
}
