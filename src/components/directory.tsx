import Link from "next/link";
import Form from "next/form";
import { Search } from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { discoveryCopy } from "@/lib/discovery-copy";
import { pathFor, t, type Locale } from "@/lib/i18n";
import { AppError } from "@/server/errors";

export function DirectorySearch({ locale, destination, label, query, filters }: {
  locale: Locale; destination: string; label: string; query: string; filters?: React.ReactNode;
}) {
  return <Form className="directory-controls" role="search" action={pathFor(locale, destination)} aria-label={label}>
    <div className="search-form directory-search">
      <Search className="search-icon" size={19} aria-hidden />
      <Input name="q" type="search" dir="auto" defaultValue={query} maxLength={200} aria-label={label} placeholder={label} />
      <Button type="submit">{t(locale).search}</Button>
    </div>
    <div className="directory-filters">{filters}</div>
  </Form>;
}

export function VerificationFilter({ locale, value }: { locale: Locale; value: string }) {
  const c = discoveryCopy(locale);
  return <label className="paper-field"><span>{c.verifyStatus}</span>
    <select name="verified" defaultValue={value}><option value="">{c.anyStatus}</option>
      <option value="true">{c.verified}</option><option value="false">{c.unverified}</option></select>
  </label>;
}

export function DirectoryNext({ locale, destination, cursor, filters }: {
  locale: Locale; destination: string; cursor?: string | null; filters: Record<string, string>;
}) {
  if (!cursor) return null;
  return <nav className="pagination" aria-label={t(locale).page}>
    <Link className="text-link" href={pathFor(locale, destination + "?" + new URLSearchParams({ ...filters, cursor }))}>{t(locale).next}</Link>
  </nav>;
}

export async function directoryPage<T>(cursor: string, query: (cursor?: string) => Promise<T>) {
  try { return await query(cursor || undefined); }
  catch (error) {
    if (cursor && error instanceof AppError && error.code === "INVALID_CURSOR") return query();
    throw error;
  }
}
