#!/usr/bin/env bash
set -Eeuo pipefail
cd "$(dirname "$0")/.."
[ "${1:-}" = "--confirm-local-demo-reset" ] || { echo 'Deletes local demo rows only. Run: bash scripts/reset-local.sh --confirm-local-demo-reset'; exit 1; }
docker compose exec -T academic-db psql -X -v ON_ERROR_STOP=1 -U academic_owner -d academic_db -c 'TRUNCATE app.students, app.classes, app.majors;'
docker compose exec -T finance-db psql -X -v ON_ERROR_STOP=1 -U finance_owner -d finance_db -c 'TRUNCATE app.tuition_fees, app.semesters;'
bash scripts/seed-local.sh
bash scripts/verify-local.sh
