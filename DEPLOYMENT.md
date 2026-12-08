# Deploying AfghanScholar

## Runtime and secrets

Use Node.js 22 LTS, PostgreSQL 17 and a public HTTPS domain. The Docker build uses Next.js Webpack and produces a non-root standalone runtime and a tools image for database migrations and delivery of authentication mail. The included Compose setup brings up a single-node database, the migration job, web, mailer and ClamAV. Database and scanner ports stay on the internal network. Put HTTPS and request limits on the ingress. [Docker startup ordering](https://docs.docker.com/compose/how-tos/startup-order/) · [ClamAV Docker images](https://docs.clamav.net/manual/Installing/Docker.html)

| Variable or secret | Requirement |
| --- | --- |
| `APP_ORIGIN` | Exact HTTPS origin with scheme and optional port. Configure it consistently on app and mailer. |
| `DATABASE_URL` | Connection URL for the app's database role. Production managed PostgreSQL should use verified TLS. |
| `DIRECT_DATABASE_URL` | Optional direct migration URL outside the app. In Compose, use the dedicated migration secret. |
| `DATABASE_POOL_SIZE` | Default 8 per process. Set it against database connection limits and deploy size. |
| `API_CURSOR_SECRET` | Generate a unique value at least 32 bytes long. Keep it stable across app replicas. |
| `AUTH_ENCRYPTION_KEY` | Generate a distinct 32-byte hex secret. Keep it stable across the app and mailer. |
| `AUTH_SMTP_URL`, `AUTH_MAIL_FROM` | Approved mail relay and sender. Prefer authenticated SMTPS or a relay enforcing STARTTLS. |
| `PDF_CLAMAV_HOST`, `PDF_CLAMAV_PORT` | Internal clamd endpoint. Compose points to the scanner service. |
| `ORCID_MODE`, `ORCID_CLIENT_ID`, `ORCID_CLIENT_SECRET` | Optional ORCID OAuth. Register the exact `https://<domain>/api/v1/me/orcid/callback` URI and use authorized credentials for the deployment. Sandbox exchanges confirm connectivity without publishing an identity. |
| Provider and DataCite settings | See [Paper operations](PAPER_OPERATIONS.md) for licensing, credentials and test/production separation. |

Generate random secrets independently, for example with `openssl rand -hex 32`. Use secret files or your platform's secret manager. Keep environment files out of source control and logs. Avoid rotating the auth key without an enrollment recovery plan because it protects stored MFA secrets and queued authentication email payloads. [Compose secrets](https://docs.docker.com/compose/how-tos/use-secrets/)

## Compose deployment

1. Copy `deploy/compose.env.example` to `.env` and set your domain and sender. Optional provider configuration can live in the ignored `deploy/app.env` file. Protect the directory and its contents.
2. Create an ignored `.secrets` directory with the files declared at the end of `compose.yaml`. Credential files contain a single value with no shell syntax. The default database service initializes `afghanscholar`; the migrator connects to host `db` on port 5432. Ensure the web and mailer container user (UID 1000 in the images) has read access to their mounted secret files. Use URL encoding for special characters in connection string passwords.
3. Create a distinct runtime database role and grant it database connect, schema usage and the required data privileges. In the Compose baseline you can first start `db` and run `migrate`, then provision the runtime role using PostgreSQL administration. Grant runtime DML on application tables and sequence usage, plus default privileges for the migration role's new application tables. Restrict access to `_prisma_migrations` and keep schema ownership and DDL privileges with the migrator. Keep the bootstrap role out of the web and mailer configuration.
4. Run `docker compose config --quiet`, `docker compose build` and `docker compose up -d`. When using a managed database, point both services at it and run the tools image as a one-off migration job before updating the web deployment.
5. Configure HTTPS and rate limiting from `deploy/nginx.conf.example` or use equivalent managed ingress. If behind a load balancer, configure trusted proxy ranges and real client IP handling. Keep origin port 3000 inaccessible to public clients. Preserve the configured Host and scheme and avoid logging ORCID callback parameters.
6. Verify `/api/v1/health/live` and `/api/v1/health/ready`, run a TLS-backed smoke test and enroll the initial administrator. Check mail delivery and scanner signature age before enabling users. Enable optional providers only after configuring their credentials and authorization.

Provide volume and memory limits for the web, database and scanner appropriate to projected traffic, and use a central monitoring system for readiness, database connection count, query latency, SMTP failures, scanner signatures, import quotas and HTTP 429/5xx. Pin tested image digests for promotion and refresh the images through a controlled patch process.

## Isolated local pilot

Use a dedicated local PostgreSQL database called `afghanscholar_pilot_test`. Run `npm ci`, set `PILOT_TEST_DATABASE_URL` to its loopback connection URL, and apply migrations with `DATABASE_URL` set to the same URL. Leave `SEED_DEVELOPMENT` unset. The browser suite loads the three publisher records into this database. The runner checks the database name and loopback host.

With OpenSSL installed, create a short-lived certificate with localhost in the subject alternative names. Keep the key under the ignored pilot directory.

```sh
npm install --prefix .npm-cache/pilot --no-save smtp-server@3.21.8 mailparser@3.15.1
openssl req -x509 -newkey rsa:2048 -nodes -days 7 -subj "/CN=localhost" -addext "subjectAltName=DNS:localhost,IP:127.0.0.1" -keyout .npm-cache/pilot/localhost.key -out .npm-cache/pilot/localhost.crt
```

In the same shell, set `APP_ORIGIN=https://localhost:3443`, `DATABASE_URL` to the pilot URL, and `NEXT_PILOT_DIST_DIR=.next-pilot` using your shell's environment syntax. Run `npm run build -- --webpack`, then `node scripts/run-private-pilot.mjs`. The runner serves the production build on [local HTTPS](https://localhost:3443/en). The browser may show a certificate warning. The [local test mailbox](http://127.0.0.1:3446) accepts only synthetic `@example.test` addresses. Use no real contact details or reusable passwords on this local service. The local runner generates ephemeral secrets, so pending emails and staff MFA enrollment are disposable between restarts. Stop the local runner before rebuilding its standalone output on Windows.

In a second shell set the same `PILOT_TEST_DATABASE_URL`, install Chromium with `npx playwright install chromium` or set `QA_CHROME_PATH` to an installed Chromium-based browser, and run the following. The parser reads browser downloads from the ignored `.npm-cache/pilot/exports` directory.

```sh
npm run test:pilot
python -m pip install --target .npm-cache/pilot-parsers bibtexparser==1.4.4 rispy==0.10.0
```

Set `PYTHONPATH` to `.npm-cache/pilot-parsers`, then run `python tests/pilot-reference-check.py`. The test database retains synthetic test users and saved libraries between runs. Take any test backups to a separate location and retire the isolated database and certificate after the pilot.

## Private staging

Use a dedicated Linux Docker host and isolated staging database and backups. Place `deploy/nginx.pilot.conf.example` at the host ingress, or configure an approved identity-aware gateway with equivalent protection for the entire hostname. For the Nginx template, replace the example hostname and TLS paths and keep `APP_PORT=3000`. Create one password-file entry per approved evaluator using interactive bcrypt `htpasswd -B`, restrict read permissions to the Nginx service, and keep the file out of source control. Use the real HTTPS origin in both the app and worker. App login and staff MFA apply after the ingress challenge. [Nginx Basic Authentication](https://nginx.org/en/docs/http/ngx_http_auth_basic_module.html)

| Needed before staging | Exact inputs or settings |
| --- | --- |
| Host and ingress | Provider/account, region, host/IP, deployment identity and its access, registry or artifact delivery method, DNS authority, pilot FQDN in `APP_ORIGIN`, certificate issuer/renewal, approved evaluator list or SSO group, and operator responsible for removing access. |
| PostgreSQL and recovery | Host/port, database and TLS trust chain if managed, runtime credentials in `DATABASE_URL` or `.secrets/app_database_url`, separate migration credentials in `DIRECT_DATABASE_URL` or `.secrets/migrate_database_url`, `.secrets/postgres_password` for the bundled database, and encrypted backup destination, retention and restore owner. |
| Mail | SMTP hostname, port, TLS policy, username and password in `AUTH_SMTP_URL` or `.secrets/auth_smtp_url`, a verified sending identity in `AUTH_MAIL_FROM`, ownership of sender DNS records, and a real test recipient. |
| App and scanner | Per-environment `API_CURSOR_SECRET` and `AUTH_ENCRYPTION_KEY` or matching Compose secret files, `PDF_CLAMAV_HOST` and `PDF_CLAMAV_PORT` for an internal service (Compose uses `scanner:3310`), named initial administrator, monitor destination and an incident contact. |
| Optional provider search and OAuth | `OPENALEX_API_KEY`, `CROSSREF_MAILTO`, written Semantic Scholar redistribution/internal-use approval before setting `SEMANTIC_SCHOLAR_AUTHORIZED=1` and `SEMANTIC_SCHOLAR_API_KEY`, and `ORCID_MODE`, `ORCID_CLIENT_ID`, `ORCID_CLIENT_SECRET` with the exact HTTPS callback `/api/v1/me/orcid/callback`. |
| Optional DOI deposit | Institutional approval, authorized prefix and repository account for `DATACITE_MODE`, `DATACITE_REPOSITORY`, `DATACITE_PASSWORD`, `DATACITE_PREFIX`, and `DATACITE_PUBLISHER`. Keep disabled during the pilot unless sandbox validation and production authorization are separately approved. |

Provision secrets through the operator's secret manager or the Compose files described above. Run `docker compose config --quiet`, deploy migrations before app startup, run `nginx -t`, and reload the ingress. Before inviting evaluators, confirm unauthenticated requests to a page, static asset, health route, catalog API and known document path receive the ingress challenge. With an approved identity, confirm the same routes reach the application and unauthenticated member APIs still enforce app login. Confirm port 3000 and all data services are unreachable externally. Run the HTTPS journey, deliver a real verification email and enroll an administrator with real MFA. Confirm ClamAV health, a backup restore, and the on-call contact before enabling uploads. Record those results in [Production readiness](PRODUCTION_READINESS.md).

## Migrations and rollback

Take a backup before schema changes. Run `npm run db:migrate` with the migration connection from a trusted release process. The migration can create the PostgreSQL `pg_trgm` extension, so provision required extension privileges once. Never seed a live database with development fixtures. Run the migration check and integration suites on a staging copy before promotion. Use a compatible previous app image for application rollbacks. For incompatible data changes, restore to a **new** database or apply a reviewed forward fix.

## Backup and recovery

Use encrypted daily database backups, continuous WAL archiving or a provider-managed point-in-time recovery service. Back up roles, the auth encryption key, and recovery configuration through separate protected channels. PostgreSQL contains document bytes, account information, reading history and collections. Limit backup access accordingly.

For a Compose snapshot, run `pg_dump -Fc` inside the database container and copy the resulting file out using `docker compose cp`. Avoid shell conversions of binary files. Verify integrity and retention, then periodically restore to a fresh isolated database with `pg_restore --no-owner`. Confirm catalog, login/MFA, document retrieval and collection integrity after the restore. Set recovery point and recovery time objectives with the operator and record the measured restore duration.
