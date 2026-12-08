# AfghanScholar API contract

Proposed same-origin JSON REST API under /api/v1. Endpoint paths below are relative to that prefix. The contract distinguishes MVP and V1 delivery stages independently of the URL version. Generate an OpenAPI 3.1 document from or against shared runtime validators during implementation and use contract tests to prevent drift.

## Common rules

- Public endpoints expose published, display-eligible metadata only. User endpoints require an active cookie session. Staff endpoints additionally check role, MFA, object ownership and institution scope. Staff and private reads are uncached. Browser mutations require an approved Origin and a valid CSRF token. OAuth callbacks and magic-link confirmation follow their respective one-time state/token rules.
- JSON success is an object with a data field, plus meta on lists. A list meta object contains nextCursor (string or null) and may include applicable facets, coverage, or timestamp data. File exports, browser redirects, health responses, and 204 responses are exceptions. IDs are UUIDs. Timestamps are UTC RFC 3339 strings and missing dates retain source precision. JSON field names are camelCase. Reject unknown mutable fields and invalid enums.
- Pagination defaults to 20, up to 50. Opaque signed cursors bind normalized query, sort, scope and last sort tuple, including ID. Invalid, expired or mismatched cursors return 400. Ranking and filters can change between pages. Clients restart from the first page after changing filters. No total count by default.
- Use 200 for reads, patches, and completed action responses, 201 for created resources, 202 for accepted background work or auth-link requests, and 204 for successful empty responses. Resource edits and review actions require If-Match against an opaque version ETag. Return 428 for a missing required precondition and 412 for stale versions. Version each submission revision through the parent submission. List entries for editable resources include the opaque ETag value for that resource. Idempotency-Key is required for submission/claim/affiliation creation, invitation creation, and admin import or enqueue operations. Scope keys by actor and operation for 24 hours. Replays return the original result or 409 for a changed payload. Bookmark PUT and DELETE are naturally idempotent.
- Errors use application/problem+json fields type, title, status, code, requestId and, for validation, errors with field paths and machine codes. Use 400 for malformed input, 401 for missing/expired login, 403 for denied capabilities within visible scope, 404 for unknown/non-visible or cross-institution objects, 409 for state/identity conflicts, 422 for well-formed invalid field values, 429 for rate limits and 503 for unavailable dependencies. Provide Retry-After on applicable 429/503 responses. Tokens and private evidence never appear in errors.
- Apply per-account/IP and endpoint budgets. Initial public defaults are 60 search requests/minute per IP with a short burst and 5 anonymous correction reports/hour per IP. Begin with 64 KiB JSON inputs, a 2,000-character cap for report text, and a separate 10 MiB pilot CSV limit. Tune budgets using load tests and pilot feedback. Never require a third-party API call in public request handling.

## Public discovery (MVP unless marked)

| Method and path | Input and result |
| --- | --- |
| GET /search | Filters and sort as below. Returns WorkSummary list and bounded facets when available. |
| GET /works/{workId} | WorkDetail. Merged IDs redirect to the visible survivor with 308. Hidden, suppressed or unknown resources return 404. |
| GET /works/{workId}/citation | Formats are apa, ieee, mla, chicago, bibtex and ris. Returns format, text and missing metadata codes. Set download=true for BibTeX or RIS attachments. |
| GET /researchers | q, cursor, limit. Returns visible people summaries with optional identifier affiliation context. |
| GET /researchers/{researcherId} | Researcher detail with display name, aliases, eligible identifiers/bio and verification markers where applicable. |
| GET /researchers/{researcherId}/works | Published work list by resolved authorship, with cursor and limit. |
| GET /institutions | q, province, cursor, limit. Returns visible institution summaries. |
| GET /institutions/{institutionId} | Institution detail with localized name variants, website, country/province, eligible identifiers and public verification badge. |
| GET /institutions/{institutionId}/works | Published works. Optional relation=affiliated or contributed narrows evidence; absent includes both. Each result includes applicable reasons for that institution. |
| POST /works/{workId}/correction-reports | Category, details, optional reply contact. Creates a report with a receipt ID. If authenticated, associate the reporter account. No public report read. |
| GET /works/{workId}/citations (V1) | direction=incoming or outgoing, cursor, limit. Returns deduplicated locally known published linked works and coverage metadata. |

