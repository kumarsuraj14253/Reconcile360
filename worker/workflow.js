// The workflow is a read-only projection of persisted reconciliation traces.
// Advancing the simulation uses the existing synthetic ingestion path; imported files
// are never mutated. An animated connector represents replay of a recorded evaluation,
// not independent network calls or real movement of money.
const WORKFLOW_LIMIT=30;
const workflowResult=x=>({status:x.status,trace:x.trace||{},reasons:x.reasons||[],warnings:x.warnings||[],expected:x.expected||null,credits:x.credits||{},mapping_version:x.mapping_version||null,enriched:x.enriched||null});
function workflowRecord(r,extras={}){
 const t=r.payload||{},x=r.result||{};
 return {key:r.payment_key,id:t.payment_id||'',loan:t.loan_id||'',mid:t.merchant_id||'',gateway:x.enriched?.payment_gateway||t.uploaded_gateway||'Unmapped',amount:t.amount??null,payment_status:t.payment_status||'',payment_date:t.payment_date||'',received_at:Date.parse(r.created_at),batch_id:r.batch_id||null,result:workflowResult(x),...extras};
}
// Deterministic, time-gated synthetic lifecycle adapter. Generated source records
// use the immutable simulated payment and bank evidence; they are never added to
// the operator's imported lifecycle register or the reconciliation ledger.
// Short delays are demo time, not measured SLAs.
function workflowSimLifecycle(row,d,ms,result){
 const t=d.record.payload,id=t.payment_id,base=row.received_at,roll=liveHash(id),events=[];
 const emit=(offset,type,status,ref,source,attrs={},amount=null,extra={})=>{
  const at=base+offset;if(at>ms)return;
  const raw={event_id:'evt_SIM_'+id+'_'+type+'_'+offset,event_type:type,payment_id:id,loan_id:t.loan_id,event_time:new Date(at).toISOString(),source,status,reference:ref,attributes:JSON.stringify(attrs),...(amount==null?{}:{amount:String(amount),amount_unit:'PAISE'}),...extra};
  events.push(lifecycleInput(raw,[d.record]));
 };
 emit(0,'GATEWAY',t.payment_status,'gateway_'+id,'PAYMENT_GATEWAY',{gateway:row.gateway,gateway_transaction_id:id},t.gateway_amount);
 if(['CAPTURED','SETTLED'].includes(t.payment_status)){
  const close=roll%3!==0,refund=roll%4===0&&close?Math.max(1,Math.floor(t.amount/20)):0,applied=t.amount-refund,dues=close?0:t.amount,loanState=close?'COMPLETED':'DISBURSED';
  emit(4000,'LMS_SETTLEMENT','PENDING','lms_'+id,'LMS',{expected_hours:24},t.amount);
  emit(8000,'LMS_SETTLEMENT','DONE','lms_'+id,'LMS',{settlement_source:'NORMAL_REPAYMENT',applied_paise:applied,refund_paise:refund},t.amount);
  emit(9000,'LEDGER','VERIFIED','ledger_'+id,'LMS',{credit_total_paise:applied,distributed_paise:applied,remaining_total_paise:dues,remaining_principal_paise:dues,remaining_interest_paise:0,remaining_penalty_paise:0,remaining_bounce_paise:0,remaining_processing_fee_paise:0});
  emit(11000,'LOAN_STATUS',loanState,'loan_'+id,'LMS',{metadata_status:loanState,closure_path:close?'NORMAL_REPAYMENT':'',...(close?{closed_at:new Date(base+11000).toISOString()}:{}),partner_required:true});
  if(close){emit(13500,'MANDATE','DEACTIVATED','mandate_'+id,'LMS');emit(14500,'COLLECTION','REMOVED','collections_'+id,'LMS');emit(15500,'CLOSURE_DOCUMENT','GENERATED','doc_'+id,'LMS',{document_type:'NO_DUES_CERTIFICATE',document_reference:'NDC_SIM_'+id})}
  const e=d.record.result.expected,r=d.record.result,credit=r.credits?.lending_partner,account=r.enriched?.lending_partner_beneficiary_account||r.enriched?.lending_partner_account;
  const partnerProof=credit?.utr&&d.settlements.find(s=>s.utr===credit.utr&&s.amount===e?.lending_partner_amount&&s.beneficiary_account===account);
  const lenderRef='routing_'+id,batchRef='transfer_'+id,settleOffset=Math.max(17000,row.evidence_at-base);
  if(e&&e.lending_partner_amount!=null){
   emit(12000,'ROUTING','PENDING',lenderRef,'LSP',{enabled:true,destination_count:1,payment_or_refund:'PAYMENT'},e.lending_partner_amount,{parent_reference:batchRef});
   emit(14000,'ESCROW_TRANSFER','PROCESSING',batchRef,'LSP',{trd_total_paise:e.lending_partner_amount,expected_hours:48},e.lending_partner_amount);
   if(partnerProof){
    const extra={bank_reference:partnerProof.utr,account:partnerProof.beneficiary_account};
    emit(settleOffset,'ROUTING','SETTLED',lenderRef,'LSP',{enabled:true,destination_count:1,payment_or_refund:'PAYMENT'},partnerProof.amount,{...extra,parent_reference:batchRef});
    emit(settleOffset,'ESCROW_TRANSFER','SETTLED',batchRef,'BANK',{bank_confirmed:true,trd_total_paise:partnerProof.amount,recon_amount_paise:partnerProof.amount},partnerProof.amount,extra);
    emit(settleOffset+6000,'PARTNER_SYNC','SYNCED','sync_'+id,'LENDER',{match_required:false},applied);
   }else emit(18000,'PARTNER_SYNC','COLLECTION_UPLOAD_PENDING','sync_'+id,'LENDER',{match_required:false},applied);
  }else emit(18000,'PARTNER_SYNC','ACTION_REQUIRED','sync_'+id,'LENDER',{match_required:false,error:'Merchant mapping required'},applied);
  if(refund){
   // The simulated refund case may require post-routing recovery; never
   // mutate the original reconciliation ledger or model a real debit.
   const post=!!partnerProof&&roll%5===0,ref='refund_'+id,attrs={refund_type:'EXCESS_PAYMENT',gateway:row.gateway,already_routed:post,open_dispute:false,amount_in_paise:refund},when=post?settleOffset+3000:10500,creditAt=Math.max(when+10000,settleOffset+4000),stage=post?'POST_SETTLEMENT':'PRE_SETTLEMENT',blocked=roll%13===0;
   emit(when,'REFUND','CREATED',ref,'LMS',attrs,refund,{stage,rail:'GATEWAY'});
   emit(when+2000,'REFUND','APPROVED',ref,'OPERATIONS',attrs,refund,{stage,rail:'GATEWAY'});
   emit(when+6000,'REFUND','SUBMITTED',ref,'PAYMENT_GATEWAY',attrs,refund,{stage,rail:'GATEWAY'});
   emit(creditAt,'REFUND',blocked?'ACTION_REQUIRED':'CREDITED',ref,'PAYMENT_GATEWAY',attrs,refund,{stage,rail:'GATEWAY',bank_reference:blocked?'':'ARN_SIM_'+id});
   if(post&&!blocked){const more={parent_reference:ref};emit(creditAt+3000,'RECOVERY','REQUESTED','recovery_'+id,'LENDER',{refund_id:ref,expected_paise:refund},refund,more);emit(creditAt+18000,'RECOVERY','RECOVERED','recovery_'+id,'BANK',{refund_id:ref,expected_paise:refund},refund,{...more,bank_reference:'RECOVERY_SIM_'+id})}
  }
 }
 const c=lifecycleCases([{...d.record,result}],events,ms)[0];
 return {tracks:c.tracks,case_id:c.id,case_status:c.overall,track_checks:c.checks.filter(c=>['PASS','FINDING','REVIEW'].includes(c.state)),track_events:events.map(workflowLifeEvent)};
}
const workflowLifeEvent=e=>({event_id:e.event_id,event_time:e.event_time,event_type:e.event_type,status:e.status,source:e.source,reference:e.reference,amount:e.amount,bank_reference:e.bank_reference,account:e.account,attributes:e.attributes,track:LIFE_TYPES[e.event_type]?.track||'capture'});
function workflowSimRecord(row,ms){
 const d=JSON.parse(row.detail_json),arrived=row.evidence_at<=ms,hasEvidence=arrived&&d.settlements.length>0;
 const result=arrived?d.record.result:d.initial_result;
 return workflowRecord(d.record,{gateway:row.gateway,received_at:row.received_at,origin:row.origin,initial:workflowResult(d.initial_result),result:workflowResult(result),evidence_at:hasEvidence?row.evidence_at:null,evidence_count:hasEvidence?d.settlements.length:0,settlements:hasEvidence?d.settlements:[],...workflowSimLifecycle(row,d,ms,result)});
}
function workflowIntakeRow(batch,row){
 const raw=row.raw||{},id=row.id||raw.payment_id||'Row '+row.row_number;
 return {key:'intake:'+batch.id+':'+row.row_number,id,loan:raw.loan_id||'',mid:raw.merchant_id||raw.mid||'',gateway:raw.payment_gateway||raw.pg||'Unmapped',amount:null,payment_status:raw.payment_status||'',payment_date:raw.payment_date||'',received_at:Date.parse(batch.created_at),batch_id:batch.id,origin:'file validation',row_number:row.row_number,result:{status:row.status,reasons:row.reasons||[],trace:{receive:{state:'pass',findings:['CSV row received']},intake:{state:row.status==='REJECTED'?'error':'hold',findings:row.reasons||[]}}},tracks:null,track_events:[]};
}
function workflowSummary(rows){
 const counts=Object.fromEntries([...liveStatuses,'REJECTED','SKIPPED'].map(s=>[s,0])),states={};
 for(const r of rows){counts[r.result.status]=(counts[r.result.status]||0)+1;for(const [id,t] of Object.entries(r.result.trace||{})){states[id]??={pass:0,error:0,hold:0,wait:0,skipped:0};states[id][t.state]=(states[id][t.state]||0)+1}}
 return {total:rows.length,counts,states};
}
function workflowEvents(rows){
 const feed=[];
 for(const r of rows){
  const historical=r.initial||r.result;
  feed.push({id:r.key+':received',key:r.key,payment_id:r.id,gateway:r.gateway,time:r.received_at,phase:r.initial?'initial':'current',kind:r.origin==='file validation'?'Intake validation':r.origin==='file'?'File payment stored':'Payment received',status:historical.status,detail:historical.reasons?.[0]||'Stored reconciliation trace'});
  if(r.evidence_at)feed.push({id:r.key+':evidence',key:r.key,payment_id:r.id,gateway:r.gateway,time:r.evidence_at,phase:'current',kind:'Bank evidence received',status:r.result.status,track:'evidence',detail:r.evidence_count+' bank credit record(s) available; reconciliation evaluated with evidence'});
  for(const e of (r.track_events||[]).filter(e=>e.track!=='capture'))feed.push({id:r.key+':'+e.event_id,key:r.key,payment_id:r.id,gateway:r.gateway,time:Date.parse(e.event_time),phase:'current',kind:e.event_type.replaceAll('_',' '),status:e.status,track:e.track,detail:e.source+' · '+(e.reference||e.event_id),lifecycle:true});
 }
 return feed.filter(e=>Number.isFinite(e.time)).sort((a,b)=>b.time-a.time||a.id.localeCompare(b.id));
}
async function workflowSnapshot(db,b,ms=Date.now()){
 const source=b.source==='uploaded'?'uploaded':'simulation',gateway=['ALL',...WORKSPACE_GATEWAYS,'Unmapped'].includes(b.gateway)?b.gateway:'ALL';let rows=[],pinned=null,total=0;
 if(source==='simulation'){
  await liveAdvance(db,{trigger:b.trigger,advance:b.advance,gateway},ms);
  const filtered=await all(db,"SELECT * FROM demo_live_payments WHERE received_at<=? AND (?='ALL' OR gateway=?) ORDER BY received_at DESC,payment_key DESC LIMIT ?",ms,gateway,gateway,WORKFLOW_LIMIT);
  rows=filtered.map(r=>workflowSimRecord(r,ms));
  total=(await db.prepare("SELECT COUNT(*) AS n FROM demo_live_payments WHERE received_at<=? AND received_at>=? AND (?='ALL' OR gateway=?)").bind(ms,liveStart(liveDay(ms)),gateway,gateway).first()).n;
  if(b.selected&&!rows.some(r=>r.key===b.selected)){const r=await db.prepare("SELECT * FROM demo_live_payments WHERE payment_key=? AND received_at<=? AND (?='ALL' OR gateway=?)").bind(key(b.selected),ms,gateway,gateway).first();if(r)pinned=workflowSimRecord(r,ms)}
 }else{
  const w=await workspaceState(db),ev=await lifecycleEvents(db),cases=lifecycleCases(w.records,ev),caseBy=new Map(cases.filter(c=>c.has_transaction).map(c=>[key(c.payment_id),c])),evBy=new Map(ev.map(e=>[e.event_id,e]));
  const normalized=w.records.map(r=>{const c=caseBy.get(r.payment_key),events=(c?.events||[]).map(id=>evBy.get(id)).filter(Boolean).map(workflowLifeEvent);return workflowRecord(r,{origin:'file',tracks:c?.tracks||null,track_checks:c?.checks||[],case_id:c?.id||null,case_status:c?.overall||null,track_events:events,evidence_count:Object.values(r.result.credits||{}).filter(c=>c?.amount!=null).length})});
  for(const batch of w.batches.filter(b=>['transactions','legacy'].includes(b.kind)))for(const row of batch.rows)if(['REJECTED','SKIPPED'].includes(row.status))normalized.push(workflowIntakeRow(batch,row));
  const filtered=normalized.filter(r=>gateway==='ALL'||key(r.gateway)===key(gateway)).sort((a,b)=>b.received_at-a.received_at||a.key.localeCompare(b.key));
  total=filtered.length;rows=filtered.slice(0,WORKFLOW_LIMIT);pinned=filtered.find(r=>r.key===b.selected&&!rows.includes(r))||null;
 }
 return {source,lifecycle_origin:source==='simulation'?'deterministic synthetic scenario evidence':'imported lifecycle evidence',gateway,as_of:ms,limit:WORKFLOW_LIMIT,total,records:rows,pinned,summary:workflowSummary(rows),events:workflowEvents(rows),catalog:CONTROL_LOGIC,lifecycle_tracks:LIFE_TRACKS.filter(t=>t.id!=='capture')};
}
