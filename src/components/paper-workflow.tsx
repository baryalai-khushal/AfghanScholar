"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { accountWrite } from "@/lib/account-client";
import { type Locale, pathFor, t } from "@/lib/i18n";
import { searchCopy } from "@/lib/search-copy";
import { paperCopy } from "@/lib/paper-copy";
import { WorkType } from "@/generated/prisma/enums";
import { Button } from "./ui/button";
import type { paperForRevision, getSubmission, importedDrafts } from "@/server/papers/workflow";

type Metadata = Awaited<ReturnType<typeof paperForRevision>>;
type Submission = Awaited<ReturnType<typeof getSubmission>>;
type ImportedPage = Awaited<ReturnType<typeof importedDrafts>>;
type School = { id: string; displayName: string; departments: { id: string; name: string }[] };
type Category = { id: string; name: string };
const editable = ["DRAFT", "CHANGES_REQUESTED"];

async function responseData<T>(response: Response, fallback: string): Promise<T> {
  const body = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.title ?? fallback);
  return body?.data as T;
}

function useOperation(locale: Locale) {
  const copy = paperCopy(locale);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  async function run(task: () => Promise<string | void>) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    setFailed(false);
    try { setMessage((await task()) ?? copy.saved); }
    catch (error) {
      setFailed(true);
      setMessage(error instanceof Error && error.message !== "Failed to fetch" ? error.message : copy.failed);
    } finally { setBusy(false); }
  }
  return { busy, run, feedback: <p className={failed ? "field-error" : "paper-feedback"} role={failed ? "alert" : "status"}>{busy ? copy.busy : message}</p> };
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="paper-field"><span>{label}</span>{children}</label>;
}

const blankAuthor = (): Metadata["authors"][number] => ({ name: "", corporate: false, affiliations: [] });

