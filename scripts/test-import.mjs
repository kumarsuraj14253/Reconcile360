import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import worker from '../dist/server/index.js';
const db=new DatabaseSync(':memory:');
for (const f of ['0000_reconcile.sql','0001_operations_v2.sql','0002_mapping_workspace.sql','0003_lifecycle_evidence.sql'])db.exec(readFileSync(new URL('../drizzle/'+f,import.meta.url),'utf8'));
function prepare(sql,args=[]){return {bind(...args){return prepare(sql,args)},all:async()=>({results:db.prepare(sql).all(...args)}),first:async()=>db.prepare(sql).get(...args),run:async()=>db.prepare(sql).run(...args)}}
const env={DB:{prepare,batch:async stmts=>{db.exec('BEGIN');try{for(let s of stmts)await s.run();db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}}}};
const request=(path,body)=>worker.fetch(new Request('http://localhost'+path,body===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),env);
async function getJSON(path,body,status=200){let r=await request(path,body),data=await r.json();assert.equal(r.status,status,JSON.stringify(data));return data}
let legacy=await (await request('/sample.csv')).text(),old=await getJSON('/api/upload',{filename:'sample.csv',csv:legacy});
assert.equal(old.rows,11);assert.equal(old.inserted,11);
assert.equal((await getJSON('/api/upload',{filename:'sample.csv',csv:legacy})).skipped,11);
let packet=await (await request('/sample.json')).text();
let v2=await getJSON('/api/upload',{filename:'sample.json',csv:packet});
assert.equal(v2.mode,'v2');assert.equal(v2.redirect,'/operations');assert.deepEqual(v2.summary,{READY:3,EXCEPTION:10,PENDING:1});
let data=await getJSON('/api/v2/state');assert.equal(data.transactions.length,14);assert.equal(data.events.filter(e=>e.type==='INTAKE').length,14);assert.equal(data.events.filter(e=>e.type==='RULES_COMPLETED').length,14);
let repeat=await getJSON('/api/upload',{filename:'sample.json',csv:packet});assert.equal(repeat.inserted,0);assert.equal(repeat.skipped,14);
let p=globalThis.ReconSamples.blank('IMPORT-CSV','LOAN-CSV',100,13,'RAZORPAY',1);
const csv=globalThis.ReconIntake.csv([p]);let v2csv=await getJSON('/api/upload',{filename:'normalized.csv',csv});assert.equal(v2csv.summary.NEEDS_EVIDENCE,1);
let invalid=await getJSON('/api/upload',{filename:'bad.csv',csv:'payment_id,amount\nA,100'},400);assert.match(invalid.error,/Missing columns/);
let invalid2=await getJSON('/api/upload',{filename:'bad.json',csv:'{"bad":true}'},400);assert.match(invalid2.error,/JSON must/);
assert.equal((await getJSON('/api/state')).movements.length,11);
assert.equal((await getJSON('/api/v2/state')).transactions.length,15);
let report=await getJSON('/api/v2/run/'+v2.batch_id);assert.equal(report.items.length,14);
let html=await (await request('/operations')).text();assert.match(html,/Settlement Control Centre/);assert.match(html,/fetch\('\/api\/v2'/);assert.ok(html.includes('Load demo & run'));
let root=await (await request('/legacy')).text();assert.match(root,/Drop a CSV or JSON file here/);assert.match(root,/Import could not be completed/);
console.log('PASS: legacy CSV 11, V2 JSON 14 (3 ready, 10 exceptions, 1 pending), idempotent repeat, V2 CSV, schema errors, preserved legacy rows, persisted run evidence, both page routes.');
// Preflight is read only, including all-invalid and duplicate batches.
const review=(filename,csv,extra={})=>getJSON('/api/import-review',{filename,csv,...extra});
let fresh=legacy.replaceAll('PAY-','NEW-PAY-').replace('NEW-PAY-10011','NEW-PAY-10011').replace('1200,1200,24','1200,not-a-number,24');
let lp=await review('mixed.csv',fresh);
assert.equal(lp.total_rows,11);assert.ok(lp.valid_rows>0&&lp.failed_rows>0);assert.equal(lp.valid_rows+lp.failed_rows,11);
assert.ok(lp.failed.some(r=>r.error_code==='INVALID_ROW'));assert.ok(lp.failed.some(r=>r.error_code==='PENDING_EVIDENCE'));assert.ok(lp.failed.some(r=>r.error_code==='RECONCILIATION_FAILED'));
assert.match(lp.failed_csv,/"row_number","error_code","error_message"/);assert.match(lp.failed_csv,/NEW-PAY-10011/);
assert.equal((await getJSON('/api/state')).movements.length,11,'Preview must not persist any rows');
let lc=await review('mixed.csv',fresh,{commit:true,signature:lp.signature});assert.equal(lc.inserted,lp.valid_rows);assert.equal(lc.failed_rows,lp.failed_rows);
let allLegacy=(await getJSON('/api/state')).movements;assert.equal(allLegacy.length,11+lp.valid_rows);assert.ok(allLegacy.filter(x=>x.id.startsWith('NEW-')).every(x=>x.status==='READY'));
assert.match((await getJSON('/api/import-review',{filename:'mixed.csv',csv:fresh,commit:true,signature:lp.signature},400)).error,/results changed/);
let retry=await review('mixed.csv',fresh);assert.equal(retry.valid_rows,0);assert.ok(retry.failed.some(r=>r.error_code==='DUPLICATE_PAYMENT_ID'));
assert.match((await getJSON('/api/import-review',{filename:'mixed.csv',csv:fresh,commit:true,signature:retry.signature},400)).error,/No valid rows/);
// Fresh v2 database so sample references do not conflict with previously imported demo.
db.exec('DELETE FROM v2_run_items; DELETE FROM v2_approvals; DELETE FROM v2_transactions; DELETE FROM v2_runs; DELETE FROM v2_events');
let vp=await review('v2.json',packet);assert.equal(vp.total_rows,14);assert.equal(vp.valid_rows,3);assert.equal(vp.failed_rows,11);assert.equal((await getJSON('/api/v2/state')).transactions.length,0);
assert.match(vp.failed_csv,/original_row_json/);assert.ok(vp.failed.some(r=>r.error_code==='PENDING_EVIDENCE'));
let vc=await review('v2.json',packet,{commit:true,signature:vp.signature});assert.equal(vc.inserted,3);assert.equal(vc.failed_rows,11);assert.equal(vc.summary.READY,3);
assert.equal((await getJSON('/api/v2/state')).transactions.length,3);
const badJSON=JSON.stringify([null,{payment_id:'BROKEN'}]);let bad=await review('bad.json',badJSON);assert.equal(bad.valid_rows,0);assert.equal(bad.failed_rows,2);
const quiz=await review('v2.csv',csv);assert.equal(quiz.valid_rows,0);assert.equal(quiz.failed_rows,1);assert.equal(quiz.failed[0].error_code,'MISSING_EVIDENCE');
const script=await request('/import-review-ui.js');assert.equal(script.status,200);assert.match(await script.text(),/Validation complete/);
console.log('PASS: read-only validation previews, mixed legacy batch ('+lp.valid_rows+' valid / '+lp.failed_rows+' failed), V2 batch (3 valid / 11 failed), valid-only persistence, failed CSV reasons, stale result rejection, duplicate and all-invalid handling.');
// Demo lending platform rulebook status mapping: preserve raw alias values, never treat authorisation as capture.
const PS=globalThis.ReconPaymentStatuses, Eval=(await import('../dist/server/index.js')).evaluate;
assert.deepEqual(PS.internal,['INITIATED','AUTHORIZED','CAPTURED','FAILED','SETTLED','CANCELLED','REFUNDED']);
for (const [pg,source,want] of [['RAZORPAY','CREATED','INITIATED'],['RAZORPAY','AUTHORIZED','AUTHORIZED'],['RAZORPAY','CAPTURED','CAPTURED'],['RAZORPAY','REFUNDED','REFUNDED'],['CASHFREE','PENDING','INITIATED'],['CASHFREE','NOT_ATTEMPTED','INITIATED'],['CASHFREE','SUCCESS','CAPTURED'],['CASHFREE','USER_DROPPED','CANCELLED'],['CASHFREE','FLAGGED','CANCELLED'],['CASHFREE','CANCELLED','REFUNDED'],['CASHFREE','VOID','REFUNDED'],['CASHFREE','FAILED','FAILED']])assert.equal(PS.gatewayStatus(pg,source),want);
assert.equal(PS.internalStatus('AUTHORISED'),'AUTHORIZED');assert.equal(PS.internalStatus('INITIATE'),'INITIATED');assert.equal(PS.legacyStatus('SUCCESS'),'CAPTURED');assert.equal(PS.legacyStatus('PENDING'),'INITIATED');
assert.deepEqual(PS.settlement,['PENDING','DONE','REFUND','REVERTED','D_REVRSL','PEN_DREV','REJECTED','CANCELED','INVALID','L_CANCEL','NON_LOAN']);
let baseLegacy=(await import('../dist/server/index.js')).parseCSV(legacy)[0];
for(let s of [...PS.internal,'INITIATE','AUTHORISED','SUCCESS','PENDING']){let result=Eval({...baseLegacy,payment_status:s});assert.equal(result.status,['CAPTURED','SETTLED','SUCCESS'].includes(s)?'READY':'PENDING',s)}
assert.throws(()=>Eval({...baseLegacy,payment_status:'UNKNOWN'}),/payment_status must be/);
let mapping=globalThis.ReconSamples.base('STATUS-TEST',13,'CASHFREE',1000);mapping.evidence.capture.internal_status='AUTHORISED';mapping.evidence.capture.pg_status='PENDING';
assert.equal(PS.observed(mapping).internal,'AUTHORISED');assert.equal(PS.observed(mapping).canonical,'AUTHORIZED');assert.equal(PS.observed(mapping).mappedGateway,'INITIATED');
assert.notEqual(globalThis.ReconV2.evaluate(mapping).status,'READY');
let healthy=globalThis.ReconSamples.base('SETTLED-TEST',13,'CASHFREE',1000);healthy.evidence.transfer.bank_utr='';assert.notEqual(globalThis.ReconV2.evaluate(healthy).status,'READY');
assert.match(root,/Payment statuses/);assert.match(html,/Payment status \/ evidence/);assert.match(html,/All PG statuses/);
console.log('PASS: exact Demo lending platform status mappings, aliases, legacy-compatible capture, downstream settlement statuses, and proof-of-bank-settlement guardrails.');
