import pg from 'pg';
import { readFileSync } from 'node:fs';
import { loadConfig } from './config.js';
import { createApp } from './app.js';
export async function start(service, directory) {
  let config;
  try { config = loadConfig(service, process.argv[2] || 'deploy', directory); }
  catch (err) { console.error('Configuration error:',err.message); process.exitCode=1; return; }
  const pool = new pg.Pool(config.pool);
  pool.on('error', () => console.error(JSON.stringify({service,error:'IDLE_DATABASE_CONNECTION_ERROR'})));
  const app = createApp({ service, db:pool, sql:readFileSync(new URL('src/query.sql',directory),'utf8') });
  const server = app.listen(config.port,config.host,() => console.log(JSON.stringify({
    service,mode:config.mode,host:config.host,port:config.port,database:config.database})));
  server.on('error', async (err) => {console.error('Server error:',err.code); await pool.end(); process.exitCode=1;});
  let stopping=false;
  const shutdown=()=>{
    if(stopping)return;stopping=true;
    const timer=setTimeout(()=>process.exit(1),10000);timer.unref();
    server.close(async()=>{await pool.end();clearTimeout(timer);});
  };
  process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown);
}
