"use client";
import { useEffect, useState } from "react";
import { Bookmark } from "lucide-react";
import { accountWrite } from "@/lib/account-client";
import { authCopy } from "@/lib/auth-copy";
import { pathFor, t, type Locale } from "@/lib/i18n";
import { useSignedIn } from "./session-context";
import { Button } from "./ui/button";

const bookmarkRequests = new Map<string, ((saved: boolean) => void)[]>();
let scheduled = false;

function bookmarkState(id: string) {
  return new Promise<boolean>((resolve) => {
    bookmarkRequests.set(id, [...(bookmarkRequests.get(id) ?? []), resolve]);
    if (scheduled) return;
    scheduled = true;
    setTimeout(async () => {
      const requests = [...bookmarkRequests];
      bookmarkRequests.clear();
      scheduled = false;
      for (let i = 0; i < requests.length; i += 50) {
        const group = requests.slice(i, i + 50);
        const query = new URLSearchParams(group.map(([key]) => ["id", key]));
        try {
          const response = await fetch("/api/v1/me/bookmarks?" + query, { cache: "no-store" });
          const data = response.ok ? (await response.json()).data as string[] : [];
          const saved = new Set(data);
          group.forEach(([key, listeners]) => listeners.forEach((listener) => listener(saved.has(key))));
        } catch { group.forEach(([, listeners]) => listeners.forEach((listener) => listener(false))); }
      }
    }, 0);
  });
}

export function SaveButton({ id, locale }: { id: string; locale: Locale }) {
  const signedIn = useSignedIn();
  const [saved, setSaved] = useState(false);
  const [loadedId, setLoadedId] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const m = t(locale);
  const endpoint = "me/bookmarks/" + encodeURIComponent(id);

  useEffect(() => {
    if (!signedIn) return;
    const controller = new AbortController();
    void bookmarkState(id).then((value) => {
      if (!controller.signal.aborted) { setSaved(value); setLoadedId(id); }
    });
    const added = (event: Event) => {
      if ((event as CustomEvent<string>).detail === id) setSaved(true);
    };
    window.addEventListener("afghan-bookmark-added", added);
    return () => { controller.abort(); window.removeEventListener("afghan-bookmark-added", added); };
  }, [signedIn, id]);

  async function toggle() {
    if (!signedIn) { location.assign(pathFor(locale, "/auth/login")); return; }
    if (busy) return;
    setBusy(true);
    setError(false);
    try {
      const result = await accountWrite(endpoint, saved ? "DELETE" : "PUT");
      if (result.status === 401) location.assign(pathFor(locale, "/auth/login"));
      else if (result.ok) setSaved(!saved);
      else setError(true);
    } catch { setError(true); }
    finally { setBusy(false); }
  }

  return <span className="save-control">
    <Button variant="ghost" size="small" onClick={toggle} disabled={busy || (signedIn && loadedId !== id)} aria-pressed={saved} aria-label={saved ? m.remove : m.save}>
      <Bookmark size={16} fill={saved ? "currentColor" : "none"} aria-hidden />{saved ? m.saved : m.save}
    </Button>
    {error && <span role="status" className="field-error">{authCopy(locale).unavailable}</span>}
  </span>;
}
