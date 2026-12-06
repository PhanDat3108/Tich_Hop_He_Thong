#!/usr/bin/env bash
set -Eeuo pipefail
cd "$(dirname "$0")/.."
command -v psql >/dev/null || { echo 'Install PostgreSQL psql client first.'; exit 1; }
: "${ACADEMIC_ADMIN_URL:?Set environment variable}"
: "${FINANCE_ADMIN_URL:?Set environment variable}"
: "${ACADEMIC_APP_PASSWORD:?Set environment variable}"
: "${FINANCE_APP_PASSWORD:?Set environment variable}"
[[ "$ACADEMIC_ADMIN_URL" != "$FINANCE_ADMIN_URL" ]] || { echo 'Two distinct databases are required'; exit 1; }
[[ "${1:-}" = "--initialize-empty-databases" ]] || { echo 'Usage: setup-online.sh --initialize-empty-databases [--seed-demo]'; exit 1; }
# Preflight BOTH before applying either. No reset/drop; schema must not exist.
for service in academic finance; do
 if [[ "$service" = academic ]]; then url="$ACADEMIC_ADMIN_URL"; else url="$FINANCE_ADMIN_URL"; fi
 exists=$(PGDATABASE="$url" psql -X -v ON_ERROR_STOP=1 -Atc "SELECT count(*) FROM pg_namespace WHERE nspname='app'")
 [[ "$exists" = 0 ]] || { echo "$service: app schema exists; use a migration, do not reinitialize."; exit 1; }
done
for service in academic finance; do
 if [[ "$service" = academic ]]; then url="$ACADEMIC_ADMIN_URL"; pass="$ACADEMIC_APP_PASSWORD"; else url="$FINANCE_ADMIN_URL"; pass="$FINANCE_APP_PASSWORD"; fi
 PGDATABASE="$url" psql -X -v ON_ERROR_STOP=1 -f "$service/001_schema.sql"
 if [[ "${2:-}" = --seed-demo ]]; then PGDATABASE="$url" psql -X -v ON_ERROR_STOP=1 --single-transaction -f "$service/002_seed.sql"; fi
 PGDATABASE="$url" psql -X -v ON_ERROR_STOP=1 -v app_user="${service}_app" -v app_password="$pass" -f "$service/003_reader.sql"
 echo "Initialized $service. Configure its API with the app role, NOT admin credentials."
done
