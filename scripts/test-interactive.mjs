import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync,readFileSync} from 'node:fs';
import worker from '../dist/server/index.js';
const db=new DatabaseSync(':memory:');for(const file of readdirSync(new URL('../drizzle/',import.meta.url)).filter(x=>x.endsWith('.sql')).sort())db.exec(readFileSync(new URL('../drizzle/'+file,import.meta.url),'utf8'));
function prepare(sql,args=[]){return {bind(...a){return prepare(sql,a)},all:async()=>({results:db.prepare(sql).all(...args)}),first:async()=>db.prepare(sql).get(...args),run:async()=>db.prepare(sql).run(...args)}}
const env={DB:{prepare,batch:async ss=>{db.exec('BEGIN');try{for(const s of ss)await s.run();db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}}}};
async function post(path,b){const r=await worker.fetch(new Request('http://localhost/api/workspace/'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)}),env),t=await r.text();assert.equal(r.status,200,t.slice(0,700));return JSON.parse(t)}
const s=await post('live/pulse',{trigger:'open',gateway:'ALL'}),start=m=>Date.parse(m+'-01T00:00:00+05:30'),pick=(month,t,opts={})=>({source:'simulation',start:start(month),end:t,cutoff:t,gateway:'ALL',status:'ALL',...opts});
const specs=[['current',s.month,s.as_of,s.current],['STLM',s.stlm.month,s.stlm.as_of,s.stlm.metrics],['STBM',s.stbm.month,s.stbm.as_of,s.stbm.metrics]];
for(const [name,m,t,expected] of specs){
 const b=pick(m,t),r=await post('explore',b);assert(expected.total>0,name+' baseline data');assert.equal(r.total,expected.total,name);assert.equal(r.stats.gross,expected.gross,name);assert.equal(r.stats.verified,expected.verified,name);assert.equal(r.cohort.rate,expected.rate,name);
 for(const status of Object.keys(expected.counts)){const q=await post('explore',{...b,status});assert.equal(q.total,expected.counts[status],name+' '+status);assert(q.evidence.every(x=>x.status===status));}
 const ready=await post('explore',{...b,status:'READY'});assert.equal(ready.stats.gross,expected.verified);
 const eligible=await post('explore',{...b,status:'ELIGIBLE'});assert.equal(eligible.total,expected.eligible);assert.equal(eligible.cohort.rate,expected.rate);
 const chartKey=name==='current'?'current':name.toLowerCase(),point=s.series[chartKey][0],pt=await post('explore',{...b,end:Math.min(t,b.start+86400000-1),status:'READY'});assert.equal(pt.stats.gross,point.verified,name+' chart point');
 if(r.evidence.length){const first=r.evidence[0],q=await post('explore',{...b,query:first.id});assert.equal(q.matched,1);assert.equal(q.evidence[0].id,first.id);assert.equal(q.total,expected.total)}
 console.log(name,expected.total,expected.gross,expected.verified,expected.rate);
}
for(const g of s.gateways){const r=await post('explore',pick(s.month,s.as_of,{gateway:g.name}));assert.equal(r.total,g.total);assert.equal(r.stats.gross,g.gross)}
const history=s.history;assert.equal(s.stbm.full_month_verified,Math.max(...history.map(h=>h.metrics.verified)));const count=db.prepare('SELECT COUNT(*) c FROM demo_live_payments').get().c;await post('live/pulse',{advance:false,gateway:'ALL'});assert.equal(db.prepare('SELECT COUNT(*) c FROM demo_live_payments').get().c,count,'seed idempotency');
const a=await post('explore',{source:'uploaded',status:'ALL',gateway:'ALL'});assert.equal(a.total,0,'independent file ledger');assert.equal(db.prepare('SELECT COUNT(*) c FROM import_batches').get().c,0);
const html=await (await worker.fetch(new Request('http://localhost/'),env)).text();for(const p of ['vizMark','vizGatewayChart','vizMapping','vizImport','vizLife','viz-flow','live-chart-metric','viz-benchmark-history','renderEvidenceDetail'])assert(html.includes(p),p+' assembled');
console.log('PASS: current, STLM and STBM populated from real simulated engine rows; drilldown totals, status slices, rate denominator, cumulative chart points, search, gateway filter, idempotent seed, source separation, UI wiring.');
