import Link from "next/link";
import { z } from "zod";
import Form from "next/form";
import { notFound, redirect } from "next/navigation";
import { ChevronDown, SearchX } from "lucide-react";
import { SearchForm } from "@/components/search-form";
import { SearchFilters, type FilterState } from "@/components/search-filters";
import { SearchHistory } from "@/components/search-history";
import { SearchResultList } from "@/components/search-result";
import { EmptyState } from "@/components/page-elements";
import { buttonVariants } from "@/components/ui/button";
import { searchHref, single, type SearchParams } from "@/lib/search-url";
import { academicTypes, searchCopy } from "@/lib/search-copy";
import { isLocale, pathFor, t, type Locale } from "@/lib/i18n";
import { getDb } from "@/server/db";
import { AppError } from "@/server/errors";
import { searchWorks } from "@/server/search";
import { searchOptions } from "@/server/search/filters";
import { normalize } from "@/server/validation";

const pageSize = 6;
const calendarDate = z.iso.date().regex(/^[1-9]/);
const publicationYear = (value: string) => /^\d{4}$/.test(normalize(value)) && Number(normalize(value)) >= 1000 ?
  Number(normalize(value)) : undefined;

export async function generateMetadata({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return { title: t(locale).searchTitle };
}

export default async function SearchPage({ params, searchParams }: {
  params: Promise<{ locale: Locale }>; searchParams: Promise<SearchParams>;
}) {
  const [{ locale }, query] = await Promise.all([params, searchParams]);
  if (!isLocale(locale)) notFound();
  const m = t(locale), c = searchCopy(locale);
  const get = (key: string) => single(query, key);
  const type = get("type"), language = get("language"), access = get("access");
  const sort = get("sort") === "newest" ? "newest" : "relevance";
  const options = process.env.DATABASE_URL ? await searchOptions(getDb()) : { universities: [], categories: [] };
  const university = options.universities.find(({ id, slug }) => get("institutionId") === id || get("institutionId") === slug);
  const category = options.categories.find(({ id, slug }) => get("categoryId") === id || get("topic") === slug);
  const filters: FilterState = {
    q: get("q").trim().slice(0, 200), author: get("author").trim().slice(0, 150), sort,
    phrase: get("phrase") === "1" ? "1" : undefined,
    fromYear: publicationYear(get("fromYear")), toYear: publicationYear(get("toYear")),
    fromDate: calendarDate.safeParse(get("fromDate")).data, toDate: calendarDate.safeParse(get("toDate")).data,
    type: academicTypes.find((value) => type === value), language: isLocale(language) ? language : undefined,
    access: ["open", "restricted", "unknown"].includes(access) ? access : undefined,
    institutionId: university?.id, categoryId: category?.id,
  };
  const requestedScopeMissing = Boolean((get("institutionId") && !university) || ((get("categoryId") || get("topic")) && !category));
  const { q, author, phrase, fromYear, toYear, fromDate, toDate, institutionId, categoryId } = filters;
  const invalidRange = fromYear !== undefined && toYear !== undefined && fromYear > toYear;
  const invalidDates = Boolean((get("fromDate") && !fromDate) || (get("toDate") && !toDate) || (fromDate && toDate && fromDate > toDate));
  const cursor = get("cursor") || undefined;
  const result = process.env.DATABASE_URL && !invalidRange && !invalidDates && !requestedScopeMissing ?
    await searchWorks(getDb(), {
      q, author, phrase: phrase === "1", fromYear, toYear, fromDate, toDate, sort, institutionId, categoryId, cursor, limit: pageSize,
      types: filters.type ? [filters.type.toUpperCase()] : [], languages: filters.language ? [filters.language] : [],
      access: filters.access?.toUpperCase(),
    }).catch((error: unknown) => {
      if (cursor && error instanceof AppError && [400, 422].includes(error.status)) redirect(searchHref(locale, filters));
      throw error;
    }) : null;
  const { q: _, sort: __, ...facets } = filters;
  const matching = result?.data ?? [];
  const clearHref = searchHref(locale, { q });
  const number = new Intl.NumberFormat(locale);
  const universityOptions: [string, string][] = options.universities.map(({ id, displayName, aliases }) =>
    [id, aliases.find(({ language: lang }) => lang === locale)?.name ?? displayName]);
  const categoryOptions: [string, string][] = options.categories.map(({ id, slug, name }) =>
    [id, ["water", "education", "agriculture", "society"].includes(slug) ? m[slug as "water"] : name]);

  return <>
    <section className="search-banner">
      <div className="container">
        <p className="kicker">{m.catalog}</p><h1>{m.searchTitle}</h1>
        <SearchForm key={q} locale={locale} query={q} fields={{ ...facets, sort }} />
        <SearchHistory locale={locale} />
      </div>
    </section>
    <div className="container search-layout">
      <div id="filters">
        <SearchFilters key={JSON.stringify(filters)} locale={locale} filters={filters} clearHref={clearHref}
          options={{ universities: universityOptions, categories: categoryOptions }}
          expanded={get("advanced") === "1" || Boolean(author || phrase || institutionId || categoryId)} />
      </div>
      <section aria-labelledby="result-title" className="results">
        <div className="results-heading">
          <div><h2 id="result-title">{m.searchResults}</h2>
            {result && <p>{c.shown} <strong>{number.format(matching.length)}</strong></p>}</div>
          <Form action={pathFor(locale, "/search")} className="sort-form">
            {Object.entries({ q, ...facets }).map(([key, value]) =>
              value !== undefined && value !== "" ? <input key={key} type="hidden" name={key} value={value} /> : null)}
            <label className="field">{m.sort}<span className="select-wrap">
              <select name="sort" key={sort} defaultValue={sort} className="input">
                <option value="relevance">{m.relevance}</option><option value="newest">{m.newest}</option>
              </select><ChevronDown size={15} aria-hidden />
            </span></label>
            <button type="submit" className={buttonVariants({ variant: "outline", size: "small" })}>{m.applySort}</button>
          </Form>
        </div>
        {matching.length ? <SearchResultList records={matching} locale={locale} /> :
          <EmptyState icon={SearchX} title={process.env.DATABASE_URL ? m.noResults : c.unavailable}
            description={!process.env.DATABASE_URL ? undefined : invalidRange ? m.filterRange : invalidDates ? c.invalidDates : m.noResultsBody}>
            {process.env.DATABASE_URL && <Link className="text-link" href={searchHref(locale)}>{m.searchHome}</Link>}
          </EmptyState>}
        {(result?.meta.previousCursor || result?.meta.nextCursor) && <nav className="pagination" aria-label={m.page}>
          {result.meta.previousCursor && <Link className={buttonVariants({ variant: "outline" })}
            href={searchHref(locale, { ...filters, cursor: result.meta.previousCursor })}>{m.previous}</Link>}
          {result.meta.nextCursor && <Link className={buttonVariants({ variant: "outline" })}
            href={searchHref(locale, { ...filters, cursor: result.meta.nextCursor })}>{m.next}</Link>}
        </nav>}
      </section>
    </div>
  </>;
}
