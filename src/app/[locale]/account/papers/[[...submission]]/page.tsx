import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PageHeading } from "@/components/page-elements";
import { PaperEditor } from "@/components/paper-workflow";
import { pathFor, type Locale } from "@/lib/i18n";
import { paperCopy } from "@/lib/paper-copy";
import { getDb } from "@/server/db";
import { AppError } from "@/server/errors";
import { requirePageActor } from "@/server/page-auth";
import { getSubmission, listSubmissions, paperForRevision, requireSubmitter } from "@/server/papers/workflow";
import { check, paperMetadataInput } from "@/server/validation";

export const metadata = { robots: { index: false, follow: false } };

export default async function PapersPage({ params, searchParams }: {
  params: Promise<{ locale: Locale; submission?: string[] }>;
  searchParams: Promise<{ cursor?: string; revise?: string; new?: string }>;
}) {
  const [{ locale, submission = [] }, query] = await Promise.all([params, searchParams]);
  if (submission.length > 1) notFound();
  const db = getDb();
  const actor = await requirePageActor(locale);
  const copy = paperCopy(locale);
  const root = pathFor(locale, "/account/papers");
  try { await requireSubmitter(db, actor); }
  catch (error) {
    if (error instanceof AppError && error.status === 403) redirect(pathFor(locale, "/account?restricted=1"));
    throw error;
  }
  try {
    if (!submission.length && !query.revise && query.new !== "1") {
      const page = await listSubmissions(db, actor, { cursor: query.cursor }, false);
      return <div className="container standard-page">
        <PageHeading title={copy.papers} />
        <p><Link href={root + "?new=1"} className="text-link">{copy.newPaper}</Link></p>
        {!page.data.length && <p>{copy.noSubmissions}</p>}
        <ul className="paper-file-list">
          {page.data.map((item) => <li key={item.id}><Link className="text-link" href={root + "/" + item.id}>
            <bdi>{check(paperMetadataInput, item.metadata).title}</bdi>
          </Link><span>{copy.statuses[item.status]}</span></li>)}
        </ul>
        {page.meta.nextCursor && <Link className="text-link" href={root + "?cursor=" + encodeURIComponent(page.meta.nextCursor)}>{copy.next}</Link>}
      </div>;
    }
    const [current, revision, schools, categories, ownedProfile] = await Promise.all([
      submission[0] ? getSubmission(db, actor, submission[0]) : undefined,
      !submission[0] && query.revise ? paperForRevision(db, actor, query.revise) : undefined,
      db.institution.findMany({ where: { isPublic: true }, orderBy: { displayName: "asc" },
        select: { id: true, displayName: true, departments: { orderBy: { name: "asc" }, select: { id: true, name: true } } } }),
      db.category.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
      db.researcher.findUnique({ where: { ownerId: actor.userId }, select: { id: true } }),
    ]);
    const initial = current ? check(paperMetadataInput, current.metadata) : revision;
    return <div className="container standard-page">
      <p><Link className="text-link" href={root}>{copy.papers}</Link></p>
      <PageHeading title={initial?.title ?? copy.newPaper} />
      <PaperEditor key={current?.id ?? query.revise ?? "new"} locale={locale} initial={initial} submission={current}
        target={current?.baseVersion ? current.workId ?? undefined : query.revise} schools={schools} categories={categories} ownResearcherId={ownedProfile?.id} />
    </div>;
  } catch (error) {
    if (error instanceof AppError && [403, 404, 422].includes(error.status)) notFound();
    throw error;
  }
}
