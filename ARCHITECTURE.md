# AfghanScholar architecture

This design supports the pilot and V1 scope in the [project foundation](PROJECT.md). Use a modular Next.js App Router application in TypeScript, one PostgreSQL database managed through Prisma ORM, and a separate TypeScript worker from the same repository. Keep application modules deployable together while running the web and worker processes independently.

~~~mermaid
flowchart LR
    Browser[Public and staff browsers] --> Edge[TLS ingress and static asset cache]
    Edge --> Web[Next.js web and REST API]
    Web --> Postgres[(PostgreSQL)]
    Worker[TypeScript ingestion and jobs worker] --> Postgres
    Worker --> Providers[Approved academic providers and repositories]
    Worker --> Mail[Transactional email service]
    Web --> ORCID[ORCID OAuth in V1]
    Web --> Telemetry[Metrics and logs]
    Worker --> Telemetry
~~~

## Components and boundaries

| Module | Owns | Interactions |
| --- | --- | --- |
| Identity | Email verification, sessions, MFA, account lifecycle, authorization policies | Reads active role grants and scoped membership on privileged requests |
| Catalog | Works, researchers, institutions, venues, identifiers, access links and provenance | Applies editorial decisions and eligible source updates in transactions |
| Discovery | Search projection, ranking, public read models and citation export | Reads published catalog records and search documents |
| Library | Private saved works | Resolves canonical work IDs through catalog |
| Partnerships and review | Institutional grants, submissions, corrections, duplicates, moderation and V1 claims/affiliations | Calls catalog and identity services with a scoped actor |
| Ingestion and operations | Adapters, job leases, checkpoints, quarantine, replay and audit | Maps remote input into catalog operations under a worker identity |
| Institutional insights | V1 aggregate reporting and citation traversal | Reads published catalog and source-attributed citation observations |

Use domain services for authorization, validation and transaction boundaries. Next.js Server Components call the same application services as Route Handlers without an internal HTTP request. Only repositories and projection queries import Prisma. Use bound SQL for full-text ranking, PostgreSQL-specific search operations, and atomic job claiming. Public DTOs use explicit allowlists. Database types and untrusted provider payloads stay on the server.

### Deployment and data flow

- Use multi-stage images from the same source revision with separate web and worker entrypoints. Install pinned dependencies and run as non-root. Docker Compose provides local web, worker, PostgreSQL, and a test mail sink. Production uses managed PostgreSQL on a private network, a TLS ingress, and externally managed secrets. CI validates migrations against real PostgreSQL. A single release job applies reviewed migrations before rollout, using compatibility-first schema changes when deployment versions overlap.
- The web tier keeps no durable local state. Begin with one web replica in the pilot environment and provision two before public launch. Set Prisma connection limits per process and reserve capacity for worker and migrations. Select a hosting region through latency tests from Afghanistan and partner data handling review.
- Run due-job scheduling and execution in the worker. PostgreSQL jobs have logical deduplication keys, leases, bounded retries, and dead-letter states. Schedule once per connector/window and lease atomically with row locks. Use lease tokens to fence late writes. A durable catalog transaction applies source/canonical changes and queues projection work. Make processing idempotent because jobs can run more than once. Commit source progress only after records are applied or durably quarantined.
- Search reads locally from PostgreSQL. Detail reads the canonical tables. Fresh publication and ranking changes may appear after projection. Join hits and facets against canonical publication state and validate access/entitlement-sensitive fields before returning them. Increment a per-work search revision on search-affecting mutations and filter stale projections for takedowns or field redactions until rewritten. A canonical merge publishes one survivor under transactional constraints and queues a projection refresh.
- Static assets use immutable edge caching. Begin with no shared cache for dynamic catalog/search and private responses, so suppressions and rights changes are immediately reflected at origin. Add shared caching only with a tested invalidation strategy. Log sanitized request IDs, structured durations, and job/connector IDs. Keep telemetry independent of successful public serving.

## Search and frontend

