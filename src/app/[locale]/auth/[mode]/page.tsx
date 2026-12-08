import { notFound } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { authCopy } from "@/lib/auth-copy";
import type { Locale } from "@/lib/i18n";

const modes = ["login", "register", "verify", "forgot", "reset"] as const;

export const metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export default async function AuthPage({ params, searchParams }: {
  params: Promise<{ locale: Locale; mode: string }>;
  searchParams: Promise<{ done?: string }>;
}) {
  const [{ locale, mode }, { done }] = await Promise.all([params, searchParams]);
  const validMode = modes.find((value) => value === mode);
  if (!validMode) notFound();
  return <div className="container standard-page">
    <AuthForm key={validMode} locale={locale} mode={validMode} notice={mode === "login" ?
      (done === "verified" ? "verified" : done === "reset" ? "resetDone" : undefined) : undefined} />
  </div>;
}
