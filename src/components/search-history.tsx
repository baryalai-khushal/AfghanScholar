"use client";

import Link from "next/link";
import { History } from "lucide-react";
import { useEffect, useState } from "react";
import { accountWrite } from "@/lib/account-client";
import { searchHref } from "@/lib/search-url";
import { searchCopy } from "@/lib/search-copy";
import type { Locale } from "@/lib/i18n";
import { useSignedIn } from "./session-context";
import { Button } from "./ui/button";

type Item = { key: string; query: string; author: string; phrase: boolean };

export function SearchHistory({ locale }: { locale: Locale }) {
  const signedIn = useSignedIn();
  const m = searchCopy(locale);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Item[]>();
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!open || !signedIn) return;
    let request: AbortController | undefined;
    async function load() {
      request?.abort();
      const active = new AbortController();
      request = active;
      try {
        const result = await fetch("/api/v1/me/search-history", { signal: active.signal });
        if (!result.ok) throw Error("History unavailable");
        const { data } = await result.json();
        if (!active.signal.aborted) { setItems(data); setError(false); }
      } catch { if (!active.signal.aborted) setError(true); }
    }
    void load();
    window.addEventListener("afghanscholar:search-history", load);
    return () => { request?.abort(); window.removeEventListener("afghanscholar:search-history", load); };
  }, [open, signedIn]);

  async function clear() {
    try {
      const response = await accountWrite("me/search-history", "DELETE");
      if (!response.ok) throw Error("History unavailable");
      setItems([]);
      setError(false);
    } catch { setError(true); }
  }

  if (!signedIn) return null;
  return <details className="search-history" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary><History size={17} aria-hidden />{m.history}</summary>
    {error && <p role="alert" className="field-error">{m.unavailable}</p>}
    {items && (!items.length ? <p>{m.noHistory}</p> : <>
      <ul>{items.map((item) => <li key={item.key}>
        <Link className="text-link" href={searchHref(locale, { q: item.query, author: item.author, phrase: item.phrase ? "1" : undefined })}>
          <bdi>{[item.query, item.author].filter(Boolean).join(" · ")}</bdi>
        </Link>
      </li>)}</ul>
      <Button size="small" variant="outline" onClick={clear}>{m.clear}</Button>
    </>)}
  </details>;
}
