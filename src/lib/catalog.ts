import { papers, universities, type Paper } from "./catalog-data";
import type { Locale } from "./i18n";
export { searchHref, single, type SearchParams } from "./search-url";

export function normalize(value: string, language?: Locale) {
  const text = value.normalize("NFKC").toLowerCase().replace(/ك/g, "ک");
  return (language === "fa-AF" ? text.replace(/ي/g, "ی") : text)
    .replace(/[\u064B-\u065F\u0670]/g, "").replace(/\u200c/g, " ")
    .replace(/[۰-۹٠-٩]/g, (digit) => String(digit.charCodeAt(0) % 16))
    .replace(/\s+/g, " ").trim();
}

export const findUniversity = (id: string) => universities.find((university) => university.id === id);
export const universityPapers = (id: string) => papers.filter(({ authors }) => authors.some(({ affiliation }) => affiliation === id));

export const researchers = [...new Map(papers.flatMap(({ authors }) => authors)
  .flatMap((author) => author.id ? [[author.id, { id: author.id, name: author.name }] as const] : [])).values()]
  .sort((a, b) => a.name.localeCompare(b.name));

export const researcherPapers = (id: string) => papers.filter(({ authors }) => authors.some((author) => author.id === id));

export function displayTitle(paper: Paper, locale: Locale) {
  const alternate = paper.alternateTitle;
  return alternate?.language === locale ? { title: alternate.text, lang: alternate.language } :
    { title: paper.title, lang: "en" };
}

export function citations(paper: Paper) {
  const authorNames = paper.authors.map(({ initialsName }) => initialsName);
  const authors = authorNames.length > 1 ? authorNames.slice(0, -1).join(", ") + ", & " + authorNames.at(-1) : authorNames[0];
  const identifier = paper.doi ? "https://doi.org/" + paper.doi : paper.url;
  const issue = paper.volume ? ", " + paper.volume + (paper.issue ? "(" + paper.issue + ")" : "") : "";
  const pages = paper.pages ? ", " + paper.pages : "";
  const publisher = paper.type === "report" && paper.venue === authors ? "" : paper.venue + issue + pages + ". ";
  const authorText = authors.endsWith(".") ? authors : authors + ".";
  const medium = paper.type === "dataset" ? " [Data set]" : "";
  const apa = authorText + " (" + paper.year + "). " + paper.title + medium + ". " + publisher + identifier;
  const fields = {
    title: paper.title,
    author: paper.authors.map(({ name, id }) => id ? name : "{" + name + "}").join(" and "),
    [paper.type === "article" ? "journal" : paper.type === "dataset" ? "publisher" : "institution"]: paper.venue,
    year: String(paper.year), volume: paper.volume, number: paper.issue,
    pages: paper.pages?.replace("–", "--"), doi: paper.doi, url: paper.url,
  };
  const lines = Object.entries(fields).flatMap(([key, value]) => value ? ["  " + key + " = {" + value + "}"] : []);
  const entryType = { article: "article", dataset: "misc", report: "techreport" }[paper.type];
  const bibtex = "@" + entryType + "{" + paper.id + ",\n" + lines.join(",\n") + "\n}";
  return { apa, bibtex };
}