Search accepts q (trimmed and limited to 200 code points), fromYear, toYear, repeatable type and language, institutionId, researcherId, access=open/restricted/unknown, sort=relevance/newest/citations, locale=en/fa-AF/ps-AF, cursor and limit. Empty q browses. Repeated values within a filter use OR; distinct filters use AND. DOI-looking input follows normalized exact lookup through the same visibility and filter rules. Relevance ties use descending known publication date then ID. Newest uses year, month, day descending with missing parts last, then ID. Citations uses designated-provider count descending with unknown last, then ID. Access is open if any eligible location is confirmed open, restricted if no open location exists and at least one is confirmed restricted, and unknown otherwise. Facets reflect applied filters. meta.facetStatus is complete, partial, or unavailable. meta.facets is null when unavailable, otherwise it holds bucket arrays keyed by facet name, with value and count per bucket.

WorkSummary includes id, title, language, type, publicationDate ({year, month, day} or null), venue summary or null, a bounded ordered author preview, access, DOI or null, and citationCount ({value, provider, observedAt} or null when unavailable). WorkDetail includes full ordered authorship, eligible affiliations, identifiers, alternate texts, abstract when permitted, bibliographic fields including nullable `publisher` and `series` and an ordered `editors` list, eligible location URLs, access/license, and public field attribution. Source citation measures are never combined. Text displayed by clients is escaped.

### Response example

A search response has the same shape for a DOI lookup and for text queries. The example shows a thesis with no DOI or observed citation count.

~~~json
{
  "data": [
    {
      "id": "82a0caad-4152-4dbd-9306-1a48b5dab833",
      "title": "Example thesis",
      "language": "fa-AF",
      "type": "thesis",
      "publicationDate": { "year": 2024, "month": null, "day": null },
      "venue": null,
      "authors": [{ "displayName": "Example author", "researcherId": null }],
      "access": "unknown",
      "doi": null,
      "citationCount": null
    }
  ],
  "meta": { "nextCursor": null, "facets": null, "facetStatus": "unavailable" }
}
~~~

## Identity and private library (MVP unless marked)

| Method and path | Access and contract |
| --- | --- |
| GET /auth/csrf | Bootstrap signed browser CSRF state; returns token and sets corresponding cookie. |
| POST /auth/magic-link | Normalize email and request a one-time link; return a generic 202. |
| GET /auth/verify | Browser entry for token confirmation; render a short-lived confirmation, with no session change on GET. |
| POST /auth/verify | Confirm and consume one-time token, create/rotate session and return next-step state. Accounts with enrolled MFA must complete it before receiving privileged access. |
| POST /auth/mfa/enrollment and POST /auth/mfa/enrollment/confirm | Start TOTP setup after recent login proof, then verify code and issue one-use recovery codes once. |
| POST /auth/mfa/verify | Complete TOTP or recovery-code verification for login or required step-up; rotate session. |
| DELETE /auth/session | Revoke current session and clear cookie. |
| GET /me | Account and applicable grant summary. |
| DELETE /me | Begin account closure after recent verification. Return 409 if administrator coverage requires transfer. |
| GET /me/bookmarks | Private list, with neutral placeholders for unavailable works. Accepts cursor and limit. |
| PUT /me/bookmarks/{workId} and DELETE /me/bookmarks/{workId} | Save a visible work or remove a private bookmark. Canonicalize IDs. Return 204. |
| GET /me/correction-reports | Signed-in reporter sees own report states and shareable outcomes. |
| GET /me/orcid/authorize and GET /me/orcid/callback (V1) | Start and complete consent flow with single-use session-bound state. Redirect only to a known local route. |
| GET and POST /me/profile-claims (V1) | List own claims or submit a claim with eligible ORCID proof or manual evidence. |
| POST /me/profile-claims/{claimId}/withdraw (V1) | Withdraw an owned pending claim. |
| PATCH /me/researcher-profile (V1) | Approved claimant edits allowlisted public profile fields with consent. |
| GET and POST /me/affiliations (V1) | List own requests or request verification for an institution and date range. |
| POST /me/affiliations/{affiliationId}/withdraw (V1) | Withdraw an owned pending affiliation request. |

