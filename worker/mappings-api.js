// Workspace API, backed by versioned D1 records. Preview is read-only (apart from
// idempotent seed initialization); all imports, mapping edits and re-runs commit atomically.
const WORKSPACE_ACTOR='Workspace owner';
const insertVersionSQL='INSERT INTO mapping_versions(kind,record_key,version,effective_from,effective_to,active,data_json,actor,changed_at) VALUES(?,?,?,?,?,?,?,?,?)';
function mappingVersionStatement(db,v,ignore=false){return db.prepare(ignore?insertVersionSQL.replace('INSERT INTO','INSERT OR IGNORE INTO'):insertVersionSQL).bind(v.kind,v.record_key,v.version,v.effective_from,v.effective_to||null,v.active?1:0,JSON.stringify(v.data),v.actor,v.changed_at)}
function toVersion(kind,data,version,actor=WORKSPACE_ACTOR,at=now()){return {kind,record_key:key(data[mappingKeyField[kind]]),version,effective_from:data.effective_from,effective_to:data.effective_to||null,active:!!data.active,data,actor,changed_at:at}}
async function ensureWorkspace(db){const marker=await db.prepare('SELECT revision FROM workspace_commits WHERE revision=0').first();if(marker)return;const created='2020-01-01T00:00:00.000Z';await db.batch([...seedMappingData().map(([kind,data])=>mappingVersionStatement(db,toVersion(kind,data,1,'Approved demo configuration',created),true)),db.prepare('INSERT OR IGNORE INTO workspace_commits VALUES(0,?)').bind(created)])}
async function workspaceState(db){
 await ensureWorkspace(db);const mark=await db.prepare('SELECT MAX(revision) AS revision FROM workspace_commits').first();
 const [versions,records,settlements,batches,legacy,v2]=await Promise.all([all(db,'SELECT * FROM mapping_versions ORDER BY kind,record_key,version'),all(db,'SELECT * FROM mapped_transactions ORDER BY rowid'),all(db,'SELECT * FROM bank_settlements ORDER BY rowid'),all(db,'SELECT * FROM import_batches ORDER BY rowid DESC LIMIT 100'),all(db,'SELECT id FROM movements'),all(db,'SELECT id FROM v2_transactions')]);
 return {revision:mark.revision,versions:versions.map(v=>({...v,active:!!v.active,data:JSON.parse(v.data_json),data_json:undefined})),records:records.map(r=>({...r,payload:JSON.parse(r.payload),result:JSON.parse(r.result_json),result_json:undefined,mapping_snapshot:r.mapping_snapshot?JSON.parse(r.mapping_snapshot):null})),settlements:settlements.map(s=>({...JSON.parse(s.payload),batch_id:s.batch_id,created_at:s.created_at})),batches:batches.map(b=>({...b,summary:JSON.parse(b.summary_json),rows:JSON.parse(b.rows_json),summary_json:undefined,rows_json:undefined})),archived_ids:[...legacy,...v2].map(x=>x.id)};
}
function workspacePublic(s){const rec=s.records.map(r=>({...r})),known=new Set(s.versions.filter(v=>v.kind==='merchant').map(v=>v.record_key));const matched=new Map();for(const r of rec)for(const c of Object.values(r.result.credits||{})){if(!c?.source_key)continue;const rows=matched.get(c.source_key)||[];rows.push({payment_id:r.payload.payment_id,amount:c.amount,status:r.result.status});matched.set(c.source_key,rows)}return {revision:s.revision,control_logic:CONTROL_LOGIC,versions:s.versions,transactions:rec,settlements:s.settlements.map(b=>({...b,matches:matched.get(b.settlement_key)||[]})),batches:s.batches,unmapped:[...new Set(rec.filter(r=>!known.has(key(r.payload.merchant_id))).map(r=>r.payload.merchant_id))],archived_count:s.archived_ids.length}}
function importSummary(rows){const statuses=Object.fromEntries(WORKSPACE_STATUSES.map(s=>[s,0])),reason_counts={};let added=0;for(let r of rows){statuses[r.status]=(statuses[r.status]||0)+1;if(!['REJECTED','SKIPPED'].includes(r.status))added++;for(const reason of r.reasons||[]){if(r.status!=='READY')reason_counts[reason]=(reason_counts[reason]||0)+1}}return {total:rows.length,new:added,skipped:statuses.SKIPPED,rejected:statuses.REJECTED,needs_mapping:statuses['NEEDS MAPPING'],statuses,reason_counts}}
const workspaceDigest=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(x))))).map(x=>x.toString(16).padStart(2,'0')).join('');
function recordStatement(db,records){return db.prepare("INSERT INTO mapped_transactions(payment_key,batch_id,payload,result_json,mapping_snapshot,created_at) SELECT json_extract(value,'$.payment_key'),json_extract(value,'$.batch_id'),json_extract(value,'$.payload'),json_extract(value,'$.result'),json_extract(value,'$.mapping_snapshot'),json_extract(value,'$.created_at') FROM json_each(?) WHERE 1 ON CONFLICT(payment_key) DO UPDATE SET result_json=excluded.result_json,mapping_snapshot=excluded.mapping_snapshot").bind(JSON.stringify(records.map(r=>({payment_key:r.payment_key,batch_id:r.batch_id,payload:JSON.stringify(r.payload),result:JSON.stringify(r.result),mapping_snapshot:r.mapping_snapshot?JSON.stringify(r.mapping_snapshot):null,created_at:r.created_at}))))}
function settlementStatement(db,records,batch,t){return db.prepare("INSERT INTO bank_settlements(settlement_key,batch_id,payload,created_at) SELECT json_extract(value,'$.settlement_key'),?,value,? FROM json_each(?)").bind(batch,t,JSON.stringify(records))}
function changedRecords(before,after){let old=new Map(before.map(x=>[x.payment_key,x]));return after.filter(r=>{let p=old.get(r.payment_key);return !p||JSON.stringify(p.result)!==JSON.stringify(r.result)||JSON.stringify(p.mapping_snapshot)!==JSON.stringify(r.mapping_snapshot)})}
function chunks(rows,size=40){let out=[];for(let i=0;i<rows.length;i+=size)out.push(rows.slice(i,i+size));return out}
async function workspaceCommit(db,s,statements){await db.batch([db.prepare('INSERT INTO workspace_commits VALUES(?,?)').bind(s.revision+1,now()),...statements])}
function checkMappingReference(v,versions){if(['merchant','loan_override'].includes(v.kind)&&!versions.some(x=>x.kind==='lending_partner'&&x.record_key===key(v.data.lending_partner)))throw Error('Lending partner code '+v.data.lending_partner+' does not exist')}
function nextMappingVersion(kind,raw,versions,{createOnly=false}={}){
 const d=validateMapping(kind,raw),recordKey=key(d[mappingKeyField[kind]]),previous=versions.filter(v=>v.kind===kind&&v.record_key===recordKey).sort((a,b)=>b.version-a.version)[0];if(createOnly&&previous)throw Error('Record already exists; edit the existing mapping');
 if(previous?.data.legacy_calculation_mode)d.legacy_calculation_mode=previous.data.legacy_calculation_mode;
 return toVersion(kind,d,(previous?.version||0)+1);
}
function reRun(s,versions=s.versions,settlements=s.settlements,records=s.records,asOf=today()){return reconcileAll(records,versions,settlements,asOf)}
async function saveMapping(db,b){const s=await workspaceState(db),v=nextMappingVersion(b.kind,b.data,s.versions,{createOnly:!!b.create_only});if(b.expected_revision!==undefined&&b.expected_revision!==s.revision)throw Error('Workspace changed. Refresh and try again.');checkMappingReference(v,s.versions);const versions=[...s.versions,v],calc=reRun(s,versions),changed=changedRecords(s.records,calc.records);await workspaceCommit(db,s,[mappingVersionStatement(db,v),...chunks(changed).map(x=>recordStatement(db,x))]);return {saved:v,rerun:changed.length,state:workspacePublic(await workspaceState(db))}}
const legacyHeaders=['payment_id','loan_id','order_id','pg','mid','internal_amount','pg_amount','pg_fee','seller_account','partner_account','seller_credit','partner_credit','seller_utr','partner_utr','payment_status'];
function parseImportKind(b){let k=clean(b.kind);if(['transactions','settlements','legacy',...MAPPING_KINDS].includes(k))return k;throw Error('Unknown import type')}
async function previewWorkspace(db,b){
 const s=await workspaceState(db),kind=parseImportKind(b),isMapping=MAPPING_KINDS.includes(kind),legacy=kind==='legacy',filename=clean(b.filename||kind+'.csv'),asOf=today(),batch=uid(),t=now();
 const headers=isMapping?mappingHeaders[kind].filter(x=>!['effective_to','refund_account','flat_fee','fee_tolerance'].includes(x)):kind==='settlements'?SETTLEMENT_HEADERS.slice(0,5):legacy?legacyHeaders:TX_HEADERS.slice(0,6);
 const parsed=csvFile(b.csv,headers,!legacy&&kind==='transactions'?{merchant_id:['mid']}:{}),rows=[],newRecords=[],newSettlements=[],newVersions=[],seen=new Set(),existingIDs=new Set([...s.records.map(x=>x.payment_key),...s.archived_ids.map(key)]),existingSettlements=new Set(s.settlements.map(x=>x.settlement_key));
 for(const row of parsed.rows){
  const label=row.raw.payment_id||row.raw.utr||row.raw[mappingKeyField[kind]]||'',out={row_number:row.row_number,id:label,raw:row.raw,reasons:[]};
  try{
   if(row.invalid)throw Error(row.invalid);
   if(isMapping){let v=nextMappingVersion(kind,row.raw,[...s.versions,...newVersions]);checkMappingReference(v,[...s.versions,...newVersions]);if(seen.has(v.record_key))throw Error('Repeated mapping key in file');seen.add(v.record_key);newVersions.push(v);out.status='READY';out.reasons=['Mapping version '+v.version+' ready to save']}
   else if(kind==='settlements'){let data=settlementInput(row.raw);if(existingSettlements.has(data.settlement_key)||seen.has(data.settlement_key)){out.status='SKIPPED';out.reasons=['Repeated bank settlement; existing evidence unchanged']}else{seen.add(data.settlement_key);newSettlements.push(data);out.status='READY';out.reasons=['Bank evidence accepted for matching']}}
   else {
    const txId=required(row.raw.payment_id,'payment_id'),k=key(txId);
    if(existingIDs.has(k)||seen.has(k)){out.status='SKIPPED';out.reasons=['Repeated payment_id; original record unchanged']}
    else {const data=transactionInput(row.raw,legacy,asOf);seen.add(k);newRecords.push({payment_key:k,batch_id:batch,payload:data,result:{},mapping_snapshot:null,created_at:t});out.payment_key=k}
   }
  }catch(e){out.status='REJECTED';out.reasons=[e.message]}
  rows.push(out);
 }
 const calc=reRun(s,[...s.versions,...newVersions],[...s.settlements,...newSettlements],[...s.records,...newRecords],asOf),by=new Map(calc.records.map(r=>[r.payment_key,r]));
 for(const r of rows){if(r.payment_key){let x=by.get(r.payment_key);r.status=x.result.status;r.reasons=x.result.reasons;r.warnings=x.result.warnings;r.expected=x.result.expected;r.mapping_version=x.result.mapping_version}}
 if(kind==='settlements'){let unmatched=new Set(calc.unmatched.map(x=>x.settlement_key));for(let r of rows)if(r.status==='READY'){let item=settlementInput(r.raw);if(unmatched.has(item.settlement_key)){r.status='PENDING';r.reasons=['Bank credit stored; awaiting an unambiguous payment match']}}}
 const summary=importSummary(rows),signature=await workspaceDigest([s.revision,kind,filename,b.csv,rows.map(r=>[r.status,r.reasons])]),preview={kind,filename,rows,summary,signature};
 if(!b.commit)return preview;
 if(b.signature!==signature)throw Error('The workspace or validation results changed. Validate the file again before proceeding.');
 let changed=changedRecords(s.records,calc.records);const persistedRows=rows.map(r=>({...r,reasons:r.reasons,raw:r.raw}));
 // Record every outcome and keep the original file values even for rejected rows.
 await workspaceCommit(db,s,[...newVersions.map(v=>mappingVersionStatement(db,v)),...chunks(changed).map(rs=>recordStatement(db,rs)),...chunks(newSettlements).map(rs=>settlementStatement(db,rs,batch,t)),db.prepare('INSERT INTO import_batches VALUES(?,?,?,?,?,?)').bind(batch,filename,kind,t,JSON.stringify(summary),JSON.stringify(persistedRows))]);
 return {...preview,batch_id:batch,updated_transactions:changed.length,state:workspacePublic(await workspaceState(db))};
}
// Synthetic portfolio demo: derives valid and exception templates from the verified
// fixtures, with independent identifiers and dates across recent weeks.
function dashboardSample(){
 const parsed=csvFile(ACCEPTANCE_LOGIC_CSV),templates=parsed.rows.map(r=>r.raw),issues=[12,14,16,19,22,23,28,32,33],rows=[],base=Date.parse(today()+'T00:00:00Z');
 let n=0;
 for(let day=0;day<18;day++){let count=2+(day*7%4);for(let j=0;j<count;j++){
   const useIssue=(j===count-1&&day%3!==0),ix=useIssue?issues[day%issues.length]-1:(day*3+j*2)%11,t=templates[ix],code=String(++n).padStart(3,'0');
   rows.push({...t,payment_id:'pay_DASH_'+code,loan_id:'loan_DASH_'+code,order_id:'order_DASH_'+code,payment_date:new Date(base-(17-day)*86400000).toISOString().slice(0,10),seller_utr:t.seller_utr?'UTR_DASH_PLATFORM_'+code:'',partner_utr:t.partner_utr?'UTR_DASH_LENDER_'+code:''})
 }}
 return csvOutput([...parsed.headers,'payment_date'],rows);
}
function workspaceSamples(kind){
 if(kind==='dashboard-demo')return dashboardSample();
 if(kind==='lifecycle')return lifeSampleEvents();if(kind==='lifecycle-transactions')return lifeSamplePayments();if(kind.startsWith('lifecycle-template-'))return lifecycleTemplate(lifeNorm(kind.slice(19)));
 if(kind==='test-logic')return ACCEPTANCE_LOGIC_CSV;if(kind==='test-bad-inputs')return ACCEPTANCE_BAD_CSV;
 if(kind==='transactions')return csvOutput(TX_HEADERS,[{payment_id:'pay_DEMO_001',loan_id:'loan_DEMO_001',merchant_id:'rzp_mid_LENDIFY_01',amount:'4494.00',payment_status:'CAPTURED',payment_date:'2025-11-12',order_id:'order_DEMO_001'},{payment_id:'pay_DEMO_002',loan_id:'loan_DEMO_002',merchant_id:'cf_mid_LENDIFY_02',amount:'3333.33',payment_status:'CAPTURED',payment_date:'2025-11-12',order_id:'order_DEMO_002'},{payment_id:'pay_DEMO_003',loan_id:'loan_DEMO_003',merchant_id:'payu_mid_LENDIFY_03',amount:'1000.00',payment_status:'CAPTURED',payment_date:'2025-11-12',order_id:'order_DEMO_003'},{payment_id:'pay_DEMO_004',loan_id:'loan_DEMO_004',merchant_id:'MID_DEMO_UNMAPPED',amount:'1500.00',payment_status:'CAPTURED',payment_date:'2025-11-12',order_id:'order_DEMO_004'}]);
 if(kind==='settlements')return csvOutput(SETTLEMENT_HEADERS,[{utr:'HDFC-DEMO-0001',beneficiary_account:'acc_NorthwindEscrow_HDFC',amount:'3949.15',credit_date:'2025-11-13',bank:'HDFC Bank',payment_id:'pay_DEMO_001'},{utr:'ICICI-DEMO-0001',beneficiary_account:'acc_LendifyCollections_ICICI',amount:'438.79',credit_date:'2025-11-13',bank:'ICICI Bank',payment_id:'pay_DEMO_001'},{utr:'AXIS-DEMO-0002',beneficiary_account:'acc_BluepeakEscrow_Axis',amount:'2929.19',credit_date:'2025-11-13',bank:'Axis Bank',payment_id:'pay_DEMO_002'},{utr:'ICICI-DEMO-0002',beneficiary_account:'acc_LendifyCollections_ICICI',amount:'325.47',credit_date:'2025-11-13',bank:'ICICI Bank',payment_id:'pay_DEMO_002'}]);
 if(kind==='legacy')return sampleCSV();
 if(kind==='loan_override')return csvOutput(mappingHeaders[kind],[{loan_id:'loan_DEMO_001',lending_partner:'LP_BLUEPEAK_DEMO',reason:'Fictional lender reassignment',effective_from:'2025-11-01',active:'yes'}]);
 if(MAPPING_KINDS.includes(kind))return csvOutput(mappingHeaders[kind],seedMappingData().filter(([k,d])=>k===kind&&!String(d[mappingKeyField[kind]]).includes('LEGACY')&&!/^(CF_DEMO|RZ_DEMO)/.test(d[mappingKeyField[kind]])).map(x=>x[1]));
 throw Error('Unknown sample type')
}
async function workspaceAPI(req,db,path){
 if(req.method==='GET'&&path==='/api/workspace/acceptance')return new Response(ACCEPTANCE_REPORT,{headers:{'content-type':'application/json; charset=utf-8','content-disposition':'attachment; filename="acceptance-results.json"'}});
 if(req.method==='GET'&&path==='/api/workspace/lifecycle')return json(await lifecycleState(db));
 if(req.method==='GET'&&path==='/api/workspace/state')return json(workspacePublic(await workspaceState(db)));
 if(req.method==='GET'&&path.startsWith('/api/workspace/sample/')){let kind=path.split('/').pop(),csv=workspaceSamples(kind);return new Response(csv,{headers:{'content-type':'text/csv; charset=utf-8','content-disposition':'attachment; filename="reconcile360-'+kind+'.csv"'}})}
 if(req.method==='POST'){
  let b=await req.json();
  if(path==='/api/workspace/workflow')return json(await workflowSnapshot(db,b));
  if(path==='/api/workspace/explore')return json(await exploreWorkspace(db,b));
  if(path==='/api/workspace/ask')return json(await askAnalytics(db,b));
  if(path==='/api/workspace/live/pulse')return json(await livePulse(db,b));
  if(path==='/api/workspace/live/detail')return json(await liveDetail(db,b.payment_key));
  if(path==='/api/workspace/control-logic')return json(await inspectControlLogic(db,b));
  if(path==='/api/workspace/import')return json(await (b.kind==='lifecycle'?importLifecycle(db,b):previewWorkspace(db,b)));
  if(path==='/api/workspace/mapping')return json(await saveMapping(db,b));
  if(path==='/api/workspace/rerun'){let s=await workspaceState(db),calc=reRun(s),changed=changedRecords(s.records,calc.records);if(changed.length)await workspaceCommit(db,s,chunks(changed).map(x=>recordStatement(db,x)));return json({updated:changed.length,state:workspacePublic(await workspaceState(db))})}
 }
 return json({error:'Not found'},404);
}
