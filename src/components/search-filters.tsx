"use client";

import { useState } from "react";
import Link from "next/link";
import Form from "next/form";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { accountWrite } from "@/lib/account-client";
import { academicTypes, searchCopy } from "@/lib/search-copy";
import { locales, languageNames, pathFor, t, type Locale } from "@/lib/i18n";
import { useSignedIn } from "./session-context";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

export type FilterState = {
  q: string; author: string; phrase?: string; sort: "relevance" | "newest" | "citations";
  fromYear?: number; toYear?: number; fromDate?: string; toDate?: string; type?: string; language?: string;
  institutionId?: string; categoryId?: string; access?: string;
};
type Options = { universities: [string, string][]; categories: [string, string][] };

function normalizeYearInput(value: string) {
  return value.replace(/[۰-۹٠-٩]/g, (digit) => String(digit.charCodeAt(0) % 16));
}

export function SearchFilters({ locale, filters, options, clearHref, expanded }: {
  locale: Locale; filters: FilterState; options: Options; clearHref: string; expanded: boolean;
}) {
  const m = t(locale), c = searchCopy(locale);
  const signedIn = useSignedIn();
  const [isOpen, setIsOpen] = useState(expanded);
  const [from, setFrom] = useState(filters.fromYear?.toString() ?? "");
  const [to, setTo] = useState(filters.toYear?.toString() ?? "");
  const [error, setError] = useState(false);
  const [dateError, setDateError] = useState(false);
  const typeLabels: Record<string, string> = { article: m.article, report: m.report, dataset: m.dataset, ...c };
  const fields = [
    { name: "type", label: m.type, value: filters.type, options: academicTypes.map((key) => [key, typeLabels[key]]) },
    { name: "language", label: m.publicationLanguage, value: filters.language, options: locales.map((key) => [key, languageNames[key]]) },
    { name: "institutionId", label: m.institution, value: filters.institutionId, options: options.universities },
    { name: "access", label: m.access, value: filters.access, options: [["open", m.open], ["restricted", m.restricted], ["unknown", m.unknown]] },
    { name: "categoryId", label: m.topic, value: filters.categoryId, options: options.categories },
  ];

  return <aside className="filters-panel" aria-label={m.filters}>
    <div className="filters-heading"><SlidersHorizontal size={18} aria-hidden /><h2>{m.filters}</h2></div>
    <Button variant="ghost" className="filters-toggle" aria-expanded={isOpen} aria-controls="search-filter-form"
      onClick={() => setIsOpen(!isOpen)}>
      <SlidersHorizontal size={18} aria-hidden />{m.filters}<ChevronDown size={16} aria-hidden />
    </Button>
    <Form id="search-filter-form" data-expanded={isOpen} className="filter-body" action={pathFor(locale, "/search")}
      onSubmit={(event) => {
        const reversed = Boolean(from && to && Number(from) > Number(to));
        setError(reversed);
        if (reversed) { event.preventDefault(); return; }
        const data = new FormData(event.currentTarget);
        const fromDate = String(data.get("fromDate") ?? ""), toDate = String(data.get("toDate") ?? "");
        const reversedDates = Boolean(fromDate && toDate && fromDate > toDate);
        setDateError(reversedDates);
        if (reversedDates) { event.preventDefault(); return; }
        const author = String(data.get("author") ?? "").trim();
        if (signedIn && (filters.q || author)) {
          void accountWrite("me/search-history", "PUT", { q: filters.q, author, phrase: data.has("phrase") })
            .then((response) => { if (response.ok) window.dispatchEvent(new Event("afghanscholar:search-history")); }).catch(() => undefined);
        }
      }}>
      <input type="hidden" name="q" value={filters.q} />
      <input type="hidden" name="sort" value={filters.sort} />
      <label className="field">{c.author}<Input name="author" maxLength={150} defaultValue={filters.author} dir="auto" /></label>
      <label className="profile-checkbox"><input name="phrase" type="checkbox" value="1" defaultChecked={filters.phrase === "1"} />{c.phrase}</label>
      <fieldset className="year-filter">
        <legend>{m.year}</legend>
        <div>
          <label>{m.from}<Input name="fromYear" type="text" inputMode="numeric" maxLength={4} pattern="[0-9]{4}"
            value={from} onChange={(event) => { setFrom(normalizeYearInput(event.target.value)); setError(false); }} /></label>
          <label>{m.to}<Input name="toYear" type="text" inputMode="numeric" maxLength={4} pattern="[0-9]{4}"
            value={to} onChange={(event) => { setTo(normalizeYearInput(event.target.value)); setError(false); }} /></label>
        </div>
        {error && <p className="field-error" role="alert">{m.filterRange}</p>}
      </fieldset>
      <fieldset className="year-filter date-filter">
        <legend>{c.dateRange}</legend>
        <div>
          <label>{m.from}<Input name="fromDate" type="date" defaultValue={filters.fromDate} onChange={() => setDateError(false)} /></label>
          <label>{m.to}<Input name="toDate" type="date" defaultValue={filters.toDate} onChange={() => setDateError(false)} /></label>
        </div>
        {dateError && <p className="field-error" role="alert">{c.invalidDates}</p>}
      </fieldset>
      {fields.map(({ name, label, value, options: choices }) => <label key={name} className="field">
        {label}<span className="select-wrap">
          <select name={name} defaultValue={value || ""} className="input">
            <option value="">{m.all}</option>
            {choices.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
          </select><ChevronDown size={15} aria-hidden />
        </span>
      </label>)}
      <div className="filter-actions">
        <Button type="submit">{m.apply}</Button>
        <Link href={clearHref} className="text-link">{m.clear}</Link>
      </div>
    </Form>
  </aside>;
}
