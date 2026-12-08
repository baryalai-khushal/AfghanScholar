import Link from "next/link";
import { pathFor, type Locale } from "@/lib/i18n";
import { paperCopy } from "@/lib/paper-copy";
import { check, paperMetadataInput } from "@/server/validation";
import type { listSubmissions } from "@/server/papers/workflow";
import { DecisionForm } from "./paper-workflow";

export function PaperReview({ locale, page, universities }: {
  locale: Locale; page: Awaited<ReturnType<typeof listSubmissions>>; universities: Record<string, string>;
}) {
  const c = paperCopy(locale);
  const root = pathFor(locale, "/admin/review");
  return <section className="detail-section">
    <h3>{c.reviewQueue}</h3>
    {!page.data.length && <p>{c.noPending}</p>}
    {page.data.map((item) => {
      const data = check(paperMetadataInput, item.metadata);
      return <details className="paper-review-item" key={item.id}>
        <summary><bdi>{data.title}</bdi></summary>
        {item.baseVersion && item.work && <p><Link className="text-link" href={pathFor(locale, "/works/" + item.work.slug)}>{c.revise}</Link></p>}
        <ul>{data.authors.map(({ name, affiliations }, index) => <li key={index}><bdi>{name}
          {affiliations.length > 0 && " · " + affiliations.map(({ institutionId, reportedName }) => universities[institutionId] ?? reportedName ?? institutionId).join(", ")}</bdi></li>)}</ul>
        <p><bdi>{[data.venue, data.publicationDate?.year, data.doi, data.language].filter(Boolean).join(" · ")}</bdi></p>
        {data.summary && <p dir="auto">{data.summary}</p>}
        {data.keywords.length > 0 && <p><bdi>{data.keywords.join(" · ")}</bdi></p>}
        {item.pdf && <div><p><a className="text-link" href={"/api/v1/admin/submissions/" + item.id + "/pdf"} target="_blank" rel="noreferrer">{c.preview}</a> · <bdi>{item.pdf.filename}</bdi></p>
          <p><strong>{c.rights}</strong> <bdi>{item.pdf.rights}</bdi></p></div>}
        <DecisionForm locale={locale} id={item.id} version={item.version} />
      </details>;
    })}
    {page.meta.nextCursor && <Link className="text-link" href={root + "?cursor=" + encodeURIComponent(page.meta.nextCursor)}>{c.next}</Link>}
  </section>;
}