function AuthorFields({ copy, schools, initial, ownResearcherId, fieldKey }: {
  copy: ReturnType<typeof paperCopy>; schools: School[]; initial: Metadata["authors"][number]; ownResearcherId?: string; fieldKey: number;
}) {
  const [school, setSchool] = useState(initial.affiliations[0]?.institutionId ?? "");
  const departments = schools.find(({ id }) => school === id)?.departments ?? [];
  return <div className="paper-fields-row">
    <Field label={copy.name}><input name="authorName" dir="auto" defaultValue={initial.name} maxLength={250} /></Field>
    <Field label={copy.citationName}><input name="citationName" dir="auto" defaultValue={initial.citationName} maxLength={250} /></Field>
    {ownResearcherId && <label><input type="checkbox" name={"ownAuthor:" + fieldKey} value={ownResearcherId}
      defaultChecked={initial.researcherId === ownResearcherId} /> {copy.ownAuthor}</label>}
    <Field label={copy.university}><select name="authorSchool" value={school} onChange={(event) => setSchool(event.target.value)}>
      <option value="">{copy.choose}</option>{schools.map(({ id, displayName }) => <option key={id} value={id}>{displayName}</option>)}</select></Field>
    <Field label={copy.department}><select name="authorDept" key={school} defaultValue={initial.affiliations[0]?.departmentId ?? ""}>
      <option value="">{copy.choose}</option>{departments.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select></Field>
  </div>;
}

export function PaperEditor({ locale, initial, submission: current, target, schools, categories, ownResearcherId }: {
  locale: Locale; initial?: Metadata; submission?: Submission; target?: string; schools: School[]; categories: Category[]; ownResearcherId?: string;
}) {
  const copy = paperCopy(locale);
  const m = t(locale);
  const typeNames: Record<string, string> = { article: m.article, report: m.report, dataset: m.dataset, ...searchCopy(locale) };
  const router = useRouter();
  const op = useOperation(locale);
  const [submission, setSubmission] = useState(current);
  const [authors, setAuthors] = useState((initial?.authors.length ? initial.authors : [blankAuthor()]).map((author, key) => ({ key, author })));
  const [authorKey, setAuthorKey] = useState(authors.length);
  const readOnly = Boolean(submission && !editable.includes(submission.status));
  const path = submission ? "me/submissions/" + submission.id : "me/submissions";
  const publicPath = submission?.work?.status === "PUBLISHED" && submission.workId ? pathFor(locale, "/works/" + submission.work.slug) : undefined;

  function moveAuthor(index: number, direction: -1 | 1) {
    const next = [...authors];
    const neighbor = index + direction;
    if (neighbor < 0 || neighbor >= next.length) return;
    [next[index], next[neighbor]] = [next[neighbor], next[index]];
    setAuthors(next);
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const field = (name: string) => String(data.get(name) ?? "").trim() || undefined;
    const names = data.getAll("authorName").map((item) => String(item).trim());
    const institutions = data.getAll("authorSchool");
    const citations = data.getAll("citationName");
    const departments = data.getAll("authorDept");
    const year = field("year"), month = field("month"), day = field("day");
    const metadata = {
      title: field("title"), summary: field("summary"), type: field("type"), language: field("language"), venue: field("venue"),
      publisher: field("publisher"), series: field("series"),
      editors: String(data.get("editors") ?? "").split(/\r?\n/).map((name) => name.trim()).filter(Boolean),
      volume: field("volume"), issue: field("issue"), pages: field("pages"), doi: field("doi"),
      publicationDate: year ? { year: Number(year), month: month ? Number(month) : undefined, day: day ? Number(day) : undefined } : undefined,
      categoryIds: data.getAll("categories"),
      alternateTitles: initial?.alternateTitles ?? [], locations: initial?.locations ?? [],
      keywords: (field("keywords") ?? "").split(/\r?\n/).map((word) => word.trim()).filter(Boolean),
      authors: authors.flatMap(({ author, key }, index) => {
        const name = names[index];
        if (!name) return [];
        const institutionId = String(institutions[index] ?? "");
        const departmentId = String(departments[index] ?? "") || undefined;
        const existing = author.affiliations[0];
        const affiliation = institutionId ? [{ institutionId, departmentId,
          reportedName: existing?.institutionId === institutionId ? existing?.reportedName : undefined }] : [];
        return [{ ...author, name, researcherId: String(data.get("ownAuthor:" + key) ?? "") || (name === author.name && author.researcherId !== ownResearcherId ? author.researcherId : undefined),
          citationName: String(citations[index] ?? "").trim() || undefined, affiliations: [...affiliation, ...author.affiliations.slice(1)] }];
      }),
    };
    void op.run(async () => {
      const saved = await responseData<Submission>(await accountWrite(path, submission ? "PUT" : "POST", submission ?
        { version: submission.version, metadata } : { targetWorkId: target, metadata }), copy.failed);
      setSubmission(saved);
      if (!submission) router.replace(pathFor(locale, "/account/papers/" + saved.id));
    });
  }

  function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!submission) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const file = data.get("file");
    if (!(file instanceof File) || !file.size) return;
    void op.run(async () => {
      const csrf = await responseData<{ token: string }>(await fetch("/api/v1/auth/csrf", { cache: "no-store" }), copy.failed);
      const response = await fetch("/api/v1/" + path + "/pdf", { method: "PUT", headers: {
        "Content-Type": "application/pdf", "Accept-Language": locale, "X-CSRF-Token": csrf.token, "X-Paper-Version": String(submission.version),
        "X-PDF-Rights-Attested": "1", "X-PDF-Name": encodeURIComponent(file.name), "X-PDF-Rights": encodeURIComponent(String(data.get("rights") ?? "")),
      }, body: file });
      await responseData(response, copy.failed);
      setSubmission(await responseData<Submission>(await fetch("/api/v1/" + path, { cache: "no-store" }), copy.failed));
      form.reset();
    });
  }
  return <div className="paper-management">
    {submission && <p>{copy.status} · <strong>{copy.statuses[submission.status]}</strong></p>}
    {submission?.reviewNote && <p><strong>{copy.reviewNote}</strong> <bdi>{submission.reviewNote}</bdi></p>}
    {publicPath && <div className="work-actions">
      <Link className="text-link" href={publicPath}>{t(locale).viewSource}</Link>
      <Link className="text-link" href={pathFor(locale, "/account/papers?revise=" + submission?.workId)}>{copy.revise}</Link>
    </div>}
    <form onSubmit={save}>
      <fieldset className="paper-form-fields" disabled={op.busy || readOnly}>
        <Field label={copy.title}><input name="title" dir="auto" defaultValue={initial?.title} maxLength={1000} required /></Field>
        <Field label={copy.abstract}><textarea name="summary" dir="auto" defaultValue={initial?.summary} maxLength={20000} rows={7} /></Field>
        <div className="paper-fields-row">
          <Field label={copy.type}><select name="type" defaultValue={initial?.type ?? "ARTICLE"}>{Object.values(WorkType).map((type) =>
            <option value={type} key={type}>{typeNames[type.toLowerCase()] ?? type}</option>)}
          </select></Field>
          <Field label={copy.language}><input name="language" dir="ltr" defaultValue={initial?.language ?? "en"} maxLength={35} required /></Field>
          <Field label={copy.venue}><input name="venue" dir="auto" defaultValue={initial?.venue} maxLength={250} /></Field>
        </div>
        <div className="paper-fields-row">
          {(["year", "month", "day"] as const).map((key) =>
            <Field key={key} label={copy[key]}><input name={key} type="number" min={key === "year" ? 1000 : 1}
              max={key === "year" ? 9999 : key === "month" ? 12 : 31} defaultValue={initial?.publicationDate?.[key]} /></Field>)}
        </div>
        <div className="paper-fields-row">
          {(["publisher", "series"] as const).map((key) =>
            <Field key={key} label={copy[key]}><input name={key} dir="auto" defaultValue={initial?.[key]} maxLength={250} /></Field>)}
          <Field label={copy.editors}><textarea name="editors" dir="auto" defaultValue={initial?.editors?.join("\n")} maxLength={5019} /></Field>
          {(["volume", "issue", "pages"] as const).map((key) =>
            <Field key={key} label={copy[key]}><input name={key} dir="auto" defaultValue={initial?.[key]} maxLength={key === "volume" ? 40 : 80} /></Field>)}
        </div>
        <Field label={copy.doi}><input name="doi" dir="ltr" readOnly={Boolean(target && initial?.doi)} defaultValue={initial?.doi} maxLength={512} /></Field>
        <fieldset className="paper-byline"><legend>{copy.authors}</legend>
          {authors.map(({ key, author }, index) => <div key={key} className="paper-author-row">
            <AuthorFields copy={copy} initial={author} schools={schools} ownResearcherId={ownResearcherId} fieldKey={key} />
            {!readOnly && <div className="work-actions">
              <Button type="button" variant="outline" disabled={index === 0} onClick={() => moveAuthor(index, -1)}>{copy.moveUp}</Button>
              <Button type="button" variant="outline" disabled={index === authors.length - 1} onClick={() => moveAuthor(index, 1)}>{copy.moveDown}</Button>
              <Button type="button" variant="outline" onClick={() => setAuthors(authors.filter((entry) => entry.key !== key))}>{copy.remove}</Button>
            </div>}
          </div>)}
          {!readOnly && <Button type="button" variant="outline" disabled={authors.length >= 100} onClick={() => {
            setAuthors([...authors, { key: authorKey, author: blankAuthor() }]); setAuthorKey(authorKey + 1);
          }}>{copy.addAuthor}</Button>}
        </fieldset>
        <Field label={copy.keywords}><textarea name="keywords" dir="auto" rows={4} defaultValue={initial?.keywords.join("\n")} /></Field>
        {categories.length > 0 && <fieldset className="paper-byline"><legend>{copy.categories}</legend>
          <div className="paper-checks">{categories.map(({ id, name }) => <label key={id}><input type="checkbox" name="categories" value={id}
            defaultChecked={initial?.categoryIds.includes(id)} /> <bdi>{name}</bdi></label>)}</div>
        </fieldset>}
        {!readOnly && <Button type="submit">{copy.save}</Button>}
      </fieldset>
    </form>
    {submission && <section className="detail-section">
      <h2>{copy.documents}</h2>
      {submission.pdf && <div className="work-actions"><bdi>{submission.pdf.filename}</bdi>
        <a className="text-link" target="_blank" rel="noreferrer" href={"/api/v1/" + path + "/pdf"}>{copy.preview}</a>
        {!readOnly && <Button type="button" variant="outline" disabled={op.busy} onClick={() => void op.run(async () => {
          await responseData(await accountWrite(path + "/pdf?version=" + submission.version, "DELETE"), copy.failed);
          setSubmission(await responseData<Submission>(await fetch("/api/v1/" + path, { cache: "no-store" }), copy.failed));
        })}>{copy.remove}</Button>}
      </div>}
      {!readOnly && <form onSubmit={upload}><fieldset className="paper-form-fields" disabled={op.busy}>
        <Field label={copy.limit}><input name="file" type="file" accept="application/pdf,.pdf" required /></Field>
        <Field label={copy.rights}><textarea name="rights" dir="auto" maxLength={500} rows={3} required /></Field>
        <label><input type="checkbox" required /> {copy.attest}</label>
        <Button type="submit">{copy.upload}</Button>
      </fieldset></form>}
    </section>}
    {submission && !readOnly && <Button disabled={op.busy} onClick={() => void op.run(async () => {
      setSubmission(await responseData<Submission>(await accountWrite(path + "/submit", "POST", { version: submission.version }), copy.failed));
    })}>{copy.submit}</Button>}
    {op.feedback}
  </div>;
}

