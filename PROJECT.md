# AfghanScholar project foundation

**Status** · Proposed greenfield design, 29 November 2026

AfghanScholar makes scholarly work discoverable across Afghan universities, research organizations, and repositories. A student should be able to find a Dari thesis, identify its author and institution, obtain a citation, and follow a legitimate access link from a low-bandwidth mobile connection. Researchers and librarians should be able to correct records and show which source supports the result. Google Scholar informs the discovery workflows. AfghanScholar will have its own interface and corpus.

## Goals and scope

| Stage | Deliverable |
| --- | --- |
| Pilot (MVP) | Trilingual public discovery over a bounded Afghan-focused catalog. Search, filters, public work/researcher/institution pages, access links and citation export. Verified email accounts, private saved works, factual correction reports, institution invitations and scoped metadata submissions, review, and ingestion operations. |
| First expansion (V1) | Researcher profile claims with ORCID or documented review, verified affiliation requests, citation navigation with coverage indicators, institution dashboards, additional partner repositories and an optional DataCite connector. |
| Future candidates | Saved search alerts, personal collections, institution SSO, bulk export, and broader regional or global coverage. Each requires a separate capacity and governance decision. |

The launch corpus includes works with confirmed Afghan institutional affiliations and works provided by approved Afghan partners, plus a bounded set of contextually relevant scholarly records selected by documented collection rules. Every inclusion must be attributable to a source or a curator decision. Supported types include journal articles, theses, dissertations, conference papers, books, chapters, preprints, reports, and datasets. Accept works without DOI, ORCID, or ROR identifiers. Treat English, Dari, and Pashto as first-class interface and discovery languages. Display metadata in its original language and surface available alternate scripts or translations. Content acquisition focuses on metadata and links. Full-text hosting, general web crawling, peer review, plagiarism checks, and research assessment scores are outside the launch scope.

## Roles and permissions

All active accounts inherit member capabilities. Platform roles and institution membership roles are separate additive grants. Each institution grant applies to one approved institution. Authentication alone grants member access. An academic affiliation, an imported author identity, an email domain, and an ORCID connection do not grant an institutional role. Platform authority never grants access to a member's saved works.

| Role | Permissions |
| --- | --- |
| Visitor | Search and browse published works and profiles, view citations and authorized outbound links, send a rate-limited factual correction report. |
| Member (student, researcher, or reader) | Manage own account and private bookmarks. Track own signed-in correction reports. In V1, request a profile claim or affiliation and edit permitted public profile fields after claim approval. |
| Institution curator | View and create submissions and revisions for assigned institution, submit them to platform review, and see submission outcomes. In V1, view aggregate dashboards and review affiliation requests for that institution, excluding their own. |
| Institution admin | Curator permissions plus invite curators and institution admins, revoke role grants, and submit institution profile revisions. A verified institution with active staff access must retain an active administrator once bootstrapped. |
| Platform moderator | Review catalog submissions, correction reports, duplicates, and V1 profile claims. Publish approved material, merge duplicates, suppress or reinstate records under policy, and record decision reasons. Cannot approve a submission they authored. |
| Platform admin | Moderator permissions plus verify and suspend institutions, bootstrap the first institution admin, grant/revoke platform roles, suspend accounts, manage connectors and retries, and read privileged audit records. Maintain at least one active platform admin with enrolled MFA. |
| Ingestion worker | Non-interactive credential scoped to ingestion, projection, and delivery jobs. Can update eligible provider-managed catalog data from approved sources. Can never claim profiles, manage memberships, or perform moderator decisions. |

An institution curator may propose changes to shared records through a submission tied to their institution. The same canonical work may appear for many institutions. Partner-provided submissions enter review unless the platform administrator has approved that feed for automatic publication. Automatic updates must preserve editorial overrides and suppressions. Privileged decisions record actor, scope, reason, and time. Suspending an account or revoking a grant takes effect on the next authenticated request.

## Functional requirements

