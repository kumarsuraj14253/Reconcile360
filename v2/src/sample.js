(function(root){
const E=root.ReconV2,M=E.M,iso=(h=0)=>new Date(Date.now()-h*3600000).toISOString(),date=()=>iso(12).slice(0,10);
function base(id='TXN-1001',lender=13,pg='RAZORPAY',value=12500){
 let n=Math.round(value*100),utr='UTR-'+id,ref='PG-'+id,pgId=pg==='CASHFREE'?11:1;
 return {payment_id:id,loan_id:'LN-'+id.slice(-4),kind:'PAYMENT',channel:'GATEWAY',transaction_type:'PAYMENT',gateway:pg,pg_account_id:pgId,lender_id:lender,value_date:date(),gross:M(n),evidence:{
 mapping:{active:true,mapping_agrees:true,expected_pg_account_id:pgId},
 capture:{pg_status:pg==='CASHFREE'?'SUCCESS':'CAPTURED',internal_status:'SETTLED',internal_exists:true,pg_txn_id:ref,internal_txn_id:ref,pg_amount:M(n),internal_amount:M(value,'rupees'),created_at:iso(72),previous_status:'CAPTURED'},
 settlement:{exists:true,count:1,payment_ref:id,status:'DONE',source:'GATEWAY',amount:M(value,'rupees'),credits:[M(Math.round(n*.8)),M(n-Math.round(n*.8))],distribution:[M(Math.round(n*.8)),M(n-Math.round(n*.8))],refund:M(0),verification:'PASS',loan_status_before:'ACTIVE',created_at:iso(70)},
 routing:{applicable:true,batch_enabled:true,destinations:1,destination_alias:'COLLECTION-LENDER-'+lender,blocked:false,captured_shares:[{lender_id:lender,amount:M(n)}],trds:[{id:'TRD-'+id,lender_id:lender,amount:M(n),status:'SETTLED',utr}],last_routed_at:iso(4),pending_total:M(0)},
 transfer:{id:'ITD-'+id,status:'SETTLED',total:M(value,'rupees'),member_amounts:[M(n)],member_trd_ids:['TRD-'+id],destination_alias:'COLLECTION-LENDER-'+lender,bank_recipient_alias:'COLLECTION-LENDER-'+lender,recon_amount:M(pg==='CASHFREE'?value:n,pg==='CASHFREE'?'rupees':'paise'),fee:M(0),tax:M(0),bank_amount_basis:'GROSS',bank_amount:M(value,'rupees'),utr,bank_utr:utr,recipient_processed:pg==='RAZORPAY',cashfree_settled:pg==='CASHFREE',created_at:iso(48),settled_at:iso(30)},
 month_end:{due:false},refund:{applicable:false}
 }};
}
function partner(p,status='SYNCED'){let v=E.paise(p.gross);p.evidence.partner={exists:true,collection_id:'PS_'+p.payment_id,status,lender_amount:M(p.lender_id===22?Math.round(v*.9):v),expected_lender_amount:M(p.lender_id===22?Math.round(v*.9):v),batch_exists:true,expected_count:1,actual_count:1,batch_expected:M(v),batch_actual:M(v),batch_status:'SYNCED'};return p}
function colending(p){let n=E.paise(p.gross),pri=Math.round(n*.9);p.evidence.colending={ref:'CTD-'+p.payment_id,utr_total:M(n),utr_settlement_amount:M(n),trd_breakups:[M(n)],itd_breakups:[M(n)],batch_breakups:[M(n)],trd_equalities:true,itd_equalities:true,excluded_amount:M(0),lender_shifted:false,ctds:[{lender_id:p.lender_id,type:'CO_LENDING_PAYMENT',amount:M(pri),recipient:'LENDER-PRIMARY',bank_recipient_alias:'LENDER-PRIMARY',bank_amount:M(pri),status:'LENDER_SETTLED',bank_status:'COMPLETED',bank_utr:'PRIMARY-'+p.payment_id},{lender_id:13,type:'CO_LENDING_PAYMENT',amount:M(n-pri),recipient:'SECONDARY-UPMOVE',bank_recipient_alias:'SECONDARY-UPMOVE',bank_amount:M(n-pri),status:'LENDER_SETTLED',bank_status:'COMPLETED',bank_utr:'SECONDARY-'+p.payment_id}]};return p}
function all(){let a=base('TXN-1001',13,'RAZORPAY',12500); // explicit deductions from bank receipt, entitlement remains fixed
a.evidence.transfer.fee=M(2500);a.evidence.transfer.tax=M(450);a.evidence.transfer.bank_amount_basis='NET_OF_FEE_TAX';a.evidence.transfer.bank_amount=M(12470.50,'rupees');
let b=partner(base('TXN-1002',15,'CASHFREE',8750)), c=partner(colending(base('TXN-1003',22,'CASHFREE',24000)),'BATCH_MAPPING_PENDING');
let d=base('TXN-1004',13,'RAZORPAY',5200);d.transaction_type='EMANDATE';d.evidence.mandate={emi:M(5000,'rupees'),charge:M(200,'rupees'),partial_aa:false};d.evidence.capture.pg_status='AUTHORIZED';d.evidence.capture.internal_status='AUTHORISED';d.evidence.capture.authorized_at=iso(82);d.evidence.capture.previous_status='INITIATED';d.evidence.settlement={exists:false};d.evidence.routing={};d.evidence.transfer={};
let e=base('TXN-1005',13,'CASHFREE',3200);e.evidence.settlement.exists=false;e.evidence.settlement.status='';e.evidence.capture.internal_exists=false;e.evidence.capture.internal_status='INITIATE';e.evidence.routing={};e.evidence.transfer={};
let f=base('TXN-1006',13,'RAZORPAY',8200);f.evidence.settlement.credits=[M(8100,'rupees')];
let g=base('TXN-1007',13,'CASHFREE',2400);g.evidence.routing.trds[0].status='PENDING';g.evidence.routing.trds[0].utr='';g.evidence.routing.pending_total=M(2400,'rupees');g.evidence.routing.last_routed_at=iso(24);g.evidence.transfer={};
let h=base('TXN-1008',13,'RAZORPAY',12400);h.evidence.routing.trds[0].status='PENDING';h.evidence.routing.destinations=0;h.evidence.routing.batch_enabled=false;h.evidence.transfer={};
let i=base('TXN-1009',13,'CASHFREE',19500);i.evidence.transfer.status='PROCESSING';i.evidence.transfer.error='insufficient balance';i.evidence.routing.trds[0].status='PROCESSING';
let j=partner(base('TXN-1010',22,'CASHFREE',32000),'BATCH_MAPPING_PENDING');j.evidence.colending={ref:''};
let k=base('TXN-1011',13,'RAZORPAY',7000);k.kind='REFUND';k.evidence.refund={applicable:true,reference:'REFUND-'+k.payment_id,status:'APPROVED',errors:['does not have enough balance','','','',''],amount:M(7000,'rupees'),auto_approved:true,automated_check:false,post_settlement:false,route:'GATEWAY',original_gateway:true,created_at:iso(60)};
let l=base('TXN-1012',7,'BANK',4400);l.channel='BANK';l.pg_account_id=0;l.evidence={external:{reference:'BANK-UNMATCHED-1012',matched:false,credit_at:iso(80),reference_already_exists:false}};
let m=partner(base('TXN-1013',15,'CASHFREE',6300));m.evidence.partner.batch_actual=M(6200,'rupees');
let n=base('TXN-1014',13,'RAZORPAY',9800);n.evidence.month_end={due:true,our_outstanding:M(14000,'rupees'),lender_outstanding:M(14500,'rupees'),our_dpd:2,lender_dpd:3,our_last_payment:date(),lender_last_payment:date(),our_status:'ACTIVE',lender_status:'ACTIVE',revenue_status:'SUBMITTED',revenue_submitted_at:iso(24*35)};
return [a,b,c,d,e,f,g,h,i,j,k,l,m,n]}
function blank(id,loan,value,lender,gateway,pg,channel='GATEWAY',kind='PAYMENT',type='PAYMENT',valueDate=date()){return {payment_id:id,loan_id:loan,value_date:valueDate,kind,channel,transaction_type:type,gateway,pg_account_id:pg,lender_id:lender,gross:M(value,'rupees'),evidence:{}}}
root.ReconSamples={all,base,partner,colending,blank};
})(globalThis);
