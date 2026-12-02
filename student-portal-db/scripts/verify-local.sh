#!/usr/bin/env bash
set -Eeuo pipefail
cd "$(dirname "$0")/.."
for service in academic finance; do
 docker compose exec -T "${service}-db" psql -X -v ON_ERROR_STOP=1 -U "${service}_owner" -d "${service}_db" < "tests/${service}.sql"
 docker compose exec -T "${service}-db" sh -c 'PGPASSWORD="$APP_PASSWORD" psql -X -h 127.0.0.1 -U "$APP_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM information_schema.views WHERE table_schema='"'"'app'"'"';"'
 table=students; [ "$service" = finance ] && table=tuition_fees
 if docker compose exec -T "${service}-db" sh -c 'PGPASSWORD="$APP_PASSWORD" psql -X -h 127.0.0.1 -U "$APP_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -c "$1"' sh "UPDATE app.$table SET student_id=student_id WHERE false;" > /dev/null 2>&1; then
  echo "FAIL: app user can write"; exit 1
 fi
 if docker compose exec -T "${service}-db" sh -c 'PGPASSWORD="$APP_PASSWORD" psql -X -h 127.0.0.1 -U "$APP_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -c "CREATE TABLE public.must_not_create(id int);"' > /dev/null 2>&1; then
  echo "FAIL: app user can create tables"; exit 1
 fi
 echo "PASS $service application role: authenticates and cannot UPDATE/CREATE"
done
# Cross-database business reference check, performed by test tooling, not by Portal/API runtime.
python3 - <<'PYCHECK'
import subprocess
def rows(service,sql):
 return set(subprocess.check_output(['docker','compose','exec','-T',service+'-db','psql','-X','-U',service+'_owner','-d',service+'_db','-Atc',sql],text=True).splitlines())
assert rows('finance','SELECT DISTINCT student_id FROM app.tuition_fees') <= rows('academic','SELECT student_id FROM app.students'), 'Orphan student IDs in finance seed'
print('PASS seed student IDs match Academic')
PYCHECK
