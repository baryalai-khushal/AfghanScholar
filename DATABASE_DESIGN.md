# AfghanScholar database design

PostgreSQL is authoritative for accounts, scholarly metadata, moderation, and ingestion state. Prisma owns application models and migration history. This document is the logical schema. Use reviewed SQL migrations for extensions, check constraints, partial indexes, search columns, and query-specific indexes where needed.

## Relationships

~~~mermaid
erDiagram
    USER ||--o{ SESSION : opens
    USER ||--o{ MEMBERSHIP : holds
    INSTITUTION ||--o{ MEMBERSHIP : grants
    USER ||--o{ BOOKMARK : saves
    WORK ||--o{ BOOKMARK : saved
    WORK ||--o{ AUTHORSHIP : lists
    RESEARCHER o|--o{ AUTHORSHIP : resolves
    AUTHORSHIP ||--o{ AUTHORSHIP_AFFILIATION : evidences
    INSTITUTION ||--o{ AUTHORSHIP_AFFILIATION : matches
    WORK ||--o{ WORK_INSTITUTION : attributed
    INSTITUTION ||--o{ WORK_INSTITUTION : contributes
    VENUE o|--o{ WORK : contains
    WORK ||--o{ WORK_IDENTIFIER : identifies
    WORK ||--o{ WORK_LOCATION : links
    WORK ||--o{ FIELD_PROVENANCE : explains
    WORK ||--o| SEARCH_DOCUMENT : projects
    INSTITUTION o|--o{ CONNECTOR : provides
    CONNECTOR ||--o{ SOURCE_RECORD : retrieves
    CONNECTOR ||--o{ INGEST_RUN : executes
    WORK o|--o{ SOURCE_RECORD : consolidates
    INSTITUTION ||--o{ SUBMISSION : sponsors
    WORK o|--o{ SUBMISSION : revises
    WORK ||--o{ CITATION_EDGE : cites
    WORK ||--o{ CITATION_EDGE : cited
~~~

A parent can have zero rows in each listed to-many relationship. Relationships to citation edges, profile claims, verified affiliations, and citation source evidence are activated in V1. Authorship and time-of-publication affiliation exist independently of account data.

## Conventions

- Use UUID identity keys, UTC timestamp columns, explicit nullable fields for missing facts and ISO country codes where known. Store a publication date only at the precision provided using nullable year, month and day with hierarchical validity checks. Store normalized identifiers separately from display text.
- Use singular PascalCase model names and snake_case SQL names. Fields listed here are logical names. Require created/updated timestamps on mutable domain records and a monotonically increasing version for user-editable/reviewable resources. Place timestamps on join rows where provenance or audit depends on them.
- Default restrictive deletes for canonical and audit entities. Allow cascades for derived and private rows explicitly identified below. Normalize text for retrieval without rewriting display text.

## Identity and partner access

| Model | Key fields and constraints |
| --- | --- |
| User | id, email, normalizedEmail unique while retained, verifiedAt, status ACTIVE/SUSPENDED/CLOSED, createdAt, closedAt. Nullable identifiable fields after closure. Roles come from separate grant tables. |
| AuthChallenge | id, normalizedEmail or userId, purpose, tokenHash unique, expiresAt, usedAt. Atomically consume once. Enrollment and login challenges expire independently. |
| MailDelivery | id, purpose, encrypted short-lived delivery payload, expiry, sentAt. Workers receive the delivery ID and delete sensitive payload after sending or expiry. No worker access to AuthChallenge tokens or sessions. |
| Session | id, userId, tokenHash unique, expiresAt, revokedAt, lastSeenAt, mfaVerifiedAt. Index active sessions by user and expiry. |
| MfaCredential | id, userId unique, encrypted TOTP secret, enrolledAt, lastAcceptedStep. RecoveryCode stores individual secret hashes, expiry if issued, and consumedAt. |
| PlatformGrant | userId + role unique per active grant, role MODERATOR/ADMIN, grantedBy, grantedAt, revokedAt. |
| Membership | userId + institutionId unique per active grant, role CURATOR/ADMIN, grant/revocation actor and time. Membership and account-status changes lock the corresponding institution consistently before checking the final-admin invariant. |
| Invitation | id, institutionId, normalizedEmail, requestedRole, tokenHash unique, invitedBy, expiresAt, acceptedAt, revokedAt. Constrain pending email/institution duplicates and accept only while the issuer remains authorized and the verified recipient matches. |
| Bookmark | userId + workId primary key, createdAt. Resolve the surviving work before writes, return neutral placeholders privately for unavailable works, and keep bookmark counts private. |

## Catalog and evidence

| Model | Key fields and constraints |
| --- | --- |
| Work | id, canonical title, nullable abstract, language tag, type, nullable venueId, publication date parts, optional publisher and series, ordered editor names, volume/issue/pages or article number, status DRAFT/PUBLISHED/SUPPRESSED/MERGED, publishedAt, suppressionReasonCode, mergedIntoId, version, searchRevision and minimumVisibleSearchRevision. Enforce valid dates, required published title, and coherent merge status/target shape. Detect cycles and compress redirects during merge. |
| WorkTextVariant | id, workId, field TITLE/ABSTRACT, language, variantKind ORIGINAL/TRANSLATION/TRANSLITERATION, displayText, normalizedText. Unique per work, field, language, kind and normalized value. Each publicly displayed value needs evidence and rights. |
| WorkIdentifier | workId, scheme DOI or approved provider/local scheme, normalizedValue, displayValue. Unique by scheme + normalizedValue globally. Local values include their namespace. DOI normalization strips accepted resolver prefixes and case-folds after validation. Transfer identifiers to the survivor on merge. |
| WorkLocation | id, workId, sourceRecordId nullable, normalizedUrl, label, kind LANDING/REPOSITORY/FULL_TEXT, access OPEN/RESTRICTED/UNKNOWN, license URI/code, lastCheckedAt, active. Unique per work, normalized URL and source. |
| Researcher | id, displayName, publicBio nullable, public profile state, merge target nullable. Use imported metadata only if eligible. Store ORCID and provider IDs in ResearcherIdentifier with globally unique scheme/value, and alternate names in ResearcherAlias with language and normalized value. |
| Institution | id, slug unique, displayName, country, province nullable, website, verification status PENDING/VERIFIED/SUSPENDED, public profile state. Store ROR and provider identifiers in InstitutionIdentifier with globally unique scheme/value, and multilingual names in InstitutionAlias. Verification governs partner access. Public directory inclusion is separately curated. |
| Venue | id, name, type, publisher nullable. VenueIdentifier carries unique normalized ISSN or provider identifier by scheme. |
| Authorship | id, workId, position positive, researcherId nullable, displayName as published, role. Unique workId + position. An unresolved author has a name and no researcher link. |
| AuthorshipAffiliation | id, authorshipId, institutionId, reportedName, sourceRecordId or editorial evidence. One row per distinct affiliation/evidence key. Preserve original unmatched affiliation strings on Authorship until reviewed. |
| WorkInstitution | workId + institutionId + reason + evidence key unique. Reason CONTRIBUTED or AFFILIATED. Accepted submissions/partner feeds supply contribution evidence. Publication-time authorship affiliations supply affiliation evidence and are materialized here transactionally. |
| FieldProvenance | id, workId, fieldPath, exactly one of sourceRecordId or moderationDecisionId, selected flag, displayAllowed, license, observedAt. Only one active selected assertion per canonical scalar field or child value, keyed by fieldPath. Retain prior assertions and update selections transactionally. Researcher, institution and venue changes retain equivalent evidence in their source mappings or approved revision history. |
| CitationObservation | workId, connectorId, count nonnegative, observedAt, unique observation per work/provider run timestamp. MVP stores a rolling current/history window and designates one provider for sorting. Unknown is null. |
| CitationEdge (V1) | citingWorkId + citedWorkId unique, both published at read time, no self-edge at insertion. CitationEdgeSource maps edges to provider evidence and observation time. Unresolved references remain in provider data until later resolution. |
| SearchDocument | workId primary key, searchRevision, weighted vectors, normalized candidate text, denormalized searchable facts, rank signals, projectedAt. Derived and fully rebuildable. Omit restricted values. |

## Review and ingestion

| Model | Key fields and constraints |
| --- | --- |
| Submission | id, institutionId, authorUserId, kind WORK_CREATE/WORK_REVISION/INSTITUTION_REVISION, optional targetWorkId, status DRAFT/SUBMITTED/CHANGES_REQUESTED/APPROVED/REJECTED/WITHDRAWN, version, submittedAt. Target work required for WORK_REVISION. Institution revisions target the scoped institution. |
| SubmissionRevision | submissionId + revisionNumber primary key, schemaVersion, validated proposed changes snapshot, evidence, authoredBy, createdAt. Review and approval bind to an immutable revision and expected canonical version when editing existing records. |
| CorrectionReport | id, workId, reporterUserId nullable, private reply contact nullable, category METADATA/ACCESS/RIGHTS/OTHER, details, status OPEN/RESOLVED/DISMISSED, version, createdAt. Apply redaction and retention to contact and evidence. |
| DuplicateCandidate | id, bounded pair of ordered Work IDs, evidence and score, status OPEN/RESOLVED/DISMISSED, version. Unique active pair and no self-pair. |
| ProfileClaim (V1) | id, userId, researcherId, method ORCID/MANUAL, verified ORCID or encrypted manual evidence, status PENDING/APPROVED/REJECTED/WITHDRAWN/REVOKED, version. One active approved link per user and researcher with separate partial unique indexes. Store verification time and method. |
| ResearcherAffiliation (V1) | id, researcherId, institutionId, requestedBy, nullable start/end date, evidence, review status PENDING/APPROVED/REJECTED/WITHDRAWN/REVOKED, version and public visibility consent. Require valid date ordering. This does not assert publication-time affiliation or confer a role. |
| ModerationDecision | id, reviewerUserId, target type and typed FK columns for submission/revision, report, candidate, work, claim or affiliation, exactly one target, action, reason, createdAt. Append-only. Policy checks apply against the current target version. |
| AuditEvent | id, actor type/ID, optional institutionId, action, target type/ID, timestamp, redacted change summary, requestId. Append-only. Protect from routine writes and expunge under an elevated retention process. |
| Connector | id, kind, institutionId nullable, status ENABLED/PAUSED, allowlisted configuration, rights policy, secret reference, schedule, checkpoint and health timestamps. Version partner rights policy and keep prior policy evidence. |
| IngestRun | id, connectorId, windowKey, checkpoint before/after, state QUEUED/RUNNING/SUCCEEDED/PARTIAL/FAILED, counters and timestamps. Unique connectorId + windowKey. A run may have multiple job attempts. |
| SourceRecord | id, connectorId, externalRecordId, resolved catalog target if known, sourceUpdatedAt, retrievedAt, checksum, active/tombstoned state, current revision reference. Unique connector + external ID. Allow at most one typed target work, researcher, institution, or venue. |
| SourceRevision | sourceRecordId + revisionNumber primary key, source payload or encrypted storage reference, checksum, schemaVersion, evidence/rights snapshot, retrievedAt. Keep replay input subject to retention limits. Store minimal evidence separately from expiring payloads. |
| ImportArtifact | id, connectorId, checksum, size, format, private staging payload/reference, receivedAt, expiresAt. Pilot CSV import uses bounded admin upload and internal storage, with no public files. |
| QuarantineItem | id, ingestRunId, sourceRecordId nullable, stable itemKey, classification, private replay input/reference, status OPEN/REPLAYED/DISCARDED. Unique run + itemKey for repeated parsing failures. |
| Job | id, kind, deduplicationKey unique by kind, scheduledAt, availableAt, status, attempt, leaseUntil, leaseToken, redacted error, payload. Payload stores record IDs rather than secrets or raw content. |
| ApiIdempotency | actorId, operation, key unique as a tuple, request fingerprint, redacted replay result or resource ID, expiry. Atomic with the protected write. |

## State transitions

- A submission begins in DRAFT, moves to SUBMITTED, and can receive CHANGES_REQUESTED, APPROVED, or REJECTED. The author or an authorized curator can revise and resubmit after changes are requested, or withdraw a nonfinal submission. Published changes are applied through a new submission. Bind an approval to the submitted revision and, for an existing record, to its expected version.
- Eligible ingestion or editorial approval can publish a draft. Suppression disables public visibility while retaining evidence. A moderator can reinstate a suppressed work after reviewing eligible evidence. Merging ends the losing record's independent public identity and routes it to the survivor if visible.
- Claims and verified affiliations move from PENDING to APPROVED, REJECTED, or WITHDRAWN. Reviewers can revoke an approval with a recorded decision. Revocation of a claim removes its edit grant. A separately approved public affiliation has its own lifecycle.
- An expired worker lease makes a job eligible for another attempt. The current lease token gates completion and checkpoint commits. Exhausted attempts leave a visible dead-letter record with explicit operator replay.

## Integrity, indexing, and lifecycle

- Index Work by status + publication year + id, WorkInstitution in both join directions, Authorship by researcher + work, citations by both ends, and published directory sort keys. GIN-index weighted search vectors and normalized trigram text where benchmarks justify it. Add partial queue indexes for ready jobs and open review queues. Index foreign keys used in lookups and joins.
- Approvals, provider application and merge operations lock and update affected rows transactionally. Check moderated target versions through optimistic concurrency. Serialize merges in a predictable ID order, retain alias IDs, repoint bookmarks and identifiers, deduplicate source evidence and relationships, and queue reindexing. Suppression updates the minimum visible search revision in the same transaction. Provider attempts cannot reset a suppression. User-visible record versions advance when an underlying editable resource changes.
- Keep fresh backups with encrypted snapshots and test recovery. Proposed retention is 30 days for raw provider/CSV replay data and failed-item payloads, 90 days for routine operational telemetry and reporter contact after case closure, 12 months for security/moderation audit events, and 35 days for backups. Claim evidence expires 90 days after a final decision unless retained for a documented dispute. Use short expiry for challenges, invites, sessions, and replay keys. Partner terms and legal review may change these periods before the pilot.
- On account closure revoke sessions, grants and invites, remove bookmarks and private claim/account data as applicable, and anonymize retained actor references while preserving catalog decisions. Resolve administrator coverage before closure, or transfer authority through platform admin recovery. Private uploads and sensitive fields are excluded from search, analytics and public DTOs. Restored backups must replay recorded closure and takedown actions before sending traffic.

See the [architecture](ARCHITECTURE.md), [project foundation](PROJECT.md), [API contract](API_DOCUMENTATION.md), and [delivery roadmap](DEVELOPMENT_ROADMAP.md).

## Directory verification and private collections

Institution descriptions and recorded aliases accompany the public directory. SUSPENDED institutions are excluded from directory discovery and public university statistics. Researcher verified_at stores a staff review and orcid_authenticated_at stores evidence of an OAuth connection. Member edits reset staff verification. Changing a claimed ORCID through the form clears its OAuth confirmation. Staff decisions are recorded in audit_events.

research_collections belongs to users and has an owner-scoped normalized unique name. collection_items has an owner-bound composite foreign key to the collection and to bookmarks. The database rejects cross-account references. Removing a bookmark removes its collection memberships. Deleting a collection preserves its bookmarks. Bookmark and history records stay per-user and are used only for that user's personal recommendations.

Public analytics derive from PUBLISHED works. A work contributes once per associated university or category, so totals across groups can exceed the catalog total. Citations use the latest observation per paper and source. Missing observations remain absent, while reported zero remains zero. Recommendations combine indexed keyword, category and author joins with a GiST trigram index on normalized abstracts. Public work recommendations can also cite verified catalog citation links.
