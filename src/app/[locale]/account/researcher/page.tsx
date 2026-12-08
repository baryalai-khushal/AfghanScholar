import Link from "next/link";
import { redirect } from "next/navigation";
import { OrcidConnect } from "@/components/library-tools";
import { discoveryCopy } from "@/lib/discovery-copy";
import { ResearcherForm } from "@/components/account-forms";
import { PageHeading } from "@/components/page-elements";
import { authCopy } from "@/lib/auth-copy";
import { pathFor, type Locale } from "@/lib/i18n";
import { getDb } from "@/server/db";
import { ownResearcher, profileInstitutions } from "@/server/member-profile";
import { requirePageActor } from "@/server/page-auth";

export const metadata = { robots: { index: false, follow: false } };

export default async function ResearcherAccount({ params, searchParams }: { params: Promise<{ locale: Locale }>; searchParams: Promise<{ orcid?: string }> }) {
  const [{ locale }, query] = await Promise.all([params, searchParams]);
  const c = discoveryCopy(locale);
  const actor = await requirePageActor(locale);
  if (actor.user.memberKind !== "RESEARCHER") redirect(pathFor(locale, "/account"));
  const m = authCopy(locale);
  const db = getDb();
  const [profile, institutions] = await Promise.all([ownResearcher(db, actor), profileInstitutions(db, actor)]);
  const initial = profile ? { ...profile,
    academicLinks: (profile.academicLinks ?? []) as { label: string; url: string }[],
    publications: (profile.publications ?? []) as { label: string; url: string }[],
  } : undefined;
  return <div className="container standard-page">
    <nav className="breadcrumbs"><Link href={pathFor(locale, "/account")}>{m.account}</Link></nav>
    <PageHeading title={profile ? m.profile : m.createProfile} />
    {query.orcid === "linked" && <p role="status">{c.orcidLinked}</p>}
    {query.orcid === "test-linked" && <p role="status">{c.orcidTest}</p>}
    {query.orcid === "failed" && <p role="alert" className="field-error">{c.orcidFailed}</p>}
    {profile && Boolean(process.env.ORCID_CLIENT_ID && process.env.ORCID_CLIENT_SECRET && process.env.ORCID_MODE) &&
      <OrcidConnect locale={locale} />}
    <div className="account-panel account-profile"><ResearcherForm locale={locale} profile={initial}
      displayName={actor.user.displayName ?? ""} institutions={institutions} /></div>
  </div>;
}
