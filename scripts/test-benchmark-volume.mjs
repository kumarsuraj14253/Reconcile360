import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync,readFileSync} from 'node:fs';
import vm from 'node:vm';
import worker from '../dist/server/index.js';
const fixed=Date.now(); Date.now=()=>fixed;
const db=new DatabaseSync(':memory:');
for(const file of readdirSync(new URL('../drizzle/',import.meta.url)).filter(x=>x.endsWith('.sql')).sort())db.exec(readFileSync(new URL('../drizzle/'+file,import.meta.url),'utf8'));
function prepare(sql,args=[]){return {bind(...a){return prepare(sql,a)},all:async()=>({results:db.prepare(sql).all(...args)}),first:async()=>db.prepare(sql).get(...args),run:async()=>db.prepare(sql).run(...args)}}
const env={DB:{prepare,batch:async ss=>{db.exec('BEGIN');try{for(const s of ss)await s.run();db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}}}};
async function post(path,b){const r=await worker.fetch(new Request('http://localhost/api/workspace/'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)}),env),t=await r.text();assert.equal(r.status,200,t.slice(0,600));return JSON.parse(t)}
const snapshot=()=>post('live/pulse',{advance:false,gateway:'ALL'});
const a=await snapshot(),n=()=>db.prepare('SELECT COUNT(*) n FROM demo_live_payments').get().n;
assert.equal(a.benchmark_model.scheduled_payments_per_day,96);
assert(a.history.every(h=>h.metrics.total>=28*96));
const allDays=db.prepare("SELECT local_day,COUNT(*) n FROM demo_live_payments WHERE origin='benchmark-replay' GROUP BY local_day").all();
assert(allDays.length>=85);assert(allDays.every(d=>d.n===96));
const currentDay=new Date(a.as_of+19800000).toISOString().slice(0,10);
const old=db.prepare("SELECT payment_key,detail_json FROM demo_live_payments WHERE local_day=? AND origin='replay' LIMIT 1").get(currentDay);assert(old);
const existingCount=n();
// Model a pre-upgrade day: older rows remain; only the new version marker/rows are absent.
db.prepare("DELETE FROM demo_live_payments WHERE local_day=? AND origin='benchmark-replay'").run(currentDay);
db.prepare('DELETE FROM demo_live_seed_days WHERE local_day=?').run('benchmark-volume-v2:'+currentDay);
await snapshot();assert.equal(n(),existingCount);assert.deepEqual(db.prepare('SELECT payment_key,detail_json FROM demo_live_payments WHERE payment_key=?').get(old.payment_key),old);
await snapshot();assert.equal(n(),existingCount,'Repeated seeding must not duplicate records');
for(let i=0;i<18;i++)await post('live/pulse',{trigger:'refresh',gateway:'ALL'});
const b=await snapshot();
assert(b.current.total>a.current.total);
assert.deepEqual(b.stlm.metrics,a.stlm.metrics,'Historic baseline is not rewritten by live refresh');
assert.deepEqual(b.stbm.metrics,a.stbm.metrics,'Best month cohort remains fixed');
for(const p of [b.stlm,b.stbm]){
 const r=await post('explore',{source:'simulation',start:Date.parse(p.month+'-01T00:00:00+05:30'),end:p.as_of,cutoff:p.as_of,gateway:'ALL',status:'ALL'});
 assert.equal(r.total,p.metrics.total);assert.equal(r.stats.verified,p.metrics.verified);
}
assert.equal(db.prepare('SELECT COUNT(*) n FROM mapped_transactions').get().n,0);
const source=readFileSync(new URL('../workspace/live-dashboard.js',import.meta.url),'utf8');
const ctx=vm.createContext({dashNum:n=>String(n),dashMoney:n=>'INR '+n});
vm.runInContext(source.split('\n').find(l=>l.startsWith('function liveDelta(')),ctx);
assert.equal(vm.runInContext('liveDelta(51,1,false,1,"READY")',ctx),'+50 · low base');
assert.equal(vm.runInContext('liveDelta(51,0,false,0,"READY")',ctx),'+51 · zero base');
assert.equal(vm.runInContext('liveDelta(82,78,true,5,"rate")',ctx),'+4.0 pp');
assert.equal(vm.runInContext('liveDelta(120,100,false,100,"total")',ctx),'+20.0%');
console.log('PASS: 96 scheduled rows/day, dense three-month history, additive upgrade, idempotency, frozen historic snapshots after 18 refreshes, exact drilldowns and honest low-base delta labels.');
console.log(JSON.stringify({as_of:a.as_of,scheduled_days:allDays.length,scheduled_rows:allDays.reduce((k,d)=>k+d.n,0),current:a.current,stlm:a.stlm,stbm:a.stbm,post_refresh_current:b.current},null,2));
