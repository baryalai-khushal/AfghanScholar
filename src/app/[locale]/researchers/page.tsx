import { UserRoundSearch } from "lucide-react";
import { DirectoryNext, DirectorySearch, directoryPage, VerificationFilter } from "@/components/directory";
import { DirectoryResearcher } from "@/components/directory-profiles";
import { EmptyState, PageHeading } from "@/components/page-elements";
import { single, type SearchParams } from "@/lib/catalog";
import { discoveryCopy } from "@/lib/discovery-copy";
import { t, type Locale } from "@/lib/i18n";
import { listResearchers, publicInstitution } from "@/server/catalog-read";
import { getDb } from "@/server/db";
import { uuid } from "@/server/validation";

export default async function ResearchersPage({ params, searchParams }: {
  params: Promise<{ locale: Locale }>; searchParams: Promise<SearchParams>;
}) {
  const [{ locale }, query] = await Promise.all([params, searchParams]);
  const m = t(locale);
  const c = discoveryCopy(locale);
  const q = single(query, "q").trim().slice(0, 200);
  const institutionId = uuid.safeParse(single(query, "institutionId")).data;
  const rawVerified = single(query, "verified");
  const verified = rawVerified === "true" ? true : rawVerified === "false" ? false : undefined;
  const db = process.env.DATABASE_URL ? getDb() : undefined;
  const [records, institutions] = db ? await Promise.all([
    directoryPage(single(query, "cursor"), (cursor) => listResearchers(db, { q, institutionId, verified, cursor })),
    db.institution.findMany({ where: publicInstitution, orderBy: { normalizedName: "asc" },
      select: { id: true, displayName: true, aliases: { where: { language: locale }, take: 1, select: { name: true } } } }),
  ]) : [undefined, []] as const;
  return <div className="container standard-page">
    <PageHeading title={m.researchers} description={m.researcherDescription} />
    <DirectorySearch key={[q, institutionId, rawVerified].join("|")} locale={locale} destination="/researchers" label={m.findResearchers} query={q} filters={<>
      <label className="paper-field"><span>{m.institution}</span><select name="institutionId" defaultValue={institutionId ?? ""}>
        <option value="">{c.allInstitutions}</option>{institutions.map(({ id, displayName, aliases }) => <option key={id} value={id}>{aliases[0]?.name ?? displayName}</option>)}
      </select></label>
      <VerificationFilter locale={locale} value={rawVerified} />
    </>} />
    {records?.data.length ? <ul className="directory-grid">
      {records.data.map((researcher) => <li key={researcher.id}><DirectoryResearcher locale={locale} researcher={researcher} /></li>)}
    </ul> : <EmptyState icon={UserRoundSearch} title={m.noDirectory} />}
    <DirectoryNext locale={locale} destination="/researchers" cursor={records?.meta.nextCursor} filters={{ q, institutionId: institutionId ?? "", verified: rawVerified }} />
  </div>;
}
