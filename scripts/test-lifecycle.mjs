import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import worker from '../dist/server/index.js';
const db=new DatabaseSync(':memory:');
for(const f of ['0000_reconcile.sql','0001_operations_v2.sql','0002_mapping_workspace.sql','0003_lifecycle_evidence.sql'])db.exec(readFileSync(new URL('../drizzle/'+f,import.meta.url),'utf8'));
function prepare(sql,args=[]){return {bind(...args){return prepare(sql,args)},all:async()=>({results:db.prepare(sql).all(...args)}),first:async()=>db.prepare(sql).get(...args),run:async()=>db.prepare(sql).run(...args)}}
const env={DB:{prepare,batch:async stmts=>{db.exec('BEGIN');try{for(const s of stmts)await s.run();db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}}}};
async function req(path,body,status=200){const r=await worker.fetch(new Request('http://localhost'+path,body===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),env),text=await r.text();assert.equal(r.status,status,text.slice(0,1000));return r.headers.get('content-type').includes('json')?JSON.parse(text):text}
const life=()=>req('/api/workspace/lifecycle');
async function imp(kind,csv,filename='test.csv'){let p=await req('/api/workspace/import',{kind,filename,csv});let n=await life();let x=await req('/api/workspace/import',{kind,filename,csv,signature:p.signature,commit:true});assert.equal(p.summary.total,x.summary.total);return x}
const dashSample=await req('/api/workspace/sample/dashboard-demo'),dashPreview=await req('/api/workspace/import',{kind:'legacy',filename:'dashboard-demo.csv',csv:dashSample});
assert.equal(dashPreview.summary.total,63);assert.equal(dashPreview.summary.rejected,0);assert(dashPreview.summary.statuses.READY>0);assert(dashPreview.summary.statuses.EXCEPTION>0);assert(dashPreview.summary.statuses.PENDING>0);
assert.equal((await req('/api/workspace/state')).transactions.length,0);
const ev=await req('/api/workspace/sample/lifecycle'),tx=await req('/api/workspace/sample/lifecycle-transactions');assert.equal((await life()).events.length,0);
let preview=await req('/api/workspace/import',{kind:'lifecycle',filename:'demo.csv',csv:ev});assert.equal((await life()).events.length,0);assert.equal(preview.summary.rejected,0,JSON.stringify(preview.rows.filter(r=>r.status==='REJECTED')));assert(preview.rows.some(r=>r.warnings?.length));
await req('/api/workspace/import',{kind:'lifecycle',filename:'demo.csv',csv:ev,signature:preview.signature,commit:true});
let state=await life();assert(state.cases.every(c=>!c.has_transaction));assert.equal(state.cases.length,7);
let txResult=await imp('transactions',tx);assert.equal(txResult.summary.rejected,0);
state=await life();assert.equal(state.cases.length,7);assert(state.cases.every(c=>c.has_transaction));assert.equal(state.rules.length,63);
const c=name=>state.cases.find(c=>c.payment_id==='pay_LIFE_'+name),rule=(record,id)=>record.checks.find(r=>r.id===id);
console.table(state.cases.map(c=>({payment:c.payment_id,ledger:c.tracks.ledger.status,lender:c.tracks.lender.status,refund:c.tracks.refund.status,closure:c.tracks.closure.status,findings:c.findings,review:c.reviews})));
assert.equal(c('NORMAL').tracks.closure.status,'COMPLETED');assert.equal(c('NORMAL').tracks.lender.state,'pass');assert.equal(c('NORMAL').tracks.ledger.state,'pass');
assert.equal(c('OFFER').tracks.closure.status,'SETTLED');assert.equal(rule(c('OFFER'),'CL14').state,'PASS');assert.equal(rule(c('OFFER'),'CL6').state,'PASS');
assert.equal(c('FORECLOSE').tracks.closure.status,'COMPLETED');
assert.equal(c('COOLOFF').tracks.closure.status,'COMPLETED');assert.equal(rule(c('COOLOFF'),'CL9').state,'PASS');assert.equal(c('COOLOFF').tracks.refund.state,'pass');
assert.equal(rule(c('REOPEN'),'CL10').state,'PASS');
assert.equal(c('LATE').tracks.refund.state,'pass');assert.equal(c('LATE').refund_verified,50000);assert.equal(rule(c('LATE'),'CR1').state,'PASS');assert.equal(rule(c('LATE'),'CL4').state,'PASS');
for(const id of ['C8','C9','CR8','CL1','CL3'])assert.equal(rule(c('EXCEPTION'),id).state,'FINDING',id);assert.equal(rule(c('EXCEPTION'),'CL13').state,'REVIEW');
let same=await imp('lifecycle',ev);assert.equal(same.summary.skipped,preview.summary.total);assert.equal((await life()).events.length,preview.summary.total);
const template=await req('/api/workspace/sample/lifecycle-template-refund');assert(template.includes('REFUND'));
const head='event_id,event_type,payment_id,loan_id,event_time,source,status,reference,parent_reference,amount,amount_unit,bank_reference,attributes\n';
const row=(a)=>a.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(',');
const event=(id,type,status,ref,attrs,extra={})=>row([id,type,extra.payment||'pay_LIFE_LATE',extra.loan||'loan_LIFE_LATE',extra.time||'2026-11-29T09:00:00+05:30',extra.source||'BANK',status,ref,extra.parent||'',extra.amount??'',extra.unit||'',extra.utr||'',JSON.stringify(attrs)]);
const append=[event('bad-units','REFUND','CREDITED','bad',{},{amount:'12.20',unit:'PAISE'}),event('wrong-loan','REFUND','CREATED','bad2',{},{loan:'wrong-loan'}),event('more-refund','REFUND','CREDITED','rf_duplicate',{}, {amount:'10.00',unit:'RUPEES',utr:'ARN-EXTRA'}),event('same-ura','BANK_REFUND','DONE','other-ref',{refund_id:'rf_duplicate'},{parent:'rf_duplicate',amount:1000,unit:'PAISE',utr:'ARN-EXTRA'})].join('\n');
let x=await imp('lifecycle',head+append);assert.equal(x.summary.rejected,2);assert.equal(x.summary.new,2);state=await life();assert.equal(c('LATE').refund_verified,51000);assert.equal(rule(c('LATE'),'CR1').state,'FINDING');
// Closure and lender tracks do not depend on one another.
let closedNoRouting=event('closed-first','LOAN_STATUS','COMPLETED','loan_LIFE_EXCEPTION',{metadata_status:'COMPLETED',closure_path:'NORMAL_REPAYMENT',closed_at:'2026-11-20T15:00:00+05:30'},{payment:'pay_LIFE_EXCEPTION',loan:'loan_LIFE_EXCEPTION'});
let zero=event('ledger-corrected','LEDGER','VERIFIED','ledger_pay_LIFE_EXCEPTION',{remaining_total_paise:0,credit_total_paise:333333,distributed_paise:333333},{payment:'pay_LIFE_EXCEPTION',loan:'loan_LIFE_EXCEPTION',time:'2026-11-30T09:00:00+05:30'});
await imp('lifecycle',head+[closedNoRouting,zero].join('\n'));state=await life();assert.equal(c('EXCEPTION').tracks.closure.status,'COMPLETED');assert.equal(c('EXCEPTION').tracks.lender.state,'error');assert.equal(rule(c('EXCEPTION'),'CL1').state,'PASS');
let cold=event('cool-before','ROUTING','PROCESSING','trd_cool_early',{cooling_off:true},{payment:'pay_LIFE_COOLOFF',loan:'loan_LIFE_COOLOFF',time:'2026-11-20T12:00:00+05:30',amount:1000,unit:'PAISE'});
await imp('lifecycle',head+cold);state=await life();assert.equal(rule(c('COOLOFF'),'CL9').state,'FINDING');
// An absent refund is not a finding without explicit complete source evidence.
let newTx='payment_id,loan_id,merchant_id,amount,payment_status,payment_date\nW1,L1,MID_TEST_RZP_01,100,CAPTURED,2026-11-20';
await imp('transactions',newTx);let miss=event('missed-refund','LMS_SETTLEMENT','REFUND','s_W1',{refund_paise:10000},{payment:'W1',loan:'L1',amount:10000,unit:'PAISE'});
await imp('lifecycle',head+miss);state=await life();let w=state.cases.find(c=>c.payment_id==='W1');assert.equal(rule(w,'CR4').state,'AWAITING_EVIDENCE');
let coverage=event('cover-refunds','COVERAGE','COMPLETE','REFUND',{stream:'REFUND'},{payment:'W1',loan:'L1'});await imp('lifecycle',head+coverage);state=await life();w=state.cases.find(c=>c.payment_id==='W1');assert.equal(rule(w,'CR4').state,'FINDING');
console.log('PASS: lifecycle sample, 7 linked cases, all closure paths, 63 evidence checks, separate refund/payout bank proof dedup, invalid units and links, duplicate evidence idempotency, closure independence, early cool-off routing, complete-export absence check.');
