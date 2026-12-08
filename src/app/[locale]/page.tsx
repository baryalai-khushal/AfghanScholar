import { getImageProps } from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BookOpen, Droplets, GraduationCap, Landmark, SlidersHorizontal, Sprout } from "lucide-react";
import { SearchResultList } from "@/components/search-result";
import { getDb } from "@/server/db";
import { searchWorks } from "@/server/search";
import { SearchForm } from "@/components/search-form";
import { DirectoryInstitution } from "@/components/directory-profiles";
import { searchHref } from "@/lib/search-url";
import { subjects } from "@/lib/catalog-data";
import { listInstitutions } from "@/server/catalog-read";
import { isLocale, pathFor, t, type Locale } from "@/lib/i18n";

const subjectIcons = { water: Droplets, education: GraduationCap, agriculture: Sprout, society: Landmark };
const { props: heroImage } = getImageProps({
  alt: "", src: "/reading-room.webp", width: 1536, height: 1024, sizes: "(max-width: 810px) 50vw, 55vw",
});
const details = { water: "waterDetail", education: "educationDetail", agriculture: "agricultureDetail", society: "societyDetail" } as const;

export default async function Home({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const m = t(locale);
  const db = process.env.DATABASE_URL ? getDb() : undefined;
  const [featured, universities] = db ? await Promise.all([
    searchWorks(db, { sort: "newest", limit: 3 }).then(({ data }) => data),
    listInstitutions(db, { region: "afghan", limit: 3 }).then(({ data }) => data),
  ]) : [[], []];
  return <>
    <section className="container hero-wrap" aria-labelledby="hero-title">
      <div className="hero">
        <div className="hero-copy">
          <p className="hero-kicker"><span aria-hidden />{m.heroLabel}</p>
          <h1 id="hero-title">{m.heroTitle}<br /><em>{m.heroAccent}</em></h1>
          <p className="hero-description">{m.heroDescription}</p>
          <SearchForm locale={locale} className="hero-search" />
          <Link className="advanced-link" href={searchHref(locale, { advanced: "1" }) + "#filters"}>
            <SlidersHorizontal size={17} aria-hidden />{m.advanced}
          </Link>
        </div>
        <div className="hero-image">
          <picture>
            <source media="(min-width: 621px)" srcSet={heroImage.srcSet} sizes={heroImage.sizes} />
            <img src="data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=" alt=""
              width={1536} height={1024} fetchPriority="high" />
          </picture>
        </div>
      </div>
    </section>
    <section className="container subject-section" aria-labelledby="subject-title">
      <div className="section-heading">
        <div><h2 id="subject-title">{m.browse}</h2><p>{m.browseDescription}</p></div>
      </div>
      <ul className="subject-grid">
        {subjects.map((subject) => {
          const Icon = subjectIcons[subject];
          return <li key={subject}><Link className="subject-card" href={searchHref(locale, { topic: subject })}>
            <span className="subject-icon"><Icon size={21} strokeWidth={1.65} aria-hidden /></span>
            <span><strong>{m[subject]}</strong><span>{m[details[subject]]}</span></span>
          </Link></li>;
        })}
      </ul>
    </section>
    <div className="container home-columns">
      <section aria-labelledby="featured-title">
        <div className="section-heading"><h2 id="featured-title">{m.featured}</h2>
          <Link className="text-link" href={pathFor(locale, "/search")}>{m.allPapers}</Link>
        </div>
        <SearchResultList records={featured} locale={locale} />
      </section>
      <aside className="university-aside" aria-labelledby="university-title">
        <div className="section-heading"><h2 id="university-title">{m.institutionsSide}</h2></div>
        <div className="featured-universities">
          {universities.map((university) => <DirectoryInstitution key={university.id} institution={university} locale={locale} />)}
          <Link className="text-link" href={pathFor(locale, "/institutions")}>{m.allUniversities}</Link>
        </div>
        <div className="catalog-note">
          <BookOpen size={19} aria-hidden />
          <div><h3>{m.catalog}</h3><p>{m.catalogNote}</p></div>
        </div>
      </aside>
    </div>
  </>;
}
