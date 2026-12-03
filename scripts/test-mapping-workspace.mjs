import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import worker from '../dist/server/index.js';
const db=new DatabaseSync(':memory:');
for(const f of ['0000_reconcile.sql','0001_operations_v2.sql','0002_mapping_workspace.sql','0003_lifecycle_evidence.sql'])db.exec(readFileSync(new URL('../drizzle/'+f,import.meta.url),'utf8'));
function prepare(sql,args=[]){return {bind(...args){return prepare(sql,args)},all:async()=>({results:db.prepare(sql).all(...args)}),first:async()=>db.prepare(sql).get(...args),run:async()=>db.prepare(sql).run(...args)}}
const env={DB:{prepare,batch:async stmts=>{db.exec('BEGIN');try{for(const s of stmts)await s.run();db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}}}};
async function request(path,body,status=200){let r=await worker.fetch(new Request('http://localhost'+path,body===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),env);let text=await r.text();assert.equal(r.status,status,text.slice(0,1500));return r.headers.get('content-type').includes('json')?JSON.parse(text):text}
const ws=async()=>request('/api/workspace/state');
async function runImport(kind,name,csv){const b={kind,filename:name,csv},before=await ws(),p=await request('/api/workspace/import',b);assert.equal((await ws()).transactions.length,before.transactions.length,'preview should not persist rows');const x=await request('/api/workspace/import',{...b,signature:p.signature,commit:true});return x}
const read=n=>readFileSync(new URL('../tests/fixtures/'+n,import.meta.url),'utf8');
const expected=[
 ...Array(11).fill(['READY',[]]),
 ['EXCEPTION',['Amount mismatch','5713','5712']],['EXCEPTION',['Amount mismatch','8200']],['EXCEPTION',['Gateway fee mismatch','241.00','236.00']],['EXCEPTION',['Gateway fee mismatch','70.80']],['EXCEPTION',['Wrong beneficiary','acc_TEST_UNKNOWN_99']],['EXCEPTION',['Wrong beneficiary','acc_TEST_LENDER_B','acc_TEST_LENDER_A']],['EXCEPTION',['Wrong beneficiary','platform account','partner account']],['EXCEPTION',['Split mismatch','6085.40','6085.41']],['EXCEPTION',['Split mismatch','686.16','676.16','Credits exceed net amount']],['EXCEPTION',['Split mismatch: platform','Split mismatch: partner']],['PENDING',['Platform credit not received']],['PENDING',['No settlement yet']],['EXCEPTION',['Missing UTR on partner credit']],['EXCEPTION',['Same UTR for both beneficiaries']],['EXCEPTION',['UTR already used by another payment','pay_TEST_T01']],['EXCEPTION',['Money moved on a failed payment']],['NOT ELIGIBLE',['Failed payment, no settlement expected']],['EXCEPTION',['Refunded after settlement','recover from lending partner']],['PENDING',['Awaiting capture']],['EXCEPTION',['Duplicate payment on order','order_TEST_T03','refund expected']],['NEEDS MAPPING',['Unknown merchant ID MID_TEST_UNKNOWN']],['EXCEPTION',['Gateway does not match merchant ID','Cashfree','Razorpay']],['EXCEPTION',['Zero-amount payment']]
];
const badExpected=[['REJECTED',['more than 2 decimal places']],['REJECTED',['negative']],['REJECTED',['loan_id is required']],['REJECTED',['numeric']],['REJECTED',['numeric']],['SKIPPED',['Repeated payment_id']],['REJECTED',['payment_id is required']],['READY',[]],['SKIPPED',['Repeated payment_id']],['REJECTED',['more than 2 decimal places']]];
const cleanReason=s=>s.replaceAll(',','');
const compare=(rows,expect)=>rows.map((r,i)=>{let [status,reasons]=expect[i],actual=r.reasons.join(' | '),match=r.status===status&&reasons.every(s=>cleanReason(actual).includes(cleanReason(s)));return {row:r.row_number,id:r.id||'(blank payment_id)',expected:status,actual:r.status,expected_reasons:reasons.join(' | '),actual_reasons:actual,match}});
let initial=await ws();assert.equal(initial.transactions.length,0);assert(initial.versions.some(v=>v.data.merchant_id==='MID_TEST_RZP_01'&&v.data.status==='APPROVED'));assert(!initial.versions.some(v=>v.data.merchant_id==='MID_TEST_UNKNOWN'));
let logic=await runImport('legacy','recon_test_logic.csv',read('recon_test_logic.csv'));
let comparison=compare(logic.rows,expected);console.table(comparison.map(({id,expected,actual,match})=>({id,expected,actual,match})));assert(comparison.every(x=>x.match),JSON.stringify(comparison.filter(x=>!x.match)));assert.deepEqual(logic.summary.statuses,{READY:11,PENDING:3,EXCEPTION:18,REJECTED:0,'NEEDS MAPPING':1,'NOT ELIGIBLE':1,SKIPPED:0});
const byID=id=>logic.state.transactions.find(r=>r.payload.payment_id===id);
assert.deepEqual(byID('pay_TEST_T01').result.expected,{fee:10606,net:438794,lending_partner_amount:394915,platform_amount:43879});
assert.deepEqual(byID('pay_TEST_T06').result.expected,{fee:2,net:98,lending_partner_amount:88,platform_amount:10});
assert.deepEqual(byID('pay_TEST_T07').result.expected,{fee:7867,net:325466,lending_partner_amount:292919,platform_amount:32547});
let bad=await runImport('legacy','recon_test_bad_inputs.csv',read('recon_test_bad_inputs.csv'));let badComparison=compare(bad.rows,badExpected);console.table(badComparison.map(({id,expected,actual,match})=>({id,expected,actual,match})));assert(badComparison.every(x=>x.match),JSON.stringify(badComparison.filter(x=>!x.match)));assert.equal(bad.summary.new,1);assert.equal(bad.summary.skipped,2);assert.equal(bad.summary.rejected,7);assert.equal(bad.state.transactions.length,35);assert.deepEqual(bad.state.transactions.find(r=>r.payload.payment_id==='pay_TEST_T01').payload,byID('pay_TEST_T01').payload);
writeFileSync(new URL('../tests/acceptance-results.json',import.meta.url),JSON.stringify({logic:comparison,bad:badComparison,logic_summary:logic.summary.statuses,bad_summary:bad.summary.statuses},null,2));
const header='payment_id,loan_id,merchant_id,amount,payment_status,payment_date,order_id,gateway_amount,gateway_fee\n';
const sample=await runImport('transactions','minimal.csv',header+['BATCH_A,L-A,MID_TEST_RZP_01,4494,CAPTURED,2025-11-20,O-A,,','BATCH_B,L-B,MID_TEST_RZP_01,4494,CAPTURED,2025-11-20,O-B,,','INACTIVE,L-IN,payu_mid_LENDIFY_03,500,CAPTURED,2025-11-20,O-IN,,','MAP_WAIT,L-M,NEW_UNMAPPED,4494,CAPTURED,2025-11-21,O-M,,'].join('\n'));assert.deepEqual(sample.rows.map(x=>x.status),['PENDING','PENDING','NEEDS MAPPING','NEEDS MAPPING']);
let settlementHeader='utr,beneficiary_account,amount,credit_date,bank,payment_id\n';
let settle=await runImport('settlements','bank.csv',settlementHeader+['BATCH-HDFC,acc_TEST_LENDER_A,7898.30,2025-11-21,HDFC Bank,','BATCH-ICICI-A,acc_TEST_SELLER_RZP01,438.79,2025-11-21,ICICI Bank,BATCH_A','BATCH-ICICI-B,acc_TEST_SELLER_RZP01,438.79,2025-11-21,ICICI Bank,BATCH_B','MAP-P,acc_TEST_LENDER_A,3949.15,2025-11-22,HDFC Bank,MAP_WAIT','MAP-S,acc_TEST_SELLER_RZP01,438.79,2025-11-22,ICICI Bank,MAP_WAIT'].join('\n'));
for(const id of ['BATCH_A','BATCH_B'])assert.equal(settle.state.transactions.find(r=>r.payload.payment_id===id).result.status,'READY');
assert(settle.state.transactions.find(r=>r.payload.payment_id==='BATCH_B').result.warnings.some(x=>x.includes('Shared UTR')));
let map=initial.versions.find(v=>v.data.merchant_id==='MID_TEST_RZP_01').data;
let saved=await request('/api/workspace/mapping',{kind:'merchant',data:{...map,merchant_id:'NEW_UNMAPPED'},create_only:true});
assert.equal(saved.state.transactions.find(r=>r.payload.payment_id==='MAP_WAIT').result.status,'READY');
let original=await ws(),oldVersion=original.versions.find(v=>v.data.merchant_id==='MID_TEST_RZP_01');const newMap=await request('/api/workspace/mapping',{kind:'merchant',data:{...oldVersion.data,gateway_fee_percent:3,effective_from:'2026-01-01'}});
assert.equal(newMap.state.transactions.find(r=>r.payload.payment_id==='BATCH_A').result.mapping_version.merchant_version,1);
let dates=await runImport('transactions','dates.csv',header+'OLD_DATE,L-OLD,MID_TEST_RZP_01,1000,CAPTURED,2025-11-21,O-OLD,,\nNEW_DATE,L-NEW,MID_TEST_RZP_01,1000,CAPTURED,2026-01-02,O-NEW,,');
assert.equal(dates.rows[0].mapping_version.merchant_version,1);assert.equal(dates.rows[1].mapping_version.merchant_version,2);
let oldcsv=await request('/sample.csv');let old=await runImport('legacy','legacy.csv',oldcsv);assert.deepEqual(old.summary.statuses,{READY:5,PENDING:2,EXCEPTION:4,REJECTED:0,'NEEDS MAPPING':0,'NOT ELIGIBLE':0,SKIPPED:0});
let root=await request('/');assert(root.includes('Mapping overview')&&root.includes('Legacy CSV (15 columns)'));
console.log('PASS: 34 logic cases, 10 bad-input rows, exact paise calculations, bank batch matching, automatic held-row re-run, effective-dated snapshot, legacy compatibility and main route.');
const traceRequest=(b)=>request('/api/workspace/control-logic',{mode:'simulate',merchant_id:'MID_TEST_RZP_01',payment_date:'2025-11-20',amount:'10000',...b});
const cases=[['matched','READY'],['awaiting','PENDING'],['authorised','PENDING'],['failed','NOT ELIGIBLE'],['refunded','EXCEPTION'],['amount_mismatch','EXCEPTION'],['fee_mismatch','EXCEPTION'],['wrong_beneficiary','EXCEPTION'],['split_mismatch','EXCEPTION'],['missing_utr','EXCEPTION'],['duplicate_order','EXCEPTION'],['duplicate_payment','SKIPPED'],['bad_input','REJECTED']];
const traceBefore=await ws();
assert.equal(traceBefore.control_logic.outcomes.length,5);
for(const [scenario,expected] of cases){const t=await traceRequest({scenario});assert.equal(t.record.result.status,expected,scenario);assert(t.record.result.trace.intake);if(!['bad_input','duplicate_payment'].includes(scenario))assert(t.record.result.trace.decision);}
const actual=await request('/api/workspace/control-logic',{mode:'transaction',payment_id:'pay_TEST_T20'});assert.equal(actual.record.result.status,'EXCEPTION');assert(actual.record.result.trace.split.findings.some(r=>r.includes('Credits exceed net amount')));
assert.equal((await traceRequest({merchant_id:'MID_TEST_UNKNOWN'})).record.result.status,'NEEDS MAPPING');
assert.equal((await traceRequest({merchant_id:'payu_mid_LENDIFY_03'})).record.result.status,'NEEDS MAPPING');
const oldSim=await traceRequest({payment_date:'2026-02-01',scenario:'matched'});
assert.equal(oldSim.record.result.expected.fee,35400);
const current=traceBefore.versions.filter(v=>v.record_key==='mid_test_rzp_01'&&v.kind==='merchant').sort((a,b)=>b.version-a.version)[0];
await request('/api/workspace/mapping',{kind:'merchant',data:{...current.data,gateway_fee_percent:2.5,effective_from:'2026-01-01'}});
const updated=await traceRequest({payment_date:'2026-02-01',scenario:'matched'});
assert.equal(updated.record.result.expected.fee,29500);assert(updated.revision>oldSim.revision);assert.equal(updated.record.mapping_snapshot.merchant.version,3);
const oldDate=await traceRequest({payment_date:'2025-11-20',scenario:'matched'});assert.equal(oldDate.record.result.expected.fee,23600);
const traceAfter=await ws();assert.equal(traceAfter.transactions.length,traceBefore.transactions.length);assert.equal(traceAfter.batches.length,traceBefore.batches.length);assert.equal(traceAfter.settlements.length,traceBefore.settlements.length);
console.log('PASS: all 13 control-logic simulation scenarios, unknown/inactive mappings, real transaction trace, dynamic mapping revision, effective-date calculation, no dry-run persistence.');
