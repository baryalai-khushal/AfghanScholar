import type { Database } from "../db";
import { check, uuid } from "../validation";
import { z } from "zod";
import { searchInput, type SearchEngine } from "./contract";
import { PostgresSearch } from "./postgres";

function engine(db: Database): SearchEngine {
  return new PostgresSearch(db);
}

export async function searchWorks(db: Database, input: unknown = {}) {
  return engine(db).search(check(searchInput, input));
}

export async function suggestWorks(db: Database, prefix: unknown) {
  const value = check(z.string().trim().max(100), prefix);
  return value.length < 3 ? [] : engine(db).suggest(value);
}

export async function relatedWorks(db: Database, id: string) {
  return engine(db).related(check(uuid, id));
}
