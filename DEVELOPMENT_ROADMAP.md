# AfghanScholar development roadmap

The pilot is estimated at 16 weeks from kickoff, with public release after an additional 2–4 weeks of hardening and pilot support. V1 adds 6–8 weeks after pilot stabilization. The estimate assumes two full-time engineers, a product lead with decision authority, a part-time metadata specialist and design/QA capacity, and named institutional contacts. One engineer leads discovery and frontend, the other leads data and platform, and both share reviews and release readiness. Recruit Dari and Pashto reviewers before ranking design and reserve institutional review time throughout.

## Delivery plan

| Phase | Time | Outcomes and exit criteria |
| --- | --- | --- |
| 0 · Partner and corpus discovery | Weeks 1–2 | Agree on roles, acquisition and display permissions, partner scope, source refresh and takedown procedures. Obtain representative CSV/OAI-PMH samples and select two pilot partners. Probe metadata quality and local connectivity. Establish query evaluation and external provider budget. Sign off on the architecture and resolve the open decisions below. |
| 1 · Platform foundation | Weeks 3–5 | Bootstrap Next.js and TypeScript, Tailwind/shadcn/ui, Prisma/PostgreSQL migrations, CI and Compose. Implement role policies, passwordless login, MFA, private config, logs and environment promotion. Demonstrate isolated staging deployment, repeatable database setup, and account/tenant authorization tests. |
| 2 · Catalog, ingestion and search | Weeks 6–9 | Implement catalog/provenance and worker, baseline OpenAlex and Crossref workflows, partner CSV, ROR matching, and OAI-PMH for an agreed feed if available. Implement deduplication, quarantine, projection and rollback/replay. Demonstrate idempotent imports, preserved source evidence, accurate takedown propagation, and search on representative English, Dari and Pashto records. |
| 3 · Public and staff workflows | Weeks 10–13 | Deliver public discovery, directories, citation export, private bookmarks, and trilingual responsive layouts. Deliver partner invitation, submissions, moderator queues, and ingestion operations. Test end-to-end for FR-01 through FR-08, including missing identifiers and overlapping affiliations. |
| 4 · Closed institutional pilot | Weeks 14–16 | Load approved catalogs, reach the proposed baseline or record a sponsor-approved adjustment, onboard partner staff, and run relevance, accessibility, authorization and load exercises. Trial support workflow, backup restore and incident response. Collect feedback and prioritize usability/coverage fixes. |
| 5 · Public release | Weeks 17–20 | Close pilot blockers, meet launch criteria, verify support ownership and operational readiness, provision two web replicas, and roll out the published catalog gradually. Monitor indexing, latency, accuracy, and corrections daily during the first two weeks after launch. The final date depends on gate results. |
| 6 · V1 expansion | 6–8 weeks after stabilization | Add reviewed claims, ORCID verification, affiliations, citation links, and Recharts institution dashboards. Add DataCite if useful partner corpus warrants it. Confirm privacy rules and citation coverage, and re-run scale and integration tests with the enlarged catalog. |

Partner agreements, usable sample data and moderation capacity sit on the critical path. API schema, search evaluation, and deployment practices can begin in parallel with partner onboarding. Prioritize one reliable connector for each pilot partner and bound automated enrichment to published pilot records. Add partner feeds depending on signed access and lawful display permissions. The first implementation milestone ends at a staging environment with sample metadata, controlled roles, and a repeatable deployment.

## Launch gates

- **Product and coverage** · Product owner signs off on all MVP requirements, approved pilot corpus, documented coverage gaps and multilingual query results. Demonstrate a no-DOI thesis, a multi-institution work, and a correction with a partner curator.
- **Data quality** · Metadata steward approves a sampled audit across sources and language groups. Show duplicate candidate handling, rights-aware fields, provenance, source withdrawal, merge/bookmark preservation, and replay after an upstream failure.
- **Security and privacy** · Exercise member and staff role boundaries, isolation across institutions, MFA/session lifecycle, correction abuse limits, trusted connector allowlists and account closure. Close all critical and high-severity release findings affecting agreed pilot workflows.
- **Performance and resilience** · Pass the benchmark in the [architecture](ARCHITECTURE.md), validate an external availability probe, meet the restore target with a timed exercise, and verify alerts reach the named owner.
- **Accessibility and usability** · Pass WCAG 2.2 AA checks on the critical journeys, including keyboard/mixed-direction navigation and pilot mobile load testing. Have partner reviewers sign off on Dari and Pashto interface terminology.
- **Release** · Engineering owner verifies versioned migrations, staged smoke tests, rollback procedure, healthy queues and backups. Product owner approves partner communication and support coverage. Any unmet gate blocks release until resolved or explicitly re-scoped by the accountable owner with the impact recorded.

## Dependencies, risks and decisions

| Risk or decision | Owner and handling |
| --- | --- |
| No partner feed or insufficient rights | Product lead secures written scope and a stable CSV handoff. Defer the partner's unapproved fields or launch with an explicitly revised corpus baseline. |
| Sparse local identifiers and inconsistent multilingual metadata | Metadata steward pilots duplicate and affiliation review with local experts. Prefer precision for automatic matches. Keep successful examples and false-positive cases in evaluation fixtures. |
| Upstream quota changes, stale records and source terms | Data lead measures per-provider cost in phase 0, sets refresh targets per connector, confirms abstract display rights, and reviews connector coverage and schedule after the pilot. Public discovery serves locally during outages. |
| Hosting latency, data location and unavailable email delivery | Engineering lead tests representative locations, account email delivery, and recovery flow before committing to hosting/email providers. |
| Review backlog or disputes | Product lead assigns a metadata steward and backup reviewer, sets an initial one-business-day triage target for rights reports and a weekly backlog review, and limits new partner onboarding if throughput falls behind. |
| Scope and staffing uncertainty | Product owner validates team availability and review capacity at kickoff. With one full-time engineer, re-estimate the schedule and keep institution dashboards and citation navigation in V1. |
| Policy and governance | Product owner confirms display permissions, retention, sensitive evidence handling, moderator escalation and first-admin recovery before accepting real account or partner data. |

Track work using FR/NFR identifiers from [PROJECT.md](PROJECT.md). Feature completion requires an end-to-end stage demo, relevant automated checks, and an owner for operational follow-up. Compare estimates weekly against partner readiness, corpus quality, and delivery capacity. Release dates remain provisional until dependencies and gates are verified.

See the [architecture](ARCHITECTURE.md), [data model](DATABASE_DESIGN.md), and [API contract](API_DOCUMENTATION.md).
