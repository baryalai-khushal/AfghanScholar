import { createHash } from "node:crypto";
import { z } from "zod";
import { Access, WorkType } from "../generated/prisma/enums";
import { invalid } from "./errors";

export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
export const uuid = z.uuid();
export const slug = z.string().min(1).max(120).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const nonempty = (max: number) => z.string().trim().min(1).max(max).refine((v) => !v.includes("\0"));
export const optionalText = (max: number) => nonempty(max).optional();
export const languageTag = nonempty(35).transform((value, ctx) => {
  try { return Intl.getCanonicalLocales(value)[0]; }
  catch { ctx.addIssue({ code: "custom", message: "Invalid language tag" }); return z.NEVER; }
});
export const safeUrl = z.url({ protocol: /^https?$/ }).max(2048).refine((value) => {
  const url = new URL(value);
  return !url.username && !url.password;
}).transform((value) => new URL(value).href).pipe(z.string().max(2048));
export const sha256Value = z.string().regex(/^[a-f0-9]{64}$/);
export const emailAddress = z.string().trim().max(254).pipe(z.email());
export const year = z.number().int().min(1000).max(9999);
export const take = z.number().int().min(1).max(50).default(20);

export function check<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    const fields = [...new Set(result.error.issues.map(({ path }) => path.join(".") || "input"))];
    throw invalid("Check the following fields: " + fields.join(", ") + ".", fields);
  }
  return result.data;
}

export function normalize(value: string, language?: string) {
  const text = value.normalize("NFKC").toLowerCase().replace(/ك/g, "ک");
  return (language === "fa-AF" ? text.replace(/ي/g, "ی") : text)
    .replace(/[\u064B-\u065F\u0670]/g, "").replace(/\u200c/g, " ")
    .replace(/[۰-۹٠-٩]/g, (digit) => String(digit.charCodeAt(0) % 16)).replace(/\s+/g, " ").trim();
}

export function normalizeDoi(value: string) {
  return value.trim().replace(/^(?:doi:\s*|https?:\/\/(?:dx\.)?doi\.org\/)/i, "").toLowerCase();
}

export const doi = nonempty(512).transform(normalizeDoi).pipe(
  z.string().regex(/^10\.\d{4,9}\/[!-~]+$/).refine((value) => !/[<>?#]/.test(value)),
);

export const orcid = nonempty(70).transform((value) => value.replace(/^https:\/\/orcid\.org\//i, "").toUpperCase())
  .pipe(z.string().regex(/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/).refine((value) => {
    const digits = value.replace(/-/g, "");
    const sum = [...digits.slice(0, 15)].reduce((n, digit) => (n + Number(digit)) * 2, 0);
    return (digits[15] === "X" ? 10 : Number(digits[15])) === (12 - sum % 11) % 11;
  }));

export const publicationDate = z.strictObject({
  year, month: z.number().int().min(1).max(12).optional(), day: z.number().int().min(1).max(31).optional(),
}).refine(({ year: y, month, day }) =>
  day === undefined || (month !== undefined && new Date(Date.UTC(y, month - 1, day)).getUTCMonth() === month - 1),
  "Invalid calendar date");

const rawWorkInput = z.strictObject({
  slug, title: nonempty(1000), summary: optionalText(20000), language: languageTag,
  type: z.enum(WorkType), publicationDate: publicationDate.optional(), venue: optionalText(250),
  publisher: optionalText(250), series: optionalText(250), editors: z.array(nonempty(250)).max(20).default([]),
  volume: optionalText(40), issue: optionalText(80), pages: optionalText(80), doi: doi.optional(),
  alternateTitles: z.array(z.strictObject({ title: nonempty(1000), language: languageTag })).max(15).default([]),
  categoryIds: z.array(uuid).max(30).default([]),
  keywords: z.array(nonempty(160)).max(50).default([]),
  authors: z.array(z.strictObject({
    researcherId: uuid.optional(), name: nonempty(250), citationName: optionalText(250), corporate: z.boolean().default(false),
    affiliations: z.array(z.strictObject({
      institutionId: uuid, departmentId: uuid.optional(), reportedName: optionalText(250),
    })).max(12).default([]),
  })).max(100).default([]),
  locations: z.array(z.strictObject({
    url: safeUrl, access: z.enum(Access), license: optionalText(255),
  })).max(20).default([]),
  source: z.strictObject({ sourceId: uuid, externalRecordId: nonempty(512) }).optional(),
  publish: z.boolean().default(false),
});

const paperMetadataInputBase = rawWorkInput.omit({ slug: true, source: true, publish: true });
export const paperMetadataInput = paperMetadataInputBase.superRefine(validateWorkPeople);
export const workInput = rawWorkInput.superRefine(validateWorkPeople);

function validateWorkPeople({ authors, alternateTitles, locations }: z.output<typeof paperMetadataInputBase>, ctx: z.RefinementCtx) {
  const researchers = authors.flatMap((author) => author.researcherId ? [author.researcherId] : []);
  if (new Set(researchers).size !== researchers.length) ctx.addIssue({ code: "custom", path: ["authors"], message: "Duplicate researcher" });
  if (authors.some((author) => author.corporate && author.researcherId)) ctx.addIssue({ code: "custom", path: ["authors"], message: "Corporate author cannot link to a person" });
  const titles = alternateTitles.map(({ title, language }) => language + ":" + normalize(title, language));
  if (new Set(titles).size !== titles.length) ctx.addIssue({ code: "custom", path: ["alternateTitles"], message: "Duplicate title" });
  if (new Set(locations.map(({ url }) => url)).size !== locations.length) ctx.addIssue({ code: "custom", path: ["locations"], message: "Duplicate location" });
}
