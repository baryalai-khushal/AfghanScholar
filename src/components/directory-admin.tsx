"use client";

import { useRouter } from "next/navigation";
import { authCopy } from "@/lib/auth-copy";
import { discoveryCopy } from "@/lib/discovery-copy";
import { accountWrite } from "@/lib/account-client";
import { paperCopy } from "@/lib/paper-copy";
import { t, type Locale } from "@/lib/i18n";
import { useLibraryMutation } from "./library-tools";
import { Button } from "./ui/button";

type Institution = { id: string; slug: string; displayName: string; country: string; description: string | null;
  status: "PENDING" | "VERIFIED" | "SUSPENDED"; updatedAt: Date };
type Researcher = { id: string; displayName: string; slug: string; updatedAt: Date; verifiedAt: Date | null };

export function DirectoryAdminForm({ locale, institution, researcher }: {
  locale: Locale; institution?: Institution; researcher?: Researcher;
}) {
  const d = discoveryCopy(locale);
  const a = authCopy(locale);
  const p = paperCopy(locale);
  const m = t(locale);
  const router = useRouter();
  const mutation = useLibraryMutation(locale);
  const title = institution?.displayName ?? researcher?.displayName ?? d.addInstitution;
  return <details className="paper-review-item">
    <summary><bdi>{title}</bdi></summary>
    <form className="paper-form-fields" onSubmit={(event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const fields = new FormData(form);
      const field = (name: string) => String(fields.get(name) ?? "").trim();
      const path = "admin/" + (researcher ? "researchers/" + researcher.id : "institutions" + (institution ? "/" + institution.id : ""));
      const body = researcher ? { verified: field("status") === "true", note: field("note"), updatedAt: researcher.updatedAt.toISOString() } :
        institution ? { status: field("status"), note: field("note"), description: field("description") || undefined,
          updatedAt: institution.updatedAt.toISOString() } :
        { displayName: field("name"), slug: field("slug"), country: field("country").toUpperCase(), description: field("description") || undefined,
          website: field("website") || undefined, isPublic: true };
      void mutation.run(async () => {
        const response = await accountWrite(path, institution || researcher ? "PUT" : "POST", body);
        if (!response.ok) throw Error((await response.json().catch(() => null))?.title ?? a.unavailable);
        if (!institution && !researcher) form.reset();
        router.refresh();
      });
    }}>
      {!institution && !researcher && <>
        <label className="paper-field">{a.name}<input name="name" maxLength={250} dir="auto" required /></label>
        <label className="paper-field">{d.slug}<input name="slug" pattern="[a-z0-9]+(?:-[a-z0-9]+)*" maxLength={120} dir="ltr" required /></label>
        <label className="paper-field">{d.countryCode}<input name="country" pattern="[A-Za-z]{2}" maxLength={2} dir="ltr" required /></label>
        <label className="paper-field">{m.website}<input name="website" type="url" dir="ltr" maxLength={2048} /></label>
      </>}
      {(!researcher) && <label className="paper-field">{d.description}<textarea name="description" dir="auto"
        rows={4} maxLength={10000} defaultValue={institution?.description ?? ""} /></label>}
      {(institution || researcher) && <>
        <label className="paper-field">{d.verifyStatus}
          {researcher ? <select name="status" defaultValue={researcher.verifiedAt ? "true" : "false"}><option value="false">{d.unverified}</option>
            <option value="true">{d.verified}</option></select> : <select name="status" defaultValue={institution?.status}>
            <option value="PENDING">{d.unverified}</option><option value="VERIFIED">{d.verified}</option><option value="SUSPENDED">{d.suspended}</option></select>}
        </label>
        <label className="paper-field">{p.reviewNote}<textarea name="note" dir="auto" required maxLength={500} rows={2} /></label>
      </>}
      <Button type="submit" disabled={mutation.busy}>{a.save}</Button>
      {mutation.feedback}
    </form>
    {institution && <DepartmentForm locale={locale} id={institution.id} />}
  </details>;
}

function DepartmentForm({ locale, id }: { locale: Locale; id: string }) {
  const a = authCopy(locale), d = discoveryCopy(locale);
  const mutation = useLibraryMutation(locale);
  return <form className="paper-form-fields" onSubmit={(event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    void mutation.run(async () => {
      const response = await accountWrite("admin/institutions/" + id + "/departments", "POST", { name: fields.get("name"), slug: fields.get("slug") });
      if (!response.ok) throw Error((await response.json().catch(() => null))?.title ?? a.unavailable);
      form.reset();
    });
  }}>
    <h3>{d.addDepartment}</h3>
    <label className="paper-field">{a.department}<input name="name" dir="auto" required maxLength={250} /></label>
    <label className="paper-field">{d.slug}<input name="slug" dir="ltr" pattern="[a-z0-9]+(?:-[a-z0-9]+)*" required maxLength={120} /></label>
    <Button type="submit" disabled={mutation.busy}>{d.addDepartment}</Button>{mutation.feedback}
  </form>;
}
