import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync,readFileSync} from 'node:fs';
import worker from '../dist/server/index.js';
const db=new DatabaseSync(':memory:');for(const file of readdirSync(new URL('../drizzle/',import.meta.url)).filter(x=>x.endsWith('.sql')).sort())db.exec(readFileSync(new URL('../drizzle/'+file,import.meta.url),'utf8'));
function prepare(sql,args=[]){return {bind(...a){return prepare(sql,a)},all:async()=>({results:db.prepare(sql).all(...args)}),first:async()=>db.prepare(sql).get(...args),run:async()=>db.prepare(sql).run(...args)}}
const env={DB:{prepare,batch:async ss=>{db.exec('BEGIN');try{for(const s of ss)await s.run();db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}}}};
async function post(path,b){const r=await worker.fetch(new Request('http://localhost/api/workspace/'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)}),env),t=await r.text();assert.equal(r.status,200,t.slice(0,700));return JSON.parse(t)}
const snapshot=(b={})=>post('workflow',{source:'simulation',gateway:'ALL',advance:false,...b});
let s=await snapshot();
assert(s.records.length>0&&s.records.length<=30);
assert.equal(s.summary.total,s.records.length);
assert.equal(Object.values(s.summary.counts).reduce((a,b)=>a+b,0),s.records.length);
for(const row of s.records){
 const d=await post('live/detail',{payment_key:row.key});
 // No change in evidence availability during this deterministic test.
 assert.deepEqual(row.result.trace,d.record.result.trace);
 assert.equal(row.result.status,d.record.result.status);
 assert(s.events.some(e=>e.key===row.key&&e.phase==='initial'));
}
// All lifecycle activity is source-tagged, evaluated by the existing rules,
 // time-gated, and isolated from the imported lifecycle ledger.
 assert.equal(s.lifecycle_origin,'deterministic synthetic scenario evidence');
 for(const r of s.records){assert(r.tracks);assert(r.track_events.every(e=>Date.parse(e.event_time)<=s.as_of));assert(r.track_checks.every(c=>['PASS','FINDING','REVIEW'].includes(c.state)));}
 const observed=new Set(s.records.flatMap(r=>r.track_events.map(e=>e.track)));
 for(const track of ['capture','ledger','lender','closure','partner'])assert(observed.has(track),track);
 assert(s.events.some(e=>e.lifecycle&&e.track==='ledger'));
 assert.equal(db.prepare('SELECT COUNT(*) n FROM lifecycle_events').get().n,0);
 const count=()=>db.prepare('SELECT COUNT(*) AS n FROM demo_live_payments').get().n;
let n=count();await snapshot();assert.equal(count(),n);
s=await snapshot({advance:true,trigger:'refresh'});assert(count()>n);
const recent=db.prepare("SELECT * FROM demo_live_payments WHERE json_array_length(json_extract(detail_json,'$.settlements'))>0 AND received_at<=? ORDER BY received_at DESC LIMIT 1").get(Date.now());
assert(recent);
db.prepare('UPDATE demo_live_payments SET evidence_at=? WHERE payment_key=?').run(Date.now()+3600000,recent.payment_key);
s=await snapshot({selected:recent.payment_key});let row=s.records.find(x=>x.key===recent.payment_key)||s.pinned;
assert.equal(row.evidence_count,0);assert.equal(row.evidence_at,null);assert.deepEqual(row.result,row.initial);
db.prepare('UPDATE demo_live_payments SET evidence_at=? WHERE payment_key=?').run(Date.now()-1,recent.payment_key);
s=await snapshot({selected:recent.payment_key});row=s.records.find(x=>x.key===recent.payment_key)||s.pinned;assert(row.evidence_count>0);assert.deepEqual(row.result.trace,JSON.parse(recent.detail_json).record.result.trace);assert(s.events.some(e=>e.key===recent.payment_key&&e.kind==='Bank evidence received'));
const filtered=await snapshot({gateway:'Razorpay'});assert(filtered.records.every(r=>r.gateway==='Razorpay'));
const earliest=db.prepare('SELECT payment_key FROM demo_live_payments ORDER BY received_at ASC LIMIT 1').get().payment_key;
const pinned=await snapshot({selected:earliest});assert.equal(pinned.pinned.key,earliest);assert.equal(pinned.summary.total,pinned.records.length);
 const older=db.prepare("SELECT payment_key FROM demo_live_payments WHERE final_status='READY' ORDER BY received_at ASC LIMIT 100").all();
 let refundSeen=false;
 for(const o of older){const q=await snapshot({selected:o.payment_key}),r=q.pinned||q.records.find(x=>x.key===o.payment_key);if(r.track_events.some(e=>e.event_type==='REFUND')){refundSeen=true;assert(r.track_events.some(e=>e.event_type==='REFUND'&&e.status==='CREDITED'||e.event_type==='REFUND'&&e.status==='ACTION_REQUIRED'));break}}
 assert(refundSeen,'historical simulated refunds');
 
let up=await snapshot({source:'uploaded'});assert.equal(up.total,0);assert.equal(up.events.length,0);assert.equal(db.prepare('SELECT COUNT(*) n FROM import_batches').get().n,0);
async function sample(name){const r=await worker.fetch(new Request('http://localhost/api/workspace/sample/'+name),env);assert.equal(r.status,200);return r.text()}
async function imp(kind,csv){const filename='workflow-test.csv',p=await post('import',{kind,csv,filename});return post('import',{kind,csv,filename,signature:p.signature,commit:true})}
const csv=await sample('lifecycle-transactions');const eventcsv=await sample('lifecycle');await imp('transactions',csv);await imp('lifecycle',eventcsv);
up=await snapshot({source:'uploaded'});assert.equal(up.total,7);assert(up.records.every(r=>r.origin==='file'));const normal=up.records.find(r=>r.id==='pay_LIFE_NORMAL');assert.equal(normal.tracks.closure.status,'COMPLETED');assert(normal.track_events.some(e=>e.track==='closure'));assert(up.events.some(e=>e.lifecycle));assert(up.records.every(r=>!r.initial));
await imp('transactions',csv);up=await snapshot({source:'uploaded'});assert.equal(up.summary.counts.SKIPPED,7);
const h=csv.split(/\r?\n/)[0];await imp('transactions',h+'\n'+h.split(',').map((_,i)=>i===0?'pay_WF_BAD':'').join(',')+'\n');up=await snapshot({source:'uploaded'});
assert(up.summary.counts.REJECTED>0,'rejected record appears in intake branch');assert(up.records.some(r=>r.result.status==='REJECTED'&&r.result.trace.intake.state==='error'));
const html=await (await worker.fetch(new Request('http://localhost/'),env)).text();for(const key of ['wf-stage','wf-event','wf-latest','wf-life-card','wf-node','Live workflow'])assert(html.includes(key),key);
console.log('PASS: workflow control state matches stored engine; evidence arrival; fresh pulse; read-only polling; source isolation; gateway filters; pinned historical payment; imported lifecycle tracks; skipped and rejected intake; UI assembly.');