## Scoped institution operations

Every institution path uses the current membership and institution status. Role changes to active grants require recent MFA verification. The initial institution administrator comes from the platform-admin invitation endpoint.

| Method and path | Role and contract |
| --- | --- |
| GET /institutions/{institutionId}/memberships | Institution admin lists scoped role grants. |
| GET /institutions/{institutionId}/invitations | Institution admin lists pending and past scoped invitations without token values. |
| POST /institutions/{institutionId}/invitations | Institution admin invites an email address to a requested role. Queues delivery. |
| DELETE /institutions/{institutionId}/invitations/{inviteId} | Institution admin revokes pending invitation. |
| POST /invitations/accept | Signed-in intended recipient provides invitation token and must match verified email. Consumes token and creates grant atomically. Privileged grant use requires MFA. |
| DELETE /institutions/{institutionId}/memberships/{membershipId} | Institution admin revokes grant, subordinate to the last active admin invariant. |
| GET and POST /institutions/{institutionId}/submissions | Curator lists or creates scoped draft. Institution profile revisions require institution admin role. |
| GET and PATCH /institutions/{institutionId}/submissions/{submissionId} | Authorized curator views or creates a new revision of an editable draft or changes-requested submission. |
| POST /institutions/{institutionId}/submissions/{submissionId}/submit | Curator submits the reviewed revision snapshot with evidence. |
| POST /institutions/{institutionId}/submissions/{submissionId}/withdraw | Authorized curator withdraws a nonfinal submission. |
| GET /institutions/{institutionId}/affiliations (V1) | Curator lists scoped affiliation requests. |
| POST /institutions/{institutionId}/affiliations/{affiliationId}/decisions (V1) | Curator approves/rejects with reason or revokes an approval. Prohibit self-review. |
| GET /institutions/{institutionId}/insights (V1) | Curator sees verified-institution aggregates, coverage/asOf metadata, and publication year/type counts including undated records. |

Submission types are work_create, work_revision and institution_revision. Work changes include title, language, type, optional date parts, ordered author evidence, identifiers, locations, permissions and source references. Institution revisions include permitted profile fields. Map external enum names to internal enums in validators. Permissions are checked on every revision and command.

## Platform and operations

