import Link from "next/link";
import { FileText, LockKeyhole, LockKeyholeOpen } from "lucide-react";
import { citations, displayTitle, findUniversity } from "@/lib/catalog";
import type { Paper } from "@/lib/catalog-data";
import { languageNames, pathFor, t, type Locale } from "@/lib/i18n";
import { SaveButton } from "./bookmarks";
import { CitationDialog } from "./citation-dialog";

export function PaperLabels({ paper, locale }: { paper: Paper; locale: Locale }) {
  const m = t(locale);
  const AccessIcon = paper.access === "open" ? LockKeyholeOpen : paper.access === "restricted" ? LockKeyhole : null;
  return <div className="paper-labels">
    <span className="type-label"><FileText size={14} aria-hidden />{m[paper.type]}</span>
    <span className="metadata-dot" aria-hidden />
    <time dateTime={String(paper.year)}>{paper.year}</time>
    <span className="metadata-dot" aria-hidden />
    <span className={"access-label access-" + paper.access}>
      {AccessIcon && <AccessIcon size={14} aria-hidden />}{m[paper.access]}
    </span>
  </div>;
}

export function PaperActions({ paper, locale }: { paper: Paper; locale: Locale }) {
  const citation = citations(paper);
  return <div className="paper-actions">
    <CitationDialog id={paper.id} locale={locale} {...citation} />
    <SaveButton id={paper.id} locale={locale} />
  </div>;
}

export function PaperCard({ paper, locale, compact }: { paper: Paper; locale: Locale; compact?: boolean }) {
  const m = t(locale);
  const { title, lang } = displayTitle(paper, locale);
  const detail = pathFor(locale, "/works/" + paper.id);
  const names = paper.authors.slice(0, 3).map(({ name }) => name).join(" · ");
  return <article className="paper-card">
    <PaperLabels paper={paper} locale={locale} />
    <h3><Link href={detail}><bdi lang={lang}>{title}</bdi></Link></h3>
    <p className="paper-byline"><bdi lang="en">{names}{paper.authors.length > 3 ? " et al." : ""}</bdi></p>
    <p className="paper-venue"><bdi lang="en">{paper.venue}</bdi><span className="metadata-dot" aria-hidden />
      <bdi lang={paper.language}>{languageNames[paper.language]}</bdi></p>
    {!compact && <p className="paper-summary" lang="en" dir="ltr">{paper.summary}</p>}
    <div className="paper-card-footer">
      <PaperActions paper={paper} locale={locale} />
      <a href={paper.url} className="text-link source-link">{m.source}<span className="sr-only"> · <bdi lang={lang}>{title}</bdi></span></a>
    </div>
  </article>;
}

export function PaperList({ papers, locale, compact }: { papers: Paper[]; locale: Locale; compact?: boolean }) {
  return <ul className="paper-list">{papers.map((paper) => <li key={paper.id}>
    <PaperCard paper={paper} locale={locale} compact={compact} />
  </li>)}</ul>;
}

export function AuthorList({ paper, locale }: { paper: Paper; locale: Locale }) {
  return <ul className="author-list">
    {paper.authors.map(({ id, name, affiliation }) => {
      const university = findUniversity(affiliation ?? "");
      return <li key={name}>
        {id ? <Link href={pathFor(locale, "/researchers/" + id)}><bdi lang="en">{name}</bdi></Link> : <bdi lang="en">{name}</bdi>}
        {university && <Link className="author-affiliation" href={pathFor(locale, "/institutions/" + university.id)}>{university.name[locale]}</Link>}
      </li>;
    })}
  </ul>;
}
