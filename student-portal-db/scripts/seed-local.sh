#!/usr/bin/env bash
set -Eeuo pipefail
cd "$(dirname "$0")/.."
for service in academic finance; do
 docker compose exec -T "${service}-db" psql -X -v ON_ERROR_STOP=1 --single-transaction -U "${service}_owner" -d "${service}_db" -f /project-db/002_seed.sql
done