export function DecisionForm({ locale, id, version, imported = false }: { locale: Locale; id: string; version: number; imported?: boolean }) {
  const copy = paperCopy(locale);
  const op = useOperation(locale);
  const router = useRouter();
  return <form className="paper-form-fields" onSubmit={(event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void op.run(async () => {
      const path = imported ? "admin/works/" + id + "/publish-import" : "admin/submissions/" + id + "/decision";
      await responseData(await accountWrite(path, "POST", { version, note: form.get("note"),
        ...(imported ? {} : { action: form.get("action") }) }), copy.failed);
      router.refresh();
    });
  }}>
    {!imported && <Field label={copy.status}><select name="action" required defaultValue=""><option value="">{copy.choose}</option>
      <option value="CHANGES_REQUESTED">{copy.requestChanges}</option><option value="REJECTED">{copy.reject}</option>
      <option value="APPROVED">{copy.approve}</option>
    </select></Field>}
    <Field label={copy.reviewNote}><textarea dir="auto" name="note" maxLength={500} rows={2} required /></Field>
    <Button type="submit" disabled={op.busy}>{imported ? copy.approve : copy.saveDecision}</Button>{op.feedback}
  </form>;
}

export function ImportedReview({ locale, page }: { locale: Locale; page: ImportedPage }) {
  const items = page.data;
  const copy = paperCopy(locale);
  return <section className="detail-section"><h3>{copy.imported}</h3>
    {!items.length && <p>{copy.noPending}</p>}
    {items.map((item) => <details className="paper-review-item" key={item.id}>
      <summary><bdi>{item.title}</bdi></summary>
      <p><bdi>{item.authors.map(({ byline }) => byline).join(", ")}</bdi></p>
      <p><bdi>{[item.venue, item.publicationYear, ...item.identifiers.map(({ displayValue }) => displayValue)].filter(Boolean).join(" · ")}</bdi></p>
      {item.abstract && <p dir="auto">{item.abstract}</p>}
      {item.sourceRecords.map((source) => <p key={source.source.name}>
        {source.originalUrl ? <a className="text-link" href={source.originalUrl} target="_blank" rel="noreferrer">{source.source.name}</a> : source.source.name}
      </p>)}
      {item.sourceRecords.some(({ publicDisplay }) => !publicDisplay) ? <p>{copy.privateSource}</p> :
        <DecisionForm locale={locale} id={item.id} version={item.version} imported />}
    </details>)}
    {page.meta.nextCursor && <Link className="text-link" href={pathFor(locale, "/admin/review?imports=" + encodeURIComponent(page.meta.nextCursor))}>{copy.next}</Link>}
  </section>;
}

