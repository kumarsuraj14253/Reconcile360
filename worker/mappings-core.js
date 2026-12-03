// Mapping-led reconciliation. All currency math uses integer paise and exact half-up rounding.
const MAPPING_KINDS=['merchant','lending_partner','loan_override','beneficiary'];
const WORKSPACE_GATEWAYS=['Razorpay','Cashfree','PayU'];
const WORKSPACE_STATUSES=['READY','PENDING','EXCEPTION','REJECTED','NEEDS MAPPING','NOT ELIGIBLE','SKIPPED'];
const clean=v=>String(v??'').trim(), key=v=>clean(v).toLowerCase(), uppercase=v=>clean(v).toUpperCase();
const today=()=>new Date(Date.now()+19800000).toISOString().slice(0,10);
const dateValid=v=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const dateValue=(v,label)=>{v=clean(v);if(!dateValid(v))throw Error(label+' must be YYYY-MM-DD');return v};
const currency=(v,label,optional=false)=>{let s=clean(v);if(!s){if(optional)return null;throw Error(label+' is required')}if(s.startsWith('-'))throw Error(label+' cannot be negative');if(/^\d+\.\d{3,}$/.test(s))throw Error(label+' has more than 2 decimal places');if(!/^\d+(?:\.\d{1,2})?$/.test(s))throw Error(label+' must be numeric without thousands separators');let [a,b='']=s.split('.'),n=Number(a)*100+Number((b+'00').slice(0,2));if(!Number.isSafeInteger(n)||n>1e12)throw Error(label+' is out of range');return n};
const required=(v,label)=>{v=clean(v);if(!v)throw Error(label+' is required');if(v.length>160)throw Error(label+' is too long');return v};
const pct=(v,label)=>{const n=currency(v,label);if(n>10000)throw Error(label+' must be 0 to 100');return n/100};
const asMoney=n=>n==null?'':(n/100).toFixed(2), displayMoney=n=>n==null?'not supplied':'₹'+(n/100).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const roundHalfUp=(n,d)=>Number((2n*n+d)/(2n*d));
function calculateAmounts(gatewayAmount,mapping,partner){const feeRate=BigInt(Math.round(mapping.gateway_fee_percent*100)),gstRate=BigInt(Math.round(mapping.gst_percent*100)),flat=currency(mapping.flat_fee,'Flat fee'),fee=roundHalfUp(BigInt(gatewayAmount)*feeRate*(10000n+gstRate),100000000n)+flat,net=gatewayAmount-fee,share=BigInt(Math.round(partner.lending_partner_share_percent*100));const partnerAmount=net>=0?(mapping.legacy_calculation_mode==='GROSS_PLATFORM'?net-roundHalfUp(BigInt(gatewayAmount)*(10000n-share),10000n):roundHalfUp(BigInt(net)*share,10000n)):null;return {fee,net,lending_partner_amount:partnerAmount,platform_amount:partnerAmount==null?null:net-partnerAmount}}
const mappingHeaders={
 merchant:['merchant_id','payment_gateway','gateway_account_name','lending_partner','platform_beneficiary_account','lending_partner_beneficiary_account','gateway_fee_percent','gst_percent','flat_fee','fee_tolerance','refund_account','effective_from','effective_to','active'],
 lending_partner:['partner_code','partner_name','lending_partner_share_percent','cooling_off_days','settlement_bank','settlement_account','effective_from','effective_to','active'],
 loan_override:['loan_id','lending_partner','reason','effective_from','effective_to','active'],
 beneficiary:['account_id','display_name','owner','bank','effective_from','effective_to','active']
};
const mappingKeyField={merchant:'merchant_id',lending_partner:'partner_code',loan_override:'loan_id',beneficiary:'account_id'};
const demoPartner=(code,name,bank,account,cooling=0)=>({partner_code:code,partner_name:name,lending_partner_share_percent:90,cooling_off_days:cooling,settlement_bank:bank,settlement_account:account,active:true,effective_from:'2020-01-01',effective_to:''});
const demoMerchant=(id,gateway,partner,platform,beneficiary,active=true)=>({merchant_id:id,payment_gateway:gateway,gateway_account_name:'Lendify Technologies · '+gateway,lending_partner:partner,platform_beneficiary_account:platform,lending_partner_beneficiary_account:beneficiary,gateway_fee_percent:2,gst_percent:18,flat_fee:'0.00',fee_tolerance:'0.01',refund_account:'',effective_from:'2020-01-01',effective_to:'',active,status:active?'APPROVED':'INACTIVE'});
function seedMappingData(){
 const partners=[demoPartner('LP_NORTHWIND','Northwind Finance NBFC','HDFC Bank','acc_TEST_LENDER_A',0),demoPartner('LP_BLUEPEAK','Bluepeak Capital NBFC','Axis Bank','acc_TEST_LENDER_B',0),demoPartner('LP_MERIDIAN','Meridian Credit Ltd','HDFC Bank','acc_MeridianEscrow_HDFC',3),
 demoPartner('LP_NORTHWIND_DEMO','Northwind Finance NBFC','HDFC Bank','acc_NorthwindEscrow_HDFC',3),demoPartner('LP_BLUEPEAK_DEMO','Bluepeak Capital NBFC','Axis Bank','acc_BluepeakEscrow_Axis',3)];
 const accounts=[['acc_TEST_SELLER_RZP01','Lendify Technologies – Razorpay collections','Platform','ICICI Bank'],['acc_TEST_SELLER_CF11','Lendify Technologies – Cashfree collections','Platform','ICICI Bank'],['acc_TEST_LENDER_A','Northwind Finance NBFC – Escrow','Lending partner','HDFC Bank'],['acc_TEST_LENDER_B','Bluepeak Capital NBFC – Escrow','Lending partner','Axis Bank'],['acc_LendifyCollections_ICICI','Lendify Technologies – Collections','Platform','ICICI Bank'],['acc_NorthwindEscrow_HDFC','Northwind Finance NBFC – Escrow','Lending partner','HDFC Bank'],['acc_BluepeakEscrow_Axis','Bluepeak Capital NBFC – Escrow','Lending partner','Axis Bank'],['acc_MeridianEscrow_HDFC','Meridian Credit Ltd – Escrow','Lending partner','HDFC Bank']].map(([account_id,display_name,owner,bank])=>({account_id,display_name,owner,bank,effective_from:'2020-01-01',effective_to:'',active:true}));
 const merchants=[demoMerchant('rzp_mid_LENDIFY_01','Razorpay','LP_NORTHWIND_DEMO','acc_LendifyCollections_ICICI','acc_NorthwindEscrow_HDFC'),demoMerchant('cf_mid_LENDIFY_02','Cashfree','LP_BLUEPEAK_DEMO','acc_LendifyCollections_ICICI','acc_BluepeakEscrow_Axis'),demoMerchant('payu_mid_LENDIFY_03','PayU','LP_MERIDIAN','acc_LendifyCollections_ICICI','acc_MeridianEscrow_HDFC',false),demoMerchant('MID_TEST_RZP_01','Razorpay','LP_NORTHWIND','acc_TEST_SELLER_RZP01','acc_TEST_LENDER_A'),demoMerchant('MID_TEST_CF_11','Cashfree','LP_BLUEPEAK','acc_TEST_SELLER_CF11','acc_TEST_LENDER_B')];
 const legacyCF={...demoMerchant('CF_DEMO_01','Cashfree','LP_LEGACY_CF','SELLER-001','PARTNER-001'),gateway_account_name:'Legacy demo · Cashfree',gst_percent:0,fee_tolerance:'0.00'};
 const legacyRZ={...demoMerchant('RZ_DEMO_01','Razorpay','LP_LEGACY_RZ','SELLER-002','PARTNER-002'),gateway_account_name:'Legacy demo · Razorpay',gateway_fee_percent:1.5,gst_percent:0,fee_tolerance:'0.00',legacy_calculation_mode:'GROSS_PLATFORM'};
 merchants.push(legacyCF,legacyRZ);partners.push(demoPartner('LP_LEGACY_CF','Northwind Finance NBFC (legacy demo)','HDFC Bank','PARTNER-001'),demoPartner('LP_LEGACY_RZ','Bluepeak Capital NBFC (legacy demo)','Axis Bank','PARTNER-002'));
 return [...merchants.map(data=>['merchant',data]),...partners.map(data=>['lending_partner',data]),...accounts.map(data=>['beneficiary',data])];
}
function validateMapping(kind,raw){
 if(!mappingHeaders[kind])throw Error('Unknown mapping type');const d={};
 for(let f of mappingHeaders[kind])d[f]=clean(raw[f]);
 d.active=raw.active===true||['yes','true','1','active','approved'].includes(key(raw.active));
 d.effective_from=dateValue(d.effective_from||today(),'Effective from');if(d.effective_to){d.effective_to=dateValue(d.effective_to,'Effective to');if(d.effective_to<d.effective_from)throw Error('Effective to is before effective from')}
 required(d[mappingKeyField[kind]],mappingKeyField[kind]);
 if(kind==='merchant'){
  d.payment_gateway=WORKSPACE_GATEWAYS.find(g=>key(g)===key(d.payment_gateway));if(!d.payment_gateway)throw Error('Select Razorpay, Cashfree or PayU');
  for(let f of ['gateway_account_name','lending_partner','platform_beneficiary_account','lending_partner_beneficiary_account'])required(d[f],f);
  if(key(d.platform_beneficiary_account)===key(d.lending_partner_beneficiary_account))throw Error('Platform and lending partner accounts must differ');
  d.gateway_fee_percent=pct(d.gateway_fee_percent,'Gateway fee percent');d.gst_percent=pct(d.gst_percent,'GST percent');d.flat_fee=asMoney(currency(d.flat_fee||'0','Flat fee'));d.fee_tolerance=asMoney(currency(d.fee_tolerance||'0.01','Fee tolerance'));d.status=d.active?'APPROVED':'INACTIVE';
 }else if(kind==='lending_partner'){
  for(let f of ['partner_name','settlement_bank','settlement_account'])required(d[f],f);
  d.lending_partner_share_percent=pct(d.lending_partner_share_percent,'Lending partner share');d.cooling_off_days=Number(d.cooling_off_days||0);if(!Number.isInteger(d.cooling_off_days)||d.cooling_off_days<0||d.cooling_off_days>365)throw Error('Cooling-off days must be a whole number from 0 to 365');
 }else if(kind==='loan_override'){required(d.lending_partner,'Lending partner');required(d.reason,'Override reason')}
 else {for(let f of ['display_name','owner','bank'])required(d[f],f);if(!['Platform','Lending partner'].includes(d.owner))throw Error('Beneficiary owner must be Platform or Lending partner')}
 return d;
}
// Pick a version whose start is most recent at the payment date; never fall back to
// an older approved version if that version was explicitly deactivated or expired.
function versionAt(versions,kind,id,date){return versions.filter(v=>v.kind===kind&&v.record_key===key(id)&&v.effective_from<=date).sort((a,b)=>b.effective_from.localeCompare(a.effective_from)||b.version-a.version)[0]||null}
function available(v,date){return !!v&&!!v.active&&(!v.effective_to||v.effective_to>=date)}
function mappingFor(tx,versions){
 const date=tx.payment_date,m=versionAt(versions,'merchant',tx.merchant_id,date);
 if(!m){const known=versions.some(v=>v.kind==='merchant'&&v.record_key===key(tx.merchant_id));return {error:known?'Mapping not effective on payment date':'Unknown merchant ID '+tx.merchant_id}}
 if(!available(m,date))return {error:m.active?'Mapping expired on payment date':'Mapping inactive'};
 const ov=versionAt(versions,'loan_override',tx.loan_id,date),override=available(ov,date)?ov:null,code=override?override.data.lending_partner:m.data.lending_partner,p=versionAt(versions,'lending_partner',code,date);
 if(!available(p,date))return {error:'Lending partner mapping inactive or not effective on payment date'};
 const account=override?p.data.settlement_account:m.data.lending_partner_beneficiary_account;
 if(!account||!m.data.platform_beneficiary_account)return {error:'Beneficiary account mapping missing'};
 return {merchant:m,partner:p,override,platform_account:m.data.platform_beneficiary_account,lending_partner_account:account};
}
function csvFile(text,requiredHeaders=[],aliases={}){
 if(typeof text!=='string'||new TextEncoder().encode(text).length>1000000)throw Error('CSV must be at most 1 MB');
 const data=reviewCSV(text.replace(/^\uFEFF/,''));if(!data.length)throw Error('CSV is empty');
 const headers=data.shift().map(x=>key(x));if(new Set(headers).size!==headers.length)throw Error('Duplicate column names');
 for(let h of requiredHeaders)if(!headers.includes(h)&&!(aliases[h]||[]).some(x=>headers.includes(x)))throw Error('Missing column: '+h);
 if(!data.length||data.length>200)throw Error('File must contain 1–200 rows');
 return {headers,rows:data.map((r,i)=>({row_number:i+2,raw:Object.fromEntries(headers.map((h,j)=>[h,r[j]??''])),invalid:r.length!==headers.length?'Incorrect number of columns':null}))};
}
function csvOutput(headers,rows){return [headers,...rows.map(r=>headers.map(h=>r[h]??''))].map(r=>r.map(v=>'"'+String(v??'').replace(/"/g,'""').replace(/^([=+\-@\t\r])/,"'$1")+'"').join(',')).join('\r\n')+'\r\n'}
const TX_HEADERS=['payment_id','loan_id','merchant_id','amount','payment_status','payment_date','order_id','gateway_amount','gateway_fee'];
const SETTLEMENT_HEADERS=['utr','beneficiary_account','amount','credit_date','bank','payment_id'];
function transactionInput(raw,legacy=false,asOf=today()){
 let payment_id=required(raw.payment_id,'payment_id'),loan_id=required(raw.loan_id,'loan_id'),merchant_id=required(clean(raw.merchant_id)||raw.mid,'merchant_id'),amount=currency(legacy?raw.internal_amount:raw.amount,'amount'),gateway_amount=currency(legacy?raw.pg_amount:raw.gateway_amount,'gateway_amount',true)??amount,gateway_fee=currency(legacy?raw.pg_fee:raw.gateway_fee,'gateway_fee',true);
 let payment_status=uppercase(required(raw.payment_status,'payment_status'));payment_status=({AUTHORISED:'AUTHORIZED',INITIATE:'INITIATED',SUCCESS:'CAPTURED',PENDING:'INITIATED'})[payment_status]||payment_status;
 if(!['INITIATED','AUTHORIZED','CAPTURED','FAILED','SETTLED','CANCELLED','REFUNDED'].includes(payment_status))throw Error('Unrecognized payment_status: '+payment_status);
 const payment_date=dateValue(clean(raw.payment_date)||(legacy?asOf:''),'payment_date');
 let tx={payment_id,loan_id,merchant_id,amount,gateway_amount,gateway_fee,payment_status,payment_date,order_id:clean(raw.order_id),uploaded_gateway:clean(raw.payment_gateway||raw.gateway||raw.pg),legacy,raw};
 if(legacy){tx.inline={platform:{account:clean(raw.seller_account||raw.platform_beneficiary_account),amount:currency(raw.seller_credit??raw.platform_credit,'platform_credit',true),utr:clean(raw.seller_utr||raw.platform_utr)},lending_partner:{account:clean(raw.partner_account||raw.lending_partner_beneficiary_account),amount:currency(raw.partner_credit??raw.lending_partner_credit,'lending_partner_credit',true),utr:clean(raw.partner_utr||raw.lending_partner_utr)}}}
 return tx;
}
function settlementInput(raw){const p={utr:clean(raw.utr),beneficiary_account:required(raw.beneficiary_account,'beneficiary_account'),amount:currency(raw.amount,'amount'),credit_date:dateValue(raw.credit_date,'credit_date'),bank:required(raw.bank,'bank'),payment_id:clean(raw.payment_id),raw};p.settlement_key=JSON.stringify([key(p.utr),key(p.beneficiary_account),p.amount,p.credit_date,key(p.payment_id)]);return p}
function prepareTransaction(tx,snapshot,versions){
 let resolved=snapshot||mappingFor(tx,versions);if(resolved.error){const credits={platform:null,lending_partner:null};if(tx.inline)for(let side of ['platform','lending_partner']){let v=tx.inline[side];if(v.amount!==null||v.utr)credits[side]={...v,source:'Legacy CSV',source_key:null,batch_key:null}}return {tx,missing:resolved.error,mapping:null,expected:null,credits,extra:[]}}
 const expected=calculateAmounts(tx.gateway_amount,resolved.merchant.data,resolved.partner.data),credits={platform:null,lending_partner:null};
 if(tx.inline)for(let side of ['platform','lending_partner']){let v=tx.inline[side];if(v.amount!==null||v.utr)credits[side]={...v,source:'Legacy CSV',source_key:null,batch_key:null}}
 return {tx,mapping:resolved,expected,credits,extra:[]};
}
const diffDays=(a,b)=>Math.abs(Date.parse(a)-Date.parse(b))/86400000;
const allowedCapture=tx=>['CAPTURED','SETTLED'].includes(tx.payment_status);
const sideAccount=(p,s)=>s==='platform'?p.mapping.platform_account:p.mapping.lending_partner_account;
const sideExpected=(p,s)=>s==='platform'?p.expected.platform_amount:p.expected.lending_partner_amount;
function matchBankEvidence(prepared,settlements){
 const byID=new Map(prepared.map(p=>[key(p.tx.payment_id),p])),sides=['platform','lending_partner'],used=new Set(),unmatched=[];
 function attach(p,side,b,amt=b.amount,batchKey=null){let credit={account:b.beneficiary_account,amount:amt,utr:b.utr,bank:b.bank,credit_date:b.credit_date,source:'Bank settlement',source_key:b.settlement_key,batch_key:batchKey};if(p.credits[side]){const existing=p.credits[side];if(existing.amount===credit.amount&&key(existing.account)===key(credit.account)&&key(existing.utr)===key(credit.utr)){p.credits[side]=credit;return true}p.extra.push({group:'beneficiary',message:'Multiple conflicting credits for '+(side==='platform'?'platform':'lending partner')+' beneficiary'});return false}p.credits[side]=credit;return true}
 // Direct payment reference first; an unexpected account is never silently reassigned as correct.
 for(const b of settlements.filter(s=>s.payment_id)){const p=byID.get(key(b.payment_id));if(!p?.mapping)continue;let side=sides.find(s=>key(sideAccount(p,s))===key(b.beneficiary_account));if(!side){const candidates=sides.filter(s=>!p.credits[s]&&sideExpected(p,s)===b.amount);side=candidates.length===1?candidates[0]:sides.find(s=>!p.credits[s]);if(!side){p.extra.push({group:'beneficiary',message:'Wrong beneficiary: '+b.beneficiary_account+' not mapped for payment'});used.add(b.settlement_key);continue}}if(attach(p,side,b))used.add(b.settlement_key)}
 // One actual bank entry can settle a uniquely identifiable group for the same beneficiary and payment day.
 for(const b of settlements.filter(s=>!s.payment_id)){
  let candidates=prepared.filter(p=>p.mapping&&allowedCapture(p.tx)&&diffDays(b.credit_date,p.tx.payment_date)<=3).flatMap(p=>sides.filter(s=>!p.credits[s]&&key(sideAccount(p,s))===key(b.beneficiary_account)&&sideExpected(p,s)>0).map(s=>({p,s,amt:sideExpected(p,s)})));
  const grouped=new Map();for(const c of candidates){let date=c.p.tx.payment_date;let arr=grouped.get(date)||[];arr.push(c);grouped.set(date,arr)}
  let batches=[...grouped.values()].filter(g=>g.length>1&&g.reduce((sum,c)=>sum+c.amt,0)===b.amount),singles=candidates.filter(c=>c.amt===b.amount);
  if(batches.length===1&&!singles.length){for(const c of batches[0])attach(c.p,c.s,b,c.amt,b.settlement_key);used.add(b.settlement_key)}
  else if(batches.length===0&&singles.length===1){let c=singles[0];attach(c.p,c.s,b);used.add(b.settlement_key)}
 }
 for(const b of settlements)if(!used.has(b.settlement_key))unmatched.push(b);
 return unmatched;
}
function reconcilePrepared(p,{orderSeen,utrSeen,asOf=today()}){
 const t=p.tx,groups=Object.fromEntries(CONTROL_LOGIC.groups.map(k=>[k,[]])),warnings=[],pending=[],add=(g,s)=>groups[g].push(s);
 let missing=p.missing;if(missing)add('mapping',missing);
 if(p.mapping&&t.uploaded_gateway&&key(t.uploaded_gateway)!==key(p.mapping.merchant.data.payment_gateway))add('mapping','Gateway does not match merchant ID ('+t.uploaded_gateway+' vs mapped '+p.mapping.merchant.data.payment_gateway+')');
 const c=p.credits,hasCredit=Object.values(c).some(x=>x&&x.amount!==null&&x.amount!==undefined&&x.amount>0),failed=t.payment_status==='FAILED',refunded=t.payment_status==='REFUNDED',captured=allowedCapture(t);
 let notEligible=false;
 if(failed){if(hasCredit)add('status','Money moved on a failed payment');else{notEligible=true;add('status','Failed payment, no settlement expected')}}
 else if(refunded){if(hasCredit)add('status','Refunded after settlement – recover from lending partner');else{notEligible=true;add('status','Refunded payment, no settlement expected')}}
 else if(t.payment_status==='CANCELLED'){if(hasCredit)add('status','Money moved on a cancelled payment');else{notEligible=true;add('status','Cancelled payment, no settlement expected')}}
 else if(!captured){pending.push(t.payment_status==='AUTHORIZED'?'Awaiting capture':'Awaiting capture');add('status','Awaiting capture');if(hasCredit)add('status','Money moved before capture')}
 if(t.amount!==t.gateway_amount)add('amount','Amount mismatch ('+displayMoney(t.amount)+' vs '+displayMoney(t.gateway_amount)+')');if(t.amount===0||t.gateway_amount===0)add('amount','Zero-amount payment');
 if(p.mapping){
  let e=p.expected,observedFee=t.gateway_fee??e.fee,tolerance=currency(p.mapping.merchant.data.fee_tolerance,'Fee tolerance');
  if(Math.abs(observedFee-e.fee)>tolerance)add('fee','Gateway fee mismatch ('+displayMoney(observedFee)+' vs expected '+displayMoney(e.fee)+')');if(e.net<0)add('fee','Gateway fee exceeds gateway amount');
  if(c.platform?.account&&c.lending_partner?.account&&key(c.platform.account)===key(p.mapping.lending_partner_account)&&key(c.lending_partner.account)===key(p.mapping.platform_account))add('beneficiary','Wrong beneficiary: platform and lending partner accounts swapped');
  for(let s of ['platform','lending_partner']){let v=c[s],label=s==='platform'?'platform':'partner',expected=sideExpected(p,s),acct=sideAccount(p,s);if((v?.account||t.inline?.[s]?.account)&&key(v?.account||t.inline[s].account)!==key(acct))add('beneficiary','Wrong beneficiary: '+label+' account '+(v?.account||t.inline[s].account)+' (expected '+acct+')');if(v?.amount!=null&&expected!=null&&v.amount!==expected)add('split','Split mismatch: '+label+' '+displayMoney(v.amount)+' vs expected '+displayMoney(expected)+' (difference '+(v.amount-expected>=0?'+':'−')+displayMoney(Math.abs(v.amount-expected))+')')}
  if((c.platform?.amount??0)+(c.lending_partner?.amount??0)>e.net)add('split','Credits exceed net amount');
  for(const x of p.extra)add(x.group,x.message);
  if(captured){
   const platformMissing=c.platform?.amount==null,partnerMissing=c.lending_partner?.amount==null;
   if(platformMissing&&partnerMissing){pending.push('No settlement yet');add('status','No settlement yet')}
   else if(platformMissing){pending.push('Platform credit not received');add('status','Platform credit not received')}
   else if(partnerMissing){pending.push('Partner credit not received');add('status','Partner credit not received')}
   const cooling=p.mapping.partner.data.cooling_off_days;if(cooling>0&&Date.parse(asOf)-Date.parse(t.payment_date)<cooling*86400000){pending.push('Cooling-off hold');add('status','Cooling-off hold ('+cooling+' days)')}
  }
 }
 for(const side of ['platform','lending_partner']){const credit=c[side];if(credit?.amount!=null&&!credit.utr)add('utr','Missing UTR on '+(side==='platform'?'platform':'partner')+' credit')}
 if(c.platform?.utr&&c.lending_partner?.utr&&key(c.platform.utr)===key(c.lending_partner.utr))add('utr','Same UTR for both beneficiaries');
 for(const credit of Object.values(c)){if(!credit?.utr)continue;const u=key(credit.utr),prior=utrSeen.get(u);if(prior&&prior.payment_id!==t.payment_id){if(credit.batch_key&&credit.batch_key===prior.batch_key&&key(credit.account)===key(prior.account))warnings.push('Shared UTR '+credit.utr+' verified against bank batch total');else add('utr','UTR already used by another payment ('+prior.payment_id+')')}else if(!prior)utrSeen.set(u,{payment_id:t.payment_id,batch_key:credit.batch_key,account:credit.account})}
 if(captured&&t.order_id){const k=key(t.order_id),prev=orderSeen.get(k);if(prev&&prev!==t.payment_id)add('duplicates','Duplicate payment on order '+t.order_id+' – refund expected');else if(!prev)orderSeen.set(k,t.payment_id)}
 const reasons=[...new Set(Object.values(groups).flat())],statusIssues=groups.status.filter(r=>!pending.includes(r)&&!['Failed payment, no settlement expected','Refunded payment, no settlement expected','Cancelled payment, no settlement expected'].includes(r)&&!r.startsWith('Cooling-off hold'));
 const errors=[...groups.mapping.filter(r=>r!==missing),...statusIssues,...groups.amount,...groups.fee,...groups.beneficiary,...groups.split,...groups.utr,...groups.duplicates];
 const status=controlDecision({missing,errors,notEligible,pending,captured,credits:c});
 return {status,trace:reconciliationTrace(p,groups,pending,statusIssues,missing,status,warnings),reasons:reasons.length?reasons:['All reconciliation checks passed'],warnings,expected:p.expected,credits:c,mapping_version:p.mapping?{merchant_id:p.mapping.merchant.data.merchant_id,merchant_version:p.mapping.merchant.version,partner_code:p.mapping.partner.data.partner_code,partner_version:p.mapping.partner.version,override_version:p.mapping.override?.version??null}:null,enriched:p.mapping?{payment_gateway:p.mapping.merchant.data.payment_gateway,lending_partner:p.mapping.partner.data.partner_name,platform_beneficiary_account:p.mapping.platform_account,lending_partner_beneficiary_account:p.mapping.lending_partner_account,gateway_fee:t.gateway_fee??p.expected.fee,gateway_fee_source:t.gateway_fee==null?'Expected fee (derived)':'Uploaded fee',gateway_fee_percent:p.mapping.merchant.data.gateway_fee_percent,gst_percent:p.mapping.merchant.data.gst_percent,flat_fee:p.mapping.merchant.data.flat_fee,lending_partner_share_percent:p.mapping.partner.data.lending_partner_share_percent}:null};
}
function reconcileAll(records,versions,settlements,asOf=today()){
 const prepared=records.map(r=>prepareTransaction(r.payload,r.mapping_snapshot,versions)),unmatched=matchBankEvidence(prepared,settlements),ctx={orderSeen:new Map(),utrSeen:new Map(),asOf};return {records:records.map((r,i)=>({...r,mapping_snapshot:prepared[i].mapping,result:reconcilePrepared(prepared[i],ctx)})),unmatched};
}
