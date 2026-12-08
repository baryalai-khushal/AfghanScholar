import Link from "next/link";
import { Landmark, MapPin, UserRound } from "lucide-react";
import type { University } from "@/lib/catalog-data";
import { pathFor, t, type Locale } from "@/lib/i18n";

export function UniversityCard({ university, count, locale }: { university: University; count: number; locale: Locale }) {
  return <Link className="entity-card" href={pathFor(locale, "/institutions/" + university.id)}>
    <span className="entity-icon"><Landmark size={20} strokeWidth={1.7} aria-hidden /></span>
    <span>
      <strong>{university.name[locale]}</strong>
      <span className="entity-meta"><MapPin size={13} aria-hidden />{university.place[locale]}</span>
      <span className="entity-meta">{new Intl.NumberFormat(locale).format(count)} {t(locale).publicationsCount}</span>
    </span>
  </Link>;
}

export function ResearcherCard({ id, name, count, locale }: { id: string; name: string; count: number; locale: Locale }) {
  return <Link className="entity-card" href={pathFor(locale, "/researchers/" + id)}>
    <span className="entity-icon entity-icon-person"><UserRound size={21} strokeWidth={1.7} aria-hidden /></span>
    <span><strong><bdi lang="en">{name}</bdi></strong>
      <span className="entity-meta">{new Intl.NumberFormat(locale).format(count)} {t(locale).publicationsCount}</span>
    </span>
  </Link>;
}
