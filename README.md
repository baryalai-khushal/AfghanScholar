# AfghanScholar

AfghanScholar is an academic discovery platform for researchers, students and institutions. It uses PostgreSQL as the catalog and search engine, with Next.js, TypeScript, Prisma, Tailwind CSS and Recharts. The interface supports English, Dari and Pashto.

## Local installation

1. Install Node.js 22.12 or later, npm and PostgreSQL 17. Create a database called `afghanscholar` using a local development account.
2. Run `npm ci` and copy `.env.example` to `.env`. Set `DATABASE_URL`, `APP_ORIGIN`, `API_CURSOR_SECRET`, `AUTH_ENCRYPTION_KEY` and the SMTP settings.
3. Run `npm run db:migrate`. Development fixture data is optional. To load it, set `SEED_DEVELOPMENT=1` and run `npm run db:seed`. Use a separate database for test fixtures.
4. Run `npm run dev` and open `http://localhost:3000`. The application keeps secure session cookies enabled. For realistic account testing, use a local HTTPS reverse proxy and set `APP_ORIGIN` to that HTTPS origin. Keep the Next.js listener private.
5. Run `npm run auth:mail` alongside the web process to deliver verification and password-reset emails. To enroll a platform administrator, follow the authenticated bootstrap instructions in [Authentication](AUTHENTICATION.md).

Search and directory discovery use catalog records. A fresh production database starts with no publications, institutions or researchers. Staff can add institutions and review profiles under Administration.

## Features

- Search covers original titles, explicitly recorded alternate titles, abstracts, authors, keywords, dates and structured metadata.
- The university and researcher directory includes public profiles, filters, verified status and publication statistics. Researchers can authorize ORCID linking with configured credentials.
- Signed-in members can manage bookmarks, private collections and reading history. Published records provide APA 7, IEEE, MLA 9, Chicago, BibTeX and RIS, with missing metadata flagged.
- The analytics dashboard summarizes published records. Related and personalized suggestions explain which catalog signals matched.
- Staff can review paper submissions and imports from supported providers. PDF access and DOI registration follow the publishing workflow.

## Testing

Run `npm run typecheck`, `npm run test:unit` and `npm run build`. For integration tests, create a PostgreSQL database with a name ending in `_test`, migrate it and point `TEST_DATABASE_URL` at it before running `npm run test:integration`. The suites insert fixtures into that database. Browser and dependency checks are documented in [Production readiness](PRODUCTION_READINESS.md).

For the authenticated pilot journey, follow [Isolated local pilot](DEPLOYMENT.md#isolated-local-pilot). Run `npm run test:pilot` against that running instance and compare the downloaded files with `tests/pilot-reference-check.py`.

## Reference documentation

- [Deployment and backup guide](DEPLOYMENT.md)
- [API documentation](API_DOCUMENTATION.md)
- [Database design](DATABASE_DESIGN.md)
- [System architecture](ARCHITECTURE.md)
- [Authentication and administrator enrollment](AUTHENTICATION.md)
- [Provider integrations, PDF moderation and DOI registration](PAPER_OPERATIONS.md)
