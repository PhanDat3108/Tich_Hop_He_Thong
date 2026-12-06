#!/usr/bin/env bash
set -Eeuo pipefail
cd "$(dirname "$0")/.."
for service in academic finance; do
  docker compose exec -T "${service}-db" psql -X -v ON_ERROR_STOP=1 \
    -U "${service}_owner" -d "${service}_db" -f - < "tests/${service}.sql"

  case "$service" in
    academic) view=app.student_profiles; table=app.students ;;
    finance)  view=app.tuition_details; table=app.tuition_fees ;;
  esac
  docker compose exec -T "${service}-db" sh -c \
    'PGPASSWORD="$APP_PASSWORD" exec psql -X -h 127.0.0.1 -U "$APP_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1' <<SQL
BEGIN;
SELECT * FROM $view LIMIT 0;
DO \$\$ BEGIN
  BEGIN
    UPDATE $table SET student_id=student_id WHERE false;
    RAISE EXCEPTION 'Application role can update $table';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    CREATE TABLE public.must_not_create(id int);
    RAISE EXCEPTION 'Application role can create tables';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END \$\$;
ROLLBACK;
SQL
  echo "PASS $service application role: reads $view and cannot UPDATE/CREATE"
done
# Cross-database business reference check, performed by test tooling, not by Portal/API runtime.
python3 - <<'PYCHECK'
import subprocess
def rows(service,sql):
 return set(subprocess.check_output(['docker','compose','exec','-T',service+'-db','psql','-X','-U',service+'_owner','-d',service+'_db','-Atc',sql],text=True).splitlines())
assert rows('finance','SELECT DISTINCT student_id FROM app.tuition_fees') <= rows('academic','SELECT student_id FROM app.students'), 'Orphan student IDs in finance seed'
print('PASS seed student IDs match Academic')
PYCHECK
