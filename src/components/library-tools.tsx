"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Clipboard, Share2, X } from "lucide-react";
import { accountWrite } from "@/lib/account-client";
import { discoveryCopy } from "@/lib/discovery-copy";
import { authCopy } from "@/lib/auth-copy";
import { pathFor, t, type Locale } from "@/lib/i18n";
import { Button } from "./ui/button";
import { useSignedIn } from "./session-context";

async function result<T>(response: Response, fallback: string) {
  const body = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw Error(body?.title ?? fallback);
  return body?.data as T;
}

export function useLibraryMutation(locale: Locale) {
  const c = discoveryCopy(locale);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState(false);
  async function run(action: () => Promise<unknown>, confirmation = c.saved) {
    if (busy) return;
    setBusy(true);
    setStatus("");
    setError(false);
    try { await action(); setStatus(confirmation); }
    catch (cause) { setError(true); setStatus(cause instanceof Error && cause.message !== "Failed to fetch" ? cause.message : authCopy(locale).unavailable); }
    finally { setBusy(false); }
  }
  return { run, busy, feedback: status && <p className={error ? "field-error" : "paper-feedback"} role={error ? "alert" : "status"}>{status}</p> };
}

type Collection = { id: string; name: string };

export function AddToCollection({ locale, workId }: { locale: Locale; workId: string }) {
  const m = t(locale);
  const c = discoveryCopy(locale);
  const mutation = useLibraryMutation(locale);
  const [open, setOpen] = useState(false);
  const [collections, setCollections] = useState<Collection[]>([]);
  return <div className="collection-picker">
    <Button size="small" variant="ghost" aria-expanded={open} onClick={() => {
      if (open) { setOpen(false); return; }
      void mutation.run(async () => {
        const response = await fetch("/api/v1/me/collections", { cache: "no-store", headers: { "Accept-Language": locale } });
        setCollections(await result<Collection[]>(response, authCopy(locale).unavailable));
        setOpen(true);
      }, "");
    }}>{c.addCollection}</Button>
    {open && (collections.length ? <form className="collection-inline" onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      void mutation.run(async () => {
        await result(await accountWrite("me/collections/" + form.get("collection") + "/works/" + workId, "PUT"), m.clipboardError);
        window.dispatchEvent(new CustomEvent("afghan-bookmark-added", { detail: workId }));
      });
    }}>
      <label className="paper-field"><span>{c.collections}</span><select name="collection" required>
        {collections.map(({ id, name }) => <option value={id} key={id}>{name}</option>)}
      </select></label>
      <Button type="submit" size="small" disabled={mutation.busy}>{c.addCollection}</Button>
    </form> : <a className="text-link" href={pathFor(locale, "/account/library?tab=collections")}>{c.create}</a>)}
    {mutation.feedback}
  </div>;
}

export function PublicationTools({ locale, id, slug }: { locale: Locale; id: string; slug: string }) {
  const c = discoveryCopy(locale);
  const m = t(locale);
  const signedIn = useSignedIn();
  const mutation = useLibraryMutation(locale);
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [shareUrl, setShareUrl] = useState("");
  const [copied, setCopied] = useState("");
  return <div className="publication-tools">
    <Button variant="ghost" size="small" onClick={() => {
      setShareUrl(new URL(pathFor(locale, "/works/" + slug), location.origin).href);
      setCopied(""); dialog.current?.showModal();
    }}><Share2 size={16} aria-hidden />{c.share}</Button>
    <dialog ref={dialog} className="dialog" aria-labelledby={title}>
      <div className="dialog-header"><h2 id={title}>{c.share}</h2>
        <Button size="icon" variant="ghost" aria-label={m.close} autoFocus onClick={() => dialog.current?.close()}><X size={20} aria-hidden /></Button>
      </div>
      <label className="paper-field"><span>{c.link}</span><input dir="ltr" readOnly value={shareUrl} onFocus={(event) => event.target.select()} /></label>
      <div className="dialog-actions"><Button onClick={async () => {
        try { await navigator.clipboard.writeText(shareUrl); setCopied(m.copied); }
        catch { setCopied(m.clipboardError); }
      }}><Clipboard size={16} aria-hidden />{m.copy}</Button></div>
      <p role="status" className="dialog-status">{copied}</p>
    </dialog>
    {signedIn && <>
      <Button variant="ghost" size="small" disabled={mutation.busy} onClick={() => void mutation.run(async () => {
        await result(await accountWrite("me/reading-history/" + id, "PUT"), authCopy(locale).unavailable);
      })}>{c.addHistory}</Button>
      <AddToCollection locale={locale} workId={id} />
      {mutation.feedback}
    </>}
  </div>;
}

export function CollectionForm({ locale, collection }: { locale: Locale; collection?: Collection }) {
  const c = discoveryCopy(locale);
  const mutation = useLibraryMutation(locale);
  const router = useRouter();
  const root = pathFor(locale, "/account/library?tab=collections");
  return <form className="collection-inline" onSubmit={(event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void mutation.run(async () => {
      const data = await result<Collection>(await accountWrite(collection ? "me/collections/" + collection.id : "me/collections",
        collection ? "PUT" : "POST", { name: form.get("name") }), authCopy(locale).unavailable);
      if (collection) router.refresh();
      else router.push(root + "&id=" + data.id);
    });
  }}>
    <label className="paper-field"><span>{c.collectionName}</span><input name="name" maxLength={100} required defaultValue={collection?.name} dir="auto" /></label>
    <Button type="submit" disabled={mutation.busy}>{collection ? c.rename : c.create}</Button>
    {collection && <Button variant="outline" disabled={mutation.busy} onClick={() => {
      if (!window.confirm(c.delete + "?")) return;
      void mutation.run(async () => {
        await result(await accountWrite("me/collections/" + collection.id, "DELETE"), authCopy(locale).unavailable);
        router.replace(root);
      });
    }}>{c.delete}</Button>}
    {mutation.feedback}
  </form>;
}

export function RemoveLibraryItem({ locale, path, label, confirm = false }: { locale: Locale; path: string; label: string; confirm?: boolean }) {
  const router = useRouter();
  const mutation = useLibraryMutation(locale);
  return <div><Button variant="outline" size="small" disabled={mutation.busy} onClick={() => {
    if (confirm && !window.confirm(label + "?")) return;
    void mutation.run(async () => {
      await result(await accountWrite(path, "DELETE"), authCopy(locale).unavailable);
      router.refresh();
    });
  }}>{label}</Button>{mutation.feedback}</div>;
}

export function OrcidConnect({ locale }: { locale: Locale }) {
  const c = discoveryCopy(locale);
  const mutation = useLibraryMutation(locale);
  return <div><Button variant="outline" disabled={mutation.busy} onClick={() => void mutation.run(async () => {
    const data = await result<{ url: string }>(await accountWrite("me/orcid", "POST", { locale }), c.orcidFailed);
    location.assign(data.url);
  }, "")}>{c.orcidLink}</Button>{mutation.feedback}</div>;
}
