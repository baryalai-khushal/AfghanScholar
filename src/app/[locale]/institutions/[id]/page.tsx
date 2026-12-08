import { notFound } from "next/navigation";
import { directoryProfile, UniversityProfile } from "@/components/directory-profiles";
import type { Locale } from "@/lib/i18n";
import { catalogAnalytics } from "@/server/analytics";
import { findInstitution, listResearchers } from "@/server/catalog-read";
import { getDb } from "@/server/db";
import { searchWorks } from "@/server/search";

export default async function UniversityPage({ params }: { params: Promise<{ locale: Locale; id: string }> }) {
  const { locale, id } = await params;
  if (!process.env.DATABASE_URL) notFound();
  const db = getDb();
  const row = await directoryProfile(findInstitution(db, id));
  const scope = { institutionId: row.id };
  const [works, researchers, stats] = await Promise.all([
    searchWorks(db, { ...scope, sort: "newest", limit: 8 }), listResearchers(db, { ...scope, limit: 8 }), catalogAnalytics(db, scope),
  ]);
  return <UniversityProfile locale={locale} institution={row} works={works.data} related={researchers.data} stats={stats} />;
}
