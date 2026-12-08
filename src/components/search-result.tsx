import Link from "next/link";
import { FileText } from "lucide-react";
import { searchHref } from "@/lib/search-url";
import { isLocale, languageNames, pathFor, t, type Locale } from "@/lib/i18n";
import { searchCopy } from "@/lib/search-copy";
import type { WorkSummary } from "@/server/search/contract";
import { SaveButton } from "./bookmarks";

export const resultTitle = (work: WorkSummary, locale: Locale) =>
  work.titles.find(({ language }) => language === locale)?.title ?? work.title;

export function resultLabels(work: WorkSummary, locale: Locale) {
  const m = t(locale);
  const labels: Record<string, string> = { article: m.article, report: m.report, dataset: m.dataset, ...searchCopy(locale) };
  const access: Record<string, string> = { open: m.open, restricted: m.restricted, unknown: m.unknown };
  return { type: labels[work.type] ?? work.type, access: access[work.access] ?? m.unknown,
    language: isLocale(work.language) ? languageNames[work.language] : work.language };
}

export function ResultMetadata({ work, locale }: { work: WorkSummary; locale: Locale }) {
  const label = resultLabels(work, locale);
  return <div className="paper-labels">
    <span className="type-label"><FileText size={14} aria-hidden />{label.type}</span>
    {work.publicationDate && <><span className="metadata-dot" aria-hidden /><time dateTime={String(work.publicationDate.year)}>
      {work.publicationDate.year}</time></>}
    <span className="metadata-dot" aria-hidden /><span className={"access-label access-" + work.access}>{label.access}</span>
  </div>;
}

export function SearchResultList({ records, locale }: { records: WorkSummary[]; locale: Locale }) {
  const m = t(locale);
  return <ul className="paper-list">{records.map((work) => <li key={work.id}><article className="paper-card">
    <ResultMetadata work={work} locale={locale} />
    <h3><Link href={pathFor(locale, "/works/" + work.slug)}><bdi lang={work.titles.some(({ language }) => language === locale) ? locale : work.language}>{resultTitle(work, locale)}</bdi></Link></h3>
    {work.authors.length > 0 && <ul className="search-result-authors paper-byline">{work.authors.map((author, index) =>
      <li key={author.displayName + index}><Link className="text-link" href={searchHref(locale, { author: author.displayName })}>
        <bdi>{author.displayName}</bdi></Link></li>)}</ul>}
    <p className="paper-venue">{work.venue && <><bdi>{work.venue.name}</bdi><span className="metadata-dot" aria-hidden /></>}
      <bdi lang={work.language}>{resultLabels(work, locale).language}</bdi></p>
    <div className="paper-card-footer"><div className="paper-actions"><SaveButton id={work.slug} locale={locale} /></div>
      {work.doi && <a className="text-link source-link" href={"https://doi.org/" + work.doi}>{m.doi}</a>}
    </div>
  </article></li>)}</ul>;
}
