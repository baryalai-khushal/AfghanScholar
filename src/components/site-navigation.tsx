"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ChevronDown, Globe2 } from "lucide-react";
import { discoveryCopy } from "@/lib/discovery-copy";
import { languageNames, locales, pathFor, t, type Locale } from "@/lib/i18n";

export function MainNavigation({ locale }: { locale: Locale }) {
  const m = t(locale);
  const pathname = usePathname();
  const paths = [
    { label: m.papers, path: "/search", alias: "/works" },
    { label: m.researchers, path: "/researchers" },
    { label: m.universities, path: "/institutions" },
    { label: discoveryCopy(locale).analytics, path: "/analytics" },
  ];

  function isActive(path: string) {
    return pathname === pathFor(locale, path) || pathname.startsWith(pathFor(locale, path) + "/");
  }

  return <nav className="site-nav" aria-label={m.directory}>
    {paths.map(({ label, path, alias }) =>
      <Link key={path} href={pathFor(locale, path)}
        aria-current={isActive(path) || (alias && isActive(alias)) ? "page" : undefined}>{label}</Link>)}
  </nav>;
}

export function LanguageSwitcher({ locale }: { locale: Locale }) {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const suffix = pathname.slice(pathFor(locale).length);
  return <details className="language-menu" onKeyDown={(event) => {
    if (event.key !== "Escape" || !event.currentTarget.open) return;
    event.currentTarget.open = false;
    event.currentTarget.querySelector("summary")?.focus();
  }}>
    <summary className="language-trigger" aria-label={t(locale).language}>
      <Globe2 size={17} aria-hidden /><span lang={locale}>{languageNames[locale]}</span><ChevronDown size={13} aria-hidden />
    </summary>
    <nav aria-label={t(locale).language} className="language-options">
      {locales.map((nextLocale) => <Link key={nextLocale}
        href={pathFor(nextLocale, suffix) + (search ? "?" + search : "")} hrefLang={nextLocale}
        lang={nextLocale} dir={nextLocale === "en" ? "ltr" : "rtl"}
        aria-current={nextLocale === locale ? "true" : undefined}
        onClick={(event) => event.currentTarget.closest("details")?.removeAttribute("open")}>
        {languageNames[nextLocale]}
      </Link>)}
    </nav>
  </details>;
}
