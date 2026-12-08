"use client";

import { Search } from "lucide-react";
import Form from "next/form";
import { useEffect, useId, useState } from "react";
import { accountWrite } from "@/lib/account-client";
import { pathFor, t, type Locale } from "@/lib/i18n";
import { useSignedIn } from "./session-context";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

export function SearchForm({ locale, query = "", fields = {}, className = "" }: {
  locale: Locale;
  query?: string;
  fields?: Record<string, string | number | undefined>;
  className?: string;
}) {
  const m = t(locale);
  const signedIn = useSignedIn();
  const suggestionsId = useId();
  const [value, setValue] = useState(query);
  const [options, setOptions] = useState<string[]>([]);

  useEffect(() => {
    const prefix = value.trim();
    if (prefix.length < 3 || prefix.length > 100 || prefix.includes('"') || prefix === query) return;
    const request = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const result = await fetch("/api/v1/search/suggestions?q=" + encodeURIComponent(prefix), { signal: request.signal });
        if (result.ok && !request.signal.aborted) {
          const { data } = await result.json() as { data: { label: string }[] };
          setOptions([...new Set(data.map(({ label }) => label).filter((label) => label.length <= 200))]);
        }
      } catch { /* Suggestions are optional while the search service is unavailable. */ }
    }, 230);
    return () => { clearTimeout(timer); request.abort(); };
  }, [value, query]);

  return <Form className={"search-form " + className} action={pathFor(locale, "/search")} role="search" aria-label={m.search}
    onSubmit={() => {
      const q = value.trim();
      if (signedIn && (q || fields.author)) {
        void accountWrite("me/search-history", "PUT", { q, author: fields.author || "", phrase: fields.phrase === "1" })
          .then((response) => { if (response.ok) window.dispatchEvent(new Event("afghanscholar:search-history")); }).catch(() => undefined);
      }
    }}>
    <Search className="search-icon" size={21} strokeWidth={1.8} aria-hidden />
    <Input name="q" type="search" value={value} onChange={(event) => { setValue(event.target.value); setOptions([]); }}
      list={suggestionsId} maxLength={200} enterKeyHint="search" dir="auto" autoComplete="off" aria-label={m.placeholder} placeholder={m.searchHint} />
    <datalist id={suggestionsId}>{options.map((suggestion) => <option key={suggestion} value={suggestion} />)}</datalist>
    {Object.entries(fields).map(([name, field]) =>
      field !== undefined && field !== "" ? <input key={name} type="hidden" name={name} value={field} /> : null)}
    <Button type="submit">{m.search}</Button>
  </Form>;
}
