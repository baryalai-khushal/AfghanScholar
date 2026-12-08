# AfghanScholar backend

The Node.js runtime uses Prisma 7 with PostgreSQL 17 and the PostgreSQL driver adapter. The application uses a pooled connection, and Prisma migrations can use a separate privileged connection through `DIRECT_DATABASE_URL`. The schema and migrations live in `prisma/`. The logical design and the wider endpoint plan are in [DATABASE_DESIGN.md](DATABASE_DESIGN.md) and [API_DOCUMENTATION.md](API_DOCUMENTATION.md).

## Local setup

1. Install dependencies with `npm ci` on Node.js 20.19+, 22.12+, or 24+ on the supported release lines.
2. Create an empty PostgreSQL database. Copy `.env.example` to `.env` and configure its connection URL, the browser origin, and an independent random cursor secret of at least 32 bytes.
3. Run `npm run db:migrate`. The migration role needs permission to install PostgreSQL's `pg_trgm` extension.
4. To seed development data, set `SEED_DEVELOPMENT=1` and run `npm run db:seed`. The seed is repeatable. It imports the source-linked preview corpus and a development account without a login token.
5. Run `npm run dev`. The API is at `/api/v1`. Build and development commands generate the Prisma client automatically.

For integration tests, point `TEST_DATABASE_URL` at a disposable database whose name ends in `_test`. Apply migrations there using `DATABASE_URL`. If set, `DIRECT_DATABASE_URL` must point to the same test database. Then run `npm run db:test`. The suite writes uniquely named fixtures. It checks both Prisma operations and Next.js HTTP handlers using real PostgreSQL.

## Implemented API

| Method | Path | Behavior |
| --- | --- | --- |
| GET | `/search` | Published search by text or DOI. Filters include year, repeatable type and language, institution, researcher, category and access. Relevance, newest and designated-source citation sorts use signed keyset cursors. Facet status is unavailable. |
| GET | `/works/{id}`, `/works/{id}/citation`, `/works/{id}/citations` | Public metadata, APA 7, IEEE, MLA 9, Chicago, BibTeX and RIS, plus incoming or outgoing catalog citation links. BibTeX and RIS support downloads. |
| GET | `/researchers`, `/institutions`, and their `/{id}` and `/{id}/works` paths | Public directories, profiles, departments where applicable, and related works. |
| GET | `/me`, `/me/bookmarks`, `/me/reading-history`, `/me/uploads` | Session-scoped account details and private lists. Unavailable works appear as neutral placeholders. |
| PUT, DELETE | `/me/bookmarks/{id}`, `/me/reading-history/{id}` | Save or remove a bookmark and record or remove an explicit reading-history item. `DELETE /me/reading-history` clears the current user's history. |
| GET, DELETE | `GET /auth/csrf`, `DELETE /auth/session` | Return CSRF proof for an authenticated session or revoke that session. |
| GET, POST | `POST /admin/works`, `GET /admin/works/{id}`, `POST /admin/works/{id}/visibility-decisions` | Authorize editorial creation, read an editable record version, and suppress an existing work using If-Match. Writes and audit records commit together. |
| GET | `/health/live`, `/health/ready` | Check the process and database from infrastructure. |

All paths above are relative to `/api/v1`, and route IDs are UUIDs. Default page size is 20 with a maximum of 50. Cursors expire after six hours and bind the query and scope. Mutation clients send the exact configured Origin and the response token from `GET /auth/csrf` as `X-CSRF-Token`. Errors use problem JSON with a correlation ID and omit SQL, credentials, tokens, and private source metadata.

## Data integrity and boundaries

- **Canonical works.** Unique work identifiers cover normalized DOI values. A separate exact fingerprint uses the normalized title, year, type, ordered bylines and venue when available. A source record is unique within its source. Exact import retries return the existing work. Uncertain matches, revised upstream metadata and editorial merge decisions require a later review workflow.
- **Catalog relationships.** People and authorship are separate. Ordered bylines preserve the publication record even if a public researcher profile is unavailable. The affiliation foreign key prevents attaching a department to the wrong institution. Citation links are deduplicated, and observations retain their source and timestamp.
- **Identity and privacy.** Verified-email registration, opaque session issuance and role grants have trusted server entry points. Public routes cannot mint a session or grant privileges. Deploy the SMTP worker for email verification and password resets, and enroll staff MFA before enabling administrative access. Only token digests are persisted, sensitive projections are explicit, and privileged operations require MFA evidence. Reading history is written only by an explicit authenticated request. Paper PDFs require rights attestation and malware scanning. Approved PDF bytes are private in PostgreSQL and served through a visibility-checked route.
- **Operations.** Use separate app and migration credentials, TLS in production, and ingress rate limits for public search. Keep cursor secrets and source credentials in the deployment secret store. Configure credential references without storing actual provider secrets in PostgreSQL. Restrict audit changes and health access through deployment roles and ingress rules.

The public search, work details, and related research use PostgreSQL. See [SEARCH.md](SEARCH.md) for the ranking model and search API. Account-backed bookmarks and sign-in use the PostgreSQL API. See [AUTHENTICATION.md](AUTHENTICATION.md) for setup and operating instructions. Live ingestion and the full editorial workflow are separate.
