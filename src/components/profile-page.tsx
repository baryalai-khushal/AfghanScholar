import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { PaperList } from "./paper-card";
import type { Paper } from "@/lib/catalog-data";
import { t, type Locale } from "@/lib/i18n";

export function ProfilePage({ locale, directory, directoryPath, type, title, lang, icon: Icon,
  metadata, sidebar, records }: {
  locale: Locale; directory: string; directoryPath: string; type: string; title: string; lang: string;
  icon: LucideIcon; metadata?: React.ReactNode; sidebar?: React.ReactNode; records: Paper[];
}) {
  const m = t(locale);
  return <div className="container standard-page">
    <nav className="breadcrumbs" aria-label={m.directory}><Link href={directoryPath}>{directory}</Link></nav>
    <header className="profile-heading">
      <span className="entity-icon"><Icon size={29} strokeWidth={1.6} aria-hidden /></span>
      <div><p className="kicker">{type}</p><h1><bdi lang={lang}>{title}</bdi></h1>{metadata}</div>
    </header>
    <div className="detail-grid">
      <section>
        <div className="section-heading"><h2>{m.publications}</h2></div>
        <PaperList papers={records} locale={locale} compact />
      </section>
      {sidebar && <aside className="detail-aside">{sidebar}</aside>}
    </div>
  </div>;
}
