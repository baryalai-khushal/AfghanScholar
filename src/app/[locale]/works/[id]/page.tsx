import Link from "next/link";
import { cache } from "react";
import { notFound } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { RegisterDoi, SuppressPaper } from "@/components/paper-workflow";
import { isAdministrator, pageActor } from "@/server/page-auth";
import { SaveButton } from "@/components/bookmarks";
import { PublicationTools } from "@/components/library-tools";
import { Recommendations } from "@/components/discovery";
import { citationFormats } from "@/lib/citation-formats";
import { recommendWorks } from "@/server/analytics";
import { CitationDialog } from "@/components/citation-dialog";
import { ResultMetadata, resultLabels, resultTitle } from "@/components/search-result";
import { buttonVariants } from "@/components/ui/button";
import { discoveryCopy } from "@/lib/discovery-copy";
import { paperCopy } from "@/lib/paper-copy";
import { searchHref } from "@/lib/search-url";
import { searchCopy } from "@/lib/search-copy";
import { isLocale, pathFor, t, type Locale } from "@/lib/i18n";
import { findPublicWorkBySlug, listCitations } from "@/server/catalog-read";
import { citationExport, citationMissing } from "@/server/citation-export";
import { getDb } from "@/server/db";
import { AppError } from "@/server/errors";

const workBySlug = cache(async (slug: string) => {
  if (!process.env.DATABASE_URL) return null;
  try { return await findPublicWorkBySlug(getDb(), slug); }
  catch (error) {
    if (error instanceof AppError && [404, 422].includes(error.status)) return null;
    throw error;
  }
});

export async function generateMetadata({ params }: { params: Promise<{ locale: Locale; id: string }> }) {
  const { locale, id } = await params;
  if (!isLocale(locale)) notFound();
  const work = await workBySlug(id);
  return { title: work ? resultTitle(work, locale) : t(locale).missingTitle };
}