export function RegisterDoi({ locale, id }: { locale: Locale; id: string }) {
  const copy = paperCopy(locale);
  const op = useOperation(locale);
  const router = useRouter();
  return <div className="paper-staff-action">
    <Button variant="outline" disabled={op.busy} onClick={() => void op.run(async () => {
      const result = await responseData<{ doi: string; mode: string }>(await accountWrite("admin/works/" + id + "/doi", "POST"), copy.failed);
      router.refresh();
      return (result.mode === "test" ? copy.testRegistered : copy.registered) + " · " + result.doi;
    })}>{copy.register}</Button>{op.feedback}
  </div>;
}

export function SuppressPaper({ locale, id, version }: { locale: Locale; id: string; version: number }) {
  const copy = paperCopy(locale);
  const op = useOperation(locale);
  const router = useRouter();
  return <details className="paper-staff-action">
    <summary>{copy.suppress}</summary>
    <form className="paper-form-fields" onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      void op.run(async () => {
        await responseData(await accountWrite("admin/works/" + id + "/visibility-decisions", "POST",
          { action: "suppress", reason: form.get("note") }, { "If-Match": '"' + version + '"' }), copy.failed);
        router.replace(pathFor(locale, "/admin/review"));
      });
    }}>
      <Field label={copy.reviewNote}><textarea dir="auto" name="note" maxLength={500} rows={2} required /></Field>
      <Button type="submit" variant="outline" disabled={op.busy}>{copy.suppress}</Button>{op.feedback}
    </form>
  </details>;
}