| Method and path | Role and contract |
| --- | --- |
| GET /admin/review | Moderator lists scoped queue entries by target kind, state and cursor. |
| GET /admin/review/{kind}/{id} | Moderator reads the current review record, eligible private evidence, revision and ETag. |
| POST /admin/review/{kind}/{id}/decisions | Moderator records an allowed action and reason against the current version. Submission approval carries revision and expected canonical version. Duplicate merge carries survivor ID and both work versions. |
| GET /admin/works/{workId} | Moderator reads catalog state, visibility history and the current ETag, including suppressed records. |
| POST /admin/works/{workId}/visibility-decisions | Moderator suppresses or reinstates a work with reason and version. Reinstatement requires eligible publishable evidence. |
| GET and POST /admin/institutions | Admin lists institutions or creates a pending partner. |
| GET /admin/institutions/{institutionId} | Admin reads partner verification, administrator coverage and the current ETag. |
| POST /admin/institutions/{institutionId}/verification-decisions | Admin verifies, suspends or reactivates a partner. Initial grant follows verification. |
| POST /admin/institutions/{institutionId}/invitations | Admin bootstraps initial institution admin or recovers a verified institution with no usable administrator. |
| GET /admin/users and GET /admin/users/{userId} | Admin lookup and account/grant status, version and ETag. |
| POST /admin/users/{userId}/status-decisions | Admin suspends or reactivates an account. |
| PUT and DELETE /admin/users/{userId}/platform-grants/{role} | Admin grants/revokes moderator or admin. Privileged actions require active MFA; enforce last-admin invariant. |
| GET and POST /admin/connectors | Admin lists or registers a connector using allowlisted configuration and secret reference. |
| GET and PATCH /admin/connectors/{connectorId} | Admin reads or updates approved settings and pause state using the current version. |
| POST /admin/connectors/{connectorId}/imports | Admin stages validated CSV via multipart upload and queues processing, returning 202 and import/run IDs. |
| GET and POST /admin/connectors/{connectorId}/runs | Admin lists ingestion results or queues a bounded sync/retry using an explicit window or prior run, returning 202 for enqueue. |
| GET /admin/ingest-runs/{runId} | Admin sees counters, checkpoint state, quarantine summaries and sanitized errors. |
| GET /admin/quarantine/{itemId} | Admin reads sanitized classification, state and replay eligibility. |
| POST /admin/quarantine/{itemId}/replays | Admin queues safe replay after remediation, returning 202. |
| GET /admin/audit-events | Admin lists redacted audit events by actor, action, target or time range. |
| GET /health/live and GET /health/ready | Infrastructure-only minimal process/DB checks. Readiness returns 503 when the web process cannot handle traffic. |

Review kinds are submissions, correction-reports, and duplicate-candidates at MVP, plus profile-claims in V1. Supported decisions include approve, reject, and request_changes for submissions, resolve or dismiss for reports, merge or dismiss for duplicates, and approve, reject or revoke for claims. Duplicate suggestions and source payloads are generated internally. Workers claim database jobs using a dedicated credential. No public job-trigger endpoint is required.

See the [project foundation](PROJECT.md), [architecture](ARCHITECTURE.md), [data model](DATABASE_DESIGN.md), and [delivery roadmap](DEVELOPMENT_ROADMAP.md).

## Academic providers and paper publishing

These endpoints use the existing session, CSRF, permission and problem-response conventions. Search results are grouped by provider and can include a provider-specific error code or a `stale` flag. Publication records omit unreported and unlicensed content.

| Method and path under /api/v1 | Purpose |
| --- | --- |
| GET /admin/providers?q=&provider=&limit= | Staff-only search. Omit provider for all configured providers. |
| GET /admin/providers/{provider}?id= | Resolve an official provider identifier or DOI and return normalized metadata. |
| PUT /admin/providers/{provider}/enabled | Enable or pause imports with `{ enabled }`. |
| POST /admin/providers/{provider}/import | Re-fetch and import `{ id }` as a draft or attach provenance to a matching catalog record. |
| GET /me/submissions?cursor=&limit= | List the current researcher's submissions. |
| POST /me/submissions | Open a draft with `{ metadata, targetWorkId? }` for a new paper or an authorized revision. |
| GET /me/works/{workId}/revision | Get editable metadata for an authorized revision. |
| GET, PUT /me/submissions/{id} | Read a private draft or update it with `{ version, metadata }`. |
| POST /me/submissions/{id}/submit | Submit a draft with `{ version }`. |
| GET, PUT, DELETE /me/submissions/{id}/pdf | Preview, upload or remove an owner's draft PDF. |
| GET /admin/submissions?cursor=&limit= | List pending submissions. |
| GET /admin/submissions/{id} and /admin/submissions/{id}/pdf | Review the full private submission and its PDF. |
| POST /admin/submissions/{id}/decision | Send `{ version, action, note }` with action `APPROVED`, `CHANGES_REQUESTED` or `REJECTED`. |
| GET /admin/imported-works?cursor=&limit= | List imported drafts needing review. |
| POST /admin/works/{id}/publish-import | Publish an eligible imported draft with `{ version, note }`. |
| POST /admin/works/{id}/doi | Register a DOI for an eligible published paper using the configured DataCite repository. |
| GET /works/{workId}/documents/{pdfId} | Open an approved PDF on a currently published paper. Use `?download=true` for an attachment. |

