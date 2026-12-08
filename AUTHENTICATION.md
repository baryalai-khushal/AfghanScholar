# AfghanScholar authentication

## Run locally

Apply all migrations with `npm run db:migrate`. Set `DATABASE_URL`, `APP_ORIGIN`, `AUTH_ENCRYPTION_KEY`, `AUTH_SMTP_URL`, and `AUTH_MAIL_FROM` using [.env.example](.env.example). Generate the 32-byte hex key with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. The web and mail worker need the same key. Keep it in the deployment secret store and use HTTPS for the production origin.

Run `npm run dev` for the web application and `npm run auth:mail` as a separate long-lived process. For local development, point SMTP at a mail catcher you control. For production, configure an authenticated SMTP relay that accepts the sender address. The worker claims jobs with leases, retries temporary failures, and prunes expired authentication data. The documented SMTP setup uses verified TLS in production. Disable link rewriting or click tracking for transactional authentication mail.

## Accounts and roles

| Role | Access |
| --- | --- |
| Visitor | Public discovery, registration and recovery. |
| Student | Own account, saved works and reading history. |
| Researcher | Student capabilities plus an owned researcher profile, private until explicitly published. |
| Administrator | A trusted platform grant with TOTP authentication. Administrative pages and permissions check the live grant. |

Registration starts with an email link. The recipient sets their password and chooses Student or Researcher after proving control of the mailbox. The account settings page supports display name editing and logout. The verified email is the account identifier. Researcher profiles support full name, biography, university and department, interests, ORCID, publication links, and academic links. Self-reported fields are labelled and do not establish ownership of indexed works or verify the ORCID account.

To provision an administrator, first complete registration for that account. In a private interactive terminal, set `AUTH_ADMIN_EMAIL` and run `npm run auth:enroll-admin`. Import the displayed provisioning URI into the administrator’s authenticator. Treat the URI as a secret. For operator-assisted recovery, set `AUTH_ROTATE_ADMIN_TOTP=1` and repeat. Enrollment and rotation revoke open sessions. Self-registration cannot grant staff privileges.

## Security and API

Passwords use versioned, randomly salted scrypt hashes. Verification and reset links are purpose-bound, expiring and single-use. Reset revokes all existing sessions. Sign-in rotates the current session and issues a Secure, HttpOnly, SameSite=Lax host-only cookie. Session tokens and link tokens are stored as digests. The mail outbox and authenticator secrets are encrypted with AES-GCM. Public auth writes require the configured Origin. Authenticated writes also require the existing CSRF token. PostgreSQL enforces rate limits across instances. Apply per-client limits at ingress and prevent logging of request bodies, cookies, and authentication links.

The UI is localized at `/[locale]/auth/login`, `register`, `verify`, `forgot`, and `reset`. Matching JSON POST endpoints are at `/api/v1/auth/{action}`. Authenticated APIs include `GET /api/v1/me`, `PUT /api/v1/me/profile`, `GET/PUT /api/v1/me/researcher-profile`, and `DELETE /api/v1/auth/session`. Bookmarks are scoped to the signed-in account and backed by PostgreSQL. Earlier browser-only preview bookmarks are not imported.

Run `npm run auth:test` with `TEST_DATABASE_URL` pointing at a migrated, disposable PostgreSQL database ending in `_test`. The suite exercises the real API handlers and captures verification and recovery messages through an injected test mail sender.