export default async function WorkPage({ params }: { params: Promise<{ locale: Locale; id: string }> }) {
  const { locale, id } = await params;
  if (!isLocale(locale)) notFound();
  const work = await workBySlug(id);
  if (!work) notFound();
  const m = t(locale);
  const p = paperCopy(locale);
  const c = discoveryCopy(locale);
  const formatDate = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC", calendar: "gregory" });
  const db = getDb();
  const [related, actor, references] = await Promise.all([recommendWorks(db, { workId: work.id }), pageActor(), listCitations(db, work.id, { limit: 10 })]);
  const staff = actor ? await isAdministrator(actor) : false;
  const [management, ownsSubmission] = await Promise.all([
    staff ? db.work.findUnique({ where: { id: work.id }, select: { version: true, revisions: {
      where: { status: "APPROVED", baseVersion: null }, take: 1, select: { id: true },
    }, sourceRecords: { where: { source: { kind: { not: "MANUAL" } } }, take: 1, select: { workId: true } } } }) : null,
    actor?.user.memberKind === "RESEARCHER" ? db.paperSubmission.findFirst({
      where: { workId: work.id, ownerId: actor.userId, status: "APPROVED", baseVersion: null }, select: { id: true },
    }) : null,
  ]);
  const doiEligible = !work.doi && process.env.DATACITE_MODE && management?.revisions.length && !management.sourceRecords.length;
  const abstractLicense = work.sources[0] && ["openalex", "crossref"].includes(work.sources[0].slug)
    ? work.locations.find(({ license }) => license?.startsWith("https://creativecommons.org/"))?.license : undefined;
  const title = resultTitle(work, locale);
  const date = work.publicationDate;
  const publicationLabel = date?.month ? new Intl.DateTimeFormat(locale, {
    year: "numeric", month: "long", day: date.day ? "numeric" : undefined, timeZone: "UTC", calendar: "gregory",
  }).format(new Date(Date.UTC(date.year, date.month - 1, date.day ?? 1))) : date?.year;
  const dateTime = date && [String(date.year), ...(date.month ? [String(date.month).padStart(2, "0")] : []),
    ...(date.day ? [String(date.day).padStart(2, "0")] : [])].join("-");
  const source = work.locations[0]?.url ?? (work.doi ? "https://doi.org/" + work.doi : undefined);
  const cite = Object.fromEntries(citationFormats.map((format) => [format, citationExport(work, format)])) as Record<typeof citationFormats[number], string>;
  return <div className="container standard-page">
    <nav className="breadcrumbs" aria-label={m.papers}><Link href={searchHref(locale)}>{m.detailBack}</Link></nav>
    <div className="work-heading">
      <ResultMetadata work={work} locale={locale} />
      <h1><bdi>{title}</bdi></h1>
      {title !== work.title && <p className="alternate-title"><bdi>{work.title}</bdi></p>}
      <div className="work-actions">
        {source && <a className={buttonVariants()} href={source} rel="noreferrer noopener"><ExternalLink size={16} aria-hidden />{m.viewSource}</a>}
        {(staff || ownsSubmission) && <Link className={buttonVariants({ variant: "outline" })} href={pathFor(locale, "/account/papers?revise=" + work.id)}>{p.revise}</Link>}
        <div className="paper-actions"><CitationDialog id={work.slug} locale={locale} formats={cite} missing={citationMissing(work)} /><SaveButton id={work.id} locale={locale} />
          <PublicationTools id={work.id} slug={work.slug} locale={locale} /></div>
      </div>
      {Boolean(doiEligible) && <RegisterDoi locale={locale} id={work.id} />}
      {management && <SuppressPaper locale={locale} id={work.id} version={management.version} />}
    </div>
    <div className="detail-grid">
      <div className="detail-main">
        {work.abstract && <section className="detail-section"><h2>{m.summary}</h2><p dir="auto">{work.abstract}</p>
          {abstractLicense && <p className="paper-feedback">{p.abstractFormat} · <a className="text-link" href={abstractLicense} rel="noreferrer">{p.license}</a></p>}
        </section>}
        {work.authors.length > 0 && <section className="detail-section"><h2>{m.authors}</h2>
          <ul className="author-list">{work.authors.map(({ displayName, researcherSlug, affiliations }, index) => <li key={displayName + index}>
            <Link href={researcherSlug ? pathFor(locale, "/researchers/" + researcherSlug) : searchHref(locale, { author: displayName })}><bdi>{displayName}</bdi></Link>
            {affiliations.map(({ institution }, affiliationIndex) => <Link key={institution.id + affiliationIndex} className="author-affiliation"
              href={searchHref(locale, { institutionId: institution.id })}><bdi>{institution.displayName}</bdi></Link>)}
          </li>)}</ul>
        </section>}
        {(work.documents.length > 0 || work.locations.length > 0) && <section className="detail-section"><h2>{p.documents}</h2>
          <ul className="paper-file-list">
            {work.documents.map((file) => { const path = "/api/v1/works/" + work.id + "/documents/" + file.id;
              return <li key={file.id}><bdi>{file.filename}</bdi> <a className="text-link" href={path} target="_blank" rel="noreferrer">{p.preview}</a> <a className="text-link" href={path + "?download=true"}>{p.download}</a></li>;
            })}
            {work.locations.map(({ url, license }) => <li key={url}><a className="text-link" href={url} rel="noreferrer noopener"><bdi>{new URL(url).hostname}</bdi></a>{license && <> · <bdi>{license}</bdi></>}</li>)}
          </ul>
        </section>}
        {work.keywords.length > 0 && <section className="detail-section"><h2>{searchCopy(locale).keywords}</h2>
          <ul className="tag-row">{work.keywords.map(({ id: key, label }) => <li key={key}>
            <Link className="tag" href={searchHref(locale, { q: label })}><bdi>{label}</bdi></Link>
          </li>)}</ul>
        </section>}
      </div>
      <aside className="detail-aside">
        <h2>{m.publication}</h2>
        <dl>
          {work.venue && <><dt>{m.source}</dt><dd><bdi>{work.venue.name}</bdi></dd></>}
          {dateTime && <><dt>{m.year}</dt><dd><time dateTime={dateTime}>{publicationLabel}</time></dd></>}
          {work.publisher && <><dt>{p.publisher}</dt><dd><bdi>{work.publisher}</bdi></dd></>}
          {work.series && <><dt>{p.series}</dt><dd><bdi>{work.series}</bdi></dd></>}
          {work.editors.length > 0 && <><dt>{c.missingEditors}</dt><dd>{work.editors.map((editor) => <div key={editor}><bdi>{editor}</bdi></div>)}</dd></>}
          {work.volume && <><dt>{m.volume}</dt><dd><bdi>{work.volume}</bdi></dd></>}
          {work.issue && <><dt>{m.issue}</dt><dd><bdi>{work.issue}</bdi></dd></>}
          {work.pages && <><dt>{m.pages}</dt><dd><bdi>{work.pages}</bdi></dd></>}
          <dt>{m.publicationLanguage}</dt><dd lang={work.language}>{resultLabels(work, locale).language}</dd>
          {work.doi && <><dt>{m.doi}</dt><dd><a className="text-link doi-link" dir="ltr" href={"https://doi.org/" + work.doi}>{work.doi}</a></dd></>}
          <dt>{p.citations}</dt><dd>{c.localCitationCount} · {work.localCitations}</dd>
          {!work.citationMetrics.length && <dd>{c.citationUnavailable}</dd>}
          {work.citationMetrics.map(({ provider, value, observedAt }) => <dd key={provider}><bdi>{provider}</bdi> · {value} · <time dateTime={observedAt.toISOString()}>{formatDate.format(observedAt)}</time></dd>)}
          {work.sources.length > 0 && <><dt>{p.originalSource}</dt>{work.sources.map((item, index) => {
            const url = item.originalUrl ?? item.homepage;
            return <dd key={item.slug + index}>
              {url ? <a className="text-link" href={url} rel="noreferrer noopener"><bdi>{item.name}</bdi></a> : <bdi>{item.name}</bdi>}
              {item.affiliations.length > 0 && <ul>{item.affiliations.map(({ name, affiliations }, n) => <li key={name + n}><bdi>{name} · {affiliations.join(", ")}</bdi></li>)}</ul>}
            </dd>;
          })}</>}
          {work.categories.length > 0 && <><dt>{m.topic}</dt><dd className="tag-row">
            {work.categories.map(({ id: categoryId, name }) => <Link key={categoryId} className="tag" href={searchHref(locale, { categoryId })}><bdi>{name}</bdi></Link>)}
          </dd></>}
        </dl>
      </aside>
    </div>
    {references.data.length > 0 && <section className="detail-section"><h2>{p.references}</h2>
      <ul className="paper-file-list">{references.data.map((item) => <li key={item.id}><Link className="text-link" href={pathFor(locale, "/works/" + item.slug)}>
        <bdi>{resultTitle(item, locale)}</bdi></Link></li>)}</ul>
    </section>}
    {related.length > 0 && <Recommendations locale={locale} items={related} heading={m.related} />}
  </div>;
}
