import type { CitationFormat } from "../lib/citation-formats";

type CitationWork = {
  slug: string; type: string; title: string;
  authors: { displayName: string; citationName: string | null; corporate?: boolean }[];
  publicationDate: { year: number; month?: number | null; day?: number | null } | null;
  venue: { name: string } | null; volume: string | null; issue: string | null; pages: string | null;
  publisher?: string | null; series?: string | null; editors?: string[];
  doi: string | null; locations: { url: string }[];
};

const types: Record<string, { bib: string; ris: string }> = {
  article: { bib: "article", ris: "JOUR" }, book: { bib: "book", ris: "BOOK" },
  chapter: { bib: "incollection", ris: "CHAP" }, conference_paper: { bib: "inproceedings", ris: "CPAPER" },
  thesis: { bib: "misc", ris: "THES" }, dissertation: { bib: "misc", ris: "THES" },
  report: { bib: "techreport", ris: "RPRT" }, dataset: { bib: "misc", ris: "DATA" },
  preprint: { bib: "misc", ris: "UNPB" },
};
const line = (value: string) => value.replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
const period = (value: string) => !value || /[.!?。؟]$/.test(value) ? value : value + ".";
const join = (values: (string | null | undefined)[], separator = " ") => values.filter(Boolean).join(separator);
const escapeBib = (value: string) => line(value).replace(/[\\{}%&#_$^~]/g, (character) => ({
  "\\": "\\textbackslash{}", "^": "\\textasciicircum{}", "~": "\\textasciitilde{}",
}[character] ?? "\\" + character));
const listed = (names: string[], last = ", & ") =>
  names.length > 1 ? names.slice(0, -1).join(", ") + last + names.at(-1) : names[0];

function initials(given: string) {
  return given.trim().split(/\s+/).map((word) => word.split("-").map((part) => {
    const first = [...part][0];
    return first ? first + "." : "";
  }).join("-")).join(" ");
}

function namesFor(work: CitationWork, style: "apa" | "ieee") {
  return work.authors.map(({ corporate, citationName, displayName }) => {
    const parts = !corporate && citationName ? /^([^,]+),\s*([^,]+)$/.exec(citationName) : null;
    if (!parts) return line(displayName);
    const given = initials(parts[2]);
    return style === "apa" ? line(parts[1] + ", " + given) : line(given + " " + parts[1]);
  });
}

export const citationMissingKeys = ["authors", "date", "venue", "identifier", "nameParts", "doi", "editors", "publisher"] as const;
export type CitationMissing = (typeof citationMissingKeys)[number];
export function citationMissing(work: CitationWork): CitationMissing[] {
  return [
    ...(!work.authors.length ? ["authors" as const] : []),
    ...(!work.publicationDate ? ["date" as const] : []),
    ...(!work.venue && ["article", "chapter", "conference_paper"].includes(work.type) ? ["venue" as const] : []),
    ...(!work.doi && !work.locations.length ? ["identifier" as const] : []),
    ...(!work.doi && work.locations.length ? ["doi" as const] : []),
    ...(work.type === "conference_paper" && !work.editors?.length ? ["editors" as const] : []),
    ...(work.type === "conference_paper" && !work.publisher ? ["publisher" as const] : []),
    ...(work.authors.some(({ corporate, citationName }) => !corporate && !citationName?.includes(",")) ? ["nameParts" as const] : []),
  ];
}