Represent search text using a denormalized, rebuildable work projection with weighted title variants, author names, venue, institutions, and permitted abstracts. Use English stemming for English material and the PostgreSQL simple configuration for Dari and Pashto. Maintain a normalized search representation alongside original metadata, using Unicode normalization, controlled variants for Arabic/Persian kaf and yeh, whitespace and digit normalization, and language-reviewed diacritic handling. Preserve meaningful Pashto distinctions. Index alternate scripts and transliterations when supplied. Compare token retrieval and bounded trigram fallback on a judged corpus before enabling typo expansion by default. [PostgreSQL trigram indexing](https://www.postgresql.org/docs/current/pgtrgm.html)

Apply an exact DOI path first. For text queries rank by weighted title/author matches and phrase quality with small capped recency and citation adjustments. Use explicit researcher and institution filters and keep citation-based popularity from dominating relevance. Access filters reflect known location rights. An institution filter matches documented publication-time affiliation or accepted institutional contribution. Use stable keyset sorts and an ID tie-breaker, with a documented best-effort consistency contract during live updates. Run facet queries with the same filters and a bounded time budget. If facet counting exceeds that budget, return the results with facet availability indicated.

| Route family | Rendering and components |
| --- | --- |
| /[locale] and /[locale]/search | Server-rendered entry and results with URL-driven filters. Reuse SearchForm, FilterControls, SortMenu, ResultList, WorkCard, Pagination, and StatusMessage. Add client interaction for the mobile filter sheet and focus management. |
| /[locale]/works/[id] | Server-rendered metadata. Reuse WorkHeader, ContributorList, AccessLinkList, ProvenanceNote, CitationExport, and correction form. V1 adds CitationList. |
| /[locale]/researchers and /[locale]/institutions, plus /[id] | Server-rendered directories and detail pages. Reuse EntityCard, EntityHeader, WorkList, and EvidenceBadge. |
| /[locale]/account and /[locale]/account/library | Session-gated account, claim and library views. Reuse authenticated form states, SavedWorkButton, and WorkList. |
| /[locale]/manage/[institutionId] and /[locale]/admin | Session- and role-gated dashboards, submission editor, review queue, and audit/health views. V1 adds Recharts dashboards with accessible tables and labels. |

Tailwind CSS defines logical spacing and layout with locale-aware direction. shadcn/ui supplies reusable buttons, dialog, sheet, label, and form primitives. Use server-rendered critical content, progressive form behavior, localized error text, semantic landmarks, and explicit mixed-direction isolation. Use Unicode-capable fonts with efficient loading. Hydrate charts and other interactive elements only when used. Keep public canonical URLs, localized alternates, and published-entity sitemaps. Serve only eligible metadata in scholarly citation tags and structured data. Private surfaces use noindex plus authorization.

## Academic data integration

| Source | Use and operational method |
| --- | --- |
| Afghan partner repositories | Preferred for local theses and institutional outputs. Use OAI-PMH if available, including approved sets, timestamp overlap, resumption tokens and source deletion policy. Start with approved UTF-8 CSV as a fallback for institutions without supported feeds. Require stable partner IDs, validated manifests and an agreed full-versus-incremental feed contract. An omitted row has deletion meaning only in an approved full snapshot. [OAI-PMH protocol](https://www.openarchives.org/OAI/openarchivesprotocol.html) |
| OpenAlex | Bootstrap bounded institution-scoped records and source-attributed citation signals. Use authenticated requests with configurable quota and explicit corpus/withdrawal behavior. Without entitlements for update filters, refresh known IDs in rotating batches and rerun bounded institution discovery windows. Evaluate snapshot reconciliation as the corpus grows. Confirm plan and freshness budget before committing to a sync cadence. [API authentication](https://help.openalex.org/api/authentication/), [OpenAlex sync](https://help.openalex.org/access/sync/) |
| Crossref | Enrich and validate DOI records and dates where Crossref is the registration source. Use DOI lookup for partner submissions, polite routing with contact identification, bounded cursor reads if needed, and independently retryable jobs. [Access and authentication](https://www.crossref.org/documentation/retrieve-metadata/rest-api/access-and-authentication), [REST API guidance](https://www.crossref.org/documentation/retrieve-metadata/rest-api/tips-for-using-the-crossref-rest-api/) |
| ROR | Resolve organizations with ROR IDs or strong affiliation evidence. Retain local institution entities and aliases for organizations with no ID. Route uncertain matches to review. [ROR affiliation matching](https://ror.readme.io/docs/api-affiliation) |
| DataCite (V1, optional) | Enrich datasets and other eligible DataCite DOIs where pilot demand warrants it. Use public Findable DOI metadata and provider pagination. [DataCite REST API](https://support.datacite.org/docs/rest-api) |
| ORCID (V1) | Obtain an authenticated iD by consent. Bind OAuth state to session and record verification evidence. The claim still passes platform review and conflicting links require manual resolution. Review API terms before launch. [Authenticated ORCID iD](https://info.orcid.org/documentation/api-tutorials/api-tutorial-get-and-authenticated-orcid-id/) |

All adapters use a common fetch → validate → stage → normalize → match → publish/review contract. Enforce allowlisted HTTPS repository hosts, bounded redirects and response sizes, and safe parsing. Use overlapping incremental windows and reconcile periodically. Inspect provider changes and deletion signals even when the fast path uses known-ID refreshes. On quota or transient failures use provider retry hints, exponential backoff with jitter and per-provider concurrency caps. Stop and alert on authentication or schema changes. Record connector freshness, source version, rights, fetch time and field-level provenance. Keep private source payloads out of UI and logs.

Exact validated identifiers are primary join keys. Use normalized title, year, ordered authors, and venue as candidate signals for DOI-less works. Route ambiguous matches and identifier conflicts to moderation. Compare source authority field by field. A moderator override takes precedence, approved institutional evidence leads for local metadata, and registration sources lead for their DOI metadata where applicable. Withdraw one source's contribution on tombstone, recompute surviving authoritative fields, and suppress if no eligible evidence remains. A moderation suppression always survives re-import.

## Security and operations

- Use verified email magic links with a short expiry and one-time, hashed tokens. A browser confirmation consumes the token. Use opaque database-backed sessions with Secure, HttpOnly, SameSite cookies, session rotation and revocation. Require enrolled TOTP MFA for privileged roles, with hashed one-use recovery codes. Recheck membership, account status and object scope on every protected request. Scope privileged reauthentication to consequential operations.
- Enforce same-origin browser writes with Origin checks and CSRF tokens. Validate all inputs and output content, parameterize SQL, and render abstracts as text. Use TLS, HSTS and CSP, per-IP and account rate limits, bounded request sizes, and separate database roles for web, worker and migrations. Deny worker access to sessions and role tables. Avoid open redirects and restrict external links to approved URL schemes.
- Treat metadata display rights as field-level evidence. Preserve license, access and source information. Publish public contact details only with permission. Minimize reporter, account and claim data. Encrypt evidence, sensitive secrets, disks and backups. Redact URLs, tokens, emails and raw search queries from application and ingress logs. Provide correction, takedown, and account closure paths. Retention is defined in the [data design](DATABASE_DESIGN.md) and must be confirmed with pilot partners.
- Define SLO monitoring for request latency, availability, pool saturation, queue age, per-source freshness, error rates and projection lag. Monitor both from the hosting region and a representative external probe. Alert the on-call owner and keep runbooks for connector outages, credential rotation, failed releases, and recovery. Test restore to an isolated environment against the project RPO/RTO and reconcile pending jobs on recovery.
- Benchmark with production-like language distribution and a target of 250,000 published works at 25 search requests/second for 30 minutes during ingestion. Test authorization across institutions, matching, provider contract fixtures, migrations, concurrent jobs, suppression propagation, and trilingual critical journeys. Inspect query plans and cap workers before increasing replicas. Consider a dedicated search engine only if measured SQL ranking, relevance or scaling misses persist after tuning. Keep the search projection replaceable and canonical data in PostgreSQL.

See the [data design](DATABASE_DESIGN.md), [API contract](API_DOCUMENTATION.md), and [delivery roadmap](DEVELOPMENT_ROADMAP.md).
