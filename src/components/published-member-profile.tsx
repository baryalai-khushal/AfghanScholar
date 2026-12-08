import Link from "next/link";
import { UserRound } from "lucide-react";
import { authCopy } from "@/lib/auth-copy";
import { pathFor, t, type Locale } from "@/lib/i18n";
import type { publishedMemberProfile } from "@/server/member-profile";

export function PublishedMemberProfile({ profile, locale }: {
  profile: Awaited<ReturnType<typeof publishedMemberProfile>>; locale: Locale;
}) {
  const m = authCopy(locale);
  return <div className="container standard-page">
    <nav className="breadcrumbs"><Link href={pathFor(locale, "/researchers")}>{t(locale).researchers}</Link></nav>
    <header className="profile-heading">
      <span className="entity-icon"><UserRound aria-hidden /></span>
      <div><p className="kicker">{m.selfReported}</p><h1><bdi>{profile.displayName}</bdi></h1></div>
    </header>
    <div className="detail-grid">
      <div className="detail-main">
        {profile.biography && <section className="detail-section"><h2>{m.biography}</h2><p className="profile-bio" dir="auto">{profile.biography}</p></section>}
        {profile.interests.length > 0 && <section className="detail-section"><h2>{m.interests}</h2>
          <ul className="tag-row">{profile.interests.map((interest) => <li className="tag" key={interest}><bdi>{interest}</bdi></li>)}</ul></section>}
        {([[m.publications, profile.publications], [m.academicLinks, profile.links]] as const)
          .filter(([, links]) => links.length).map(([title, links]) => <section key={title} className="detail-section">
          <h2>{title}</h2><ul className="profile-links">{links.map(({ label, url }) => <li key={url}>
            <a href={url} rel="noreferrer noopener" className="text-link"><bdi>{label}</bdi></a>
          </li>)}</ul>
        </section>)}
      </div>
      {(profile.institution || profile.orcid) && <aside className="detail-aside">
        <dl>
          {profile.institution && <><dt>{m.university}</dt><dd><bdi>{profile.institution}</bdi></dd></>}
          {profile.department && <><dt>{m.department}</dt><dd><bdi>{profile.department}</bdi></dd></>}
          {profile.orcid && <><dt>ORCID</dt><dd><a className="text-link" href={"https://orcid.org/" + profile.orcid} rel="noreferrer noopener"><bdi>{profile.orcid}</bdi></a></dd></>}
        </dl>
      </aside>}
    </div>
  </div>;
}
