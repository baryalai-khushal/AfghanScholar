import Link from "next/link";
import { BookOpen, UserRound } from "lucide-react";
import { discoveryCopy } from "@/lib/discovery-copy";
import { authCopy } from "@/lib/auth-copy";
import { Suspense } from "react";
import { pathFor, t, type Locale } from "@/lib/i18n";
import { LanguageSwitcher, MainNavigation } from "./site-navigation";

export function Brand({ locale }: { locale: Locale }) {
  return <Link href={pathFor(locale)} className="brand" aria-label="AfghanScholar">
    <span className="brand-mark"><BookOpen size={19} strokeWidth={1.8} aria-hidden /></span>
    <span dir="ltr">Afghan<span>Scholar</span></span>
  </Link>;
}

export function Header({ locale, signedIn }: { locale: Locale; signedIn: boolean }) {
  const m = authCopy(locale);
  return <header className="site-header">
    <div className="container header-inner">
      <Brand locale={locale} />
      <MainNavigation locale={locale} />
      <div className="header-actions">
        <Suspense fallback={<span className="language-fallback" />}>
          <LanguageSwitcher locale={locale} />
        </Suspense>
        <Link className="library-link" href={pathFor(locale, signedIn ? "/account" : "/auth/login")} aria-label={signedIn ? m.account : m.login}>
          <UserRound size={17} aria-hidden /><span>{signedIn ? m.account : m.login}</span>
        </Link>
      </div>
    </div>
  </header>;
}

export function Footer({ locale }: { locale: Locale }) {
  const m = t(locale);
  return <footer className="site-footer">
    <div className="container footer-inner">
      <Brand locale={locale} />
      <nav aria-label={m.directory}>
        <Link href={pathFor(locale, "/search")}>{m.papers}</Link>
        <Link href={pathFor(locale, "/researchers")}>{m.researchers}</Link>
        <Link href={pathFor(locale, "/institutions")}>{m.universities}</Link>
        <Link href={pathFor(locale, "/analytics")}>{discoveryCopy(locale).analytics}</Link>
      </nav>
      <Link href={pathFor(locale, "/admin")}>{m.admin}</Link>
    </div>
  </footer>;
}
