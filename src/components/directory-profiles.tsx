import Link from "next/link";
import { notFound } from "next/navigation";
import { Landmark, MapPin, UserRound } from "lucide-react";
import { discoveryCopy } from "@/lib/discovery-copy";
import { authCopy } from "@/lib/auth-copy";
import { pathFor, t, type Locale } from "@/lib/i18n";
import { searchHref } from "@/lib/search-url";
import type { findInstitution, findResearcher, listResearchers } from "@/server/catalog-read";
import type { CatalogAnalytics } from "@/server/analytics";
import { AppError } from "@/server/errors";
import type { publishedMemberProfile } from "@/server/member-profile";
import type { WorkSummary } from "@/server/search/contract";
import { CitationCoverage, YearTrend } from "./discovery";
import { SearchResultList } from "./search-result";

export function verificationLabel(locale: Locale, verified: boolean) {
  const c = discoveryCopy(locale);
  return <span className={"tag " + (verified ? "directory-verified" : "")}>{verified ? c.verified : c.unverified}</span>;
}

export type Institution = Pick<Awaited<ReturnType<typeof findInstitution>>, "aliases" | "displayName" | "province" | "country" | "slug" | "status">;
type Researcher = Awaited<ReturnType<typeof findResearcher>>;

export function institutionName(institution: Institution, locale: Locale) {
  return institution.aliases.find(({ language }) => language === locale)?.name ?? institution.displayName;
}

function countryName(locale: Locale, code: string) {
  return new Intl.DisplayNames([locale], { type: "region", fallback: "code" }).of(code);
}

export function DirectoryInstitution({ locale, institution }: { locale: Locale; institution: Institution }) {
  return <Link className="entity-card directory-entry" href={pathFor(locale, "/institutions/" + institution.slug)}>
    <span className="entity-icon"><Landmark size={21} aria-hidden /></span>
    <div><strong><bdi>{institutionName(institution, locale)}</bdi></strong>
      <span className="entity-meta"><bdi>{[institution.province, countryName(locale, institution.country)].filter(Boolean).join(" · ")}</bdi></span>
      {verificationLabel(locale, institution.status === "VERIFIED")}
    </div>
  </Link>;
}

type ResearcherCard = Awaited<ReturnType<typeof listResearchers>>["data"][number];
export function DirectoryResearcher({ locale, researcher }: { locale: Locale; researcher: ResearcherCard }) {
  return <Link className="entity-card directory-entry" href={pathFor(locale, "/researchers/" + researcher.slug)}>
    <span className="entity-icon"><UserRound size={21} aria-hidden /></span>
    <div><strong><bdi>{researcher.displayName}</bdi></strong>
      {researcher.institution && <span className="entity-meta"><bdi>{researcher.institution.displayName}</bdi></span>}
      {verificationLabel(locale, Boolean(researcher.verifiedAt))}
    </div>
  </Link>;
}

function ProfileFrame({ locale, title, institution, verified, metadata, children }: {
  locale: Locale; title: string; institution?: boolean; verified: boolean; metadata?: React.ReactNode; children: React.ReactNode;
}) {
  const m = t(locale);
  const Icon = institution ? Landmark : UserRound;
  return <div className="container standard-page">
    <nav className="breadcrumbs" aria-label={m.directory}><Link href={pathFor(locale, institution ? "/institutions" : "/researchers")}>
      {institution ? m.universities : m.researchers}</Link></nav>
    <header className="profile-heading">
      <span className="entity-icon"><Icon size={29} strokeWidth={1.6} aria-hidden /></span>
      <div><div className="tag-row"><span className="kicker">{institution ? m.institution : m.researcher}</span>{verificationLabel(locale, verified)}</div>
        <h1><bdi>{title}</bdi></h1>{metadata}</div>
    </header>
    {children}
  </div>;
}

function PublicationList({ locale, works, href }: { locale: Locale; works: WorkSummary[]; href: string }) {
  const c = discoveryCopy(locale);
  return <section className="detail-section">
    <h2>{c.works}</h2>
    {works.length ? <><SearchResultList locale={locale} records={works} /><p><Link className="text-link" href={href}>{c.more}</Link></p></> : <p>{c.noResults}</p>}
  </section>;
}

function ProfileStatistics({ locale, stats, researcher }: { locale: Locale; stats: CatalogAnalytics; researcher?: boolean }) {
  const c = discoveryCopy(locale);
  return <div className="profile-statistics">
    <p><strong>{new Intl.NumberFormat(locale).format(stats.total)}</strong> {c.publications}</p>
    <YearTrend data={stats.years} locale={locale} label={researcher ? c.timeline : undefined} />
    <CitationCoverage data={stats.citations} total={stats.total} locale={locale} />
  </div>;
}

