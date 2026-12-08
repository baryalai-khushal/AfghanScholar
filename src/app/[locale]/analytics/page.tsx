import { AnalyticsDashboard } from "@/components/discovery";
import { PageHeading } from "@/components/page-elements";
import { discoveryCopy } from "@/lib/discovery-copy";
import type { Locale } from "@/lib/i18n";
import { catalogAnalytics } from "@/server/analytics";
import { getDb } from "@/server/db";

export const dynamic = "force-dynamic";

export default async function AnalyticsPage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const c = discoveryCopy(locale);
  const data = process.env.DATABASE_URL ? await catalogAnalytics(getDb()) : null;
  return <div className="container standard-page">
    <PageHeading title={c.analytics} description={c.scope} />
    {data ? <AnalyticsDashboard locale={locale} data={data} /> : <p>{c.noData}</p>}
  </div>;
}
