import { AppError, invalid } from "../errors";
import { affiliation, array, authorName, count, date, displayLicense, https, idDoi, idOrcid, invertedAbstract, isoDate,
  labels, list, markupAbstract, object, references, text } from "./normalize";
import { ProviderTransport } from "./transport";
import type { AcademicProvider, ExternalWork, ProviderId } from "./types";

const openFields = "id,doi,title,language,type,publication_date,publication_year,authorships,primary_location,biblio,keywords,abstract_inverted_index,cited_by_count,referenced_works,is_retracted,is_pulled";
const semanticFields = "title,externalIds,url,year,publicationDate,publicationTypes,venue,journal,authors,abstract,citationCount,openAccessPdf";
const openId = (input: unknown) => {
  const value = text(input)?.replace(/^https:\/\/openalex\.org\/(?:works\/)?/i, "").toUpperCase();
  return value && /^W\d+$/.test(value) ? value : undefined;
};

function fromOpenAlex(value: unknown): ExternalWork[] {
  const row = object(value);
  const id = openId(row.id), title = text(row.title, 1000);
  if (!title || !id) return [];
  const loc = object(row.primary_location), biblio = object(row.biblio);
  const license = displayLicense(loc.license_url ?? loc.license);
  const first = text(biblio.first_page, 30), last = text(biblio.last_page, 30);
  const abstract = license ? invertedAbstract(row.abstract_inverted_index) : undefined;
  return [{
    provider: "openalex", id, originalUrl: "https://openalex.org/" + id, title, doi: idDoi(row.doi),
    language: text(row.language, 35), type: text(row.type), ...isoDate(row.publication_date, row.publication_year),
    venue: text(object(loc.source).display_name, 250), volume: text(biblio.volume, 40), issue: text(biblio.issue, 80),
    pages: first && last && first !== last ? first + "-" + last : first,
    authors: array(row.authorships).slice(0, 100).flatMap((entry) => {
      const item = object(entry), author = object(item.author);
      const reported = array(item.institutions).slice(0, 12).flatMap((institution) => {
        const i = object(institution);
        return affiliation(i.display_name, i.ror);
      });
      return authorName(author.display_name ?? item.raw_author_name, author.id, author.orcid,
        reported.length ? reported : array(item.raw_affiliation_strings).slice(0, 12).flatMap((value) => affiliation(value)));
    }),
    keywords: labels(array(row.keywords).map((value) => object(value).display_name)),
    abstract, abstractAvailable: Object.keys(object(row.abstract_inverted_index)).length > 0,
    citationCount: count(row.cited_by_count),
    references: references(array(row.referenced_works).map((value) => ({ id: openId(value) }))),
    landingUrl: https(loc.landing_page_url), access: loc.is_oa === true ? "OPEN" : undefined, license,
    withdrawn: row.is_retracted === true || row.is_pulled === true,
  }];
}

function fromCrossref(value: unknown): ExternalWork[] {
  const row = object(value);
  const id = idDoi(row.DOI), title = text(array(row.title)[0], 1000);
  if (!id || !title) return [];
  const parts = array(array(object(row.published ?? row["published-print"] ?? row["published-online"])["date-parts"])[0]);
  const license = array(row.license).flatMap((entry) => {
    const item = object(entry);
    const start = object(item.start).timestamp;
    const usable = item["content-version"] === "vor" && (!item.start || (typeof start === "number" && Number.isFinite(start) && start <= Date.now()));
    return usable ? displayLicense(item.URL) ?? [] : [];
  })[0];
  return [{
    provider: "crossref", id, originalUrl: "https://doi.org/" + id, doi: id, title, ...date(parts[0], parts[1], parts[2]),
    language: text(row.language, 35), type: text(row.type), venue: text(array(row["container-title"])[0], 250),
    publisher: text(row.publisher, 250), volume: text(row.volume, 40), issue: text(row.issue, 80), pages: text(row.page, 80),
    authors: array(row.author).slice(0, 100).flatMap((entry) => {
      const author = object(entry);
      const given = text(author.given, 120), family = text(author.family, 120);
      const name = [given, family].filter(Boolean).join(" ") || author.name;
      return authorName(name, undefined, author.ORCID, array(author.affiliation).slice(0, 12).flatMap((value) => {
        const a = object(value);
        const id = array(a.id).map(object).find((item) => item["id-type"] === "ROR")?.id;
        return affiliation(a.name, id);
      })).map((value) => ({ ...value, citationName: given && family ? family + ", " + given : undefined }));
    }),
    keywords: labels(row.subject), abstract: license ? markupAbstract(row.abstract) : undefined,
    abstractAvailable: Boolean(text(row.abstract)), citationCount: count(row["is-referenced-by-count"]),
    references: references(array(row.reference).map((entry) => ({ doi: idDoi(object(entry).DOI) }))),
    landingUrl: https(row.URL) ?? "https://doi.org/" + id, license,
    withdrawn: array(row["updated-by"]).some((entry) => ["retraction", "withdrawal", "removal"].includes(String(object(entry).type))),
  }];
}

