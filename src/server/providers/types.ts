export const providerIds = ["openalex", "crossref", "semantic-scholar"] as const;
export type ProviderId = typeof providerIds[number];
export type ExternalAffiliation = { name: string; ror?: string; scope: "publication" | "author-profile" };
export type ExternalAuthor = { name: string; citationName?: string; externalId?: string; orcid?: string; affiliations: ExternalAffiliation[] };
export type ExternalWork = {
  provider: ProviderId; id: string; originalUrl?: string; title: string;
  doi?: string; language?: string; type?: string; year?: number; month?: number; day?: number; venue?: string;
  publisher?: string; volume?: string; issue?: string; pages?: string; authors: ExternalAuthor[]; keywords: string[];
  abstract?: string; abstractAvailable: boolean; citationCount?: number; references: { doi?: string; id?: string }[];
  landingUrl?: string; access?: "OPEN"; license?: string; withdrawn?: boolean;
};
export type ProviderResult<T> = { data: T; stale: boolean };
export interface AcademicProvider {
  search(q: string, limit: number): Promise<ProviderResult<ExternalWork[]>>;
  get(id: string): Promise<ProviderResult<ExternalWork>>;
}
