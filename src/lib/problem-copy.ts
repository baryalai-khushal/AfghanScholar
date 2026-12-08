import { authCopy } from "./auth-copy";
import { discoveryCopy } from "./discovery-copy";
import { paperCopy } from "./paper-copy";
import type { Locale } from "./i18n";

export function requestLocale(value: string | null): Locale {
  const languages = (value ?? "").slice(0, 512).split(",").map((option) => {
    const [tag, weight] = option.trim().split(";q=");
    return { tag: tag.toLowerCase(), weight: weight === undefined ? 1 : Number(weight) };
  }).filter(({ weight }) => weight > 0).sort((a, b) => b.weight - a.weight);
  for (const { tag } of languages) {
    if (/^(fa|prs)(-|$)/.test(tag)) return "fa-AF";
    if (/^ps(-|$)/.test(tag)) return "ps-AF";
    if (/^en(-|$)/.test(tag)) return "en";
  }
  return "en";
}

const messages = {
  required: ["Complete this field.", "این بخش را تکمیل کنید.", "دا برخه بشپړه کړئ."],
  format: ["Check the format of this field.", "قالب این بخش را بررسی کنید.", "د دې برخې بڼه وګورئ."],
  length: ["Check the length or allowed range.", "طول یا محدودهٔ مجاز را بررسی کنید.", "اوږدوالی یا منل شوې کچه وګورئ."],
  missing: ["The requested page or record is unavailable.", "صفحه یا رکورد در دسترس نیست.", "غوښتل شوې پاڼه یا ریکارډ نشته."],
  stale: ["The record changed. Reload and try again.", "رکورد تغییر کرده است. صفحه را دوباره باز کنید.", "ریکارډ بدل شوی. پاڼه بیا پرانیزئ."],
  cursor: ["This page link has expired. Open the list again.", "پیوند این صفحه منقضی شده است. فهرست را دوباره باز کنید.", "د دې پاڼې تړونی پای ته رسېدلی. لړلیک بیا پرانیزئ."],
  payload: ["The request is too large.", "حجم درخواست بیش از حد است.", "غوښتنه ډېره لویه ده."],
  media: ["This request format is unsupported.", "قالب این درخواست پشتیبانی نمی‌شود.", "د دې غوښتنې بڼه نه منل کېږي."],
  collection: ["The collection limit has been reached.", "به حداکثر شمار مجموعه‌ها رسیده‌اید.", "د ټولګو شمېر حد ته رسېدلی."],
  scan: ["The scanner is unavailable. The file was discarded.", "اسکنر در دسترس نیست. فایل ذخیره نشد.", "سکنر نشته. دوتنه خوندي نه شوه."],
  duplicate: ["A similar catalog record already exists.", "رکورد مشابهی در فهرست موجود است.", "په لړلیک کې ورته ریکارډ شته."],
} as const;

export function problemCopy(locale: Locale, key: keyof typeof messages) {
  return messages[key][locale === "en" ? 0 : locale === "fa-AF" ? 1 : 2];
}

export function localizedProblem(locale: Locale, issue: { status: number; code: string; message: string; fields?: string[] }) {
  if (locale === "en") return issue.message;
  const a = authCopy(locale), p = paperCopy(locale), d = discoveryCopy(locale);
  const labels: Record<string, string> = {
    title: p.title, year: p.year, summary: p.abstract, publicationDate: p.year, language: p.language, type: p.type,
    authors: p.authors, doi: p.doi, country: d.countryCode, name: a.name, displayName: a.name, institutionId: a.university,
    departmentId: a.department, keywords: p.keywords, categoryIds: p.categories, publisher: p.publisher, series: p.series, editors: p.editors, volume: p.volume, issue: p.issue,
    pages: p.pages, venue: p.venue, note: p.reviewNote, version: p.status, email: a.email, password: a.password,
    biography: a.biography, interests: a.interests, rights: p.rights, filename: p.documents, verified: d.verifyStatus,
  };
  switch (issue.code) {
    case "INVALID_INPUT": {
      const names = [...new Set(issue.fields?.flatMap((field) => {
        const key = field.startsWith("metadata.") ? field.slice(9).split(".")[0] : field.split(".")[0];
        return labels[key] ? [labels[key]] : [];
      }))];
      return a.invalid + (names.length ? " " + names.join(" · ") : "");
    }
    case "INVALID_LINK": return a.invalidLink;
    case "INVALID_CREDENTIALS": return a.invalidCredentials;
    case "MFA_REQUIRED": return a.codeHint;
    case "AUTHENTICATION_REQUIRED": return a.loginHint;
    case "INVALID_CURSOR": return problemCopy(locale, "cursor");
    case "COLLECTION_LIMIT": return problemCopy(locale, "collection");
    case "PDF_SCAN_UNAVAILABLE": return problemCopy(locale, "scan");
    case "POSSIBLE_DUPLICATE": return problemCopy(locale, "duplicate");
    case "PDF_TOO_LARGE": return p.limit;
    case "PROVIDER_IMPORT_DISABLED": return p.enable;
    case "PROVIDER_STALE": return p.cached;
    case "ORCID_FAILED": case "ORCID_DISABLED": return d.orcidFailed;
  }
  if (issue.status === 403) return a.forbidden;
  if (issue.status === 404) return problemCopy(locale, "missing");
  if (issue.status === 409) return a.conflict;
  if (issue.status === 412 || issue.status === 428) return problemCopy(locale, "stale");
  if (issue.status === 413) return problemCopy(locale, "payload");
  if (issue.status === 415) return problemCopy(locale, "media");
  if (issue.status === 429) return a.slow;
  return issue.status < 500 ? a.invalid : a.unavailable;
}
