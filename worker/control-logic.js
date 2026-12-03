// Canonical control catalog. Its ordered group keys are used by the reconciliation
// engine itself, and the same metadata drives the visual control-logic workspace.
const CONTROL_LOGIC={
 version:'1.1.0',
 groups:['mapping','status','amount','fee','beneficiary','split','utr','duplicates'],
 nodes:[
  {id:'receive',kind:'trigger',title:'Transaction received',subtitle:'Input event',description:'Receive a transaction CSV or the original Legacy CSV. Bank settlement evidence can arrive separately.',checks:['Read payment ID, loan ID, merchant ID, amount, status and date.','Accept column aliases and normalise status and identifiers.'],action:'import'},
  {id:'intake',kind:'control',title:'Validate & deduplicate',subtitle:'Import control',description:'Check the file and the row before storing a payment. Invalid records are rejected and repeated payment IDs are skipped without replacing the original.',checks:['1–200 rows, up to 1 MB. Required fields and recognised payment status.','Non-negative numeric amounts, at most two decimal places.','Check repeated payment IDs in this file, earlier batches and archived records.'],action:'import'},
  {id:'mapping',kind:'control',title:'Resolve merchant mapping',subtitle:'Effective-dated rules',description:'Find the merchant ID (trimmed and case-insensitive) on the payment date. Resolve the lending partner, any loan override and the beneficiary accounts. Compare an uploaded gateway separately.',checks:['Use approved, active versions on the payment date.','Unknown, inactive, expired or unavailable mappings hold the payment.','Gateway mismatch is an exception.'],action:'merchant'},
  {id:'evidence',kind:'data',title:'Match bank evidence',subtitle:'Settlement input',description:'Link received bank credits to the payment. A missing settlement is not by itself a mismatch.',checks:['Direct payment ID match first.','Otherwise unique beneficiary + amount match within ±3 days.','Shared UTR allowed for a verified daily batch total.'],action:'import'},
  {id:'status',kind:'control',title:'Payment status & holds',subtitle:'Eligibility control',description:'Evaluate capture, refunds, failures and the configured lending partner cooling-off period.',checks:['CAPTURED or SETTLED can become READY only with matched evidence.','Authorised or initiated payments await capture.','Failed, refunded or cancelled with money moved are exceptions; without credit they are not eligible.','Missing settlement or cooling-off holds remain pending.'],action:'lending_partner'},
  {id:'amount',kind:'control',title:'Check payment amount',subtitle:'Amount control',description:'Compare the original amount against the reported gateway amount. A zero amount cannot be approved.',checks:['Internal amount must equal gateway amount exactly.','Zero-amount payment is an exception.'],action:null},
  {id:'fee',kind:'calculation',title:'Calculate gateway fee',subtitle:'Fee + GST',description:'Compute the expected fee using the effective merchant mapping and round half-up to two decimal places.',checks:['Fee = gateway amount × fee % × (1 + GST %) + flat fee.','Reported fee difference must not exceed configured tolerance.','If fee is absent, use expected fee. Fee may not exceed gateway amount.'],action:'merchant'},
  {id:'beneficiary',kind:'control',title:'Verify beneficiary accounts',subtitle:'Bank account control',description:'Compare reported or matched bank credits with the mapped platform and lending partner beneficiaries, including loan-specific overrides.',checks:['Each credit must reach the exact mapped account.','Detect swapped accounts and conflicting credits.'],action:'merchant'},
  {id:'split',kind:'calculation',title:'Verify allocation split',subtitle:'Net settlement',description:'Deduct the expected gateway fee, calculate the effective lending partner share and allocate the remainder to the platform.',checks:['Round lending partner share half-up to paise.','Platform receives residual paise. Legacy gross split retained for the historic mapping.','Compare each received credit independently; total credits cannot exceed net.'],action:'lending_partner'},
  {id:'utr',kind:'control',title:'Validate bank references',subtitle:'UTR integrity',description:'Check bank reference numbers on each credited amount and across the transaction register.',checks:['Every present credit needs a UTR.','Same UTR for both beneficiaries is an exception.','Reused UTR across payments is an exception unless the verified batch matches.'],action:null},
  {id:'duplicates',kind:'control',title:'Check duplicate orders',subtitle:'Order integrity',description:'Check captured or settled payments against earlier payments on the same order.',checks:['Second captured payment for the same order is an exception; refund expected.'],action:null},
  {id:'decision',kind:'decision',title:'Reconciliation decision',subtitle:'All checks evaluated',description:'Collect every applicable finding in the configured group order; do not stop upon the first failure. Apply outcome precedence to determine the final transaction result.',checks:['Needs mapping precedes exceptions.','Exceptions precede eligibility and holds.','Ready only after both credits are present and checks pass.'],action:'results'}
 ],
 outcomes:[
  {id:'needs-mapping',status:'NEEDS MAPPING',title:'Needs mapping',subtitle:'Resolve configuration',kind:'hold',description:'Merchant or related effective mapping is unavailable. Save a valid mapping to automatically re-run held records.',action:'merchant'},
  {id:'exception',status:'EXCEPTION',title:'Exception',subtitle:'Investigate findings',kind:'error',description:'One or more reconciliation checks failed. All reasons are retained for investigation.',action:'results'},
  {id:'not-eligible',status:'NOT ELIGIBLE',title:'Not eligible',subtitle:'No settlement expected',kind:'neutral',description:'Failed, refunded or cancelled payment without money movement is not eligible for settlement.',action:'results'},
  {id:'pending',status:'PENDING',title:'Pending',subtitle:'Await evidence / capture',kind:'hold',description:'Waiting for capture, bank evidence or the cooling-off window to expire. A later settlement import or re-run can update the outcome.',action:'results'},
  {id:'ready',status:'READY',title:'Ready',subtitle:'Reconciled successfully',kind:'success',description:'All applicable checks pass and both beneficiary credits are present. This is a reconciliation result, not an instruction to transfer money.',action:'results'}
 ],
 intakeOutcomes:[
  {id:'rejected',status:'REJECTED',title:'Rejected',subtitle:'Invalid row',kind:'error',description:'Failed file or row validation; recorded in batch history without inserting a transaction.',action:'batches'},
  {id:'skipped',status:'SKIPPED',title:'Skipped',subtitle:'Repeated payment ID',kind:'neutral',description:'Payment ID already exists; the original record remains unchanged.',action:'batches'}
 ],
 order:['receive','intake','mapping','evidence','status','amount','fee','beneficiary','split','utr','duplicates','decision']
};
function controlDecision({missing,errors,notEligible,pending,captured,credits}){
 const flags={'NEEDS MAPPING':!!missing,EXCEPTION:errors.length>0,'NOT ELIGIBLE':notEligible,PENDING:pending.length>0||!captured||credits.platform?.amount==null||credits.lending_partner?.amount==null,READY:true};
 return CONTROL_LOGIC.outcomes.find(o=>flags[o.status]).status;
}
function reconciliationTrace(p,groups,pending,statusIssues,missing,status,warnings){
 const c=p.credits,trace={receive:{state:'pass',findings:['Transaction accepted into reconciliation']},intake:{state:'pass',findings:['Passed input validation and payment ID deduplication']}};
 for(const id of CONTROL_LOGIC.groups){
  const findings=[...new Set(groups[id])];
  let state=findings.length?'error':'pass';
  if(id==='mapping'&&missing)state='hold';
  if(id==='status'&&findings.length&&!statusIssues.length)state='hold';
  if(['fee','beneficiary','split'].includes(id)&&!p.mapping)state='skipped';
  if(['beneficiary','split'].includes(id)&&!c.platform&&!c.lending_partner&&!findings.length)state='wait';
  if(id==='utr'&&!c.platform&&!c.lending_partner&&!findings.length)state='wait';
  if(id==='duplicates'&&(!allowedCapture(p.tx)||!p.tx.order_id)&&!findings.length)state='skipped';
  trace[id]={state,findings,...(id==='utr'&&warnings.length?{warnings}:{})};
 }
 const actual=Object.entries(c).filter(([,v])=>v?.amount!=null);
 trace.evidence={state:actual.length===2?'pass':actual.length?'wait':'hold',findings:actual.length===2?['Both beneficiary credits are present; amount, account and UTR controls run separately.']:actual.length?['One beneficiary credit is present.']:['No settlement evidence matched.']};
 trace.decision={state:status==='READY'?'pass':status==='EXCEPTION'?'error':'hold',findings:[status]};
 return trace;
}
// Read-only evaluation using the real engine. Synthetic simulations deliberately
// use a fresh duplicate context, so they never contaminate the payment register.
async function inspectControlLogic(db,body){
 const s=await workspaceState(db),mode=clean(body.mode||'simulate');
 if(mode==='transaction'){
  const record=s.records.find(r=>r.payment_key===key(body.payment_id));if(!record)throw Error('Payment not found');
  const calc=reRun(s),r=calc.records.find(r=>r.payment_key===record.payment_key);
  return {mode,revision:s.revision,record:r,stored_status:record.result.status,as_of:today()};
 }
 if(mode!=='simulate')throw Error('Unknown control logic mode');
 const merchant_id=required(body.merchant_id,'merchant_id'),payment_date=dateValue(body.payment_date||today(),'Payment date'),amount=currency(String(body.amount??'10000'),'amount'),scenario=clean(body.scenario||'matched');
 if(!['matched','awaiting','failed','refunded','authorised','amount_mismatch','fee_mismatch','wrong_beneficiary','split_mismatch','missing_utr','duplicate_order','duplicate_payment','bad_input'].includes(scenario))throw Error('Unknown scenario');
 const t={payment_id:'SIMULATED-PAYMENT',loan_id:clean(body.loan_id)||'SIMULATED-LOAN',order_id:'SIMULATED-ORDER',merchant_id,amount,gateway_amount:amount,gateway_fee:null,payment_status:scenario==='failed'?'FAILED':scenario==='refunded'?'REFUNDED':scenario==='authorised'?'AUTHORIZED':'CAPTURED',payment_date,uploaded_gateway:'',raw:{},legacy:false};
 if(scenario==='duplicate_payment'||scenario==='bad_input'){
  const id='SIM-'+uid(),row={payment_id:id,loan_id:t.loan_id,merchant_id,payment_status:'CAPTURED',payment_date,amount:scenario==='bad_input'?'1.001':amount/100};
  const preview=await previewWorkspace(db,{kind:'transactions',filename:'dry-run.csv',csv:csvOutput(TX_HEADERS,scenario==='duplicate_payment'?[row,row]:[row])}),out=preview.rows.at(-1),{status,reasons}=out;
  return {mode,revision:s.revision,as_of:today(),record:{payload:t,result:{status,reasons,warnings:[],trace:{receive:{state:'pass',findings:['Synthetic input received']},intake:{state:status==='REJECTED'?'error':'hold',findings:reasons}}}}};
 }
 if(scenario==='amount_mismatch')t.gateway_amount=amount+100;
 const p=prepareTransaction(t,null,s.versions);
 if(p.mapping){
  const e=p.expected;
  if(scenario==='fee_mismatch')t.gateway_fee=e.fee+Math.max(500,currency(p.mapping.merchant.data.fee_tolerance,'Fee tolerance')+1);
  if(!['awaiting','authorised','failed'].includes(scenario)&&e.net>=0&&e.lending_partner_amount>=0){
   p.credits.platform={account:p.mapping.platform_account,amount:e.platform_amount,utr:'SIM-PLATFORM-UTR',source:'Simulation'};
   p.credits.lending_partner={account:p.mapping.lending_partner_account,amount:e.lending_partner_amount,utr:'SIM-LENDING-UTR',source:'Simulation'};
   if(scenario==='wrong_beneficiary')p.credits.lending_partner.account='acc_SIM_UNEXPECTED';
   if(scenario==='split_mismatch')p.credits.lending_partner.amount+=1;
   if(scenario==='missing_utr')p.credits.lending_partner.utr='';
  }
 }
 const ctx={orderSeen:new Map(),utrSeen:new Map(),asOf:today()};
 if(scenario==='duplicate_order')ctx.orderSeen.set(key(t.order_id),'SIMULATED-PRIOR-PAYMENT');
 return {mode,revision:s.revision,as_of:today(),record:{payload:t,result:reconcilePrepared(p,ctx),mapping_snapshot:p.mapping}};
}
