import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createApp,safeVnd} from '../shared/app.js';
import {loadConfig} from '../shared/config.js';
async function fixture(t,service,query,sql='PARAMETERIZED SQL') {
 const server=createApp({service,db:{query},sql,logger:()=>{}}).listen(0,'127.0.0.1');
 await once(server,'listening');t.after(()=>new Promise(resolve=>server.close(resolve)));
 return `http://127.0.0.1:${server.address().port}`;
}
test('invalid ID rejected without DB call',async t=>{
 let calls=0;const base=await fixture(t,'academic',async()=>{calls++;return {rows:[]};});
 const r=await fetch(base+'/api/students/abc!');assert.equal(r.status,400);assert.equal(calls,0);
});
test('normalizes ID and propagates safe request ID',async t=>{
 const base=await fixture(t,'academic',async(sql,args)=>{assert.deepEqual(args,['SV001']);return {rows:[{student_id:'SV001'}]};});
 const r=await fetch(base+'/api/students/%20sv001%20',{headers:{'X-Request-ID':'test-123'}});
 assert.equal(r.status,200);assert.equal(r.headers.get('X-Request-ID'),'test-123');
});
test('missing Academic student is 404',async t=>{
 const base=await fixture(t,'academic',async()=>({rows:[]}));
 const r=await fetch(base+'/api/students/SV999');assert.equal(r.status,404);assert.equal((await r.json()).error.code,'STUDENT_NOT_FOUND');
});
test('DB failure not leaked or mistaken for no data',async t=>{
 const base=await fixture(t,'finance',async()=>{throw new Error('secret-password host internal');});
 const r=await fetch(base+'/api/students/SV001/tuition');assert.equal(r.status,503);
 assert.equal((await r.json()).error.code,'DATABASE_UNAVAILABLE');
});
test('statement timeout is identified',async t=>{
 const base=await fixture(t,'academic',async()=>{throw Object.assign(new Error('cancel'),{code:'57014'});});
 const r=await fetch(base+'/api/students/SV001');assert.equal(r.status,503);assert.equal((await r.json()).error.code,'DATABASE_TIMEOUT');
});
test('finance empty result is a valid empty list',async t=>{
 const base=await fixture(t,'finance',async()=>({rows:[{student_id:'SV005',items:[],total_remaining:'0'}]}));
 const r=await fetch(base+'/api/students/SV005/tuition');assert.equal(r.status,200);assert.deepEqual(await r.json(),{student_id:'SV005',currency:'VND',items:[],total_remaining:0});
});
test('unsafe monetary values cannot silently round',()=>{
 assert.equal(safeVnd('5000000'),5000000);
 for(const x of ['9007199254740993','1.5','-1','abc',null])assert.throws(()=>safeVnd(x));
});
test('invalid money result produces controlled 500',async t=>{
 const base=await fixture(t,'finance',async()=>({rows:[{student_id:'SV001',items:[],total_remaining:'9007199254740993'}]}));
 assert.equal((await fetch(base+'/api/students/SV001/tuition')).status,500);
});
test('health is separate from database readiness',async t=>{
 const base=await fixture(t,'academic',async()=>{throw new Error('offline');});
 assert.equal((await fetch(base+'/health')).status,200);assert.equal((await fetch(base+'/ready')).status,503);
 assert.equal((await fetch(base+'/no-such-route')).status,404);
});
test('readiness plans the real service query with the API role',async t=>{
 const statement='SELECT student_id, full_name FROM app.student_profiles WHERE student_id = $1';
 let readinessSql;
 let readinessArgs;
 const base=await fixture(t,'academic',async(sql,args)=>{
  readinessSql=sql;
  readinessArgs=args;
  return {rows:[]};
 },statement);
 const response=await fetch(base+'/ready');
 assert.equal(response.status,200);
 assert.equal(readinessSql,'EXPLAIN '+statement);
 assert.deepEqual(readinessArgs,['SV001']);
});
test('explicit environment selection and secure remote TLS',()=>{
 const dir=mkdtempSync(join(tmpdir(),'portal-api-test-'));mkdirSync(join(dir,'config'));
 const url=pathToFileURL(dir+'/');const old=process.env.DATABASE_URL;
 try {
  process.env.DATABASE_URL='postgresql://wrong:wrong@wrong/wrong';
  writeFileSync(join(dir,'config/.env.local'),'DATABASE_URL=postgresql://a:b@127.0.0.1/academic_db\n');
  assert.equal(loadConfig('academic','local',url).database,'academic_db');
  assert.throws(()=>loadConfig('academic','remote-db',url),/Missing/);
  writeFileSync(join(dir,'config/.env.remote-db'),'DATABASE_URL=postgresql://a:b@example.com/academic_db\nDB_SSL=disable');
  assert.throws(()=>loadConfig('academic','remote-db',url),/requires/);
  writeFileSync(join(dir,'config/.env.remote-db'),'DATABASE_URL=postgresql://a:b@example.com/academic_db\nDB_SSL=verify');
  assert.equal(loadConfig('academic','remote-db',url).pool.ssl.rejectUnauthorized,true);
 } finally {if(old===undefined)delete process.env.DATABASE_URL;else process.env.DATABASE_URL=old;rmSync(dir,{recursive:true});}
});