export function citationExport(work: CitationWork, format: CitationFormat) {
  const url = work.doi ? "https://doi.org/" + work.doi.split("/").map(encodeURIComponent).join("/") : work.locations[0]?.url;
  const year = work.publicationDate?.year.toString();
  const venue = work.venue?.name;
  const journal = work.type === "article";
  const conference = work.type === "conference_paper";
  const contribution = journal || conference || work.type === "chapter";
  const editors = (work.editors ?? []).map(line);
  const editorDisplay = editors.map((name) => name.replace(/^([^,]+),\s*([^,]+)$/, "$2 $1"));
  const editorInitials = editors.map((name) => {
    const parts = /^([^,]+),\s*([^,]+)$/.exec(name);
    return parts ? initials(parts[2]) + " " + parts[1] : name;
  });
  const title = line(work.title);
  const names = work.authors.map((author) => line(author.citationName || author.displayName));
  const display = work.authors.map(({ displayName }) => line(displayName));
  const first = names[0];
  const type = types[work.type] ?? { bib: "misc", ris: "GEN" };
  if (format === "apa") {
    const apaNames = namesFor(work, "apa");
    const author = names.length > 20 ? apaNames.slice(0, 19).join(", ") + ", … " + apaNames.at(-1) : listed(apaNames);
    const container = join([venue, work.volume ? work.volume + (work.issue ? "(" + work.issue + ")" : "") : work.issue ? "(" + work.issue + ")" : "", work.pages], ", ");
    const proceedingsDetails = join([work.volume && "Vol. " + work.volume, work.pages && "pp. " + work.pages], ", ");
    const proceedings = join(["In", editorInitials.length ? listed(editorInitials, editorInitials.length === 2 ? " & " : ", & ") + (editorInitials.length === 1 ? " (Ed.)," : " (Eds.),") : "",
      venue, proceedingsDetails && "(" + proceedingsDetails + ")"]);
    if (conference && venue) return join([period(author ?? title), "(" + (year ?? "n.d.") + ").",
      author && period(title), period(proceedings), period(work.publisher ?? ""), url]);
    return join([period(author ?? title), "(" + (year ?? "n.d.") + ").", author ? period(title) : "", container ? period(container) : "", url]);
  }
  if (format === "ieee") {
    const ieeeNames = namesFor(work, "ieee");
    const author = names.length > 6 ? ieeeNames[0] + " et al." : listed(ieeeNames, names.length === 2 ? " and " : ", and ");
    const pages = work.pages && "pp. " + work.pages;
    const month = work.publicationDate?.month
      ? new Intl.DateTimeFormat("en", { month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2000, work.publicationDate.month - 1, 1)))
      : undefined;
    const date = join([month && (month === "May" ? month : month + "."), year]);
    const editor = editorInitials.length ? listed(editorInitials, editorInitials.length === 2 ? " and " : ", and ") +
      (editorInitials.length === 1 ? ", Ed." : ", Eds.") : undefined;
    const details = join([conference && venue ? "in " + venue : venue, work.volume && "vol. " + work.volume, work.issue && "no. " + work.issue,
      ...(conference ? [editor, work.publisher, year, pages] : [pages, date]), work.doi && "doi: " + work.doi], ", ");
    return join([author && author + ",", contribution ? "“" + title + (details ? ",”" : ".”") : period(title),
      details && period(details), !work.doi && url ? "[Online]. Available: " + url : ""]);
  }
  if (format === "mla") {
    const author = names.length > 2 ? first + ", et al." : names.length === 2 ? period(first + ", and " + display[1]) : first ? period(first) : "";
    const details = join([venue, conference && editorDisplay.length ? "edited by " + listed(editorDisplay, " and ") : "",
      work.volume && "vol. " + work.volume, work.issue && "no. " + work.issue, conference ? work.publisher : undefined, year, work.pages && "pp. " + work.pages, url], ", ");
    return join([author, contribution ? "“" + period(title) + "”" : period(title), details && period(details)]);
  }
  if (format === "chicago") {
    const ordered = first ? [first, ...display.slice(1)] : [];
    const byline = ordered.length > 6 ? ordered.slice(0, 3).join(", ") + ", et al." : listed(ordered, ", and ");
    const volume = join([work.volume, work.issue && "no. " + work.issue], ", ");
    const container = join([venue, volume]);
    const details = join([container, year && "(" + year + ")"]);
    if (conference && venue) {
      const proceedings = join(["In " + venue, editorDisplay.length ? "edited by " + listed(editorDisplay, " and ") : "",
        join([work.series, work.volume]), work.publisher, year], ", ");
      return join([byline && period(byline), "“" + period(title) + "”", period(proceedings), url && period(url)]);
    }
    return join([byline && period(byline), contribution ? "“" + period(title) + "”" : period(title),
      details && period(details + (work.pages ? ": " + work.pages : "")), !details && work.pages ? period(work.pages) : "", url && period(url)]);
  }
  if (format === "ris") {
    const pages = work.pages?.split(/\s*[-–—]\s*/, 2);
    const date = work.publicationDate;
    const rows: [string, string | number | null | undefined][] = [
      ["TY", type.ris], ["TI", title], ...names.map((name): [string, string] => ["AU", name]),
      ...editors.map((name): [string, string] => ["A2", name]), ["PB", work.publisher], ["T3", work.series],
      [journal ? "JO" : "T2", venue], ["PY", year], ["DA", date?.month ? [year, date.month, date.day].filter(Boolean).join("/") : undefined],
      ["VL", work.volume], ["IS", work.issue], ["SP", pages?.[0]], ["EP", pages?.[1]], ["DO", work.doi], ["UR", url],
    ];
    return rows.flatMap(([tag, value]) => value == null || value === "" ? [] : [tag + "  - " + line(String(value))]).concat("ER  - ", "").join("\r\n");
  }
  const containerTag = journal ? "journal" : ["chapter", "conference_paper"].includes(work.type) ? "booktitle" : "howpublished";
  const nameField = work.authors.map(({ corporate, displayName, citationName }) =>
    corporate || !citationName?.includes(",") ? "{" + escapeBib(displayName) + "}" : escapeBib(citationName)).join(" and ");
  const fields = Object.entries({ title, [containerTag]: venue, publisher: work.publisher, series: work.series, year,
    volume: work.volume, number: work.issue, pages: work.pages?.replace(/\s*[-–—]+\s*/g, "--"), doi: work.doi, url })
    .flatMap(([key, value]) => value ? ["  " + key + " = {" + escapeBib(value) + "}"] : []);
  if (editors.length) fields.push("  editor = {" + editors.map((name) =>
    name.includes(",") ? escapeBib(name) : "{" + escapeBib(name) + "}").join(" and ") + "}");
  if (nameField) fields.splice(1, 0, "  author = {" + nameField + "}");
  return "@" + type.bib + "{" + work.slug.replace(/[^\w-]/g, "-") + ",\n" + fields.join(",\n") + "\n}\n";
}
