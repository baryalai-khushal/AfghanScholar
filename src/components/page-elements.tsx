import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { pathFor, type Locale } from "@/lib/i18n";

export function PageHeading({ label, title, description }: { label?: string; title: string; description?: string }) {
  return <div className="page-heading">
    {label && <p className="kicker">{label}</p>}
    <h1>{title}</h1>
    {description && <p className="page-description">{description}</p>}
  </div>;
}

export function EmptyState({ icon: Icon, title, description, children }: {
  icon: LucideIcon; title: string; description?: string; children?: React.ReactNode;
}) {
  return <div className="empty-state">
    <span className="entity-icon"><Icon size={24} strokeWidth={1.6} aria-hidden /></span>
    <h2>{title}</h2>
    {description && <p>{description}</p>}
    {children}
  </div>;
}

export function Workspace({ locale, navigation, current, children }: {
  locale: Locale; navigation: { label: string; path: string }[]; current: string; children: React.ReactNode;
}) {
  return <div className="workspace">
    <nav className="workspace-nav" aria-label={navigation.find(({ path }) => path === current)?.label}>
      {navigation.map(({ label, path }) => <Link key={path} href={pathFor(locale, path)}
        aria-current={current === path ? "page" : undefined}>{label}</Link>)}
    </nav>
    <div className="workspace-content">{children}</div>
  </div>;
}