export function UniversityProfile({ locale, institution, works, related, stats }: {
  locale: Locale; institution: Awaited<ReturnType<typeof findInstitution>>; works: WorkSummary[];
  related: Awaited<ReturnType<typeof listResearchers>>["data"]; stats: CatalogAnalytics;
}) {
  const c = discoveryCopy(locale);
  return <ProfileFrame locale={locale} title={institutionName(institution, locale)} institution verified={institution.status === "VERIFIED"}
    metadata={<p className="entity-meta"><MapPin size={16} aria-hidden /><bdi>
      {[institution.province, countryName(locale, institution.country)].filter(Boolean).join(" · ")}</bdi></p>}>
    <div className="detail-grid">
      <div className="detail-main">
        {institution.description && <section className="detail-section"><h2>{c.description}</h2><p className="profile-bio" dir="auto">{institution.description}</p></section>}
        <ProfileStatistics locale={locale} stats={stats} />
        <PublicationList locale={locale} works={works} href={searchHref(locale, { institutionId: institution.id })} />
      </div>
      <aside className="detail-aside">
        {institution.website && <p><a className="text-link" href={institution.website} rel="noreferrer">{t(locale).website}</a></p>}
        {institution.ror && <p><a className="text-link" href={"https://ror.org/" + institution.ror} rel="noreferrer">ROR</a></p>}
        <h2>{c.departments}</h2>
        {institution.departments.length ? <ul className="profile-links">{institution.departments.map(({ id, name }) => <li key={id}><bdi>{name}</bdi></li>)}</ul> : <p>{c.noResults}</p>}
        <h2>{c.researchers}</h2>
        {related.length ? <><ul className="profile-links">{related.map((record) => <li key={record.id}>
          <Link className="text-link" href={pathFor(locale, "/researchers/" + record.slug)}><bdi>{record.displayName}</bdi></Link>
          {" "}{verificationLabel(locale, Boolean(record.verifiedAt))}</li>)}</ul>
          <Link className="text-link" href={pathFor(locale, "/researchers?institutionId=" + institution.id)}>{t(locale).researchers}</Link></> : <p>{c.noResults}</p>}
      </aside>
    </div>
  </ProfileFrame>;
}

export function ResearcherProfile({ locale, profile, works, stats, member, affiliations }: {
  locale: Locale; profile: Researcher; works: WorkSummary[]; stats: CatalogAnalytics;
  member?: Awaited<ReturnType<typeof publishedMemberProfile>>;
  affiliations: { slug: string; displayName: string }[];
}) {
  const a = authCopy(locale);
  const c = discoveryCopy(locale);
  return <ProfileFrame locale={locale} title={profile.displayName} verified={Boolean(profile.verifiedAt)}
    metadata={profile.selfReported && !profile.verifiedAt ? <p className="entity-meta">{c.selfReported}</p> : undefined}>
    <div className="detail-grid">
      <div className="detail-main">
        {profile.publicBio && <section className="detail-section"><h2>{a.biography}</h2><p className="profile-bio" dir="auto">{profile.publicBio}</p></section>}
        {profile.interests.length > 0 && <section className="detail-section"><h2>{a.interests}</h2><ul className="tag-row">
          {profile.interests.map((label) => <li key={label}><Link className="tag" href={searchHref(locale, { q: label })}><bdi>{label}</bdi></Link></li>)}
        </ul></section>}
        <ProfileStatistics locale={locale} stats={stats} researcher />
        <PublicationList locale={locale} works={works} href={searchHref(locale, { researcherId: profile.id })} />
        {member && ([[a.publications, member.publications], [a.academicLinks, member.links]] as const).filter(([, links]) => links.length > 0)
          .map(([title, links]) => <section className="detail-section" key={title}><h2>{title}</h2><p>{c.selfReported}</p>
            <ul className="profile-links">{links.map(({ label, url }) => <li key={url}>
              <a href={url} rel="noreferrer noopener" className="text-link"><bdi>{label}</bdi></a></li>)}</ul></section>)}
      </div>
      <aside className="detail-aside">
        <dl>{profile.institution && <><dt>{a.university}</dt><dd><Link className="text-link" href={pathFor(locale, "/institutions/" + profile.institution.slug)}>
          <bdi>{profile.institution.displayName}</bdi></Link></dd></>}
          {profile.department && <><dt>{a.department}</dt><dd><bdi>{profile.department.name}</bdi></dd></>}
          {affiliations.length > 0 && <><dt>{c.institutions}</dt><dd><ul>{affiliations.map(({ slug, displayName }) => <li key={slug}>
            <Link className="text-link" href={pathFor(locale, "/institutions/" + slug)}><bdi>{displayName}</bdi></Link></li>)}</ul></dd></>}
          {profile.orcid && <><dt>ORCID</dt><dd><a className="text-link" dir="ltr" href={"https://orcid.org/" + profile.orcid} rel="noreferrer">{profile.orcid}</a>
            <small className="entity-meta">{profile.orcidAuthenticatedAt ? c.orcidLinked : c.unverified}</small></dd></>}
        </dl>
      </aside>
    </div>
  </ProfileFrame>;
}

export async function directoryProfile<T>(promise: Promise<T>) {
  try { return await promise; }
  catch (error) {
    if (error instanceof AppError && [404, 422].includes(error.status)) notFound();
    throw error;
  }
}
