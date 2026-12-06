#!/usr/bin/env bash
set -Eeuo pipefail
cd "$(dirname "$0")/.."
[ "${1:-}" = "--confirm-local-demo-reset" ] || { echo 'Deletes local demo rows only. Run: bash scripts/reset-local.sh --confirm-local-demo-reset'; exit 1; }

reset_database() {
  local service=$1 finish=$2 tables
  case "$service" in
    academic) tables='app.students, app.classes, app.majors' ;;
    finance)  tables='app.tuition_fees, app.semesters' ;;
  esac
  docker compose exec -T "${service}-db" psql -X -v ON_ERROR_STOP=1 -v inside_reset=1 \
    -U "${service}_owner" -d "${service}_db" \
    -c BEGIN -c "TRUNCATE $tables" -f /project-db/002_seed.sql \
    -f - -c "$finish" < "tests/${service}.sql"
}

# Rehearse both resets before committing either one. Each connection rolls back on error.
for service in academic finance; do
  reset_database "$service" ROLLBACK
done
for service in academic finance; do
  reset_database "$service" COMMIT
done
bash scripts/verify-local.sh
