import { Landmark } from "lucide-react";
import { DirectoryNext, DirectorySearch, directoryPage, VerificationFilter } from "@/components/directory";
import { DirectoryInstitution } from "@/components/directory-profiles";
import { EmptyState, PageHeading } from "@/components/page-elements";
import { single, type SearchParams } from "@/lib/catalog";
import { discoveryCopy } from "@/lib/discovery-copy";
import { t, type Locale } from "@/lib/i18n";
import { listInstitutions } from "@/server/catalog-read";
import { getDb } from "@/server/db";

export default async function UniversitiesPage({ params, searchParams }: {
  params: Promise<{ locale: Locale }>; searchParams: Promise<SearchParams>;
}) {
  const [{ locale }, query] = await Promise.all([params, searchParams]);
  const m = t(locale);
  const c = discoveryCopy(locale);
  const q = single(query, "q").trim().slice(0, 200);
  const rawRegion = single(query, "region");
  const region = rawRegion === "afghan" || rawRegion === "international" ? rawRegion : undefined;
  const rawVerified = single(query, "verified");
  const verified = rawVerified === "true" ? true : rawVerified === "false" ? false : undefined;
  const records = process.env.DATABASE_URL ? await directoryPage(single(query, "cursor"),
    (cursor) => listInstitutions(getDb(), { q, region, verified, cursor })) : undefined;
  return <div className="container standard-page">
    <PageHeading title={m.universities} description={m.universityDescription} />
    <DirectorySearch key={[q, rawRegion, rawVerified].join("|")} locale={locale} destination="/institutions" label={m.findUniversities} query={q} filters={<>
      <label className="paper-field"><span>{c.region}</span><select name="region" defaultValue={region ?? ""}>
        <option value="">{c.anyRegion}</option><option value="afghan">{c.afghan}</option><option value="international">{c.international}</option>
      </select></label>
      <VerificationFilter locale={locale} value={rawVerified} />
    </>} />
    {records?.data.length ? <ul className="directory-grid">
      {records.data.map((institution) => <li key={institution.id}><DirectoryInstitution locale={locale} institution={institution} /></li>)}
    </ul> : <EmptyState icon={Landmark} title={m.noDirectory} />}
    <DirectoryNext locale={locale} destination="/institutions" cursor={records?.meta.nextCursor} filters={{ q, region: region ?? "", verified: rawVerified }} />
  </div>;
}
