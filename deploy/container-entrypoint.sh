#!/bin/sh
set -eu
if [ -n "${DATABASE_URL_FILE:-}" ]; then export DATABASE_URL="$(cat "$DATABASE_URL_FILE")"; fi
if [ -n "${AUTH_ENCRYPTION_KEY_FILE:-}" ]; then export AUTH_ENCRYPTION_KEY="$(cat "$AUTH_ENCRYPTION_KEY_FILE")"; fi
if [ -n "${API_CURSOR_SECRET_FILE:-}" ]; then export API_CURSOR_SECRET="$(cat "$API_CURSOR_SECRET_FILE")"; fi
if [ -n "${AUTH_SMTP_URL_FILE:-}" ]; then export AUTH_SMTP_URL="$(cat "$AUTH_SMTP_URL_FILE")"; fi
node /app/deploy/check-config.mjs
exec "$@"
