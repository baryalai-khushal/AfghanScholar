import { z } from "zod";
import type { Database } from "./db";
import { AppError, missing } from "./errors";
import { requirePermission, type Actor } from "./identity";
import { check, nonempty, optionalText, uuid } from "./validation";
import { publicResearcher } from "./catalog-read";

export async function reviewResearcher(db: Database, actor: Actor, id: string, raw: unknown) {
  await requirePermission(db, actor, "CATALOG_PUBLISH", undefined, true);
  const { verified, note, updatedAt } = check(z.strictObject({
    verified: z.boolean(), note: nonempty(500), updatedAt: z.iso.datetime(),
  }), raw);
  await db.$transaction(async (tx) => {
    const found = await tx.researcher.findFirst({ where: { id: check(uuid, id), ...publicResearcher }, select: { ownerId: true } });
    if (!found) throw missing();
    if (found.ownerId === actor.userId) throw new AppError(403, "FORBIDDEN", "A different staff member must verify this profile.");
    if (!(await tx.researcher.updateMany({ where: { id, updatedAt: new Date(updatedAt), ...publicResearcher },
      data: { verifiedAt: verified ? new Date() : null } })).count) {
      throw new AppError(412, "STALE_VERSION", "The profile changed. Reload before continuing.");
    }
    await tx.auditEvent.create({ data: { actorId: actor.userId, targetId: id, action: verified ? "researcher.verify" : "researcher.unverify", reason: note } });
  });
}

export async function reviewInstitution(db: Database, actor: Actor, id: string, raw: unknown) {
  await requirePermission(db, actor, "INSTITUTION_VERIFY", undefined, true);
  const { status, note, description, updatedAt } = check(z.strictObject({
    status: z.enum(["PENDING", "VERIFIED", "SUSPENDED"]), note: nonempty(500), description: optionalText(10000),
    updatedAt: z.iso.datetime(),
  }), raw);
  await db.$transaction(async (tx) => {
    const changed = await tx.institution.updateMany({ where: { id: check(uuid, id), updatedAt: new Date(updatedAt) },
      data: { status, isPublic: status !== "SUSPENDED", description: description ?? null } });
    if (!changed.count) throw new AppError(412, "STALE_VERSION", "The profile changed. Reload before continuing.");
    await tx.auditEvent.create({ data: { actorId: actor.userId, targetId: id, action: "institution." + status.toLowerCase(), reason: note } });
  });
}
