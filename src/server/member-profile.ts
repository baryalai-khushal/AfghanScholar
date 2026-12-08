import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Database } from "./db";
import type { Actor } from "./identity";
import { denied, invalid, missing } from "./errors";
import { check, nonempty, normalize, optionalText, orcid, safeUrl, uuid } from "./validation";
import { displayNameInput } from "./password-auth";

const link = z.strictObject({ label: nonempty(200), url: safeUrl.refine((url) => url.startsWith("https://")) });
const profile = z.strictObject({
  displayName: displayNameInput,
  biography: optionalText(4000),
  institutionId: uuid.optional(),
  departmentId: uuid.optional(),
  interests: z.array(nonempty(100)).max(15),
  orcid: orcid.optional(),
  publications: z.array(link).max(30),
  links: z.array(link).max(12),
  isPublic: z.boolean(),
}).superRefine((value, ctx) => {
  if (value.departmentId && !value.institutionId) {
    ctx.addIssue({ code: "custom", path: ["departmentId"], message: "Choose a university first." });
  }
  for (const key of ["links", "publications"] as const) {
    if (new Set(value[key].map(({ url }) => url)).size !== value[key].length) {
      ctx.addIssue({ code: "custom", path: [key], message: "Duplicate URL." });
    }
  }
});

const profileFields = { slug: true, displayName: true, publicBio: true, institutionId: true, departmentId: true,
  interests: true, orcid: true, orcidAuthenticatedAt: true, academicLinks: true, publications: true, isPublic: true,
} as const;

export async function updateMember(db: Database, actor: Actor, raw: unknown) {
  const { displayName } = check(z.strictObject({ displayName: displayNameInput }), raw);
  const result = await db.user.updateMany({ where: { id: actor.userId, status: "ACTIVE", verifiedAt: { not: null } },
    data: { displayName } });
  if (!result.count) throw denied();
  return { displayName };
}

function requireResearcher(actor: Actor) {
  if (actor.user.memberKind !== "RESEARCHER") throw denied();
}

export async function ownResearcher(db: Database, actor: Actor) {
  requireResearcher(actor);
  return db.researcher.findUnique({ where: { ownerId: actor.userId }, select: profileFields });
}

export async function saveResearcher(db: Database, actor: Actor, raw: unknown) {
  requireResearcher(actor);
  const input = check(profile, raw);
  return db.$transaction(async (tx) => {
    if (input.institutionId && !(await tx.institution.findFirst({
      where: { id: input.institutionId, isPublic: true, status: { not: "SUSPENDED" } }, select: { id: true },
    }))) throw invalid("Choose a listed university.");
    if (input.departmentId && !(await tx.department.findFirst({
      where: { id: input.departmentId, institutionId: input.institutionId }, select: { id: true },
    }))) throw invalid("Choose a department at the selected university.");
    const data = { displayName: input.displayName, normalizedName: normalize(input.displayName, "fa-AF"),
      publicBio: input.biography ?? null, orcid: input.orcid ?? null, institutionId: input.institutionId ?? null,
      departmentId: input.departmentId ?? null, interests: [...new Map(input.interests.map((value) => [normalize(value), value])).values()],
      academicLinks: input.links, publications: input.publications, isPublic: input.isPublic,
    };
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${actor.userId}::uuid FOR UPDATE`;
    const existing = await tx.researcher.findUnique({ where: { ownerId: actor.userId }, select: { orcid: true } });
    return tx.researcher.upsert({
      where: { ownerId: actor.userId },
      create: { ...data, ownerId: actor.userId, slug: "profile-" + randomUUID() },
      update: { ...data, verifiedAt: null, orcidAuthenticatedAt: existing?.orcid === data.orcid ? undefined : null },
      select: profileFields,
    });
  });
}

export async function profileInstitutions(db: Database, actor: Actor) {
  requireResearcher(actor);
  return db.institution.findMany({
    where: { isPublic: true, status: { not: "SUSPENDED" } }, orderBy: [{ normalizedName: "asc" }, { id: "asc" }],
    select: { id: true, displayName: true, departments: {
      orderBy: [{ normalizedName: "asc" }, { id: "asc" }], select: { id: true, name: true },
    } },
  });
}

export async function publishedMemberProfile(db: Database, slug: string) {
  const record = await db.researcher.findFirst({
    where: { slug, isPublic: true, owner: { status: "ACTIVE", verifiedAt: { not: null } } },
    select: { ...profileFields, institution: { select: { displayName: true, isPublic: true, status: true } },
      department: { select: { name: true } } },
  });
  if (!record) throw missing();
  const visible = record.institution?.isPublic && record.institution.status !== "SUSPENDED";
  return { slug: record.slug, displayName: record.displayName, biography: record.publicBio, orcid: record.orcid,
    interests: record.interests, institution: visible ? record.institution?.displayName : null,
    department: visible ? record.department?.name : null,
    links: z.array(link).parse(record.academicLinks ?? []), publications: z.array(link).parse(record.publications ?? []),
  };
}
