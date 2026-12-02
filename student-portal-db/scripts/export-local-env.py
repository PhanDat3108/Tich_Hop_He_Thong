#!/usr/bin/env python3
"""Write local API connection files without printing passwords."""
from pathlib import Path
from urllib.parse import quote
import os
root=Path(__file__).resolve().parents[1]
config=dict(line.split('=',1) for line in (root/'.env').read_text().splitlines() if line and not line.startswith('#'))
for service,default_port in [('academic','55431'),('finance','55432')]:
    prefix=service.upper()
    password=quote(config[prefix+'_APP_PASSWORD'],safe='')
    port=config.get(prefix+'_PORT',default_port)
    target=root/('.env.'+service+'.local')
    fd=os.open(target,os.O_WRONLY|os.O_CREAT|os.O_TRUNC,0o600)
    with os.fdopen(fd,'w') as f:
        f.write(f'DATABASE_URL=postgresql://{service}_app:{password}@127.0.0.1:{port}/{service}_db\n')
    print(f'Created {target.name} (private; do not commit/share)')
