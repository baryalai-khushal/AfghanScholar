import { Secret } from "otpauth";
import type { Database } from "./db";
import { conflict, missing } from "./errors";
import { seal } from "./auth-crypto";
import { makeTotp } from "./password-auth";
import { check, emailAddress } from "./validation";

export async function enrollAdministrator(db: Database, email: string, rotate = false) {
  const normalizedEmail = check(emailAddress, email).toLowerCase();
  const secret = new Secret({ size: 20 }).base32;
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(780486532)) AS role_governance`;
    const [user] = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM users WHERE normalized_email = ${normalizedEmail} AND status = 'ACTIVE'
       AND verified_at IS NOT NULL AND password_hash IS NOT NULL FOR UPDATE
    `;
    if (!user) throw missing();
    const enrolled = await tx.authenticator.findUnique({ where: { userId: user.id }, select: { userId: true } });
    if (enrolled && !rotate) throw conflict();
    const cipher = seal(secret, "totp:" + user.id);
    await tx.authenticator.upsert({ where: { userId: user.id }, create: { userId: user.id, secret: cipher },
      update: { secret: cipher, lastStep: BigInt(-1) } });
    const grant = await tx.roleGrant.findFirst({ where: { userId: user.id, roleKey: "ADMIN", scope: "PLATFORM",
      revokedAt: null }, select: { id: true } });
    if (!grant) await tx.roleGrant.create({ data: { userId: user.id, roleKey: "ADMIN", scope: "PLATFORM" } });
    await tx.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
    await tx.auditEvent.create({ data: { actorId: user.id, targetId: user.id, action: enrolled ? "admin.authenticator.rotate" : "admin.authenticator.enroll",
      reason: "Trusted operator enrollment" } });
    return makeTotp(secret, normalizedEmail).toString();
  });
}
