"use client";

import { useParams } from "next/navigation";
import { authCopy } from "@/lib/auth-copy";
import { isLocale } from "@/lib/i18n";
import { Button } from "@/components/ui/button";

export default function PageError({ reset }: { reset: () => void }) {
  const route = useParams();
  const locale = typeof route.locale === "string" && isLocale(route.locale) ? route.locale : "en";
  const label = locale === "fa-AF" ? "تلاش دوباره" : locale === "ps-AF" ? "بیا هڅه وکړئ" : "Try again";
  return <section className="container standard-page"><div className="empty-state" role="alert">
    <h1>{authCopy(locale).unavailable}</h1><Button onClick={reset}>{label}</Button>
  </div></section>;
}
