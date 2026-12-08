export const citationFormats = ["apa", "ieee", "mla", "chicago", "bibtex", "ris"] as const;
export type CitationFormat = (typeof citationFormats)[number];
export const citationLabels: Record<CitationFormat, string> = {
  apa: "APA 7", ieee: "IEEE", mla: "MLA 9", chicago: "Chicago", bibtex: "BibTeX", ris: "RIS",
};
export const citationDownloads = {
  bibtex: { extension: "bib", mediaType: "application/x-bibtex" },
  ris: { extension: "ris", mediaType: "application/x-research-info-systems" },
};
