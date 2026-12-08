import { notFound } from "next/navigation";
import { directoryProfile, ResearcherProfile } from "@/components/directory-profiles";
import type { Locale } from "@/lib/i18n";
import { catalogAnalytics } from "@/server/analytics";
import { findResearcher, publicInstitution } from "@/server/catalog-read";
import { getDb } from "@/server/db";
import { publishedMemberProfile } from "@/server/member-profile";
import { searchWorks } from "@/server/search";

export default async function ResearcherPage({ params }: { params: Promise<{ locale: Locale; id: string }> }) {
  const { locale, id } = await params;
  if (!process.env.DATABASE_URL) notFound();
  const db = getDb();
  const profile = await directoryProfile(findResearcher(db, id));
  const scope = { researcherId: profile.id };
  const [works, stats, member, affiliations] = await Promise.all([
    searchWorks(db, { ...scope, sort: "newest", limit: 8 }), catalogAnalytics(db, scope),
    profile.selfReported ? directoryProfile(publishedMemberProfile(db, profile.slug)) : undefined,
    db.institution.findMany({ where: { ...publicInstitution, affiliations: { some: { paperAuthor: {
      author: scope, work: { status: "PUBLISHED" },
    } } } }, orderBy: { normalizedName: "asc" }, take: 20, select: { slug: true, displayName: true } }),
  ]);
  return <ResearcherProfile locale={locale} profile={profile} works={works.data} stats={stats} member={member} affiliations={affiliations} />;
}