function fromSemantic(value: unknown): ExternalWork[] {
  const row = object(value), id = text(row.paperId, 100), title = text(row.title, 1000);
  if (!id || !/^[a-f0-9]{40}$/i.test(id) || !title) return [];
  const journal = object(row.journal);
  const license = displayLicense(object(row.openAccessPdf).license);
  const original = new URL(https(row.url) ?? "https://www.semanticscholar.org/paper/" + id);
  if (original.hostname !== "www.semanticscholar.org") original.href = "https://www.semanticscholar.org/paper/" + id;
  original.searchParams.set("utm_source", "api");
  return [{
    provider: "semantic-scholar", id, originalUrl: original.href, title, doi: idDoi(object(row.externalIds).DOI),
    ...isoDate(row.publicationDate, row.year), type: text(array(row.publicationTypes)[0]),
    venue: text(journal.name, 250) ?? text(row.venue, 250), volume: text(journal.volume, 40), pages: text(journal.pages, 80),
    authors: array(row.authors).slice(0, 100).flatMap((entry) => {
      const author = object(entry);
      return authorName(author.name, author.authorId, object(author.externalIds).ORCID,
        array(author.affiliations).slice(0, 12).flatMap((value) => affiliation(value, undefined, "author-profile")));
    }),
    keywords: [], abstract: license ? text(row.abstract, 20000) : undefined, abstractAvailable: Boolean(text(row.abstract)),
    citationCount: count(row.citationCount), references: references(array(row.references).map((entry) => ({
      id: text(object(entry).paperId, 100), doi: idDoi(object(object(entry).externalIds).DOI),
    }))),
    landingUrl: original.href, license,
  }];
}

function one(value: ExternalWork[]) {
  if (value.length !== 1) throw Error("Invalid provider work record");
  return value[0];
}

type Config = { openalexKey?: string; crossrefEmail?: string; semanticKey?: string; semanticAuthorized?: boolean };

