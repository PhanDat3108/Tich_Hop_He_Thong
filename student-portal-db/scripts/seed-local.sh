#!/usr/bin/env bash
set -Eeuo pipefail
cd "$(dirname "$0")/.."
for service in academic finance; do
 docker compose exec -T "${service}-db" sh -c 'psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f /project-db/002_seed.sql'
done
