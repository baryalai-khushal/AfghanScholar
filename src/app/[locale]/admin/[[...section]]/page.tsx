import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ClipboardList, Database, History, Landmark, ShieldCheck } from "lucide-react";
import { PageHeading, Workspace } from "@/components/page-elements";
import { DirectoryAdminForm } from "@/components/directory-admin";
import { DirectorySearch } from "@/components/directory";
import { publicResearcher } from "@/server/catalog-read";
import { ProviderWorkspace } from "@/components/provider-workspace";
import { ImportedReview } from "@/components/paper-workflow";
import { PaperReview } from "@/components/paper-review";
import { getDb } from "@/server/db";
import { importedDrafts, listSubmissions } from "@/server/papers/workflow";
import { requireAdminPage } from "@/server/page-auth";
import { pathFor, t, type Locale } from "@/lib/i18n";

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function Admin({ params, searchParams }: { params: Promise<{ locale: Locale; section?: string[] }>; searchParams: Promise<{ cursor?: string; imports?: string; q?: string }> }) {
  const { locale, section = [] } = await params;
  const actor = await requireAdminPage(locale);
  const m = t(locale);
  const items = [
    { label: m.overview, path: "/admin", icon: ShieldCheck },
    { label: m.review, path: "/admin/review", icon: ClipboardList },
    { label: m.manageUniversities, path: "/admin/institutions", icon: Landmark },
    { label: m.sources, path: "/admin/sources", icon: Database },
    { label: m.audit, path: "/admin/audit", icon: History },
  ];
  const path = "/admin" + (section.length ? "/" + section.join("/") : "");
  const item = items.find((entry) => entry.path === path);
  if (!item) notFound();
  const db = getDb();
  const { cursor, imports, q } = await searchParams;
  const term = typeof q === "string" ? q.trim().slice(0, 200) : "";
  const directory = path === "/admin/institutions" ? await Promise.all([
    db.institution.findMany({ where: term ? { displayName: { contains: term, mode: "insensitive" } } : undefined,
      orderBy: { normalizedName: "asc" }, take: 40, select: { id: true, slug: true, displayName: true, country: true, description: true, status: true, updatedAt: true } }),
    db.researcher.findMany({ where: { ...publicResearcher, displayName: term ? { contains: term, mode: "insensitive" } : undefined },
      orderBy: { updatedAt: "desc" }, take: 40, select: { id: true, slug: true, displayName: true, updatedAt: true, verifiedAt: true } }),
  ]) : null;
  const review = path === "/admin/review" ? await Promise.all([
    listSubmissions(db, actor, { cursor }, true), importedDrafts(db, actor, { cursor: imports }), db.institution.findMany({ select: { id: true, displayName: true } }),
  ]) : null;
  const sources = path === "/admin/sources" ? await db.externalSource.findMany({ select: { slug: true, enabled: true } }) : null;
  const bySource = new Map(sources?.map(({ slug, enabled }) => [slug, enabled]));

  return <div className="container standard-page">
    <PageHeading title={m.admin} description={m.adminIntro} />
    <Workspace locale={locale} navigation={items} current={path}>
      <div className="workspace-section-heading"><h2>{item.label}</h2></div>
      {review && <><PaperReview locale={locale} page={review[0]} universities={Object.fromEntries(review[2].map(({ id, displayName }) => [id, displayName]))} />
        <ImportedReview locale={locale} page={review[1]} /></>}
      {sources && <ProviderWorkspace locale={locale} initial={{ openalex: bySource.get("openalex") ?? false,
        crossref: bySource.get("crossref") ?? false, "semantic-scholar": bySource.get("semantic-scholar") ?? false }} />}
      {directory && <>
        <DirectorySearch locale={locale} query={term} label={m.search} destination="/admin/institutions" />
        <h3>{m.universities}</h3><DirectoryAdminForm locale={locale} />
        {directory[0].map((institution) => <DirectoryAdminForm key={institution.id + institution.updatedAt.toISOString()} locale={locale} institution={institution} />)}
        <h3>{m.researchers}</h3>
        {directory[1].map((researcher) => <DirectoryAdminForm key={researcher.id + researcher.updatedAt.toISOString()} locale={locale} researcher={researcher} />)}
      </>}
      {path === "/admin" && <ul className="admin-grid">
        {items.slice(1).map(({ path, label, icon: Icon }) => <li key={path}>
          <Link href={pathFor(locale, path)} className="entity-card">
            <span className="entity-icon"><Icon size={20} strokeWidth={1.7} aria-hidden /></span>
            <strong>{label}</strong>
          </Link>
        </li>)}
      </ul>}
    </Workspace>
  </div>;
}
