"use client";

import { SearchX } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { isLocale, pathFor, t } from "@/lib/i18n";
import { problemCopy } from "@/lib/problem-copy";

export default function NotFound() {
  const route = useParams();
  const locale = typeof route.locale === "string" && isLocale(route.locale) ? route.locale : "en";
  return <section className="container standard-page">
    <div className="empty-state">
      <SearchX size={24} aria-hidden />
      <h1>{t(locale).missingTitle}</h1>
      <p>{problemCopy(locale, "missing")}</p>
      <Link href={pathFor(locale)} className="text-link">AfghanScholar</Link>
    </div>
  </section>;
}
