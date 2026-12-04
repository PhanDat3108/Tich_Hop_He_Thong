import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import net from 'node:net';
import pg from 'pg';
import {loadConfig} from '../shared/config.js';
import {createApp} from '../shared/app.js';
for(const service of ['academic','finance']) {
 test(`${service}: real PostgreSQL, seed data and read-only role`,async t=>{
  const directory=new URL(`../${service}-api/`,import.meta.url);
  const config=loadConfig(service,'local',directory);
  const pool=new pg.Pool(config.pool);
  const app=createApp({service,db:pool,sql:readFileSync(new URL('src/query.sql',directory),'utf8'),logger:()=>{}});
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(async()=>{await new Promise(r=>server.close(r));await pool.end();});
  const base=`http://127.0.0.1:${server.address().port}`;
  assert.equal((await fetch(base+'/ready')).status,200);
  if(service==='academic') {
   const r=await fetch(base+'/api/students/SV001');assert.equal(r.status,200);assert.equal((await r.json()).full_name,'Nguyễn Văn An');
   assert.equal((await fetch(base+'/api/students/SV500')).status,200);
   assert.equal((await fetch(base+'/api/students/SV999')).status,404);
   assert.equal(Number((await pool.query('SELECT count(*) FROM app.students')).rows[0].count),500);
  } else {
   for(const [id,total] of [['SV001',5000000],['SV002',0],['SV004',13000000],['SV005',0]]) {
    const r=await fetch(base+`/api/students/${id}/tuition`);assert.equal(r.status,200);const body=await r.json();
    assert.equal(body.total_remaining,total);assert.equal(body.items.reduce((a,x)=>a+x.remaining,0),total);
    if(id==='SV005')assert.deepEqual(body.items,[]);
   }
   const empty=await (await fetch(base+'/api/students/SV999/tuition')).json();assert.deepEqual(empty.items,[]);
   assert.equal(Number((await pool.query('SELECT count(*) FROM app.tuition_fees')).rows[0].count),599);
  }
  await assert.rejects(pool.query(`UPDATE app.${service==='academic'?'students':'tuition_fees'} SET student_id=student_id WHERE false`),{code:'42501'});
 });
}
test('real unreachable database produces 503, not empty fees',async t=>{
 const pool=new pg.Pool({host:'127.0.0.1',port:1,user:'none',password:'none',database:'none',connectionTimeoutMillis:300});
 const server=createApp({service:'finance',db:pool,sql:'SELECT 1',logger:()=>{}}).listen(0,'127.0.0.1');
 await once(server,'listening');t.after(async()=>{await new Promise(r=>server.close(r));await pool.end();});
 const r=await fetch(`http://127.0.0.1:${server.address().port}/api/students/SV001/tuition`);
 assert.equal(r.status,503);assert.equal((await r.json()).error.code,'DATABASE_UNAVAILABLE');
});

test('Finance times out on a lost DB reply and recovers on a fresh connection', async (t) => {
  const directory = new URL('../finance-api/', import.meta.url);
  const config = loadConfig('finance', 'local', directory);
  const database = new URL(config.pool.connectionString);
  const sockets = new Set();
  let dbSocket;
  const proxy = net.createServer((client) => {
    const upstream = net.connect(Number(database.port || 5432), database.hostname);
    dbSocket = upstream;
    for (const [socket, peer] of [[client, upstream], [upstream, client]]) {
      sockets.add(socket);
      socket.on('error', () => peer.destroy());
      socket.on('close', () => {
        sockets.delete(socket);
        peer.destroy();
      });
      socket.pipe(peer);
    }
  }).listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  const proxyUrl = new URL(database);
  proxyUrl.hostname = '127.0.0.1';
  proxyUrl.port = String(proxy.address().port);
  const pool = new pg.Pool({ ...config.pool, connectionString: proxyUrl.href, max: 1 });
  const sql = readFileSync(new URL('src/query.sql', directory), 'utf8');
  const server = createApp({ service: 'finance', db: pool, sql, logger: () => {} }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    for (const socket of sockets) socket.destroy();
    server.closeAllConnections();
    await Promise.all([pool.end(), new Promise(r => proxy.close(r)), new Promise(r => server.close(r))]);
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  const tuition = base + '/api/students/SV001/tuition';
  assert.equal((await fetch(base + '/ready')).status, 200);
  const firstConnection = dbSocket;
  // Keep TCP open and withhold all DB replies on this already authenticated connection.
  firstConnection.pause();
  assert.equal((await fetch(base + '/health')).status, 200);
  const timeout = await fetch(tuition, { signal: AbortSignal.timeout(config.pool.statement_timeout + 2000) });
  assert.equal(timeout.status, 503);
  assert.equal((await timeout.json()).error.code, 'DATABASE_TIMEOUT');

  const restored = await fetch(tuition, { signal: AbortSignal.timeout(5000) });
  assert.equal(restored.status, 200);
  assert.equal((await restored.json()).total_remaining, 5000000);
  assert.notEqual(dbSocket, firstConnection);
});
