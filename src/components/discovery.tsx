import Link from "next/link";
import { discoveryCopy } from "@/lib/discovery-copy";
import { pathFor, t, type Locale } from "@/lib/i18n";
import { searchHref } from "@/lib/search-url";
import type { CatalogAnalytics, recommendWorks } from "@/server/analytics";
import { AnalyticsChart } from "./analytics-chart";
import { ResultMetadata, resultTitle } from "./search-result";

export function Recommendations({ items, locale, heading }: { items: Awaited<ReturnType<typeof recommendWorks>>; locale: Locale; heading?: string }) {
  const c = discoveryCopy(locale);
  return <section className="detail-section">
    <h2>{heading ?? c.recommendation}</h2>
    {!items.length && <p>{c.noResults}</p>}
    <ul className="paper-list">{items.map(({ work, reasons }) => <li className="paper-card" key={work.id}>
      <ResultMetadata work={work} locale={locale} />
      <h3><Link href={pathFor(locale, "/works/" + work.slug)}><bdi lang={work.language}>{resultTitle(work, locale)}</bdi></Link></h3>
      <ul className="tag-row">{reasons.map((reason) => <li className="tag" key={reason}>{c[reason]}</li>)}</ul>
    </li>)}</ul>
  </section>;
}

export function CitationCoverage({ locale, data, total }: { locale: Locale; total: number; data: CatalogAnalytics["citations"] }) {
  const c = discoveryCopy(locale);
  const numbers = new Intl.NumberFormat(locale);
  return <section className="analytics-panel">
    <h2>{c.citations}</h2>
    {!data.length ? <p>{c.citationUnavailable}</p> : <table className="analytics-table"><thead><tr><th scope="col">{t(locale).source}</th><th scope="col">{c.observed}</th>
      <th scope="col">{c.citationUnobserved}</th><th scope="col">{c.citationCount}</th></tr></thead>
      <tbody>{data.map(({ source, workCount, count }, index) => <tr key={source + index}><th scope="row"><bdi>{source}</bdi></th>
        <td>{numbers.format(workCount)}</td><td>{numbers.format(total - workCount)}</td><td>{numbers.format(count)}</td></tr>)}</tbody>
    </table>}
  </section>;
}

export function YearTrend({ locale, data, label }: { locale: Locale; data: CatalogAnalytics["years"]; label?: string }) {
  const c = discoveryCopy(locale);
  if (!data.length) return null;
  const numbers = new Intl.NumberFormat(locale, { useGrouping: false });
  const rows = data.map(({ year, count }) => ({ label: numbers.format(year), count }));
  const heading = label ?? c.years;
  return <section className="analytics-panel">
    <h2>{heading}</h2>
    <AnalyticsChart locale={locale} data={rows} label={heading} />
    <details><summary>{c.data}</summary><table className="analytics-table"><thead><tr><th scope="col">{c.period}</th><th scope="col">{c.count}</th></tr></thead>
      <tbody>{rows.map((row) => <tr key={row.label}><th scope="row">{row.label}</th><td>{numbers.format(row.count)}</td></tr>)}</tbody>
    </table></details>
  </section>;
}

export function AnalyticsDashboard({ data, locale }: { data: CatalogAnalytics; locale: Locale }) {
  const c = discoveryCopy(locale);
  const number = new Intl.NumberFormat(locale);
  const groups = [
    { heading: c.categories, rows: data.categories, link: (item: CatalogAnalytics["categories"][number]) => searchHref(locale, { categoryId: item.id }) },
    { heading: c.institutions, rows: data.institutions, link: (item: CatalogAnalytics["institutions"][number]) => pathFor(locale, "/institutions/" + item.slug) },
    { heading: c.topics, rows: data.topics, link: (item: CatalogAnalytics["topics"][number]) => searchHref(locale, { q: item.label }) },
  ];
  return <>
    <dl className="analytics-totals">
      <div><dt>{c.publications}</dt><dd>{number.format(data.total)}</dd></div>
      <div><dt>{c.undated}</dt><dd>{number.format(data.undated)}</dd></div>
    </dl>
    {!data.total && <p>{c.noData}</p>}
    <YearTrend locale={locale} data={data.years} />
    <div className="analytics-grid">
      {groups.filter(({ rows }) => rows.length > 0).map(({ heading, rows, link }) => <section className="analytics-panel" key={heading}>
        <h2>{heading}</h2>
        <ul className="analytics-bars">{rows.map((row, index) => <li key={row.id ?? index}>
          <Link className="text-link" href={link(row)}><bdi>{row.label}</bdi></Link>
          <span>{number.format(row.count)}</span>
          <meter value={row.count} max={rows[0].count} aria-label={row.label + " " + c.count}>{row.count}</meter>
        </li>)}</ul>
      </section>)}
      <CitationCoverage locale={locale} data={data.citations} total={data.total} />
    </div>
  </>;
}
