import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isLocale, locales, t } from "@/lib/i18n";
import { Footer, Header } from "@/components/site-shell";
import { pageActor } from "@/server/page-auth";
import { LocalizedValidation } from "@/components/localized-validation";
import { SessionContextProvider } from "@/components/session-context";
import "./globals.css";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const m = t(isLocale(locale) ? locale : "en");
  return { title: { default: "AfghanScholar", template: "%s · AfghanScholar" }, description: m.heroDescription };
}

export const dynamicParams = false;

export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export default async function LocaleLayout({ children, params }: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();

  const actor = await pageActor();
  return (
    <html lang={locale} dir={locale === "en" ? "ltr" : "rtl"}>
      <body>
        <a className="skip-link" href="#main">{t(locale).skip}</a>
        <Header locale={locale} signedIn={Boolean(actor)} />
        <SessionContextProvider signedIn={Boolean(actor)}><main id="main" tabIndex={-1}>{children}</main></SessionContextProvider>
        <Footer locale={locale} />
        <LocalizedValidation locale={locale} />
      </body>
    </html>
  );
}
