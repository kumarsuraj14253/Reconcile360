// Findings are evidence-driven. Missing exports are not evidence of missing payments.
// The catalog is the source of labels, severity, source-rule references and evaluation.
const LIFE_RULES=[
 ['C1','capture','Critical','Razorpay authorisation nearing expiry','R2.7, R2.9','Gateway authorised ≥3 days'],
 ['C2','lender','Critical','Duplicate routing details','R4.7','More than one routing record for the same payment/lender/component unless explained by co-lending'],
 ['C3','capture','Critical','Unmatched external credit','R10.2–R10.3','Unmatched bank credit beyond configured days'],
 ['C4','capture','Critical','Double manual posting','R10.6–R10.9','External reference already used by a different payment'],
 ['C5','capture','High','Missed capture / settlement','Stage 2','Captured gateway evidence missing internal payment or LMS settlement in complete export'],
 ['C6','capture','High','Cashfree status mismatch','R2.10–R2.11','Nonfinal Cashfree payment older than 48 hours or inconsistent final state'],
 ['C7','ledger','High','Stuck settlement','R3.7–R3.9','Pending past configured pipeline time, or ledger verification FAIL'],
 ['C8','ledger','High','Ledger does not balance','R3.10, R9.3','DONE settlement amount must equal ledger credits + refund, and distribution + refund'],
 ['C9','lender','High','Lender money parked in escrow','R4.5, batch rules','Pending routing disabled, invalid destination count, or seven-day hold exceeded'],
 ['C10','lender','High','Transfer not moving','R5.4–R5.12','Transfer pending beyond configured SLA or insufficient-balance error'],
 ['C11','lender','High','Co-lending UTR not split','R6.1–R6.5','Settled co-lending transfer with no split reference after 24 hours'],
 ['C12','lender','High','Co-lending transfer not sent','R6.13','LENDER_SUBMITTED with bank status PRE_PENDING'],
 ['C13','lender','High','Lender-shifted loan not paid','R6.6','Shifted-lender routing has no co-lending transfer / other confirmed payout'],
 ['C14','lender','High','Placeholder beneficiary','R6.14','Recipient matches placeholder pattern'],
 ['C15','refund','High','Refund failing quietly','R9.6','APPROVED with error evidence'],
 ['C16','refund','Medium','Refund approval waiting','R9.9','AWAITING_APPROVAL over 48 hours (also CR6)'],
 ['C17','refund','Medium','Refund auto-approval review','R9.4–R9.5, RF2.5','Above ₹10,000 or verifier not confirmed; policy/config must be confirmed','REVIEW'],
 ['C18','refund','Medium','Lender refund recovery','R9.15, RF5.7','Refund paid after lender routing; recovery not proven','REVIEW'],
 ['C19','lender','Medium','Settlement transfer proof missing','R5.8','SETTLED bank batch lacks UTR or linked routing records are not SETTLED'],
 ['C20','partner','Medium','Partner sync gaps','R7.2, R7.8, R7.12','Required sync absent in complete export, ACTION_REQUIRED (except cooling hold), or batch totals disagree'],
 ['C21','ledger','Medium','Credit on closed loan','R3.17–R3.18','New LMS credit after closure without settlement-reopen tag'],
 ['C22','partner','Medium','Lender books mismatch','R8.6–R8.8','Month-end outstanding, DPD, last payment date differ; allow documented foreclosure reporting pattern','REVIEW'],
 ['C23','capture','Medium','Gateway mapping drift','R1.1–R1.2','Explicit lender ID zero, mismatched lender/client mappings'],
 ['C24','lender','Low','Charge CTD status lag','R6.12','Charge CTD submitted but bank transfer completed','REVIEW'],
 ['C25','partner','Low','Revenue settlement overdue','R8.1','Submitted past configured lender cycle'],
 ['C26','capture','Low','Mandate amount sanity','R1.6–R1.7','Mandate payment differs from EMI + mode charge; except approved partial AA debit'],
 ['CR1','refund','Critical','Refund above captured amount','RF4.10','Distinct verified customer credits exceed original payment; shared bank references counted once'],
 ['CR2','refund','Critical','Refund re-issued after manual NEFT','RF4.8','Same refund paid by manual NEFT and another disbursement or subsequent issue'],
 ['CR3','refund','Critical','Declined refund paid out','RF4.4','Operationally canceled refund has later payout request; gateway-failure cancellation excluded'],
 ['CR4','refund','High','Missed refund record','RF2.2','LMS REFUND with no refund transaction in complete export'],
 ['CR5','capture','High','Orphan capture','RF1.1','Captured older than next sweep window and complete exports show neither settlement nor refund'],
 ['CR6','refund','High','Stuck refund approval','RF2.4–RF2.5','AWAITING_APPROVAL or CREATED >72h'],
 ['CR7','refund','High','Approved refund never issued','RF3.1, RF4.2','APPROVED >48h or with error evidence'],
 ['CR8','refund','High','Refund stuck at gateway','RF3.4, RF4.1','ACTION_REQUIRED; PROCESSED/PENDING >5 days without bank proof'],
 ['CR9','refund','High','Refund webhook silent','RF3.5, RF4.3','Routing-provider refund not credited beyond supplied expected days'],
 ['CR10','refund','High','Failed refund without fallback','RF3.7','FAILED/CANCELED gateway refund >7 days without payout in complete export, or explicitly has no eligible path'],
 ['CR11','refund','High','Payout / bank transfer stuck','RF3.9, RF4.6–RF4.7','Action required or processing with no response/UTR >1 day, FILE_READY >1 day, or escrow destination mismatch'],
 ['CR12','refund','Medium','Waiting for customer bank details','RF3.10','USER_ACTION_REQUIRED >3 days'],
 ['CR13','refund','Medium','Refund issued during dispute','RF2.10, RF4.11','Issued or credited refund with explicitly open chargeback'],
 ['CR14','refund','Medium','Recovery from lender missing','RF5.7','Routed money refunded; lender recovery not evidenced; ownership unresolved','REVIEW'],
 ['CR15','refund','Low','Refund amount unit drift','Units, RF5.1','Reported rupee and paise equivalent differ, or bank integer rounding drops more than paise'],
 ['CL1','closure','High','Closed loan has nonzero dues','LC1.2, LC1.5','Completed/settled loan has nonzero remaining component or total'],
 ['CL2','closure','High','Paid off but loan open','LC1.2','DISBURSED with verified zero balance for >24h'],
 ['CL3','closure','Critical','Mandate debited after closure','LC after closure','Mandate debit after recorded closure time'],
 ['CL4','closure','High','Late payment not refunded','LC1.3','Captured after closure with no reopen tag and no NO_PENDING_PAYMENT refund in complete export'],
 ['CL5','closure','Medium','Late or short foreclosure / cool-off','LC2.3, LC4.5','EMI applied and excess refunded; review live behaviour; do not enforce proposed ₹100 tolerance','REVIEW'],
 ['CL6','closure','High','Settlement offer paid but not closed','LC3.4, LC3.7','Paid at least agreed amount by validity + two days, offer not PAID or loan not settled'],
 ['CL7','closure','Medium','Paid offer missing Annexure-B','LC3.7','PAID offer without certificate in complete document export'],
 ['CL8','closure','Low','Expired offer remains open','LC3.9','CREATED beyond validity + two-day grace'],
 ['CL9','lender','High','Cool-off routed before closure','LC4.3','Cool-off routing processing/settled before COMPLETED'],
 ['CL10','closure','High','Settlement reopen outside rules','LC4.8–LC4.10','Not allow-listed, or exact reopened payment differs from live remaining dues'],
 ['CL11','ledger','Medium','Legacy waiver missing from ledger','LC known waiver fix','Legacy force-settle waiver without settlement-offer entry','REVIEW'],
 ['CL12','partner','Medium','Loan closed in only one ledger','LC after closure','Month-end own/lender closure mismatch, allow documented foreclosure pattern','REVIEW'],
 ['CL13','closure','Medium','Collections activity after closure','LC1.7, after closure','Post-close call, SMS or allocation; proposed closure automation safety alert','REVIEW'],
 ['CL14','closure','Low','Loan and metadata status disagreement','LC-X1','Unexpected discrepancy; COMPLETED + SETTLED metadata is accepted','REVIEW'],
 ['H1','ledger','High','Capture-to-settlement amount mismatch','R3','Payment amount must equal LMS settlement amount'],
 ['H2','lender','High','Transfer batch total mismatch','R4','Reported sum of constituent TRDs differs from ITD amount'],
 ['H3','lender','High','Gateway transfer reconciliation mismatch','R5','Gateway/bank recon amount differs from ITD amount after unit conversion'],
 ['H4','refund','High','Credited without bank proof','RF3.4, RF3.12','CREDITED refund has no ARN/RRN/UTR or linked completed evidenced payout'],
 ['H5','closure','Medium','Mandate deactivation unverified','LC after closure','Closed loan still has a mandate recorded as active; manual owner remains','REVIEW'],
 ['H6','refund','High','Post-refund ledger reversal missing','RF5.2','Refund already applied to loan requires settlement reversal evidence; explicit prior application only'],
 ['H7','lender','High','Co-lending amount mismatch','R6','CTD amount differs from supplied expected split'],
 ['H8','capture','High','Gateway status moved backwards','R2','Historical captured/settled/refunded event regresses to authorised or initiated']
].map(([id,track,severity,title,refs,condition,mode])=>({id,track,severity,title,refs,condition,mode:mode||'CHECK',tag:mode==='REVIEW'?'Review / open policy':'Evidence check'}));
const LIFE_EXTRA_RULES=[
 {id:'D1',track:'closure',title:'Foreclosure quote lock + tolerance',tag:'Design — not enforced',refs:'LC2.4, LC2.12, R11',condition:'Proposed next-business-day validity, up to ₹100 waiver and shortfall hold; live rule still settles EMI and refunds excess.'},
 {id:'D2',track:'refund',title:'Automatic failed-refund payout',tag:'Design — not enforced',refs:'RF4.14–RF4.16',condition:'Immediate payout fallback, Razorpay escrow transfer, state machine and deadlines are proposed / unreleased.'},
 {id:'D3',track:'closure',title:'Mandate and communications suppression',tag:'Design / Gap — review',refs:'LC1.7, R11.1',condition:'Suppress future mandate presentations and collection contacts on early-closure intent; verify actual implementation.'},
 {id:'D4',track:'refund',title:'Lender recovery ownership',tag:'Gap — review',refs:'RF5.5, RF5.7–RF5.8',condition:'Three-level refund recovery / disbursal offset or invoice; recovery owner and ledger not confirmed.'},
 {id:'D5',track:'partner',title:'Lender-specific sync strategy',tag:'Live / Gap',refs:'R7, LC2.8–LC2.9',condition:'Only applicable lenders need post-upload batch matching; one-payment-per-cycle and foreclosure consolidation must be supplied by strategy.'},
 {id:'D6',track:'closure',title:'Settlement reopening and merchant reversal',tag:'Live / exception',refs:'LC4.7–LC4.14, RF5.3',condition:'Exact payment against restored dues, append balancing debits; allow-listed lender. Offer status REVERTED; loan stays closed in reporting. Only qualifying merchant reversal can move to DISBURSED.'},
 {id:'D7',track:'closure',title:'Value-date and cooling-off',tag:'Live / Design',refs:'LC4.1–LC4.5, R11',condition:'Use per-product / lender configuration and actual payment value date. Do not infer a fixed window or enforce a proposed clearing-clock policy.'},
 {id:'D8',track:'lender',title:'Routing cadence and batch size',tag:'Live defaults — configurable',refs:'R4.5–R4.9',condition:'≤₹1 skipped; <₹5,000 waits up to 7 days, >₹1 lakh immediate; intermediate at most 2 hours, cap ₹5 lakh per transfer, enablement and blockers configurable.'},
 {id:'D9',track:'refund',title:'Refund decision precedence',tag:'Live rule order',refs:'RF1, RF2, RF5',condition:'Pre-settlement: WRONG_PG_ACCOUNT, PREVIOUS_LOAN_PAYMENT, NO_PENDING_PAYMENT, PAID_AFTER_EMANDATE, USER_EXTRA_AUTO_DEBIT_PAYMENT, PREPAYMENT_REFUND, EXCESS_PAYMENT, L7_REFUND (after explicit payment exceptions); post-settlement: reopen bypass, merchant cancellation, previous loan, no pending, mandate duplicates, extra debit, excess balance. Do not manufacture reason if source evidence absent.'},
 {id:'D10',track:'refund',title:'Refund approval, issue and payout',tag:'Live defaults / Gap',refs:'RF2.4–RF3.13',condition:'Nightly type/stage verifiers; >₹10,000 manual review. Gateway issue typically 12–48h; failure fallback eligible lender/account and age >7d; skip chargebacks. Merchant/token refunds go directly to payout. Escrow destination, customer verification or 3-day fallback, bank proof, recovery.'},
 {id:'D11',track:'closure',title:'Settlement offer validity extension',tag:'Live',refs:'LC3.1–LC3.9, SCOL-4727',condition:'Offer letter Annexure-A; freeze penalty, apply waiver only on full agreed payment by validity + 2d. Extend expired offer only with open loan/ledger/pending EMI, new validity ≤ creation + 90 days, covers last payment, Check before force-settle; cancel other offers. Annexure-B after PAID.'},
 {id:'D12',track:'ledger',title:'Ledger append-only & component accounting',tag:'Live',refs:'LC1.4–LC1.5, RF5.1–RF5.4',condition:'Pre-refund amount never enters ledger; post-refund requires settlement reversal / balancing DEBIT when previously posted. Components floored at zero. Reversal / cancellation / refund-confirmation events carry value date.'}
];
const lifeAge=(e,now)=>e?Math.max(0,(now-Date.parse(e.event_time))/3600000):0;
const lifeDate=v=>v&&Number.isFinite(Date.parse(v))?Date.parse(v):null;
const lifeClosed=e=>e&&(lifeIs(e,'COMPLETED','SETTLED')||lifeNorm(e.attributes.metadata_status)==='SETTLED');
const lifeFinal=e=>lifeIs(e,'CAPTURED','SETTLED','REFUNDED','FAILED','CANCELLED','CANCELED');
const lifePaidBank=e=>e&&e.bank_reference&&(e.event_type==='REFUND'?lifeIs(e,'CREDITED'):lifeIs(e,'DONE','COMPLETED'));
function lifeLatest(events,type){
 const out=new Map();for(const e of events.filter(e=>e.event_type===type)){const k=key(e.reference),old=out.get(k);if(!old||old.event_time<=e.event_time)out.set(k,e)}return [...out.values()].sort((a,b)=>a.event_time.localeCompare(b.event_time)||a.event_id.localeCompare(b.event_id));
}
const lifeLast=(events,type)=>lifeLatest(events,type).at(-1);
function lifeLedgerBalance(e){
 if(!e)return null;const a=e.attributes,values=['remaining_principal_paise','remaining_interest_paise','remaining_penalty_paise','remaining_bounce_paise','remaining_processing_fee_paise'].filter(k=>a[k]!=null).map(k=>Number(a[k]));
 return a.remaining_total_paise!=null?{total:Number(a.remaining_total_paise),components:values}:values.length===5?{total:values.reduce((s,x)=>s+x,0),components:values}:values.length?{total:null,components:values}:null;
}
function lifeRefundProof(events){
 const candidates=['REFUND','REFUND_PAYOUT','BANK_REFUND'].flatMap(type=>lifeLatest(events,type)).filter(lifePaidBank);
 // Same UTR in a request/attempt/payout/bank row is one credit, not four.
 const by=new Map();for(const e of candidates){let k=key(e.bank_reference),old=by.get(k);if(!old||e.event_type==='BANK_REFUND'||old.amount==null)by.set(k,e)}
 return [...by.values()];
}
function lifecycleChecks(c,allEvents,clock){
 const E=c.events,tx=c.tx?.payload,latest=t=>lifeLatest(E,t),last=t=>lifeLast(E,t),cover=t=>E.some(e=>e.event_type==='COVERAGE'&&lifeNorm(e.attributes.stream||e.reference)===t),now=clock,
  gw=last('GATEWAY'),s=last('LMS_SETTLEMENT'),ledger=last('LEDGER'),loan=last('LOAN_STATUS'),offer=last('SETTLEMENT_OFFER'),quote=last('FORECLOSURE_QUOTE'),
  routes=latest('ROUTING').filter(e=>lifeNorm(e.attributes.payment_or_refund)!=='REFUND'),itds=latest('ESCROW_TRANSFER').filter(e=>lifeNorm(e.attributes.payment_or_refund)!=='REFUND'),ctds=latest('CO_LENDING_TRANSFER'),
  refunds=latest('REFUND'),payouts=latest('REFUND_PAYOUT'),banks=latest('BANK_REFUND'),recoveries=latest('RECOVERY'),sync=latest('PARTNER_SYNC'),books=last('LENDER_BOOKS'),revenue=latest('REVENUE_SETTLEMENT'),external=latest('EXTERNAL_PAYMENT'),proof=lifeRefundProof(E),
  amount=tx?.amount??gw?.amount??null,cap=tx&&['CAPTURED','SETTLED','REFUNDED'].includes(tx.payment_status)||lifeIs(gw,'CAPTURED','SETTLED'),payDate=tx?.payment_date?Date.parse(tx.payment_date+'T00:00:00+05:30'):lifeDate(gw?.event_time),closed=lifeClosed(loan),closeDate=closed?lifeDate(loan.attributes.closed_at||loan.event_time):null,
  late=closed&&payDate!=null&&payDate>closeDate, reopen=lifeBool(s?.attributes.reopen)||lifeNorm(s?.attributes.settlement_source)==='SETTLEMENT_OFFER_REOPEN',balance=lifeLedgerBalance(ledger),cool=lifeNorm(loan?.attributes.closure_path)==='COOL_OFF'||routes.some(r=>lifeBool(r.attributes.cooling_off)),routed=itds.some(e=>lifeIs(e,'SETTLED')&&e.bank_reference)||routes.some(e=>lifeIs(e,'SETTLED')&&e.bank_reference),paid=proof.reduce((a,e)=>a+(e.amount??0),0),knownPaid=proof.every(e=>e.amount!=null),afterRouted=refunds.some(e=>lifeBool(e.attributes.already_routed)||e.stage==='POST_SETTLEMENT'&&routed),
  recoveryTotal=recoveries.filter(e=>lifeIs(e,'RECOVERED')&&e.bank_reference).reduce((n,e)=>n+(e.amount||0),0),flags={},A=e=>e?.attributes||{},g=lifeNorm(gw?.attributes.gateway||c.tx?.result.enriched?.payment_gateway),older=(e,h)=>lifeAge(e,now)>h,
  related=(a,b)=>!!a&&!!b&&[b.parent_reference,A(b).refund_id,A(b).refund_request_id,b.reference].some(x=>x&&key(x)===key(a.reference));
 // check(id, applicable, evidence sufficient, breach, reason)
 function ch(id,app,known,bad,reason){flags[id]={state:!app?'NOT_APPLICABLE':!known?'AWAITING_EVIDENCE':bad?(LIFE_RULES.find(r=>r.id===id)?.mode==='REVIEW'?'REVIEW':'FINDING'):'PASS',reason:!app?'Not applicable to observed path':!known?'Additional source evidence required':bad?reason:'Applicable check passed'}}
 let pendingAuth=lifeIs(gw,'AUTHORIZED')||tx?.payment_status==='AUTHORIZED';
 ch('C1',pendingAuth&&g==='RAZORPAY',!!(gw?.event_time||payDate),gw?older(gw,71.99):now-payDate>=3*86400000,'Razorpay authorisation is at least three days old; confirm capture before expiry');
 let dupRoutes=routes.some((r,i)=>routes.slice(i+1).some(t=>key(r.lender_code)===key(t.lender_code)&&key(A(r).component)===key(A(t).component)&&!lifeBool(A(t).co_lent)&&!lifeBool(A(r).co_lent)));
 ch('C2',routes.length>0,true,dupRoutes,'Multiple distinct routing references for the same payment, lender and component');
 let unmatched=external.filter(e=>lifeIs(e,'RECEIVED','UNMATCHED','PARTIAL_MATCH'));
 ch('C3',unmatched.length>0,unmatched.some(e=>A(e).expected_days!=null||lifeIs(e,'PARTIAL_MATCH')),unmatched.some(e=>lifeIs(e,'PARTIAL_MATCH')||A(e).expected_days!=null&&older(e,Number(A(e).expected_days)*24)),'External credit awaits matching beyond supplied window or has only a partial match');
 let extDup=external.some(e=>allEvents.some(o=>o.event_id!==e.event_id&&['GATEWAY','EXTERNAL_PAYMENT'].includes(o.event_type)&&o.payment_id&&key(o.payment_id)!==key(e.payment_id)&&key(A(o).gateway_transaction_id||A(o).external_reference||o.reference)===key(A(e).gateway_transaction_id||A(e).external_reference||e.reference)));
 ch('C4',external.length>0,true,extDup,'External reference already appears on another payment');
 ch('C5',lifeIs(gw,'CAPTURED','SETTLED'),!!c.tx&&(!!s||cover('LMS_SETTLEMENT'))||!c.tx&&cover('GATEWAY'),!c.tx||!s,'Gateway captured but no corresponding payment or LMS settlement in supplied evidence');
 ch('C6',g==='CASHFREE'&&!!gw,!!gw,(!lifeFinal(gw)&&older(gw,48))||!!tx&&lifeFinal(gw)&&((gw.status==='CAPTURED'&&!['CAPTURED','SETTLED','REFUNDED'].includes(tx.payment_status))||(gw.status==='FAILED'&&tx.payment_status==='CAPTURED')),'Cashfree status is nonfinal beyond 48h or conflicts with internal capture');
 ch('C7',!!s||!!ledger,lifeIs(ledger,'FAIL')||lifeBool(A(s).ledger_failure)||!!s&&(s.status!=='PENDING'||A(s).expected_hours!=null),lifeIs(ledger,'FAIL')||lifeBool(A(s).ledger_failure)||lifeIs(s,'PENDING')&&older(s,Number(A(s).expected_hours)),'Settlement pending beyond supplied SLA or ledger verification failed');
 let applied=(ledger?.payment_id?A(ledger).credit_total_paise:null)??A(s).applied_paise,distribution=(ledger?.payment_id?A(ledger).distributed_paise:null)??(A(s).principal_paise!=null&&A(s).interest_paise!=null&&A(s).penalty_paise!=null?Number(A(s).principal_paise)+Number(A(s).interest_paise)+Number(A(s).penalty_paise)+Number(A(s).bounce_paise||0):null),refund=A(s).refund_paise;
 ch('C8',lifeIs(s,'DONE'),s?.amount!=null&&refund!=null&&(applied!=null&&distribution!=null||applied!=null&&applied+refund!==s?.amount||distribution!=null&&distribution+refund!==s?.amount),applied!=null&&applied+refund!==s?.amount||distribution!=null&&distribution+refund!==s?.amount,'Settlement total does not equal applied/distributed ledger amount plus refund');
 let rp=routes.filter(e=>lifeIs(e,'PENDING'));
 ch('C9',rp.length>0,rp.some(e=>A(e).enabled!=null||A(e).destination_count!=null||A(e).last_routed_at||older(e,168)),rp.some(e=>lifeFalse(A(e).enabled)||A(e).destination_count!=null&&Number(A(e).destination_count)!==1||A(e).last_routed_at&&now-Date.parse(A(e).last_routed_at)>7*86400000||older(e,168)),'Pending routing disabled, invalid beneficiary configuration or held over seven days');
 ch('C10',itds.length>0,itds.some(e=>A(e).error||A(e).expected_hours!=null||lifeIs(e,'FAILED','SETTLED')),itds.some(e=>/insufficient.*balance/i.test(String(A(e).error||''))||lifeIs(e,'FAILED')||lifeIs(e,'INITIATE','PROCESSING','TRANSFER_INITIATE')&&A(e).expected_hours!=null&&older(e,Number(A(e).expected_hours))),'Transfer failed, insufficient balance or overdue by supplied SLA');
 let coItd=itds.filter(e=>lifeBool(A(e).co_lent)&&lifeIs(e,'SETTLED'));
 ch('C11',coItd.length>0,true,coItd.some(e=>older(e,24)&&!A(e).colending_transfer_ref),'Settled co-lending UTR missing split reference after 24h');
 ch('C12',ctds.length>0,ctds.some(e=>A(e).bank_status),ctds.some(e=>lifeIs(e,'LENDER_SUBMITTED')&&lifeNorm(A(e).bank_status)==='PRE_PENDING'),'Co-lending bank transfer is PRE_PENDING');
 ch('C13',routes.some(e=>lifeBool(A(e).lender_shifted))||lifeBool(A(loan).lender_shifted),ctds.some(e=>lifeIs(e,'LENDER_SETTLED'))||cover('CO_LENDING_TRANSFER'),!ctds.some(e=>lifeIs(e,'LENDER_SETTLED')&&e.bank_reference)&&!routed,'Shifted lender routing without confirmed payment');
 ch('C14',ctds.length>0,ctds.some(e=>A(e).recipient||e.account),ctds.some(e=>/^(pri_recipient_|placeholder|test_recipient)/i.test(A(e).recipient||e.account)),'Co-lending recipient is a placeholder');
 ch('C15',refunds.length>0,true,refunds.some(e=>lifeIs(e,'APPROVED')&&clean(A(e).error)),'Approved refund has gateway error evidence');
 ch('C16',refunds.length>0,true,refunds.some(e=>lifeIs(e,'AWAITING_APPROVAL')&&older(e,48)),'Refund waiting for human approval >48h');
 ch('C17',refunds.some(e=>lifeBool(A(e).auto_approved)),refunds.some(e=>lifeBool(A(e).auto_approved)&&e.amount!=null),refunds.some(e=>lifeBool(A(e).auto_approved)&&(e.amount>1000000||!lifeBool(A(e).verifier_checked))),'Auto-approval above ₹10,000 or verifier not confirmed; check actual job cap');
 ch('C18',afterRouted&&paid>0,knownPaid,paid>recoveryTotal,'Refund paid from lender funds; recovery balance '+displayMoney(paid-recoveryTotal));
 let settledItd=itds.filter(e=>lifeIs(e,'SETTLED'));
 ch('C19',settledItd.length>0,settledItd.some(e=>!e.bank_reference)||routes.length>0||cover('ROUTING'),settledItd.some(e=>!e.bank_reference)||routes.some(e=>e.parent_reference&&settledItd.some(it=>key(it.reference)===key(e.parent_reference))&&!lifeIs(e,'SETTLED')),'Settled batch is missing UTR or linked routing not marked SETTLED');
 let syncRequired=lifeBool(A(loan).partner_required);
 ch('C20',syncRequired||sync.length>0,sync.length>0||cover('PARTNER_SYNC'),!sync.length||sync.some(e=>lifeIs(e,'ACTION_REQUIRED','FAILED')&&e.reason_code!=='COOL_OFF_SYNC_BLOCK'||A(e).batch_expected_count!=null&&A(e).batch_actual_count!=null&&Number(A(e).batch_expected_count)!==Number(A(e).batch_actual_count)||A(e).batch_expected_paise!=null&&A(e).batch_actual_paise!=null&&A(e).batch_expected_paise!==A(e).batch_actual_paise),'Required partner sync missing, failed or batch totals differ');
 const loanBookFields=[['our_outstanding_paise','lender_outstanding_paise'],['our_dpd','lender_dpd'],['our_last_payment_date','lender_last_payment_date']];
 ch('C21',closed&&!!s,closeDate!=null,lifeIs(s,'DONE')&&Date.parse(s.event_time)>closeDate&&!reopen,'A new settlement was applied after loan closure without reopen tag');
 ch('C22',!!books,loanBookFields.some(([a,b])=>A(books)[a]!=null&&A(books)[b]!=null),!lifeBool(A(books).foreclosure_pattern)&&loanBookFields.some(([a,b])=>A(books)[a]!=null&&A(books)[b]!=null&&String(A(books)[a])!==String(A(books)[b])),'Month-end comparison differs; validate lender-specific reporting');
 ch('C23',!!gw, A(gw).lender_id!=null||A(gw).mapping_disagreement!=null,Number(A(gw).lender_id)===0||lifeBool(A(gw).mapping_disagreement),'Gateway lender mapping mismatch or lender ID zero');
 ch('C24',ctds.length>0,ctds.some(e=>A(e).component&&A(e).bank_status),ctds.some(e=>lifeIs(e,'LENDER_SUBMITTED')&&['BOUNCE','BOUNCE_FEE','FORECLOSURE','FORECLOSURE_CHARGES','PREPAYMENT','PREPAYMENT_CHARGES'].includes(lifeNorm(A(e).component))&&lifeNorm(A(e).bank_status)==='COMPLETED'),'Charge transfer paid but status not updated');
 ch('C25',revenue.length>0,revenue.some(e=>!lifeIs(e,'SUBMITTED')||A(e).expected_hours!=null),revenue.some(e=>lifeIs(e,'SUBMITTED')&&A(e).expected_hours!=null&&older(e,Number(A(e).expected_hours))),'Revenue settlement overdue by supplied cycle');
 let mandate=lifeNorm(A(gw).payment_mode).includes('MANDATE')||lifeNorm(A(gw).payment_mode).includes('AUTOPAY');
 ch('C26',mandate,amount!=null&&A(gw).emi_paise!=null&&A(gw).mode_charge_paise!=null,amount!==A(gw).emi_paise+A(gw).mode_charge_paise&&!lifeBool(A(gw).partial_aa),'Mandate payment differs from EMI plus mode charge');
 ch('CR1',refunds.length+payouts.length+banks.length>0,amount!=null&&knownPaid&&(proof.length>0||refunds.every(e=>!lifeIs(e,'CREDITED'))),paid>amount,'Verified customer refunds '+displayMoney(paid)+' exceed captured '+displayMoney(amount));
 let manual=banks.filter(e=>(lifeBool(A(e).manual_neft)||e.rail==='MANUAL_NEFT')&&lifePaidBank(e));
 ch('CR2',manual.length>0,true,manual.some(e=>proof.some(p=>p.event_id!==e.event_id&&key(p.bank_reference)!==key(e.bank_reference)&&(key(A(e).refund_id||e.parent_reference)===key(A(p).refund_id||p.parent_reference||p.reference)))||refunds.some(r=>related(r,e)&&Date.parse(r.event_time)>Date.parse(e.event_time)&&lifeIs(r,'SUBMITTED','PROCESSED','CREDITED'))),'Manual NEFT followed by another refund disbursement / issuance');
 let cancelled=E.filter(e=>e.event_type==='REFUND'&&lifeIs(e,'CANCELED','CANCELLED')&&['OPS_DECLINED','DECLINED','MANUAL_CANCEL'].includes(lifeNorm(A(e).cancellation_reason||e.reason_code)));
 ch('CR3',cancelled.length>0,payouts.length>0||cover('REFUND_PAYOUT'),cancelled.some(r=>payouts.some(p=>related(r,p)&&p.event_time>r.event_time)),'Declined refund later received a payout request');
 ch('CR4',lifeIs(s,'REFUND'),refunds.length>0||cover('REFUND'),!refunds.length,'LMS marked REFUND but complete refund export has no refund row');
 // Sweep excluded 09:00–18:00 IST; use conservative next sweep deadline of 10 hours.
 ch('CR5',cap&&payDate!=null,(!!s||refunds.length>0)||(cover('LMS_SETTLEMENT')&&cover('REFUND')),now-payDate>10*3600000&&!s&&!refunds.length,'Capture older than conservative sweep window without settlement or refund');
 ch('CR6',refunds.length>0,true,refunds.some(e=>lifeIs(e,'AWAITING_APPROVAL')||lifeIs(e,'CREATED')&&older(e,72)),'Refund in manual approval or CREATED >72h');
 ch('CR7',refunds.length>0,true,refunds.some(e=>lifeIs(e,'APPROVED')&&(older(e,48)||clean(A(e).error))),'Refund approved but not issued, or has error evidence');
 ch('CR8',refunds.length>0,true,refunds.some(e=>lifeIs(e,'ACTION_REQUIRED')||lifeIs(e,'PROCESSED','PENDING')&&older(e,120)&&!e.bank_reference&&!proof.some(p=>related(e,p))),'Gateway refund blocked or no bank evidence beyond five days');
 let webhook=refunds.filter(e=>['ROUTING_PROVIDER','ROUTING_PROVIDER'].includes(lifeNorm(A(e).gateway)));
 ch('CR9',webhook.length>0,webhook.some(e=>lifeIs(e,'CREDITED')||A(e).expected_days!=null),webhook.some(e=>!lifeIs(e,'CREDITED')&&A(e).expected_days!=null&&older(e,Number(A(e).expected_days)*24)),'Routing-provider refund webhook overdue by supplied days');
 let failedRefund=refunds.filter(e=>lifeIs(e,'FAILED','CANCELED','CANCELLED')&&!['OPS_DECLINED','DECLINED','MANUAL_CANCEL'].includes(lifeNorm(A(e).cancellation_reason||e.reason_code))&&!lifeBool(A(e).open_dispute));
 ch('CR10',failedRefund.length>0,failedRefund.some(e=>lifeFalse(A(e).fallback_eligible)||payouts.some(p=>related(e,p))||cover('REFUND_PAYOUT')),failedRefund.some(e=>!payouts.some(p=>related(e,p))&&(lifeFalse(A(e).fallback_eligible)||cover('REFUND_PAYOUT')&&older(e,168))),'Failed gateway refund with no eligible payout path or fallback overdue');
 ch('CR11',payouts.length+banks.length>0,true,[...payouts,...banks].some(e=>A(e).expected_account&&A(e).actual_account&&key(A(e).expected_account)!==key(A(e).actual_account)||older(e,24)&&(lifeIs(e,'ACTION_REQUIRED','ERROR','FAILED','FILE_READY')||lifeIs(e,'PROCESSING','IN_PROCESS','PENDING')&&!e.bank_reference&&!A(e).response_id||lifeIs(e,'DONE','COMPLETED')&&!e.bank_reference)),'Payout blocked, wrong refund escrow, or no bank confirmation after one day');
 ch('CR12',payouts.length>0,true,payouts.some(e=>lifeIs(e,'USER_ACTION_REQUIRED')&&older(e,72)),'Customer bank-account confirmation pending >3 days');
 ch('CR13',refunds.length>0,refunds.some(e=>A(e).open_dispute!=null),refunds.some(e=>lifeBool(A(e).open_dispute)&&lifeIs(e,'SUBMITTED','PROCESSED','PENDING','CREDITED')),'Refund issued while dispute is open');
 ch('CR14',afterRouted&&paid>0,knownPaid,paid>recoveryTotal,'Lender refund recovery remains unverified: '+displayMoney(paid-recoveryTotal));
 ch('CR15',refunds.length+banks.length>0,[...refunds,...banks].some(e=>A(e).amount_in_paise!=null||A(e).bank_amount_paise!=null),[...refunds,...banks].some(e=>e.amount!=null&&(A(e).amount_in_paise!=null&&e.amount!==A(e).amount_in_paise||A(e).bank_amount_paise!=null&&Math.abs(e.amount-A(e).bank_amount_paise)>99)),'Rupee / paise amount conversion mismatch');
 ch('CL1',closed,!!balance,balance&&(balance.total!=null&&balance.total!==0||balance.components.some(v=>v!==0)),'Closed loan ledger still has a nonzero component or total');
 ch('CL2',lifeIs(loan,'DISBURSED'),balance?.total!=null,balance?.total===0&&older(ledger,24),'Loan remains DISBURSED with zero verified balance beyond one day');
 ch('CL3',closed,closeDate!=null&&(latest('MANDATE').length>0||cover('MANDATE')),E.some(e=>e.event_type==='MANDATE'&&lifeIs(e,'DEBITED')&&Date.parse(e.event_time)>closeDate),'Mandate debited after closure date');
 ch('CL4',late&&cap&&!reopen,refunds.some(e=>lifeNorm(A(e).refund_type||e.reason_code)==='NO_PENDING_PAYMENT')||cover('REFUND'),!refunds.some(e=>lifeNorm(A(e).refund_type||e.reason_code)==='NO_PENDING_PAYMENT'),'Late captured payment with no NO_PENDING_PAYMENT refund');
 ch('CL5',!!quote||cool,!!quote||!!s,lifeIs(quote,'EMI_APPLIED','SHORTFALL')||lifeNorm(A(s).settlement_source)==='LATE_FORECLOSURE'||lifeNorm(A(s).settlement_source)==='LATE_COOL_OFF','Late / short early closure; verify EMI applied and remaining cash refunded under live handling');
 let offerDue=lifeDate(A(offer).valid_until),offerAgreed=A(offer).agreed_paise,offerPaid=A(offer).paid_paise,paymentWithin=lifeDate(A(offer).payment_date||tx?.payment_date);
 ch('CL6',!!offer&&!lifeIs(offer,'REVERTED'),offerDue!=null&&offerAgreed!=null&&offerPaid!=null&&paymentWithin!=null,offerPaid>=offerAgreed&&paymentWithin<=offerDue+2*86400000&&(!lifeIs(offer,'PAID')||!closed),'Offer paid in validity + grace but PAID/closure evidence missing');
 let doc=latest('CLOSURE_DOCUMENT').some(e=>lifeIs(e,'GENERATED')&&['ANNEXURE_B','NO_DUES_CERTIFICATE'].includes(lifeNorm(A(e).document_type))&&A(e).document_reference);
 ch('CL7',lifeIs(offer,'PAID'),!!A(offer).annexure_b||doc||cover('CLOSURE_DOCUMENT'),!A(offer).annexure_b&&!doc,'Paid offer missing Annexure-B / no-dues evidence');
 ch('CL8',lifeIs(offer,'CREATED'),offerDue!=null,now>offerDue+2*86400000,'Offer stayed CREATED past validity + two-day grace');
 let earlyRoutes=routes.filter(e=>lifeIs(e,'SETTLED','PROCESSING'));
 ch('CL9',cool&&earlyRoutes.length>0,!!loan,earlyRoutes.some(e=>!lifeIs(loan,'COMPLETED')||Date.parse(e.event_time)<closeDate),'Cool-off routing started before loan completion');
 ch('CL10',reopen||lifeIs(offer,'REVERTED'),A(offer).allowed_lender!=null&&A(offer).remaining_total_paise!=null&&amount!=null,lifeFalse(A(offer).allowed_lender)||amount!==A(offer).remaining_total_paise,'Reopen not allow-listed or payment differs from exact restored dues');
 ch('CL11',lifeBool(A(ledger).legacy_waiver),A(ledger).waiver_posted!=null,lifeFalse(A(ledger).waiver_posted),'Legacy settlement waiver missing from ledger');
 ch('CL12',!!books&&!!loan,true,!lifeBool(A(books).foreclosure_pattern)&&!!closed!==!!lifeClosed(books),'Own and lender closure statuses disagree');
 ch('CL13',closed,closeDate!=null&&(latest('COLLECTION').length>0||cover('COLLECTION')),E.some(e=>e.event_type==='COLLECTION'&&lifeIs(e,'CALL','SMS','ALLOCATED')&&Date.parse(e.event_time)>closeDate),'Collection activity recorded after closure; review removal/suppression');
 ch('CL14',!!loan,!!A(loan).metadata_status,lifeNorm(A(loan).metadata_status)!==loan?.status&&!(loan?.status==='COMPLETED'&&lifeNorm(A(loan).metadata_status)==='SETTLED'),'Loan status differs from metadata beyond accepted COMPLETED + SETTLED convention');
 ch('H1',cap&&!!s,amount!=null&&s?.amount!=null,amount!==s?.amount,'Captured payment '+displayMoney(amount)+' differs from LMS settlement '+displayMoney(s?.amount));
 ch('H2',itds.length>0,itds.some(e=>e.amount!=null&&A(e).trd_total_paise!=null),itds.some(e=>e.amount!=null&&A(e).trd_total_paise!=null&&e.amount!==A(e).trd_total_paise),'ITD total differs from sum of constituent TRDs');
 ch('H3',itds.length>0,itds.some(e=>e.amount!=null&&A(e).recon_amount_paise!=null),itds.some(e=>e.amount!=null&&A(e).recon_amount_paise!=null&&e.amount!==A(e).recon_amount_paise),'Gateway transfer recon amount differs from ITD');
 ch('H4',refunds.some(e=>lifeIs(e,'CREDITED')),true,refunds.some(e=>lifeIs(e,'CREDITED')&&!e.bank_reference&&!proof.some(p=>related(e,p))),'Refund CREDITED without a verifiable bank reference or completed payout proof');
 ch('H5',closed,latest('MANDATE').length>0||cover('MANDATE'),latest('MANDATE').some(e=>lifeIs(e,'ACTIVE')),'Closed loan still has active mandate evidence; manual deactivation review');
 ch('H6',refunds.some(r=>r.stage==='POST_SETTLEMENT'&&lifeBool(A(r).previously_applied)&&proof.some(p=>related(r,p))),!!s||cover('LMS_SETTLEMENT'),!lifeIs(s,'REVERTED','D_REVRSL')&&!E.some(e=>e.event_type==='LEDGER'&&lifeIs(e,'DEBIT')&&lifeBool(A(e).reversal)),'Credited post-settlement refund lacks reversal of previously applied ledger amount');
 ch('H7',ctds.length>0,ctds.some(e=>e.amount!=null&&A(e).expected_paise!=null),ctds.some(e=>e.amount!=null&&A(e).expected_paise!=null&&e.amount!==A(e).expected_paise),'Co-lending transfer differs from expected split');
 const gwHistory=E.filter(e=>e.event_type==='GATEWAY');
 ch('H8',gwHistory.length>1,true,gwHistory.some((e,i)=>lifeIs(e,'INITIATED','AUTHORIZED')&&gwHistory.slice(0,i).some(p=>key(p.reference)===key(e.reference)&&lifeIs(p,'CAPTURED','SETTLED','REFUNDED'))),'Payment regressed from a final capture state');
 return LIFE_RULES.map(r=>({...r,...(flags[r.id]||{state:'AWAITING_EVIDENCE',reason:'Evidence required'})}));
}
