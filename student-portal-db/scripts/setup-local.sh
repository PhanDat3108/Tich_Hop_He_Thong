#!/usr/bin/env bash
set -Eeuo pipefail
cd "$(dirname "$0")/.."
if [ ! -f .env ]; then
  python3 - <<'PYGEN'
from pathlib import Path
import secrets, os
lines=['ACADEMIC_PORT=55431','FINANCE_PORT=55432']
for name in ['ACADEMIC_OWNER_PASSWORD','ACADEMIC_APP_PASSWORD','FINANCE_OWNER_PASSWORD','FINANCE_APP_PASSWORD']:
    lines.append(name+'='+secrets.token_hex(24))
fd=os.open('.env',os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
with os.fdopen(fd,'w') as f:f.write('\n'.join(lines)+'\n')
PYGEN
fi
docker compose up -d --wait --wait-timeout 180
# SQL init runs only for new volumes. Create restricted API roles afterwards.
for service in academic finance; do
 docker compose exec -T "${service}-db" sh -c 'psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v app_user="$APP_USER" -v app_password="$APP_PASSWORD" -f /project-db/003_reader.sql'
done
bash scripts/verify-local.sh
