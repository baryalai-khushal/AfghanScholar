# AfghanScholar academic search

Search pages and work detail pages read published PostgreSQL records. Configure `DATABASE_URL` and a stable `API_CURSOR_SECRET`, then apply the migrations with `npm run db:migrate`. For a local catalog, run the development seed as described in [BACKEND.md](BACKEND.md).

## Search behavior

- Enter terms for full-text discovery across titles and alternate titles, abstracts, author bylines, keywords, publication years, university names and aliases, journals, and categories. Enter a DOI or DOI URL to look up an identifier exactly.
- Use quotes around a phrase, or select **Exact phrase** for the whole search box. Phrase matches use adjacent, ordered tokens in one field after punctuation and whitespace normalization. Unquoted English terms can use stemming. Dari and Pashto use normalized, unstemmed tokens.
- Combine signed-in or public searches with author, university, category, inclusive year and calendar-date ranges, language, work type, and access filters. The dedicated author field requires matching terms within one byline. Use relevance or newest sorting in the UI. The API also supports sorting by provider-attributed citation count.
- A work with a partial date matches a date range when its known year or month overlaps the range. Works with no year are excluded when a date or year filter is set.
- Suggestions come from published titles, bylines, and keywords. Related works use incoming and outgoing citations, shared keywords and categories, and shared linked authors. Suppressed and draft records are excluded.
- Signed-in users can reopen and clear their recent searches. The application records explicit submissions and does not store suggestion keystrokes in search history. History is account-scoped, capped at 30 entries, and retained for up to 90 days. The mail worker also prunes expired history.

## PostgreSQL and indexing

The migration backfills a rebuildable search document for each existing work. Catalog creation writes its projection in the same transaction. Database triggers refresh title, abstract, venue, year and institution visibility edits, and the read path checks current publication status before exposing a result. Any future mutation of authorship, aliases, keywords, categories, or affiliation links must refresh affected documents after applying the changes. To rebuild from the source tables, use `SELECT afghan_refresh_work_search(id) FROM works` during maintenance.

The relevance function weights titles highest, then authors and keywords, abstracts, and metadata. It blends weighted token ranking and cover density, with a bonus for an exact title sequence. An attributed citation count, publication age and journal metadata add small, capped boosts. Date sorting uses the full available publication date and puts unknown dates last. Signed forward and backward cursors are bound to the query and sort and use the record ID to break ties. Ranking or corpus changes can affect a traversal across requests. [PostgreSQL text-search controls](https://www.postgresql.org/docs/17/textsearch-controls.html)

The engine contract is in `src/server/search/contract.ts`. Routes and server-rendered pages call the search service. Replacing the PostgreSQL implementation with an OpenSearch or Elasticsearch adapter can preserve the validation, response contract, and UI while PostgreSQL remains the authoritative catalog.

## API and verification

- `GET /api/v1/search` accepts `q`, `author`, `phrase=1`, `fromYear`, `toYear`, `fromDate`, `toDate`, `type`, `language`, `institutionId`, `researcherId`, `categoryId`, `access`, `sort`, `limit`, and `cursor`.
- `GET /api/v1/search/suggestions?q=...` returns up to eight suggestions. `GET /api/v1/search/filters` returns public institution and category choices.
- `GET /api/v1/works/{id}/related` returns related records for a published work.
- `GET`, `PUT`, and `DELETE /api/v1/me/search-history` use the member’s session. The write body contains `q`, `author`, and `phrase` and follows the existing CSRF policy.

Run `npm run search:test` against a migrated PostgreSQL test database whose name ends in `_test`. The fixture suite checks ranking, phrase boundaries, fields, multilingual text, filtering, pagination, suggestions, related research, suppression and private history.
