import { doi, orcid } from "../validation";
import type { ExternalAffiliation, ExternalAuthor, ExternalWork } from "./types";

type ObjectRecord = Record<string, unknown>;
export const object = (value: unknown): ObjectRecord =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as ObjectRecord : {};
export const array = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
export function list(value: unknown) {
  if (!Array.isArray(value)) throw Error("Provider result array missing");
  return value;
}
export const text = (value: unknown, max = 500) =>
  typeof value === "string" && value.trim() && !value.includes("\0") ? value.trim().slice(0, max) : undefined;
export const integer = (value: unknown, min: number, max: number) =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max ? value : undefined;
export const count = (value: unknown) => integer(value, 0, 2147483647);
export const year = (value: unknown) => integer(value, 1000, 9999);
export const idDoi = (value: unknown) => doi.safeParse(value).data;
export const idOrcid = (value: unknown) => orcid.safeParse(value).data;
export function https(value: unknown) {
  if (typeof value !== "string" || value.length > 1900) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && url.href.length <= 2048 ? url.href : undefined;
  } catch { return undefined; }
}
export function date(y: unknown, m?: unknown, d?: unknown) {
  const yv = year(y);
  const mv = yv ? integer(m, 1, 12) : undefined;
  const dv = mv ? integer(d, 1, 31) : undefined;
  return { year: yv, month: mv, day: dv && yv && mv &&
    new Date(Date.UTC(yv, mv - 1, dv)).getUTCMonth() === mv - 1 ? dv : undefined };
}
export function isoDate(value: unknown, fallback?: unknown) {
  const match = typeof value === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value) : null;
  return match ? date(Number(match[1]), Number(match[2]), Number(match[3])) : date(fallback);
}
export function displayLicense(value: unknown) {
  const candidate = typeof value === "string" ? value.trim().toLowerCase().replace(/\/$/, "") : "";
  if (candidate === "cc0" || candidate === "cc-zero" || /^https?:\/\/creativecommons\.org\/publicdomain\/zero\/1\.0$/.test(candidate)) {
    return "https://creativecommons.org/publicdomain/zero/1.0/";
  }
  if (candidate === "cc-by" || candidate === "cc-by-sa") return undefined; // A short label does not identify the applicable version.
  const match = /^https?:\/\/creativecommons\.org\/licenses\/(by|by-sa)\/(2\.0|2\.5|3\.0|4\.0)$/.exec(candidate);
  return match ? "https://creativecommons.org/licenses/" + match[1] + "/" + match[2] + "/" : undefined;
}
export function authorName(name: unknown, id: unknown, orcidValue: unknown, affiliations: ExternalAffiliation[]): ExternalAuthor[] {
  const label = text(name, 250);
  return label ? [{ name: label, externalId: text(id), orcid: idOrcid(orcidValue), affiliations }] : [];
}
export function affiliation(name: unknown, ror?: unknown, scope: ExternalAffiliation["scope"] = "publication"): ExternalAffiliation[] {
  const label = text(name, 250);
  const code = text(ror, 60)?.replace(/^https:\/\/ror\.org\//i, "").toLowerCase();
  return label ? [{ name: label, ror: code && /^0[a-hj-km-np-tv-z0-9]{6}[0-9]{2}$/.test(code) ? code : undefined, scope }] : [];
}
export const labels = (values: unknown) => [...new Set(array(values).flatMap((value) => text(value, 160) ?? []))].slice(0, 50);
export function references(values: ExternalWork["references"]) {
  return [...new Map(values.filter(({ doi, id }) => Boolean(doi || id)).map((value) => [value.doi ?? value.id, value])).values()].slice(0, 300);
}
export function invertedAbstract(value: unknown) {
  const words = new Map<number, string>();
  for (const [term, positions] of Object.entries(object(value))) {
    if (!term || term.length > 100 || /\s/.test(term)) return undefined;
    for (const position of array(positions)) {
      const index = integer(position, 0, 4000);
      if (index === undefined || words.has(index)) return undefined;
      words.set(index, term);
    }
  }
  if (!words.size) return undefined;
  const sentence = [...words].sort(([a], [b]) => a - b).map(([position, term], index) => position === index ? term : null);
  return sentence.some((word) => word === null) ? undefined : text(sentence.join(" "), 20000);
}
export function markupAbstract(value: unknown) {
  const raw = text(value, 45000);
  if (!raw) return undefined;
  const plain = raw.replace(/<[^>]*>/g, " ").replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, entity: string) =>
    ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " }[entity] ?? "")).replace(/\s+/g, " ");
  return text(plain, 20000);
}
