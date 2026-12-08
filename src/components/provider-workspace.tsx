"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { accountWrite } from "@/lib/account-client";
import { pathFor, type Locale } from "@/lib/i18n";
import { paperCopy } from "@/lib/paper-copy";
import type { ExternalWork, ProviderId } from "@/server/providers/types";
import { Button } from "./ui/button";

type Group = { provider: ProviderId; data: ExternalWork[]; stale: boolean; error?: string };
const names: Record<ProviderId, string> = { openalex: "OpenAlex", crossref: "Crossref", "semantic-scholar": "Semantic Scholar" };

async function read<T>(response: Response, fallback: string) {
  const body = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.title ?? fallback);
  return body as T;
}

export function ProviderWorkspace({ locale, initial }: { locale: Locale; initial: Record<ProviderId, boolean> }) {
  const c = paperCopy(locale);
  const [sourceState, setSourceState] = useState(initial);
  const [groups, setGroups] = useState<Group[]>([]);
  const [selected, setSelected] = useState<{ data: ExternalWork; stale: boolean }>();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState(false);
  async function run(task: () => Promise<string | void>) {
    if (busy) return;
    setBusy(true);
    setNote("");
    setError(false);
    try { setNote((await task()) ?? ""); }
    catch (cause) { setError(true); setNote(cause instanceof Error && cause.message !== "Failed to fetch" ? cause.message : c.failed); }
    finally { setBusy(false); }
  }
  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const form = new FormData(event.currentTarget, submitter);
    const query = new URLSearchParams({ q: String(form.get("query")) });
    const provider = form.get("provider");
    if (provider) query.set("provider", String(provider));
    setSelected(undefined);
    void run(async () => {
      if (form.has("lookup")) {
        if (!provider) throw new Error(c.selectProvider);
        const path = "/api/v1/admin/providers/" + provider + "?id=" + encodeURIComponent(String(form.get("query")));
        setSelected(await read<{ data: ExternalWork; stale: boolean }>(await fetch(path, { cache: "no-store", headers: { "Accept-Language": locale } }), c.failed));
        return;
      }
      setGroups((await read<{ data: Group[] }>(await fetch("/api/v1/admin/providers?" + query, { cache: "no-store" }), c.failed)).data);
    });
  }
  return <div className="paper-management">
    <ul className="paper-file-list">{(Object.keys(names) as ProviderId[]).map((key) => <li key={key}>
      <bdi>{names[key]}</bdi><Button variant="outline" disabled={busy} onClick={() => void run(async () => {
        const enabled = !sourceState[key];
        await read(await accountWrite("admin/providers/" + key + "/enabled", "PUT", { enabled }), c.failed);
        setSourceState((old) => ({ ...old, [key]: enabled }));
        return c.saved;
      })}>{sourceState[key] ? c.disable : c.enable}</Button>
    </li>)}</ul>
    <form className="paper-form-fields" onSubmit={search}>
      <label className="paper-field">{c.search}<input name="query" type="search" dir="auto" maxLength={512} required /></label>
      <label className="paper-field">{c.originalSource}<select name="provider" defaultValue=""><option value="">{c.allProviders}</option>
        {Object.entries(names).map(([key, name]) => <option value={key} key={key}>{name}</option>)}</select></label>
      <div className="work-actions"><Button type="submit" disabled={busy}>{c.searchButton}</Button>
        <Button type="submit" variant="outline" name="lookup" value="1" disabled={busy}>{c.lookup}</Button></div>
    </form>
    <p role={error ? "alert" : "status"} className={error ? "field-error" : "paper-feedback"}>{busy ? c.busy : note}</p>
    {selected && <section className="detail-section">
      <h3><bdi>{selected.data.title}</bdi></h3>
      <p><bdi>{[selected.data.venue, selected.data.year, selected.data.doi].filter(Boolean).join(" · ")}</bdi></p>
      {selected.data.originalUrl && <p><a className="text-link" href={selected.data.originalUrl} target="_blank" rel="noreferrer">{names[selected.data.provider]}</a></p>}
      <ul>{selected.data.authors.map((author, index) => <li key={index}><bdi>{author.name}
        {author.affiliations.length > 0 && " · " + author.affiliations.map(({ name }) => name).join(", ")}</bdi></li>)}</ul>
      {selected.data.abstract && <p dir="auto">{selected.data.abstract}</p>}
      {selected.data.citationCount !== undefined && <p>{c.citations} · {selected.data.citationCount}</p>}
      {selected.data.provider === "semantic-scholar" && <p>{c.privateSource}</p>}
      {selected.stale && <p>{c.cached}</p>}
      <div className="work-actions">
        <Button disabled={busy || selected.stale || !sourceState[selected.data.provider] || selected.data.withdrawn} onClick={() => void run(async () => {
          const imported = await read<{ data: { created: boolean } }>(await accountWrite("admin/providers/" + selected.data.provider + "/import", "POST", {
            id: selected.data.id,
          }), c.failed);
          return imported.data.created ? c.importedOk : c.matched;
        })}>{c.import}</Button>
        <Link className="text-link" href={pathFor(locale, "/admin/review")}>{c.imported}</Link>
      </div>
    </section>}
    {groups.map((group) => <section className="detail-section" key={group.provider}>
      <h3>{names[group.provider]}</h3>
      {group.error ? <p>{c.unavailable}</p> : group.stale ? <p>{c.cached}</p> : !group.data.length ? <p>{c.noMatches}</p> : null}
      <ul className="paper-file-list">{group.data.map((work) => <li key={work.id}>
        <span><bdi>{work.title}</bdi><br /><small><bdi>{work.authors.slice(0, 3).map(({ name }) => name).join(", ")}{work.year ? " · " + work.year : ""}</bdi></small></span>
        <Button variant="outline" disabled={busy} onClick={() => void run(async () => {
          const path = "/api/v1/admin/providers/" + group.provider + "?id=" + encodeURIComponent(work.id);
          setSelected(await read<{ data: ExternalWork; stale: boolean }>(await fetch(path, { cache: "no-store" }), c.failed));
        })}>{c.inspect}</Button>
      </li>)}</ul>
    </section>)}
  </div>;
}
