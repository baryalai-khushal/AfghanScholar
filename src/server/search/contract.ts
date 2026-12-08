import { z } from "zod";
import { Access, WorkType } from "../../generated/prisma/enums";
import { languageTag, take, uuid, year } from "../validation";
import type { workSummary } from "../catalog-read";

export const searchInput = z.object({
  q: z.string().trim().max(200).default(""),
  author: z.string().trim().max(150).default(""),
  phrase: z.boolean().default(false),
  fromYear: year.optional(), toYear: year.optional(),
  fromDate: z.iso.date().regex(/^[1-9]/).optional(), toDate: z.iso.date().regex(/^[1-9]/).optional(),
  types: z.array(z.enum(WorkType)).max(12).default([]), languages: z.array(languageTag).max(12).default([]),
  institutionId: uuid.optional(), researcherId: uuid.optional(), categoryId: uuid.optional(), access: z.enum(Access).optional(),
  sort: z.enum(["relevance", "newest", "citations"]).default("relevance"),
  limit: take, cursor: z.string().max(1500).optional(),
}).refine(({ fromYear, toYear }) => !fromYear || !toYear || fromYear <= toYear, { path: ["toYear"] })
  .refine(({ fromDate, toDate }) => !fromDate || !toDate || fromDate <= toDate, { path: ["toDate"] });

export type SearchQuery = z.output<typeof searchInput>;
export type WorkSummary = ReturnType<typeof workSummary>;
export type SearchResult = {
  data: WorkSummary[];
  meta: { nextCursor: string | null; previousCursor: string | null; facets: null; facetStatus: "unavailable" };
};
export type Suggestion = { kind: "title" | "author" | "keyword"; label: string };

export interface SearchEngine {
  search(query: SearchQuery): Promise<SearchResult>;
  suggest(prefix: string): Promise<Suggestion[]>;
  related(workId: string, limit?: number): Promise<WorkSummary[]>;
}