Provider values are `openalex`, `crossref` and `semantic-scholar`. Submission metadata uses the catalog write shape without the server-controlled slug, source and publication flags. Draft PDF uploads use `Content-Type: application/pdf`, the draft version in `X-Paper-Version`, and URL-encoded filename and rights explanation in `X-PDF-Name` and `X-PDF-Rights`. Send `X-PDF-Rights-Attested: 1` to attest to distribution rights. A PDF removal takes `?version=`. Upload, removal and review writes advance the version. See [Academic imports and paper publishing](PAPER_OPERATIONS.md) for deploy-time configuration.

## Directory, analytics and productivity

Public routes include the following.

| Method and path under /api/v1 | Purpose |
| --- | --- |
| GET /institutions?q=&region=&country=&verified=&cursor=&limit= | Search and paginate public universities. Region is afghan or international. Country uses an uppercase ISO code. |
| GET /institutions/{idOrSlug} | University description, departments, aliases and verification state. |
| GET /institutions/{idOrSlug}/researchers | Associated public researchers. Supports the directory cursor and filters. |
| GET /researchers?q=&institutionId=&verified=&cursor=&limit= | Search public profiles by name or ORCID and filter by university and verification state. |
| GET /researchers/{idOrSlug} | Public biography, institution, research interests, ORCID claim state and staff verification state. |
| GET /institutions/{idOrSlug}/analytics and /researchers/{idOrSlug}/analytics | Published-work counts by year and provider-separated citation totals. |
| GET /analytics | Published catalog totals, recent known publication years, top institutions, categories, keywords and citation coverage. |
| GET /works/{id}/recommendations | Related publications and explanation codes for keyword, category, author, abstract or citation matches. |
| GET /works/{id}/citation?format=&download= | Supported formats are apa, ieee, mla, chicago, bibtex and ris. JSON returns missing metadata codes. Use download=true for BibTeX or RIS attachments. |

Members and staff use authenticated endpoints. Mutations require the same-origin CSRF header. Platform administrators verify universities, and platform administrators and moderators verify researchers. Both operations require recent MFA, a current `updatedAt` and an audit note. Staff cannot verify their own researcher profile.

| Method and path under /api/v1 | Purpose |
| --- | --- |
| GET, POST /me/collections | List private collections or create one with {name}. |
| GET, PUT, DELETE /me/collections/{collectionId} | Get paginated contents, rename with {name}, or delete the owned collection. |
| PUT, DELETE /me/collections/{collectionId}/works/{workId} | Add a published paper to an owned collection or remove it. Adding also bookmarks the paper. |
| GET /me/collections/{collectionId}/export?format= | Export up to 500 published papers as BibTeX or RIS for the owner. |
| GET /me/recommendations?seed= | Personal suggestions from bookmarks or reading-history. The request is scoped to the session. |
| POST /me/orcid and GET /me/orcid/callback | Start ORCID OAuth with a locale, then complete the authorized link. |
| POST /admin/institutions and /admin/institutions/{id}/departments | Add directory records as a platform administrator. |
| PUT /admin/institutions/{id} | Review a university with {status, description, note, updatedAt}. |
| PUT /admin/researchers/{id} | Review a researcher with {verified, note, updatedAt}. |

Send an Accept-Language header for English, Dari or Pashto problem responses. Problem codes remain stable across languages. Private account responses and exports use Cache-Control: private, no-store.
