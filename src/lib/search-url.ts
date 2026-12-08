import { pathFor, type Locale } from "./i18n";

export type SearchParams = Record<string, string | string[] | undefined>;

export function single(params: SearchParams, key: string) {
  const value = params[key];
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

export function searchHref(locale: Locale, params: Record<string, string | number | undefined> = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== "") query.set(key, String(value));
  return pathFor(locale, "/search") + (query.size ? "?" + query.toString() : "");
}
