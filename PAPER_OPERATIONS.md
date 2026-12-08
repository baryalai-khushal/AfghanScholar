# Academic imports and paper publishing

## External providers

Open **Admin → Data sources** to search available providers, inspect a record and enable or pause imports for each source. External search is a staff discovery tool. Public search uses the local catalog. Searches can return partial results if one provider is unavailable. A selection is looked up again on import. Stale fallback results may be inspected while the provider recovers.

| Provider | Configuration | Use |
| --- | --- | --- |
| OpenAlex | Set `OPENALEX_API_KEY` for authenticated access and deployment quota. | Search works, look up a work by OpenAlex ID or DOI, and retrieve reported authors, publication affiliations, identifiers and citations. Pulled or retracted works fail import. [Authentication](https://help.openalex.org/api/authentication/) · [Work attributes](https://help.openalex.org/data/works/attributes/) |
| Crossref | Set `CROSSREF_MAILTO` to a monitored contact address. | Bibliographic search, DOI lookup and retraction-notice checks. Read publisher-deposited metadata and dated license evidence. [REST API](https://www.crossref.org/documentation/retrieve-metadata/rest-api) · [Access and authentication](https://www.crossref.org/documentation/retrieve-metadata/rest-api/access-and-authentication) |
| Semantic Scholar | Set `SEMANTIC_SCHOLAR_API_KEY` and `SEMANTIC_SCHOLAR_AUTHORIZED=1` only if your terms cover this deployment's internal use, caching and storage. | Staff-only graph search and DOI or paper-ID lookup. Author profile affiliations are labeled separately from authorship affiliations. Imported details, citation observations and provenance remain private. Deactivate the flag if authorization expires and handle retained records according to the agreement. [API](https://api.semanticscholar.org/graph/v1/swagger.json) · [License](https://api.semanticscholar.org/license/) |

Adapters share a bounded transport with a per-provider queue, conservative request spacing, timeouts, capped response sizes, limited retries and a cooldown that honors `Retry-After`. The normalized cache is process-local with a five-minute fresh window and a 30-minute stale-if-error window. Route the external discovery and import endpoints to a single application instance per credential set until quota coordination is shared across replicas. The rest of the app can scale independently.

Each imported record stores its provider, original URL, provider ID, retrieval time and normalized evidence. Deduplication checks the provider ID, normalized DOI and bibliographic fingerprint. Ambiguous matches require review. An exact match attaches evidence without editing verified catalog fields. Provider citation counts retain their source and observation date. An outgoing citation edge requires a verifiable target already present in the catalog. Re-import the citing paper after its reference targets have been added to reconcile missing edges.

Missing fields remain absent. A provider's opaque author ID or ORCID is retained as evidence. Canonical university affiliations use an exact public ROR match. Abstract redistribution requires recognized license evidence. Abstracts from centralized indexes are reconstructed or rendered as plain text, with the original source and license linked on the work page. Review the original record and applicable credit before publication. Provider landing pages remain links and imports never download PDFs. [OpenAlex locations](https://help.openalex.org/data/locations/) · [Creative Commons attribution requirements](https://creativecommons.org/licenses/by/4.0/legalcode)

## Paper submissions and PDF access

Researchers manage submissions under **Account → Paper submissions**. Save a draft, enter the ordered byline and publication details, then submit for review. An existing DOI records a publisher-assigned identifier. A researcher can propose a revision of a paper they originally submitted. Staff can propose a revision from the paper page. A different staff member approves it before the canonical record changes. Version checks reject concurrent edits and duplicate approval attempts.

**Admin → Review** contains submissions and imported drafts. Review the metadata, compare the source record, and review rights and the private PDF where present. Staff can approve, reject or request changes with a note. Publishing and review decisions require fresh administrator MFA. A catalog administrator can suppress a publication through the visibility decision endpoint. This also removes public PDF access.

Uploads require an explicit rights attestation and an explanation. A valid PDF is limited to 8 MiB and 500 pages. A private ClamAV daemon must accept INSTREAM uploads of at least 8 MiB, use current signatures, and be reachable through `PDF_CLAMAV_HOST` and `PDF_CLAMAV_PORT`. Parser checks reject invalid, encrypted and active-content documents. Run clamd only on an isolated network. The application fails closed if malware scanning is unavailable. Configure the edge request-size limit to admit 8 MiB uploads and request throttling appropriate to deployment traffic.

Bytes are stored in PostgreSQL with a SHA-256 digest, scan time and rights evidence. Restrict access to database storage and backups, including replicas. Document preview and download always check the record's current visibility. Owners and authorized reviewers can read private submissions and only approved PDFs on published works are public.

## DOI registration

Use the DataCite action on an eligible published AfghanScholar submission for which the configured institution is authorized to register a DOI. Configure a repository account, assigned prefix, publisher name and public HTTPS `APP_ORIGIN`. Select `test` on a dedicated test database and `production` on the live deployment. Test DOIs are recorded internally and never enter the public catalog.

A pending deposit reserves a single DOI and stores the exact payload for retry. The registrar record is checked before creating it. The work gains a public DOI only after DataCite confirms the expected DOI and landing page are findable. If the registrar and local state disagree, reconcile the reserved DOI using the repository account and rerun the same action. The repository owns ongoing DOI metadata maintenance after registration. [DataCite REST registration](https://support.datacite.org/docs/api-create-dois)

## Verification

Run `npm run db:migrate` and `npm run db:seed` against an isolated database, then set `TEST_DATABASE_URL` to that database with a name ending in `_test`. Use `npm run providers:test` for mocked provider and registrar responses and `npm run papers:test` for the PostgreSQL lifecycle, authorization, provenance, DOI and document checks.

## PDF parser isolation

After malware scanning, uploaded PDFs are parsed in a separate Node process with an execution deadline and bounded V8 heap. Active content and unsafe link schemes are rejected. Deploy the packaged scripts and PDF parser dependencies together with the runtime.
