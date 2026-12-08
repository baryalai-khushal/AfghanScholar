"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { authCopy, authError } from "@/lib/auth-copy";
import { accountWrite } from "@/lib/account-client";
import { pathFor, type Locale } from "@/lib/i18n";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

function useSave(locale: Locale) {
  const m = authCopy(locale);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error: boolean }>();
  async function save(path: string, method: "PUT" | "DELETE", body?: unknown, onSuccess?: (r: Response) => Promise<void> | void) {
    if (busy) return;
    setBusy(true);
    setFeedback(undefined);
    try {
      const result = await accountWrite(path, method, body);
      if (result.status === 401) { location.assign(pathFor(locale, "/auth/login")); return; }
      if (result.ok) {
        await onSuccess?.(result);
        setFeedback({ text: m.saved, error: false });
      } else {
        const { code, title } = await result.json();
        setFeedback({ text: code === "INVALID_INPUT" ? title : authError(locale, code), error: true });
      }
    } catch { setFeedback({ text: m.unavailable, error: true }); }
    finally { setBusy(false); }
  }
  return { busy, save, status: feedback && <p className={feedback.error ? "field-error" : "auth-success"}
    role={feedback.error ? "alert" : "status"}>{feedback.text}</p> };
}

export function AccountDetailsForm({ locale, email, displayName }: { locale: Locale; email: string; displayName: string }) {
  const m = authCopy(locale);
  const { busy, save, status } = useSave(locale);
  return <form className="auth-form" method="post" onSubmit={(event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void save("me/profile", "PUT", { displayName: data.get("name") });
  }}>
    <label className="field">{m.email}<Input value={email} type="email" readOnly dir="ltr" /></label>
    <label className="field">{m.name}<Input name="name" defaultValue={displayName} autoComplete="name" required maxLength={120} dir="auto" /></label>
    {status}<div><Button type="submit" disabled={busy}>{m.save}</Button></div>
  </form>;
}

export function LogoutButton({ locale }: { locale: Locale }) {
  const { busy, save, status } = useSave(locale);
  return <div><Button variant="outline" disabled={busy} onClick={() =>
    void save("auth/session", "DELETE", undefined, () => location.assign(pathFor(locale, "/auth/login")))}>{authCopy(locale).signOut}</Button>{status}</div>;
}

type LinkItem = { label: string; url: string };
type University = { id: string; displayName: string; departments: { id: string; name: string }[] };
type Draft = {
  slug: string; displayName: string; publicBio: string | null; institutionId: string | null; departmentId: string | null;
  interests: string[]; orcid: string | null; academicLinks: LinkItem[]; publications: LinkItem[]; isPublic: boolean;
};
const linkText = (links: LinkItem[]) => links.map(({ label, url }) => label + " | " + url).join("\n");
const parseLinks = (input: string) => input.split(/\r?\n/).filter((line) => line.trim()).map((line) => {
  const split = line.lastIndexOf("|");
  return split === -1 ? { label: line.trim(), url: "" } :
    { label: line.slice(0, split).trim(), url: line.slice(split + 1).trim() };
});

export function ResearcherForm({ locale, profile, institutions, displayName }: {
  locale: Locale; profile?: Draft; institutions: University[]; displayName: string;
}) {
  const m = authCopy(locale);
  const [university, setUniversity] = useState(profile?.institutionId ?? "");
  const [department, setDepartment] = useState(profile?.departmentId ?? "");
  const [publicSlug, setPublicSlug] = useState(profile?.isPublic ? profile.slug : undefined);
  const { busy, save, status } = useSave(locale);
  const departments = institutions.find(({ id }) => id === university)?.departments ?? [];

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const value = (field: string) => String(data.get(field) ?? "").trim();
    void save("me/researcher-profile", "PUT", {
      displayName: value("name"), biography: value("biography") || undefined,
      institutionId: university || undefined, departmentId: department || undefined,
      orcid: value("orcid") || undefined, interests: value("interests").split(/[,،]/).map((label) => label.trim()).filter(Boolean),
      publications: parseLinks(value("publications")), links: parseLinks(value("links")), isPublic: data.has("public"),
    }, async (result) => {
      const { data } = await result.json();
      setPublicSlug(data.isPublic ? data.slug : undefined);
    });
  }

  return <form className="auth-form" method="post" onSubmit={submit}>
    <label className="field">{m.name}<Input name="name" defaultValue={profile?.displayName ?? displayName} required maxLength={120} dir="auto" /></label>
    <label className="field">{m.biography}<textarea name="biography" className="input" rows={5} maxLength={4000} defaultValue={profile?.publicBio ?? ""} dir="auto" /></label>
    <div className="profile-form-grid">
      <label className="field">{m.university}<select name="university" className="input" value={university}
        onChange={(event) => { setUniversity(event.target.value); setDepartment(""); }}>
        <option value="">{m.noSelection}</option>{institutions.map(({ id, displayName }) => <option key={id} value={id}>{displayName}</option>)}
      </select></label>
      <label className="field">{m.department}<select name="department" className="input" value={department} disabled={!departments.length}
        onChange={(event) => setDepartment(event.target.value)}>
        <option value="">{m.noSelection}</option>{departments.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select></label>
    </div>
    <label className="field">ORCID<Input name="orcid" defaultValue={profile?.orcid ?? ""} maxLength={70} dir="ltr" placeholder="0000-0000-0000-0000" /></label>
    <label className="field">{m.interests}<Input name="interests" defaultValue={profile?.interests.join(", ") ?? ""} maxLength={1529} dir="auto" />
      <span className="auth-hint">{m.interestsHint}</span></label>
    <label className="field">{m.publications}<textarea name="publications" className="input" rows={4} maxLength={24000} defaultValue={linkText(profile?.publications ?? [])} dir="auto" />
      <span className="auth-hint">{m.linkHint}</span></label>
    <label className="field">{m.academicLinks}<textarea name="links" className="input" rows={3} maxLength={6000} defaultValue={linkText(profile?.academicLinks ?? [])} dir="auto" />
      <span className="auth-hint">{m.linkHint}</span></label>
    <label className="profile-checkbox"><input type="checkbox" name="public" defaultChecked={profile?.isPublic ?? false} />{m.public}</label>
    {status}<div className="auth-links"><Button type="submit" disabled={busy}>{m.save}</Button>
      {publicSlug && <Link className="text-link" href={pathFor(locale, "/researchers/" + publicSlug)}>{m.viewProfile}</Link>}</div>
  </form>;
}
