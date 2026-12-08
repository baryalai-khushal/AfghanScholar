import Link from "next/link";
import { Bookmark } from "lucide-react";
import { notFound, redirect } from "next/navigation";
import { EmptyState, PageHeading } from "@/components/page-elements";
import { AddToCollection, CollectionForm, RemoveLibraryItem } from "@/components/library-tools";
import { SaveButton } from "@/components/bookmarks";
import { Recommendations } from "@/components/discovery";
import { authCopy } from "@/lib/auth-copy";
import { discoveryCopy } from "@/lib/discovery-copy";
import { pathFor, t, type Locale } from "@/lib/i18n";
import { getDb } from "@/server/db";
import { AppError } from "@/server/errors";
import { listPersonalWorks } from "@/server/library";
import { collectionWorks, listCollections } from "@/server/collections";
import { recommendWorks } from "@/server/analytics";
import { requirePageActor } from "@/server/page-auth";

export const metadata = { robots: { index: false, follow: false } };

export default async function Library({ params, searchParams }: {
  params: Promise<{ locale: Locale }>; searchParams: Promise<{ cursor?: string; tab?: string; id?: string; source?: string }>;
}) {
  const [{ locale }, query] = await Promise.all([params, searchParams]);
  const actor = await requirePageActor(locale);
  const m = t(locale);
  const c = discoveryCopy(locale);
  const db = getDb();
  const root = pathFor(locale, "/account/library");
  const tab = query.tab === "history" || query.tab === "collections" || query.tab === "suggested" ? query.tab : "bookmarks";
  const libraryKind = tab === "history" ? "reading-history" : "bookmarks";
  const seed = query.source === "history" ? "reading-history" : "bookmarks";
  const labels = { bookmarks: c.bookmarks, history: c.history, collections: c.collections, suggested: c.recommendation };
  const currentPath = root + "?tab=" + tab + (query.id ? "&id=" + encodeURIComponent(query.id) : "");
  try {
    const collections = tab === "collections" ? await listCollections(db, actor.userId) : undefined;
    const selected = collections && query.id ? await collectionWorks(db, actor.userId, query.id, { cursor: query.cursor }) : undefined;
    const data = tab === "bookmarks" || tab === "history"
      ? await listPersonalWorks(db, actor.userId, libraryKind, { cursor: query.cursor }) : selected;
    return <div className="container standard-page">
      <nav className="breadcrumbs"><Link href={pathFor(locale, "/account")}>{authCopy(locale).account}</Link></nav>
      <PageHeading title={m.library} />
      <nav className="library-tabs" aria-label={m.library}>{Object.entries(labels).map(([name, label]) =>
        <Link key={name} href={root + "?tab=" + name} aria-current={tab === name ? "page" : undefined}>{label}</Link>)}</nav>
      {tab === "history" && <div className="library-history"><p>{c.libraryPrivacy}</p>
        {Boolean(data?.data.length) && <RemoveLibraryItem locale={locale} path="me/reading-history" label={c.clearHistory} confirm />}</div>}
      {collections && <section className="analytics-panel">
        <h2>{selected?.collection.name ?? c.collections}</h2>
        {collections.length > 0 && <ul className="tag-row">{collections.map(({ id, name }) =>
          <li key={id}><Link className="tag" aria-current={selected?.collection.id === id ? "page" : undefined}
            href={root + "?tab=collections&id=" + id}><bdi>{name}</bdi></Link></li>)}</ul>}
        <CollectionForm key={selected?.collection.id ?? "new"} locale={locale} collection={selected?.collection} />
        {selected && <div className="work-actions"><Link href={root + "?tab=collections"} className="text-link">{c.create}</Link>
          {selected.data.some(({ work }) => work) && (["bibtex", "ris"] as const).map((format) => <a className="text-link" key={format}
            href={"/api/v1/me/collections/" + selected.collection.id + "/export?format=" + format}>{m.export} · {format === "bibtex" ? "BibTeX" : "RIS"}</a>)}
        </div>}
      </section>}
      {tab === "suggested" && <>
        <nav className="library-tabs" aria-label={c.recommendation}>
          <Link aria-current={seed === "bookmarks" ? "page" : undefined} href={root + "?tab=suggested&source=bookmarks"}>{c.fromBookmarks}</Link>
          <Link aria-current={seed === "reading-history" ? "page" : undefined} href={root + "?tab=suggested&source=history"}>{c.fromHistory}</Link>
        </nav>
        <Recommendations locale={locale} items={await recommendWorks(db, { ownerId: actor.userId, seed })} />
      </>}
      {data && (data.data.length ? <ul className="paper-list">{data.data.map(({ work, workId, timestamp }) => <li key={workId} className="paper-card">
        {work ? <h3><Link href={pathFor(locale, "/works/" + work.slug)}><bdi>{work.title}</bdi></Link></h3> : <p>{m.missingTitle}</p>}
        {tab === "history" && <time className="entity-meta" dateTime={timestamp.toISOString()}>
          {new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(timestamp)}</time>}
        <div className="work-actions">
          {selected ? <RemoveLibraryItem locale={locale} path={"me/collections/" + selected.collection.id + "/works/" + workId} label={c.removeCollection} /> :
            tab === "history" ? <RemoveLibraryItem locale={locale} path={"me/reading-history/" + workId} label={m.remove} /> : <>
              <SaveButton id={workId} locale={locale} />{work && <AddToCollection locale={locale} workId={workId} />}
            </>}
        </div>
      </li>)}</ul> : <EmptyState icon={Bookmark} title={tab === "bookmarks" ? m.libraryEmpty : c.noResults}>
        <Link className="text-link" href={pathFor(locale, "/search")}>{m.searchHome}</Link>
      </EmptyState>)}
      {data?.meta.nextCursor && <nav className="pagination" aria-label={m.page}><Link className="text-link"
        href={currentPath + "&cursor=" + encodeURIComponent(data.meta.nextCursor)}>{m.next}</Link></nav>}
    </div>;
  } catch (error) {
    if (error instanceof AppError && error.code === "INVALID_CURSOR") redirect(currentPath);
    if (error instanceof AppError && [404, 422].includes(error.status)) notFound();
    throw error;
  }
}