export function buildProviders(config: Config, transport: (id: ProviderId) => ProviderTransport = () => new ProviderTransport()): Record<ProviderId, AcademicProvider> {
  const oa = transport("openalex"), cr = transport("crossref"), ss = transport("semantic-scholar");
  const openHeaders = config.openalexKey ? { Authorization: "Bearer " + config.openalexKey } : undefined;
  const crossHeaders = { "User-Agent": "AfghanScholar/0.1" + (config.crossrefEmail ? " (mailto:" + config.crossrefEmail + ")" : "") };
  const requestCross = (path: string, query: Record<string, string> = {}) => endpoint("https://api.crossref.org", path,
    { ...query, ...(config.crossrefEmail ? { mailto: config.crossrefEmail } : {}) });
  const semanticHeaders = () => {
    if (!config.semanticAuthorized || !config.semanticKey) throw new AppError(503, "PROVIDER_DISABLED", "Semantic Scholar requires an authorized integration.");
    return { "x-api-key": config.semanticKey, "Content-Type": "application/json" };
  };
  return {
    openalex: {
      search: (q, limit) => oa.request(endpoint("https://api.openalex.org", "/works", { search: q, per_page: String(limit), select: openFields }),
        (value) => list(object(value).results).flatMap(fromOpenAlex).slice(0, limit), { headers: openHeaders }),
      get: (input) => {
        const doi = idDoi(input), id = openId(input);
        if (!id && !doi) throw invalid("Supply an OpenAlex work ID or DOI.");
        return oa.request(endpoint("https://api.openalex.org", "/works/" + (id ?? "doi:" + encodeURIComponent(doi!)), { select: openFields }),
          (value) => one(fromOpenAlex(value)), { headers: openHeaders });
      },
    },
    crossref: {
      search: (q, limit) => cr.request(requestCross("/works", { "query.bibliographic": q, rows: String(limit) }),
        (value) => list(object(object(value).message).items).flatMap(fromCrossref).slice(0, limit), { headers: crossHeaders }),
      get: async (input) => {
        const doi = idDoi(input);
        if (!doi) throw invalid("Supply a Crossref DOI.");
        const work = await cr.request(requestCross("/works/" + encodeURIComponent(doi)), (value) => one(fromCrossref(object(value).message)), { headers: crossHeaders });
        if (work.stale || work.data.withdrawn || doi.includes(",")) return work;
        const notices = await cr.request(requestCross("/works", { filter: "updates:" + doi + ",update-type:retraction", rows: "0" }),
          (value) => {
            const total = count(object(object(value).message)["total-results"]);
            if (total === undefined) throw Error("Invalid Crossref retraction response");
            return total > 0;
          }, { headers: crossHeaders });
        return { data: { ...work.data, withdrawn: notices.data }, stale: notices.stale };
      },
    },
    "semantic-scholar": {
      search: (q, limit) => ss.request(endpoint("https://api.semanticscholar.org", "/graph/v1/paper/search", { query: q, limit: String(limit), fields: semanticFields }),
        (value) => list(object(value).data).flatMap(fromSemantic).slice(0, limit), { headers: semanticHeaders() }),
      get: async (input) => {
        const doi = idDoi(input), id = /^[a-f0-9]{40}$/i.test(input) ? input : undefined;
        if (!id && !doi) throw invalid("Supply a Semantic Scholar paper ID or DOI.");
        const headers = semanticHeaders();
        const result = await ss.request(endpoint("https://api.semanticscholar.org", "/graph/v1/paper/" + (id ?? "DOI:" + encodeURIComponent(doi!)), { fields: semanticFields + ",references.paperId,references.externalIds" }),
          (value) => one(fromSemantic(value)), { headers });
        const authors = [...new Set(result.data.authors.flatMap((author) => author.externalId ? [author.externalId] : []))];
        if (!authors.length || result.stale) return result;
        try {
          const batch = await ss.request(endpoint("https://api.semanticscholar.org", "/graph/v1/author/batch", { fields: "authorId,affiliations,externalIds" }),
            (value) => list(value).map(object).map((author) => ({
              externalId: text(author.authorId), orcid: idOrcid(object(author.externalIds).ORCID),
              affiliations: array(author.affiliations).slice(0, 12).flatMap((value) => affiliation(value, undefined, "author-profile")),
            })),
            { method: "POST", headers, body: JSON.stringify({ ids: authors }) });
          const detail = new Map(batch.data.filter(({ externalId }) => externalId).map(({ externalId, ...item }) => [externalId, item]));
          return { ...result, data: { ...result.data, authors: result.data.authors.map((author) => {
            const found = detail.get(author.externalId);
            return found ? { ...author, affiliations: found.affiliations, orcid: found.orcid ?? author.orcid } : author;
          }) } };
        } catch (error) {
          if (error instanceof AppError && [429, 502, 503].includes(error.status)) return result;
          throw error;
        }
      },
    },
  };
}

function endpoint(origin: string, path: string, query: Record<string, string>) {
  const url = new URL(path, origin);
  url.search = new URLSearchParams(query).toString();
  return url;
}
