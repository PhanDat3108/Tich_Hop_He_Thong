import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { parseEnv } from 'node:util';
const root=new URL('../',import.meta.url);
const dbConfig=new URL('../../student-portal-db/.env',import.meta.url);
let values;
try {values=parseEnv(readFileSync(dbConfig,'utf8'));} catch {console.error('Run student-portal-db/scripts/setup-local.sh first, with both projects as sibling folders.');process.exit(1);}
for (const [service,port,dbPort] of [['academic',3001,55431],['finance',3002,55432]]) {
 const key=service.toUpperCase();
 if(!values[`${key}_APP_PASSWORD`])throw new Error('Missing database app password');
 const dest=new URL(`${service}-api/config/.env.local`,root);
 if(existsSync(dest)){console.log(`${service}: existing config kept`);continue;}
 const url=`postgresql://${service}_app:${encodeURIComponent(values[`${key}_APP_PASSWORD`])}@127.0.0.1:${values[`${key}_PORT`]||dbPort}/${service}_db`;
 writeFileSync(dest,`PORT=${port}\nHOST=127.0.0.1\nDATABASE_URL=${url}\nDB_SSL=disable\nDB_CONNECT_TIMEOUT_MS=3000\nDB_QUERY_TIMEOUT_MS=3000\n`,{mode:0o600,flag:'wx'});
 console.log(`${service}: created private local configuration`);
}
