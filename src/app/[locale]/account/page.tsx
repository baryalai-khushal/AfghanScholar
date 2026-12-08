import Link from "next/link";
import { AccountDetailsForm, LogoutButton } from "@/components/account-forms";
import { PageHeading } from "@/components/page-elements";
import { paperCopy } from "@/lib/paper-copy";
import { authCopy } from "@/lib/auth-copy";
import { pathFor, t, type Locale } from "@/lib/i18n";
import { isAdministrator, requirePageActor } from "@/server/page-auth";

export const metadata = { robots: { index: false, follow: false } };

export default async function Account({ params, searchParams }: {
  params: Promise<{ locale: Locale }>; searchParams: Promise<{ restricted?: string }>;
}) {
  const [{ locale }, query] = await Promise.all([params, searchParams]);
  const actor = await requirePageActor(locale);
  const m = authCopy(locale);
  const admin = await isAdministrator(actor);
  return <div className="container standard-page">
    <PageHeading title={m.account} />
    {query.restricted === "1" && <p className="field-error" role="alert">{m.adminRestricted}</p>}
    <div className="account-grid">
      <section className="account-panel">
        <h2>{m.editAccount}</h2>
        <AccountDetailsForm locale={locale} email={actor.user.email ?? ""} displayName={actor.user.displayName ?? ""} />
      </section>
      <aside className="account-panel">
        <h2>{m.role}</h2>
        <p>{admin ? m.administrator : actor.user.memberKind === "RESEARCHER" ? m.researcher : m.student}</p>
        <nav className="account-links" aria-label={m.account}>
          {admin && <Link className="text-link" href={pathFor(locale, "/admin")}>{t(locale).admin}</Link>}
          <Link className="text-link" href={pathFor(locale, "/account/library")}>{t(locale).library}</Link>
          {(admin || actor.user.memberKind === "RESEARCHER") && <Link className="text-link" href={pathFor(locale, "/account/papers")}>{paperCopy(locale).papers}</Link>}
          {actor.user.memberKind === "RESEARCHER" && <Link className="text-link" href={pathFor(locale, "/account/researcher")}>{m.profile}</Link>}
        </nav>
        <LogoutButton locale={locale} />
      </aside>
    </div>
  </div>;
}