| ID | Stage | Requirement and acceptance |
| --- | --- | --- |
| FR-01 | MVP | Search title, author, identifier, abstract when permitted, venue, and institution. Filter by year range, work type, language, institution and access state. Sort by relevance, newest and source-attributed citations. A normalized DOI lookup resolves its canonical published record. |
| FR-02 | MVP | Browse researcher and institution directories and their public work lists. Show complete work metadata when available, ordered authors, dated evidence and attributed access locations. An institution page distinguishes affiliation-backed works from works contributed by that institution. |
| FR-03 | MVP | Generate APA and BibTeX from canonical metadata. Handle absent year, venue, and DOI. Open legitimate source links and show unknown access as unknown. |
| FR-04 | MVP | Provide searchable, shareable URLs, language switching, responsive layouts, RTL rendering for Dari/Pashto, and mixed-direction title, author and identifier display. Retain search filters when switching locale. |
| FR-05 | MVP | Sign in with verified email, sign out, close an account, and save or remove a work. Saved works default to private and survive canonical merges. |
| FR-06 | MVP | Verify partner institutions, invite and revoke scoped roles, and allow curators to submit or revise metadata with supporting evidence. Show a submission's state and decision reasons to its institution. |
| FR-07 | MVP | Accept correction and removal requests. Provide a moderator queue for corrections, submissions and candidate duplicates. Reviewers can request changes, approve, reject, merge, suppress or reinstate as applicable. Preserve attribution and audit history. |
| FR-08 | MVP | Import approved sources on a schedule. Report success, partial failures and source freshness. Support retries, replay, tombstones and internal quarantine. A provider outage leaves recent local records searchable. |
| FR-09 | V1 | Verify control of an ORCID iD through OAuth or verify a claim manually. Resolve competing claims through platform review. Keep public author identity distinct from account and claim evidence. |
| FR-10 | V1 | Let a claimed researcher request a dated institutional affiliation. Institutional review verifies that relationship while preserving separate publication-time affiliation evidence. |
| FR-11 | V1 | Expose locally known incoming and outgoing citation links and show externally reported citation counts with provider, timestamp and coverage caveats. |
| FR-12 | V1 | Show institution curators verified aggregates and an accessible tabular equivalent. Group by publication year and type, expose undated counts and suppress disclosive breakdowns when required by policy. |

## Non-functional requirements

Targets are proposed pilot gates and will be measured against the agreed launch workload in the [architecture](ARCHITECTURE.md).

| ID | Requirement |
| --- | --- |
| NFR-01 | Search API p95 ≤ 500 ms at 25 requests/second over up to 250,000 published works with concurrent ingestion. Public work detail API p95 ≤ 300 ms under the same test. Search responses exclude whole abstracts. |
| NFR-02 | Public discovery monthly availability ≥ 99.5%. Restore service within 4 hours with up to 24 hours of data loss in the pilot. Verify a restore before launch. |
| NFR-03 | Meet WCAG 2.2 AA for critical journeys. Verify keyboard navigation, screen reader announcements, directionality, and low-bandwidth performance. Target p75 mobile LCP ≤ 2.5 s on public discovery when enough field traffic exists, using a throttled mobile lab profile during the pilot. [WCAG 2.2](https://www.w3.org/TR/WCAG22/) |
| NFR-04 | Deny privileged access by default, audit administrative and moderation changes, minimize personal data, and make suspension or suppression effective at the origin on the next read. Respect field-level display rights. |
| NFR-05 | Surface stale connectors and backlog in operator views. Target 95% of eligible publications and corrections discoverable within 5 minutes of commit, with immediate filtering of unpublished records. |
| NFR-06 | Keep deployment portable via containers, schema migrations and an externalized configuration contract. Verify builds, type checks, migrations, integration flows and role-isolation tests in CI. |

## Pilot success and operating ownership

- Sign two pilot institutions and publish an initial baseline of 10,000 useful, deduplicated works. Record per-source coverage and counts of Dari, Pashto and unknown-language items. The volume baseline assumes partners can provide metadata with display rights.
- Prepare 90 judged queries across the three languages with known works, people, institutions, and broad topics. At least 85% of known-item queries should find an acceptable result in the top ten in each language. Record baseline topical nDCG@10 by language before tuning. Use five or more representative pilot participants across the critical workflows and address blockers before public release.
- Require a named product owner for scope and partner agreements, a metadata steward for source policy and review, and an engineering owner for uptime and incident response. Review search quality, report resolution and feed freshness weekly during the pilot.

See the [architecture](ARCHITECTURE.md), [data model](DATABASE_DESIGN.md), [API contract](API_DOCUMENTATION.md), and [delivery roadmap](DEVELOPMENT_ROADMAP.md).
