/* Versioned, deterministic control engine. Read-only evaluation of supplied evidence.
   Never sends a payment, invents a bank reference, or mutates a source record. */
(function(root){
'use strict';
const VERSION='rulebook-2026-12-02-v2.0', DAYS=86400000,HOUR=3600000;
const STAGES=[['Gateway choice','Mapping & payment intent'],['Capture','PG ↔ internal status'],['Settlement & ledger','Settlement, credits, distribution'],['Routing & batching','TRD ↔ ITD & escrow'],['Bank confirmation','Gateway transfer ↔ bank'],['Co-lending','CTD ↔ bank transfers'],['Partner LMS','Repayment sync / batches'],['Month-end close','Revenue & outstanding'],['Refunds','Reverse flows & recovery'],['External payments','Manual and bank credits']];
const DEFAULTS={settlement_hours:4,transfer_hours:48,unmatched_days:2,refund_review_hours:48,revenue_cycle_days:30,refund_sync_hours:48,small_batch_rupees:5000,large_batch_rupees:100000,skip_rupees:1,max_transfer_rupees:500000,batch_interval_hours:2,small_batch_days:7};
const STAGE_MAP={C1:2,C2:4,C3:10,C4:10,C5:2,C6:2,C7:3,C8:3,C9:4,C10:5,C11:6,C12:6,C13:6,C14:6,C15:9,C16:9,C17:9,C18:9,C19:5,C20:7,C21:3,C22:8,C23:1,C24:6,C25:8,C26:1};
const GAPS=new Set(['C2','C3','C4','C6','C7','C9','C10','C11','C12','C13','C14','C15','C16','C18','C20','C21','C23','C24','C25']);
const CATALOG=root.ReconCatalog;
const controls=CATALOG.checks.map(c=>({...c,stage:STAGE_MAP[c.id],policy:GAPS.has(c.id)?'Gap alert':c.id==='C17'?'Review only':c.id==='C22'?'Review / live':'Live check'}));
const text=v=>typeof v==='string'&&v.trim()!=='';const present=v=>v!==undefined&&v!==null;
const upper=v=>String(v??'').trim().toUpperCase();const same=(a,b)=>present(a)&&present(b)&&upper(a)===upper(b);
const clone=x=>JSON.parse(JSON.stringify(x)), M=(value,unit='paise')=>({value:String(value),unit});
function paise(m){if(!m||!['paise','rupees'].includes(m.unit)||!/^\d+(?:\.\d{1,2})?$/.test(String(m.value)))throw Error('Each amount must be non-negative with explicit paise/rupees units');let [a,b='']=String(m.value).split('.');if(m.unit==='paise'&&b)throw Error('Paise must be integer');let n=m.unit==='paise'?Number(a):Number(a)*100+Number((b+'00').slice(0,2));if(!Number.isSafeInteger(n)||n>100000000000)throw Error('Amount outside prototype limits');return n}
const money=n=>n===null||n===undefined?'—':'₹'+(n/100).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const amount=m=>{try{return paise(m)}catch{return null}};
const sum=arr=>Array.isArray(arr)&&arr.length&&arr.every(x=>amount(x)!==null)?arr.reduce((s,x)=>s+paise(x),0):null;
const ages=(date,now)=>text(date)&&Number.isFinite(Date.parse(date))?Math.max(0,(Date.parse(now)-Date.parse(date))/HOUR):null;
const final=new Set(['CAPTURED','SETTLED','REFUNDED','FAILED','CANCELLED','VOID']);
const gatewayStatus=(g,s)=>root.ReconPaymentStatuses.gatewayStatus(g,s);
const internalStatus=s=>root.ReconPaymentStatuses.internalStatus(s);
function validatePacket(p){if(!p||typeof p!=='object'||Array.isArray(p))throw Error('Transaction must be an object');for(let k of ['payment_id','loan_id','value_date','gateway','channel'])if(!text(p[k]))throw Error(k+' is required');if(!/^[A-Za-z0-9_-]{1,80}$/.test(p.payment_id)||!/^[A-Za-z0-9_-]{1,120}$/.test(p.loan_id)||!/^\d{4}-\d{2}-\d{2}$/.test(p.value_date)||!Number.isFinite(Date.parse(p.value_date))||new Date(p.value_date).toISOString().slice(0,10)!==p.value_date)throw Error('Use an alphanumeric payment ID and YYYY-MM-DD value date');if(!Number.isInteger(p.pg_account_id)||p.pg_account_id<0)throw Error('pg_account_id must be a non-negative integer');if(!['PAYMENT','EMANDATE'].includes(p.transaction_type))throw Error('Unknown transaction_type');if(p.channel==='GATEWAY'&&!['RAZORPAY','CASHFREE'].includes(p.gateway))throw Error('Gateway must be RAZORPAY or CASHFREE');if(!['GATEWAY','BANK','DIRECT','MANUAL','EXTERNAL'].includes(p.channel))throw Error('Unknown payment channel');if(!['PAYMENT','REFUND'].includes(p.kind))throw Error('kind must be PAYMENT or REFUND');if(!Number.isInteger(p.lender_id)||p.lender_id<0)throw Error('lender_id must be a non-negative integer');paise(p.gross);if(!p.evidence||typeof p.evidence!=='object'||Array.isArray(p.evidence))throw Error('Provide an evidence object (may be empty)');for(let k of ['mapping','capture','settlement','routing','transfer','colending','partner','refund','external','month_end','mandate'])if(p.evidence[k]!=null&&(typeof p.evidence[k]!=='object'||Array.isArray(p.evidence[k])))throw Error('Evidence section must be object: '+k);for(let [section,keys] of [['routing',['trds','captured_shares']],['transfer',['member_amounts','member_trd_ids']],['settlement',['credits','distribution']],['colending',['ctds','trd_breakups','itd_breakups','batch_breakups','incred_settlement_rows']],['refund',['errors']]])for(let k of keys)if(p.evidence[section]?.[k]!=null&&!Array.isArray(p.evidence[section][k]))throw Error('Evidence list required: '+section+'.'+k);for(let [section,key] of [['routing','trds'],['routing','captured_shares'],['colending','ctds'],['colending','incred_settlement_rows']])if(p.evidence[section]?.[key]?.some(x=>!x||typeof x!=='object'||Array.isArray(x)))throw Error('Invalid row in '+section+'.'+key);return clone(p)}
function validateSettings(x){let s={...DEFAULTS,...x};for(let k of Object.keys(DEFAULTS))if(typeof s[k]!=='number'||!Number.isFinite(s[k])||s[k]<0||s[k]>1e9)throw Error('Invalid control setting: '+k);if(!(s.skip_rupees<s.small_batch_rupees&&s.small_batch_rupees<s.large_batch_rupees&&s.large_batch_rupees<=s.max_transfer_rupees))throw Error('Batch thresholds must be increasing');return Object.fromEntries(Object.keys(DEFAULTS).map(k=>[k,s[k]]))}
function evaluate(packet, options={}){
 const p=validatePacket(packet),s=validateSettings(options.settings||{}),now=options.as_of||new Date().toISOString();if(!Number.isFinite(Date.parse(now)))throw Error('Invalid evaluation date');
 const e=p.evidence,m=e.mapping||{},c=e.capture||{},l=e.settlement||{},r=e.routing||{},t=e.transfer||{},co=e.colending||{},ps=e.partner||{},f=e.refund||{},ex=e.external||{},me=e.month_end||{},mand=e.mandate||{};
 const gross=paise(p.gross),sourceGateway=p.channel==='GATEWAY',payment=p.kind==='PAYMENT',refund=p.kind==='REFUND',lender=p.lender_id,gateway=upper(p.gateway),gs=gatewayStatus(gateway,c.pg_status),is=internalStatus(c.internal_status),captured=['CAPTURED','SETTLED'].includes(gs)||['CAPTURED','SETTLED'].includes(is)||(!sourceGateway&&ex.matched===true),settled=upper(l.status)==='DONE',bankSettled=upper(t.status)==='SETTLED',coLent=[19,20,21,22].includes(lender)||p.co_lending===true,partnerApplicable=[14,15,17,18,19,21,22].includes(lender)||p.partner===true,age=ages(c.authorized_at||c.created_at,now),out=[];
 const emit=(id,state,detail,observed='',expected='')=>{let meta=controls.find(c=>c.id===id)||extra[id];out.push({...meta,state,detail,observed,expected})};
 const P=(id,d,o='',x='')=>emit(id,'PASS',d,o,x),F=(id,d,o='',x='')=>emit(id,'FINDING',d,o,x),W=(id,d)=>emit(id,'WAITING',d),N=(id,d)=>emit(id,'NOT_APPLICABLE',d),U=(id,d)=>emit(id,'NEEDS_EVIDENCE',d),R=(id,d)=>emit(id,'REVIEW',d);
 const check=(id,cond,ok,bad,o='',x='')=>cond?P(id,ok,o,x):F(id,bad,o,x);
 // C23 — mapping drift, R1.1/R1.2. Only authoritative snapshot at payment date.
 if(!sourceGateway)N('C23','Off-gateway channel uses manual / statement evidence.');
 else if(lender===0)F('C23','lender_id is 0: capture may be silently dropped.');
 else if(m.active===false||m.mapping_agrees===false||present(m.expected_pg_account_id)&&String(m.expected_pg_account_id)!==String(p.pg_account_id))F('C23','Inactive or inconsistent gateway mapping; validate lender, source and transaction type.'); 
 else if(m.active===true&&m.mapping_agrees===true&&present(m.expected_pg_account_id))P('C23','Active mapping matched both mapping tables.');
 else U('C23','Provide active mapping + agreement + expected PG account at the value date.');
 if(!payment||p.transaction_type!=='EMANDATE')N('C26','Not an e-mandate payment.');
 else if(mand.partial_aa===true){if(amount(mand.expected_partial)===null)R('C26','Partial AA debit reported; confirm its permitted amount.');else check('C26',gross===amount(mand.expected_partial),'Permitted partial AA debit matches.','Partial amount differs from AA calculation.',money(gross),money(amount(mand.expected_partial)))}
 else if(amount(mand.emi)===null||amount(mand.charge)===null)U('C26','EMI and mode charge evidence required.');
 else check('C26',gross===amount(mand.emi)+amount(mand.charge),'EMI plus mode charge matches.','E-mandate amount does not equal EMI plus charge.',money(gross),money(amount(mand.emi)+amount(mand.charge)));
 if(!payment||!sourceGateway||gateway!=='RAZORPAY'||p.transaction_type!=='EMANDATE')N('C1','Applies to Razorpay e-mandate authorisations.');
 else if(is==='AUTHORIZED'&&age===null)U('C1','Authorisation timestamp required.');
 else if(is==='AUTHORIZED'&&age>=72)F('C1','Authorised '+Math.floor(age/24)+' days; capture deadline is 5 calendar days.');
 else if(!is)U('C1','Internal status missing.');
 else P('C1','Not near the urgent capture threshold.');
 if(!payment||!sourceGateway)N('C5','Capture check applies to gateway payments.');
 else if(!gs)U('C5','Gateway status required.');
 else if(['CAPTURED','SETTLED'].includes(gs)){
  if(c.internal_exists===false||l.exists===false)F('C5','Gateway captured but internal transaction or settlement is explicitly absent.');
  else if(c.internal_exists===true&&l.exists===true&&['CAPTURED','SETTLED'].includes(is)&&amount(c.pg_amount)!==null&&amount(c.internal_amount)!==null){
   check('C5',amount(c.pg_amount)===gross&&amount(c.internal_amount)===gross,'Captured gateway and internal amounts agree; settlement exists.','Captured amount mismatch.',money(amount(c.pg_amount))+' / '+money(amount(c.internal_amount)),money(gross));
  }else U('C5','Capture observed; need internal row, captured status, amounts and settlement evidence.');
 }else if(final.has(gs)&&['CAPTURED','SETTLED'].includes(is))F('C5','Gateway final non-captured status conflicts with internal captured state.');else if(final.has(gs))P('C5','Gateway is final but not captured; no payment credited.');else W('C5','Gateway not yet captured; no money is assumed received.');
 if(!payment||gateway!=='CASHFREE'||!sourceGateway)N('C6','Not a Cashfree payment.');
 else if(!gs||!is)U('C6','Both gateway and internal status snapshots required.');
 else if(!final.has(gs)&&age!==null&&age>=48||gs==='INITIATED'&&is==='AUTHORIZED'||gs==='CAPTURED'&&!['CAPTURED','SETTLED'].includes(is))F('C6','Cashfree status drift or row beyond the 48-hour look-back.');
 else if(!final.has(gs)&&age===null)U('C6','Pending row needs timestamp.');
 else P('C6','No Cashfree look-back or status drift finding.');
 if(!payment||!captured)N('C7','No captured repayment for ledger settlement.');
 else if(l.exists===false)F('C7','Settlement missing for a captured payment.');
 else if(lender===7){if(l.source==='BANK_STATEMENT'&&l.exists===true)P('C7','Sunidhi uses bank statement distribution; ledger skipped.');else U('C7','Sunidhi bank-statement settlement evidence required.')}
 else if(l.verification==='FAIL')F('C7','Ledger verification reports FAIL.');
 else if(!l.status)U('C7','Settlement status required.');
 else if(settled){if(l.exists!==true||l.verification!=='PASS')U('C7','DONE settlement requires existence and successful ledger-verification evidence.');else P('C7','Settlement is DONE and ledger verification passed.')}
 else if(upper(l.status)==='PENDING'){let a=ages(l.created_at,now);a===null?U('C7','Settlement timestamp missing.'):a>=s.settlement_hours?F('C7','PENDING beyond configured pipeline SLA ('+s.settlement_hours+'h).'):W('C7','Settlement within configured pipeline window.')}
 else R('C7','Settlement state '+l.status+' requires outcome review.');
 if(!payment||!settled)N('C8','DONE settlement required for equality checks.');
 else {let a=amount(l.amount),credit=lender===7?null:sum(l.credits),dist=sum(l.distribution),rf=amount(l.refund);
 if(a===null||dist===null||rf===null||lender!==7&&credit===null||!Number.isInteger(l.count))U('C8','Provide settlement count, amount, distribution, refund and ledger credits (except lender 7).');
 else check('C8',l.count===1&&a===gross&&dist+rf===a&&(lender===7||credit+rf===a),'Settlement, credits/distribution and refund balance to gross.','Settlement count or ledger/distribution equality failed.',money(a)+' · distribution '+money(dist)+' · credits '+money(credit)+' · refund '+money(rf),money(gross))}
 if(!payment||!captured)N('C21','No captured repayment.');
 else if(!text(l.loan_status_before))U('C21','Prior loan status needed to identify closed-loan credit.');
 else check('C21',!['CLOSED','SETTLED'].includes(upper(l.loan_status_before)),'Loan was not closed at credit time.','New credit on CLOSED/SETTLED loan; investigate off-book recovery, do not reopen.');
 // Routing is assessed on stored shares, not a newly calculated ratio.
 if(!payment||!settled||lender===7&&r.applicable===false)N('C2','No applicable DONE settlement routing.');
 else if(!Array.isArray(r.trds))U('C2','Provide all TRD rows for this payment.');
 else if(!r.trds.length)U('C2','No TRD evidence supplied.');
 else {let keys=r.trds.map(x=>String(x.lender_id));check('C2',new Set(keys).size===keys.length&&(coLent||r.trds.length===1),'Each expected lender has at most one TRD.','Duplicate TRD for the same payment/lender or unsupported multi-lender routing.',String(r.trds.length),'Unique lender legs')}
 if(!payment||!settled||r.applicable===false)N('C9','No applicable DONE settlement routing.');
 else if(!r.trds||!r.trds.length)U('C9','Routing records not available.');
 else if(r.destinations===0||r.destinations>1||r.batch_enabled===false)F('C9','Routing disabled or destination account missing/ambiguous; funds may remain parked.');
 else if(r.blocked===true)W('C9','Operations routing blocker active; authorised hold.');
 else if(r.trds.every(x=>upper(x.status)==='SETTLED')){if(r.destinations!==1)U('C9','Confirm unique active payment destination.');else P('C9','All TRDs marked settled; bank proof evaluated separately.')}
 else if(r.trds.some(x=>upper(x.status)==='PENDING')){
 let total=amount(r.pending_total),elapsed=ages(r.last_routed_at,now);if(total===null||elapsed===null||r.batch_enabled!==true||r.destinations!==1)U('C9','Pending totals, last routed timestamp, enablement and destination count required.');
 else if(total<=s.skip_rupees*100)W('C9','Batch amount at or below skip threshold.');
 else if(total<s.small_batch_rupees*100&&elapsed<s.small_batch_days*24)W('C9','Small batch within allowed 7-day hold (configurable).');
 else if(total<=s.large_batch_rupees*100&&total>=s.small_batch_rupees*100&&elapsed<s.batch_interval_hours)W('C9','Batch within configured cadence.');
 else F('C9','Eligible routing is still pending; inspect selection, ordering and blockers.');
 }else W('C9','TRDs are processing; bank confirmation pending.');
 if(!payment||!settled||r.applicable===false)N('I1','No applicable routing.');
 else if(!Array.isArray(r.trds)||!r.trds.length||!Array.isArray(r.captured_shares))U('I1','Stored capture-time shares and TRD rows required; do not recompute.');
 else {let by=new Map(r.captured_shares.map(x=>[String(x.lender_id),amount(x.amount)]));if(r.trds.some(x=>amount(x.amount)===null)||r.captured_shares.some(x=>amount(x.amount)===null))U('I1','Explicit monetary units needed for every share and TRD.');
 else check('I1',by.size===r.captured_shares.length&&r.trds.length===by.size&&r.trds.every(x=>by.get(String(x.lender_id))===amount(x.amount)),'TRDs match stored lender entitlement exactly.','TRDs differ from fixed capture-time shares.')}
 if(!payment||!settled||r.applicable===false)N('I2','No applicable batch.');
 else if(!t.status){if(r.trds?.some(x=>upper(x.status)==='PENDING'))W('I2','TRDs not yet grouped into ITD.');else U('I2','ITD evidence missing.')}
 else {let total=amount(t.total),members=sum(t.member_amounts);if(total===null||members===null||!Array.isArray(t.member_trd_ids)||!r.trds?.every(x=>text(x.id)))U('I2','Provide ITD total, all member TRD IDs and amounts (not just this payment).');else check('I2',total===members&&total<=s.max_transfer_rupees*100&&t.member_trd_ids.length===t.member_amounts.length&&new Set(t.member_trd_ids).size===t.member_trd_ids.length&&r.trds.every(x=>t.member_trd_ids.includes(x.id)&&amount(x.amount)===amount(t.member_amounts[t.member_trd_ids.indexOf(x.id)])),'Member TRD identities and amounts equal ITD total within cap.','ITD member identity, amount sum or cap check failed.',money(members),money(total))}
 if(!payment||!settled||r.applicable===false)N('C10','No applicable transfer.');
 else if(/insufficient balance/i.test(t.error||''))F('C10','Insufficient balance reported; no payment assumed.');
 else if(upper(t.status)==='FAILED')F('C10','ITD failed: '+(t.error||'inspect gateway.'));
 else if(bankSettled)P('C10','ITD has final status; bank proof assessed by next check.');
 else if(!t.status){if(r.trds?.some(x=>upper(x.status)==='PENDING'))W('C10','Awaiting batching.');else U('C10','ITD status required.')}
 else {let a=ages(t.created_at,now);a===null?U('C10','ITD timestamp required.'):a>=s.transfer_hours?F('C10','ITD in '+t.status+' beyond configured '+s.transfer_hours+'h SLA.'):W('C10','Transfer within configured settlement SLA.')}
 if(!payment||!settled||r.applicable===false)N('C19','No applicable transfer.');
 else if(!bankSettled)W('C19','No final ITD bank settlement yet.');
 else if(!text(t.utr)||!r.trds?.length||r.trds.some(x=>upper(x.status)!=='SETTLED'||text(x.utr)&&!same(x.utr,t.utr)))F('C19','SETTLED ITD missing UTR or TRD status / reference disagreement.');
 else if(!r.trds.every(x=>text(x.utr)))U('C19','TRD settlement UTR evidence required.');
 else P('C19','ITD and all supplied TRDs are SETTLED with matching UTR.');
 if(!payment||!settled||r.applicable===false)N('I3','No applicable transfer.');
 else if(!bankSettled)W('I3','Awaiting bank confirmation.');
 else if(!text(t.utr)||!text(t.bank_utr))U('I3','ITD UTR and independent bank UTR required.');
 else if(gateway==='RAZORPAY'&&t.recipient_processed!==true||gateway==='CASHFREE'&&t.cashfree_settled!==true)F('I3','Gateway final bank-confirmation predicate not met.');
 else if(!text(r.destination_alias)||!text(t.destination_alias)||!text(t.bank_recipient_alias))U('I3','Mapping, transfer and bank recipient aliases required.');else if(!same(r.destination_alias,t.destination_alias)||!same(t.destination_alias,t.bank_recipient_alias))F('I3','Bank receipt destination differs from the approved lender account.');else if([t.total,t.recon_amount,t.fee,t.tax,t.bank_amount].some(x=>amount(x)===null))U('I3','Explicit ITD/recon/bank amounts + PG fee and tax required.');
 else {let net=t.bank_amount_basis==='NET_OF_FEE_TAX'?amount(t.total)-amount(t.fee)-amount(t.tax):t.bank_amount_basis==='GROSS'?amount(t.total):null;if(net===null)U('I3','Declare bank amount basis: GROSS or NET_OF_FEE_TAX (do not assume fees).');else check('I3',same(t.utr,t.bank_utr)&&amount(t.recon_amount)===amount(t.total)&&net===amount(t.bank_amount)&&net>=0&&amount(t.fee)+amount(t.tax)<=amount(t.total),'Bank receipt, UTR and normalized recon amounts agree.','Bank reference or amount equality failed.',money(amount(t.bank_amount)),money(net))}
 // Co-lending; safe applicability assumes partnered IDs from supplied rulebook.
 const invoked=payment&&coLent&&bankSettled;
 if(!invoked)N('C11','Co-lending check requires a settled ITD and co-lending lender.');
 else if(text(co.ref))P('C11','Co-lending transfer reference exists.');
 else {let a=ages(t.settled_at,now);a===null?U('C11','Settled timestamp and CTD reference required.'):a>=24?F('C11','No co-lending reference 24h after UTR settlement.'):W('C11','Within 24-hour co-lending processing window.')}
 if(!invoked)N('I4','Co-lending not applicable yet.');
 else if(!text(co.ref)||!Array.isArray(co.ctds)||!co.ctds.length)U('I4','Co-lending breakup and CTD evidence required.');
 else if(lender===20&&(!Array.isArray(co.incred_settlement_rows)||!co.incred_settlement_rows.length))U('I4','InCred requires lender_settlement rows, not a ratio.');
 else {let a=amount(co.utr_total),b=amount(co.utr_settlement_amount),trds=sum(co.trd_breakups),itds=sum(co.itd_breakups),batch=sum(co.batch_breakups),ctds=sum(co.ctds.map(x=>x.amount));if([a,b,trds,itds,batch,ctds].some(x=>x===null))U('I4','Provide normalized UTR totals, TRD/ITD/batch breakups and CTD amounts.');else {
 let exclusions=amount(co.excluded_amount);if(exclusions===null)U('I4','Provide explicit refund / lender-shift exclusions (0 if none).');else check('I4',a===b&&trds===a&&itds===a&&batch===a&&ctds+exclusions===a&&co.trd_equalities===true&&co.itd_equalities===true&&(lender!==20||co.incred_settlement_rows.length===co.ctds.length&&co.ctds.every(x=>co.incred_settlement_rows.some(y=>String(y.lender_id)===String(x.lender_id)&&same(y.type,x.type)&&amount(y.amount)===amount(x.amount)))),'UTR, TRD/ITD/batch and CTD equality checks match.','Co-lending equality failed; no split should commit.');
 }}
 for(let id of ['C12','C13','C14','C24','I5']){
 if(!invoked){N(id,'Co-lending not applicable yet.');continue}
 if(id==='C13'){if(co.lender_shifted===true&&co.other_payout!==true)F(id,'Lender-shifted loan without alternative payout evidence.');else if(co.lender_shifted===false||co.other_payout===true)P(id,'No unpaid shifted-lender leg identified.');else U(id,'Confirm lender-shift flag.');continue}
 if(!Array.isArray(co.ctds)||!co.ctds.length){U(id,'CTD and bank_transfer evidence missing.');continue}
 let cs=co.ctds,charge=x=>/BOUNCE|FORECLOSURE|PREPAYMENT/.test(upper(x.type));
 if(id==='C12'){if(cs.some(x=>upper(x.status)==='LENDER_SUBMITTED'&&upper(x.bank_status)==='PRE_PENDING'))F(id,'CTD bank transfer PRE_PENDING: not sent.');else if(cs.some(x=>!text(x.bank_status)))U(id,'Some CTD bank statuses missing.');else P(id,'No PRE_PENDING submitted CTD observed.')}
 if(id==='C14'){if(cs.some(x=>!text(x.recipient)||/recipient_|placeholder/i.test(x.recipient)))F(id,'Missing or placeholder CTD recipient.');else P(id,'No placeholder recipients found.')}
 if(id==='C24'){if(cs.some(x=>charge(x)&&upper(x.status)==='LENDER_SUBMITTED'&&upper(x.bank_status)==='COMPLETED'))F(id,'Charge CTD bank completed, but CTD still LENDER_SUBMITTED (status lag).');else P(id,'No paid-but-unmarked charge CTD observed.')}
 if(id==='I5'){let keys=cs.map(x=>x.lender_id+':'+x.type);if(new Set(keys).size!==keys.length)F(id,'Duplicate CTD per lender/type.');else if(cs.some(x=>upper(x.bank_status)!=='COMPLETED'||!text(x.bank_utr)))W(id,'Not all CTD legs have completed bank transfer with reference.');else if(cs.some(x=>!text(x.bank_recipient_alias)||amount(x.bank_amount)===null))U(id,'Each CTD needs the actual bank-recipient alias and credit amount.');else if(cs.some(x=>!same(x.recipient,x.bank_recipient_alias)||amount(x.amount)!==amount(x.bank_amount)))F(id,'CTD bank account or amount differs from the CTD entitlement.');else P(id,'Each CTD has a unique lender/type, matching account and bank completion evidence.')}
 }
 if(!payment||!partnerApplicable||!captured)N('C20','No partner-loan captured collection.');
 else if(ps.exists===false)F('C20','Partner collection sync row missing.');
 else if(ps.exists!==true||!ps.status)U('C20','Partner LMS row and status required.');
 else if(upper(ps.status)==='ACTION_REQUIRED'||upper(ps.batch_status)==='ACTION_REQUIRED')F('C20','Partner sync ACTION_REQUIRED: '+(ps.error||'review error metadata.'));
 else if(!same(ps.collection_id,'PS_'+(l.payment_ref||p.payment_id)))F('C20','Partner collection ID does not match PS_ + payment reference.');
 else if([15,18,22].includes(lender)&&(amount(ps.lender_amount)===null||amount(ps.expected_lender_amount)===null))U('C20','Provide partner lender_amount and expected share from the recorded allocation.');
 else if([15,18,22].includes(lender)&&amount(ps.lender_amount)!==amount(ps.expected_lender_amount))R('C20','Partner lender amount differs from its recorded expected share; confirm allocation policy.');
 else if(lender===15&&bankSettled){if(ps.batch_exists===false)F('C20','Northern Arc settlement UTR has no sync batch.');else if(ps.batch_exempt===true)R('C20','Batch is on amount-check exemption list; review manually.');else if(ps.batch_exists!==true||!Number.isInteger(ps.expected_count)||!Number.isInteger(ps.actual_count)||amount(ps.batch_expected)===null||amount(ps.batch_actual)===null)U('C20','Northern Arc batch requires count and normalized amount evidence.');else if(ps.expected_count!==ps.actual_count||amount(ps.batch_expected)!==amount(ps.batch_actual))F('C20','Northern Arc batch amount or count mismatch.');else if(upper(ps.status)==='SYNCED'&&upper(ps.batch_status)==='SYNCED')P('C20','Northern Arc detail and batch synced with exact equality.');else W('C20','Northern Arc batch is progressing.')}
 else if([18,22].includes(lender)&&upper(ps.status)==='BATCH_MAPPING_PENDING')P('C20','PayU mapping pending is expected (no batch strategy); not a backlog.');
 else if(upper(ps.status)==='SYNCED')P('C20','Partner row synced.');
 else W('C20','Partner sync is not in healthy end state.');
 // Month close runs only on an explicitly due snapshot, not every incoming transaction.
 if(me.due!==true)N('C22','Month-end snapshot not due / not selected.');
 else if([me.our_outstanding,me.lender_outstanding].some(x=>amount(x)===null)||!Number.isFinite(me.our_dpd)||!Number.isFinite(me.lender_dpd)||!text(me.our_last_payment)||!text(me.lender_last_payment))U('C22','Month-end book snapshots required (loan-level for Yubi foreclosure).');
 else if(me.yubi_foreclosure===true&&me.comparison_level!=='LOAN')R('C22','Yubi foreclosure must be compared at loan level, not EMI.');
 else if(amount(me.our_outstanding)!==amount(me.lender_outstanding)||me.our_dpd!==me.lender_dpd||!same(me.our_last_payment,me.lender_last_payment)||!same(me.our_status,me.lender_status))R('C22','Book difference requires review; outstanding / DPD / value date / status differ.');
 else P('C22','Book snapshot matches at selected comparison level.');
 if(me.due!==true)N('C25','Month-end snapshot not selected.');else if(!text(me.revenue_status))U('C25','Revenue-settlement status missing.');else if(upper(me.revenue_status)==='SUBMITTED'){let a=ages(me.revenue_submitted_at,now);a===null?U('C25','Revenue submission timestamp missing.'):a>=s.revenue_cycle_days*24?F('C25','Revenue SUBMITTED beyond configured cycle.'):W('C25','Submitted within configured cycle.')}else P('C25','No overdue SUBMITTED revenue row.');
 // Reverse path: actual gateway or post-settlement payout, not guessed from status.
 const refundApplicable=refund||f.applicable===true;
 for(let id of ['C15','C16','C17','C18','I6']){if(!refundApplicable){N(id,'No refund in scope.');continue}
 if(id==='C15'){if(upper(f.status)==='APPROVED'&&Array.isArray(f.errors)&&f.errors.some(text))F(id,'APPROVED refund contains gateway error: '+f.errors.filter(text).join('; '));else if(!text(f.status)||!Array.isArray(f.errors))U(id,'Refund status and five error-column snapshot required.');else P(id,'No quietly failing approved refund reported.')}
 if(id==='C16'){if(upper(f.status)==='AWAITING_APPROVAL'){let a=ages(f.created_at,now);a===null?U(id,'Refund created timestamp missing.'):a>=s.refund_review_hours?F(id,'Refund waiting on approval beyond '+s.refund_review_hours+'h.'):W(id,'Refund within review window.')}else if(!text(f.status))U(id,'Refund status required.');else P(id,'Refund not stuck awaiting approval.')}
 if(id==='C17'){let a=amount(f.amount);if(a===null||typeof f.auto_approved!=='boolean'||typeof f.automated_check!=='boolean')U(id,'Refund amount, approval mode and automated-check flag required.');else if(f.auto_approved&&(a>600000||!f.automated_check))R(id,'Review auto-approval: ₹6,000 cap is unverified design; unchecked types are a known gap.');else P(id,'No above-cap unchecked auto-approval review.')}
 if(id==='C18'){if(f.post_settlement===false)N(id,'Pre-settlement refund.');else if(f.post_settlement!==true)U(id,'Confirm where funds were at refund time.');else if(f.user_paid===true){let a=amount(f.amount),b=amount(f.recovered);a===null||b===null?U(id,'Refund and lender recovery amounts required.'):a>b?R(id,'Lender recovery short by '+money(a-b)+'.'):P(id,'Refund recovery recorded.')}else W(id,'User payout not confirmed.')}
 if(id==='I6'){if(!text(f.reference)||amount(f.amount)===null)U(id,'Refund transaction reference and explicit refund amount required.');else if(options.duplicate_reference===true)F(id,'Refund reference appears on multiple refund records.');else if(amount(f.amount)!==gross)F(id,'Refund evidence amount differs from the intake amount.');else if(typeof f.post_settlement!=='boolean')U(id,'Confirm whether funds reached lender before refund.');else if(!f.post_settlement){if(f.route!=='GATEWAY')F(id,'Pre-settlement refund must use original gateway.');else if(upper(f.status)==='CREDITED'&&f.original_gateway===true)P(id,'Original gateway refund credited.');else W(id,'Waiting for original gateway refund confirmation.')}else if(!present(f.refund_trd_count)||!present(f.refund_account_count)||typeof f.account_matches!=='boolean')U(id,'Post-settlement refund needs TRD count, account mapping and payout evidence.');else if(f.refund_trd_count!==1||f.refund_account_count!==1||!f.account_matches||f.user_paid===true&&f.refund_transfer_settled!==true)F(id,'Post-settlement refund guarantee violated.');else if(f.user_paid===true&&f.refund_transfer_settled===true&&text(f.payout_reference))P(id,'Refund transfer settled, matching account and user payout evidence present.');else W(id,'Awaiting refund transfer / user payout confirmation.')}
 }
 if(sourceGateway)N('C3','Gateway payment, not bank-statement intake.');else if(ex.matched===true)P('C3','Bank/direct credit matched to a settlement.');else if(ex.matched===false){let a=ages(ex.credit_at,now);a===null?U('C3','Credit timestamp required.'):a>=s.unmatched_days*24?F('C3','Unmatched credit beyond configured '+s.unmatched_days+' days.'):W('C3','Credit within configured matching window.')}else U('C3','Provide credit matching evidence.');
 if(!['MANUAL','EXTERNAL','DIRECT','BANK'].includes(p.channel))N('C4','Not manual or off-gateway posting.');
 else if(!text(ex.reference))U('C4','Manual/external reference required.');
 else if(ex.reference_already_exists===true||options.duplicate_reference===true)F('C4','Reference already appears on another posting; do not post again.');
 else if(ex.reference_already_exists===false)P('C4','No duplicate reference reported in source lookup.');
 else U('C4','Confirm external reference against source transaction index.');
 if(sourceGateway)N('I7','Not manual/statement intake.');else if(ex.partial_match===true)R('I7','Partial statement match requires operator review.');else if(ex.matched!==true)W('I7','Credit not yet matched.');else if(ex.loan_id_in_request===false||!same(ex.received_date,p.value_date))R('I7','Missing explicit loan ID or value-date discrepancy.');else if(ex.loan_id_in_request===true&&same(ex.received_date,p.value_date)&&ex.partial_match===false)P('I7','Exact match, loan ID and original received date supplied.');else U('I7','Explicit loan ID, exact match and value date needed.');
 if(sourceGateway&&payment){if(!text(c.pg_txn_id)||!text(c.internal_txn_id))U('I8','Gateway transaction IDs needed for idempotent matching.');else if(!same(c.pg_txn_id,c.internal_txn_id))F('I8','Gateway vs internal transaction ID disagreement.');else if(options.duplicate_reference===true)F('I8','Gateway reference detected on multiple payments.');else if(['CAPTURED','SETTLED','REFUNDED'].includes(internalStatus(c.previous_status))&&!(is===internalStatus(c.previous_status)||is==='SETTLED'&&internalStatus(c.previous_status)==='CAPTURED'||is==='REFUNDED'))F('I8','Terminal status regressed.');else P('I8','Gateway ID matches; no observed duplicate or regression.');}else N('I8','Capture identity check not applicable.');
 const rank={FINDING:5,REVIEW:4,NEEDS_EVIDENCE:3,WAITING:2,PASS:1,NOT_APPLICABLE:0};let stages=STAGES.map(([title,description],i)=>{let checks=out.filter(x=>x.stage===i+1),state=checks.reduce((a,b)=>rank[b.state]>rank[a]?b.state:a,'NOT_APPLICABLE');return {number:i+1,title,description,state,checks}});
 // A missing source cannot become 'reconciled'. For payment, explicit proof of final bank outcome (or documented Sunidhi non-routing path) is mandatory.
 let status=out.some(x=>x.state==='FINDING')?'EXCEPTION':out.some(x=>x.state==='REVIEW')?'REVIEW':out.some(x=>x.state==='NEEDS_EVIDENCE')?'NEEDS_EVIDENCE':out.some(x=>x.state==='WAITING')?'PENDING':'READY';
 if(status==='READY'&&(payment?!(captured&&settled&&(bankSettled&&out.find(x=>x.id==='I3')?.state==='PASS'||lender===7&&r.applicable===false&&l.source==='BANK_STATEMENT')):out.find(x=>x.id==='I6')?.state!=='PASS'))status='PENDING';
 return {version:VERSION,as_of:now,status,gross,stages,checks:out,findings:out.filter(x=>['FINDING','REVIEW'].includes(x.state)),counts:Object.fromEntries(Object.keys(rank).map(k=>[k,out.filter(x=>x.state===k).length]))};
}
const extra={
 I1:{id:'I1',stage:4,title:'Fixed lender entitlement',source:'Captured lender share ↔ transaction_routing_detail',refs:'R4.1 / principle 2',severity:'High',policy:'Live check'},
 I2:{id:'I2',stage:4,title:'Batch amount equals member TRDs',source:'TRD member amounts ↔ ITD',refs:'R4.6 / batch rules',severity:'High',policy:'Live check'},
 I3:{id:'I3',stage:5,title:'Independent bank and gateway proof',source:'ITD ↔ PG transfer recon ↔ bank',refs:'R5.7–R5.10',severity:'Critical',policy:'Live check'},
 I4:{id:'I4',stage:6,title:'Co-lending atomic equality',source:'UTR, TRD, ITD, batch, CTD',refs:'R6.2 / R6.5',severity:'High',policy:'Live check'},
 I5:{id:'I5',stage:6,title:'CTD bank completion',source:'CTD ↔ bank_transfer',refs:'R6.11–R6.13',severity:'High',policy:'Live check'},
 I6:{id:'I6',stage:9,title:'Refund routing guarantees',source:'Refund TRD / refund account / payout',refs:'R9.1 / R9.10–R9.11',severity:'Critical',policy:'Live check'},
 I7:{id:'I7',stage:10,title:'External intake identity & value date',source:'Bank statement / external posting',refs:'R10.2 / R10.6 / R11.2',severity:'Medium',policy:'Review only'},
 I8:{id:'I8',stage:2,title:'Capture identity and non-regression',source:'Gateway ↔ inapp_transaction',refs:'R2.3 / Stage 2 matrix',severity:'Critical',policy:'Live check'}
};
function reference(p){return String(p.kind==='REFUND'?p.evidence?.refund?.reference||'':p.evidence?.capture?.pg_txn_id||p.evidence?.external?.reference||'').trim().toLowerCase()}
root.ReconV2={VERSION,STAGES,DEFAULTS,controls,extra,validatePacket,validateSettings,evaluate,reference,paise,money,M,clone};
})(globalThis);
