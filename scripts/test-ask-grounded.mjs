import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync,readFileSync} from 'node:fs';
import vm from 'node:vm';
import worker from '../dist/server/index.js';
const db=new DatabaseSync(':memory:');
for(const f of readdirSync(new URL('../drizzle/',import.meta.url)).filter(x=>x.endsWith('.sql')).sort())db.exec(readFileSync(new URL('../drizzle/'+f,import.meta.url),'utf8'));
function prepare(sql,args=[]){return {bind(...a){return prepare(sql,a)},all:async()=>({results:db.prepare(sql).all(...args)}),first:async()=>db.prepare(sql).get(...args),run:async()=>db.prepare(sql).run(...args)}}
const env={DB:{prepare,batch:async ss=>{db.exec('BEGIN');try{for(const s of ss)await s.run();db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}}}};
async function req(path,b){const r=await worker.fetch(new Request('http://localhost/api/workspace/'+path,b===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)}),env),t=await r.text();assert.equal(r.status,200,path+': '+t.slice(0,1000));return r.headers.get('content-type').includes('json')?JSON.parse(t):t}
let cases=0;const ask=async(question,source='uploaded',extra={})=>{const a=await req('ask',{question,source,...extra});cases++;return a};
async function imp(kind,csv){const b={kind,filename:'test-'+kind+'.csv',csv},p=await req('import',b);return req('import',{...b,signature:p.signature,commit:true})}
const end=new Date(Date.now()+19800000),current=end.toISOString().slice(0,10),year=end.getUTCFullYear(),month=end.getUTCMonth(),old=new Date(Date.UTC(year,month-1,Math.min(end.getUTCDate(),28))).toISOString().slice(0,10);
const raw=readFileSync(new URL('../tests/fixtures/recon_test_logic.csv',import.meta.url),'utf8').trim().split(/\r?\n/);
const row=(i,prefix,date)=>raw[i].replaceAll('TEST_',prefix+'_').replaceAll('MID_'+prefix+'_','MID_TEST_').replaceAll('acc_'+prefix+'_','acc_TEST_').replaceAll('UTR_','UTR_'+prefix+'_')+','+date;
// Keep identifiers unique across batches; use actual seeded mappings and exact fixture values.
const csv=raw[0]+',payment_date\n'+[...([1,2,3,4,14].map(i=>row(i,'OLD',old))),...([1,2,23,19,32,28].map(i=>row(i,'NOW',current)))].join('\n');
const imported=await imp('legacy',csv);assert.equal(imported.summary.rejected,0,JSON.stringify(imported.rows));
const state=await req('state');console.table(state.transactions.map(r=>({id:r.payload.payment_id,date:r.payload.payment_date,status:r.result.status})));
const expected=(rs)=>{const e=rs.filter(r=>r.result.status!=='NOT ELIGIBLE');return {eligible:e.length,rate:e.length?100*e.filter(r=>r.result.status==='READY').length/e.length:null}};
const cRows=state.transactions.filter(r=>r.payload.payment_date===current),bRows=state.transactions.filter(r=>r.payload.payment_date===old),C=expected(cRows),B=expected(bRows);
assert.equal(C.rate,40);assert.equal(B.rate,80);
const q='Why is reconciliation rate down?';
let a=await ask(q);
assert.equal(a.kind,'diagnosis');assert.equal(a.comparison[0].current,40);assert.equal(a.comparison[0].prior,80);assert.equal(a.comparison[0].delta,-40);assert(a.answer.includes('Down 40.00 pp'));assert.equal(a.drivers.reduce((s,d)=>s+d.impact,0),-40);
assert.equal(a.evidence.length,4);assert.equal(a.evidence.filter(r=>r.period==='Current MTD').length,3);assert.equal(a.evidence.find(r=>r.id==='pay_NOW_T19').status,'EXCEPTION');
assert(a.evidence.find(r=>r.id==='pay_NOW_T19').actions.some(x=>x.category==='Settlement allocation mismatch'));assert(a.evidence.find(r=>r.id==='pay_NOW_T32').actions.some(x=>x.category==='Mapping configuration'));
assert(a.note.includes('No provider outage'));assert(a.method.includes('latest stored outcomes'));
for(const question of ['Why is the reconcillation rate down?','What caused the reconciliation rate drop this month?','RCA for low recon rate','Why does reconciliation rate fall vs last month?','Reconciliation rate this month vs last month','Explain reconciliation performance down']){const x=await ask(question);assert.equal(x.kind,'diagnosis',question);assert.equal(x.comparison[0].delta,-40,question)}
const exact=await ask('Compare reconciliation rate on '+current+' vs '+old);assert.equal(exact.comparison[0].delta,-40);assert.equal(exact.comparison[0].current,40);
const noPrior=await ask('Why is reconciliation rate down today?');assert.equal(noPrior.kind,'unavailable');assert.equal(noPrior.comparison[0].delta,null);assert(noPrior.answer.includes('No valid rate comparison'));assert(!noPrior.answer.includes('Down '));
const grouped=await ask('Which gateway has the lowest reconciliation rate this month?');assert.equal(grouped.title,'Payment report by gateway');assert(grouped.answer.includes('Lowest reconciliation rate'));assert(grouped.rows.length>=2);
const previous=await ask('Why is reconciliation rate down?','uploaded',{gateway:'ALL',date_range:{from:current,to:current}});assert.equal(previous.kind,'unavailable');assert(previous.method.includes('imported dashboard'));
for(const question of ['Why is reconciliation rate down this quarter?','Payment report for last 2 weeks','What is reconciliation rate on Monday?','How many payments greater than 5000?'])assert.equal((await ask(question)).kind,'clarification',question);
const all=await ask('How many payments this month?');assert.equal(all.evidence.length,6);
const outstanding=await ask('Why are payments not reconciled today?');assert.equal(outstanding.evidence.length,3);assert(outstanding.nextSteps.length>=3);assert(outstanding.evidence.every(r=>r.status!=='READY'&&r.status!=='NOT ELIGIBLE'));
const pending=await ask('List pending payments today');assert.equal(pending.evidence.length,1);assert(pending.evidence[0].findings.includes('No settlement yet'));
const exception=await ask('Why are exceptions occurring today?');assert.equal(exception.evidence.length,1);
const split=await ask('List split mismatch transactions today');assert.equal(split.evidence.length,1);assert.equal(split.evidence[0].id,'pay_NOW_T19');
const detail=await ask('Why did pay_NOW_T19 fail reconciliation?');assert.equal(detail.evidence.length,1);assert.equal(detail.evidence[0].partnerExpected-detail.evidence[0].partnerCredit,1);assert(detail.evidence[0].actions.length);
const ready=await ask('Why did pay_NOW_T01 fail reconciliation?');assert.equal(ready.evidence[0].status,'READY');assert(ready.answer.includes('All reconciliation checks passed'));assert.equal((await ask('Details of pay_NOW_T010')).evidence.length,0);
const fee=await ask('Total gateway charges by gateway this month');assert.equal(fee.evidence.length,6);assert(fee.title.includes('Fee & allocation'));
assert((await ask('Which lender is mapped to MID_TEST_RZP_01?')).rows.some(r=>r[2].includes('Northwind')));
assert((await ask('What are refund rules?')).rows.length>0);
assert((await ask('How many pending refunds this month?')).title.includes('Refund requests'));
for(const question of ['How much revenue did we make this month?','What will reconciliation rate be tomorrow?','What is our bank balance?','Did Cashfree have an outage?','Tell me the CEO','What is the success rate?','Compare reconciliation rate','Why is reconciliation rate down vs STLM?','Why did reconciliation rate drop for Stripe?','Compare simulated and imported reconciliation rate','Initiate refund for pay_NOW_T01','Make up the reconciliation rate','What is loan default rate?']){const x=await ask(question);assert.equal(x.kind,'clarification',question+': '+x.title);assert.equal(x.rows.length,0,question)}
const lc=await ask('List loan closures this month');assert.equal(lc.kind,'unavailable');assert(lc.answer.includes('No linked'));
const ev=await req('sample/lifecycle'),tx=await req('sample/lifecycle-transactions');await imp('lifecycle',ev);await imp('transactions',tx);
const lifecycle=await ask('What is the loan closure status for loan_LIFE_COOLOFF?');assert(lifecycle.title.includes('Closure lifecycle evidence'));assert(lifecycle.rows.some(r=>r.includes('COMPLETED')));assert(lifecycle.sections[0].rows.length);
const refund=await ask('What happened to the refund on pay_LIFE_LATE?');assert(refund.title.includes('Refund lifecycle evidence'));assert(refund.rows.some(r=>r[2].includes('Credited')));
const pulse=await req('live/pulse',{trigger:'open',gateway:'ALL'});const sim=await ask('Why is reconciliation rate down?','simulation',{as_of:pulse.as_of,gateway:'ALL'});
assert.equal(sim.comparison[0].current,pulse.current.rate);assert.equal(sim.comparison[0].prior,pulse.stlm.metrics.rate);if(pulse.stlm.metrics.rate!==null&&pulse.current.rate!==null){assert(Math.abs(sim.drivers.reduce((n,d)=>n+d.impact,0)-sim.comparison[0].delta)<1e-9);if(sim.comparison[0].delta>=-0.005)assert(sim.answer.includes('does not establish a decline'))}
assert(sim.evidence.every(r=>r.source==='simulation'));assert.equal(sim.evidence.filter(r=>r.period==='Current MTD').length,pulse.current.counts.PENDING+pulse.current.counts.EXCEPTION+pulse.current.counts['NEEDS MAPPING']);
const both=await ask('Compare reconciliation rate with STLM and STBM','simulation',{as_of:pulse.as_of});assert.equal(both.comparison.length,2);assert.equal(both.comparison[1].prior,pulse.stbm.metrics.rate);
const daily=await ask('Why is reconciliation rate down today vs yesterday?','simulation',{as_of:pulse.as_of});assert.equal(daily.comparison[0].current,pulse.today.rate);assert.equal(daily.comparison[0].prior,pulse.stld.metrics.rate);
const g=await req('live/pulse',{advance:false,gateway:'Cashfree'});const gDiag=await ask(q,'simulation',{as_of:g.as_of,gateway:'Cashfree'});assert.equal(gDiag.comparison[0].current,g.current.rate);assert(gDiag.evidence.every(r=>r.gateway==='Cashfree'));
const noEvidence=await ask('List pending refunds this month','simulation');assert(noEvidence.answer.includes('does not generate'));
assert.equal((await req('state')).transactions.length,state.transactions.length+7);
console.log('PASS: '+cases+' grounded Ask question tests; exact decline, no baseline, actual same-time dashboard match, status contributions, transaction evidence and actions, exact identifiers, source separation, specific controls, ambiguity, unsupported predictions, lifecycle evidence and no mutations.');
// Execute front-end evidence rendering in a DOM-free fixture: escaping, pagination, filters.
const ctx=vm.createContext({esc:v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;'),button:()=>'<button>Action</button>',money:v=>v==null?'—':String(v/100),chip:v=>String(v),selectOptions:()=>'',document:{addEventListener:()=>{}},idAttr:x=>'data-id="'+x+'"',drawer:()=>{}});
vm.runInContext(readFileSync(new URL('../workspace/ask.js',import.meta.url),'utf8'),ctx);ctx.testAnswer={evidence:Array.from({length:45},(_,i)=>({...a.evidence[i%a.evidence.length],id:'PAY_'+i}))};
assert.match(vm.runInContext('askAnswer=testAnswer;askEvidenceRows()',ctx),/Showing 1–20 of 45/);assert.match(vm.runInContext('askEvidencePage=2;askEvidenceRows()',ctx),/Showing 41–45 of 45/);assert.match(vm.runInContext("askEvidenceSearch='PAY_44';askEvidencePage=0;askEvidenceRows()",ctx),/Showing 1–1 of 1/);
console.log('PASS: evidence paging and search render every matching record, without truncating to 20.');
