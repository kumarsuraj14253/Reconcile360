// Synthetic API replay. All transactions/evidence are isolated from file uploads.
// Historic replay and live pulses both call the production reconciliation engine.
const LIVE_IST=19800000,LIVE_DAY=86400000,LIVE_LOOKBACK=3,LIVE_DENSE_DAILY=96,LIVE_DENSE_VERSION="benchmark-volume-v2:";
const liveLocal=ms=>new Date(ms+LIVE_IST).toISOString();
const liveDay=ms=>liveLocal(ms).slice(0,10);
const liveStart=day=>Date.parse(day+'T00:00:00+05:30');
const liveMonthKey=(ms,offset=0)=>{const d=new Date(ms+LIVE_IST);return new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+offset,1)).toISOString().slice(0,7)};
const liveMonths=ms=>Array.from({length:LIVE_LOOKBACK},(_,i)=>liveMonthKey(ms,-i-1));
const liveMonthEnd=key=>{const [y,m]=key.split('-').map(Number);return Date.UTC(y,m,1)-LIVE_IST-1};
function liveSameCutoff(ms,month){
 const d=new Date(ms+LIVE_IST),[y,m]=month.split('-').map(Number),last=new Date(Date.UTC(y,m,0)).getUTCDate(),day=Math.min(d.getUTCDate(),last);
 return Date.UTC(y,m-1,day,d.getUTCHours(),d.getUTCMinutes(),d.getUTCSeconds(),d.getUTCMilliseconds())-LIVE_IST;
}
function liveHash(str){let h=2166136261;for(let i=0;i<str.length;i++){h^=str.charCodeAt(i);h=Math.imul(h,16777619)}return h>>>0}
const liveStatuses=['READY','PENDING','EXCEPTION','NEEDS MAPPING','NOT ELIGIBLE'];
const liveBlank=()=>({total:0,gross:0,verified:0,eligible:0,rate:null,attention:0,counts:Object.fromEntries(liveStatuses.map(s=>[s,0]))});
function liveSummarize(groups){
 const m=liveBlank();for(const row of groups){const n=Number(row.count),amt=Number(row.gross);m.total+=n;m.gross+=amt;m.counts[row.status]=(m.counts[row.status]||0)+n;if(row.status==='READY')m.verified+=amt}
 m.eligible=m.total-m.counts['NOT ELIGIBLE'];m.rate=m.eligible?100*m.counts.READY/m.eligible:null;m.attention=m.counts.EXCEPTION+m.counts['NEEDS MAPPING'];return m;
}
function liveBuildRecord(id,timestamp,versions,origin='replay'){
 const h=liveHash(id),day=liveDay(timestamp),pick=h%100,gateway=pick<55?'Razorpay':pick<96?'Cashfree':'PayU',mid=gateway==='Razorpay'?'MID_TEST_RZP_01':gateway==='Cashfree'?'MID_TEST_CF_11':'payu_mid_LENDIFY_03';
 const slot=(h>>>8)%100,amount=(600+(h>>>12)%19400)*100+(h%4===0?50:0),paymentId='pay_SIM_'+id,raw={payment_id:paymentId,loan_id:'loan_SIM_'+id,merchant_id:slot===98?'MID_SIM_UNKNOWN':mid,amount:asMoney(amount),gateway_amount:asMoney(slot===90?amount+100:amount),payment_status:slot===91?'FAILED':slot===92?'AUTHORIZED':'CAPTURED',payment_date:day,order_id:'order_SIM_'+id,payment_gateway:gateway};
 let tx=transactionInput(raw),mapped=mappingFor(tx,versions);
 if(!mapped.error){const e=calculateAmounts(tx.gateway_amount,mapped.merchant.data,mapped.partner.data);raw.gateway_fee=asMoney(slot===93?e.fee+500:e.fee);tx=transactionInput(raw)}
 const record={payment_key:key(paymentId),batch_id:'simulated-api',payload:tx,result:{},mapping_snapshot:null,created_at:new Date(timestamp).toISOString()};
 const initial=reconcileAll([record],versions,[],day).records[0],e=initial.result.expected,settlements=[];
 // Actual evidence objects are constructed independently from transaction input.
 // Some are delayed, absent or intentionally incorrect to exercise exceptions.
 if(e&&e.net>=0&&tx.payment_status==='CAPTURED'&&slot!==94){
  const add=(side,acct,amt,bank)=>{if(amt<0)return;settlements.push(settlementInput({payment_id:paymentId,utr:slot===97&&side==='partner'?'':'UTR_SIM_'+id+'_'+side,beneficiary_account:acct,amount:asMoney(amt),credit_date:day,bank}))};
  if(slot!==95)add('platform',mapped.platform_account,e.platform_amount,'ICICI Bank');
  add('partner',slot===96?'acc_SIM_incorrect_HDFC':mapped.lending_partner_account,Math.max(0,e.lending_partner_amount-(slot===89?1:0)),mapped.partner.data.settlement_bank||'HDFC Bank');
 }
 const final=reconcileAll([{...record,mapping_snapshot:initial.mapping_snapshot}],versions,settlements,day).records[0],evidenceAt=timestamp+(15+(h%41))*1000;
 const detail={record:final,initial_result:initial.result,settlements,source:{gateway:'Synthetic '+gateway+' payment webhook',lsp:'Synthetic LSP payment ledger',lender:'Synthetic bank settlement evidence'}};
 return {payment_key:record.payment_key,gateway,received_at:timestamp,evidence_at:evidenceAt,local_day:day,amount:tx.amount,initial_status:initial.result.status,final_status:final.result.status,detail_json:JSON.stringify(detail),origin};
}
function liveInsert(db,records){return db.prepare("INSERT OR IGNORE INTO demo_live_payments(payment_key,gateway,received_at,evidence_at,local_day,amount,initial_status,final_status,detail_json,origin) SELECT json_extract(value,'$.payment_key'),json_extract(value,'$.gateway'),json_extract(value,'$.received_at'),json_extract(value,'$.evidence_at'),json_extract(value,'$.local_day'),json_extract(value,'$.amount'),json_extract(value,'$.initial_status'),json_extract(value,'$.final_status'),json_extract(value,'$.detail_json'),json_extract(value,'$.origin') FROM json_each(?)").bind(JSON.stringify(records))}
async function liveSeed(db,ms,versions){
 const first=liveStart(liveMonthKey(ms,-LIVE_LOOKBACK)+'-01'),last=liveStart(liveDay(ms));
 const existing=await all(db,"SELECT local_day FROM demo_live_seed_days WHERE (local_day>=? AND local_day<=?) OR (local_day>=? AND local_day<=?) OR (local_day>=? AND local_day<=?)",liveDay(first),liveDay(last),'benchmark:'+liveDay(first),'benchmark:'+liveDay(last),LIVE_DENSE_VERSION+liveDay(first),LIVE_DENSE_VERSION+liveDay(last)),known=new Set(existing.map(x=>x.local_day));
 // Preserve previous synthetic rows and all imported evidence. Backfill each date once,
 // with a fixed independently generated, comparable intraday volume, not a multiplier
 // on the observed current month. Four arrivals/hour; exact timestamps remain drillable.
 // Commit in small bounded batches (including the marker) so an interrupted migration
 // resumes safely, and avoids holding all three months of trace JSON in memory.
 let rows=[],days=[];
 async function flush(){
  if(!days.length)return;
  const mark=db.prepare("INSERT OR IGNORE INTO demo_live_seed_days SELECT value FROM json_each(?)").bind(JSON.stringify(days));
  await db.batch([...chunks(rows,25).map(rs=>liveInsert(db,rs)),mark]);rows=[];days=[];
 }
 for(let ts=first;ts<=last;ts+=LIVE_DAY){
  const day=liveDay(ts),stamp=day.replaceAll('-','');
  if(!known.has(day)){days.push(day);const n=6+liveHash(day)%4;for(let i=0;i<n;i++){const minute=Math.floor((i+0.35+(liveHash(day+':'+i)%40)/100)*1440/n);rows.push(liveBuildRecord('H_'+stamp+'_'+i,ts+minute*60000,versions))}}
  const benchmark='benchmark:'+day;if(!known.has(benchmark)){days.push(benchmark);for(let i=0;i<4;i++)rows.push(liveBuildRecord('B_'+stamp+'_'+i,ts+i*6*3600000,versions))}
  const dense=LIVE_DENSE_VERSION+day;
  if(!known.has(dense)){
   days.push(dense);
   for(let i=0;i<LIVE_DENSE_DAILY;i++){
    const id='V2_'+stamp+'_'+String(i).padStart(3,'0'),step=LIVE_DAY/LIVE_DENSE_DAILY;
    // Uniform quarter-hour windows with deterministic jitter; first sample at midnight.
    const at=ts+i*step+(i===0?0:(liveHash(id+':time')%600)*1000);
    rows.push(liveBuildRecord(id,at,versions,'benchmark-replay'));
   }
  }
  if(rows.length>=400)await flush();
 }
 await flush();
}
async function liveGroups(db,start,cutoff,gateway='ALL'){
 if(cutoff<start)return [];
 return all(db,"SELECT local_day,gateway,CASE WHEN evidence_at<=? THEN final_status ELSE initial_status END AS status,COUNT(*) AS count,SUM(amount) AS gross FROM demo_live_payments WHERE received_at>=? AND received_at<=? AND (?='ALL' OR gateway=?) GROUP BY local_day,gateway,status",cutoff,start,cutoff,gateway,gateway);
}
const liveMonthStart=month=>liveStart(month+'-01');
function liveSeries(groups,cutoff,month){
 const max=Number(liveDay(cutoff).slice(8)),items=[];
 for(let day=1;day<=max;day++){const k=month+'-'+String(day).padStart(2,'0');items.push({day,...liveSummarize(groups.filter(r=>r.local_day<=k))})}
 return items;
}
async function liveSnapshot(db,ms,gateway){
 const month=liveMonthKey(ms),months=liveMonths(ms),lastMonth=months[0],stlmAt=liveSameCutoff(ms,lastMonth),dayStart=liveStart(liveDay(ms)),yesterday=ms-LIVE_DAY,week=ms-7*LIVE_DAY;
 const [current,prior,hist,todayRows,yesterdayRows,weekRows,latest,velocity]=await Promise.all([
  liveGroups(db,liveMonthStart(month),ms,gateway),liveGroups(db,liveMonthStart(lastMonth),stlmAt,gateway),
  Promise.all(months.map(async m=>({month:m,metrics:liveSummarize(await liveGroups(db,liveMonthStart(m),liveMonthEnd(m),gateway))}))),
  liveGroups(db,dayStart,ms,gateway),liveGroups(db,liveStart(liveDay(yesterday)),yesterday,gateway),liveGroups(db,liveStart(liveDay(week)),week,gateway),
  all(db,"SELECT * FROM demo_live_payments WHERE received_at<=? AND (?='ALL' OR gateway=?) ORDER BY received_at DESC,payment_key DESC LIMIT 40",ms,gateway,gateway),
  liveGroups(db,ms-60000,ms,gateway)
 ]);
 const best=hist.sort((a,b)=>b.metrics.verified-a.metrics.verified||b.month.localeCompare(a.month))[0],bestAt=liveSameCutoff(ms,best.month),bestRows=best.month===lastMonth?prior:await liveGroups(db,liveMonthStart(best.month),bestAt,gateway);
 const stream=latest.map(r=>{const d=JSON.parse(r.detail_json),final=r.evidence_at<=ms,x=final?d.record.result:d.initial_result;return {payment_key:r.payment_key,payment_id:d.record.payload.payment_id,loan_id:d.record.payload.loan_id,gateway:r.gateway,amount:r.amount,received_at:r.received_at,evidence_at:final?r.evidence_at:null,status:x.status,payment_status:d.record.payload.payment_status,reason:x.reasons[0],origin:r.origin,evidence_count:final?d.settlements.length:0}});
 const gateways=['Razorpay','Cashfree','PayU'].filter(g=>gateway==='ALL'||g===gateway).map(name=>({name,...liveSummarize(current.filter(r=>r.gateway===name))}));
 return {simulation:true,benchmark_model:{version:"volume-v2",scheduled_payments_per_day:LIVE_DENSE_DAILY,source:"Deterministic synthetic quarter-hour arrivals, evaluated by the reconciliation engine",low_base_count:10},as_of:ms,gateway,month,current:liveSummarize(current),stlm:{month:lastMonth,as_of:stlmAt,metrics:liveSummarize(prior)},stbm:{month:best.month,as_of:bestAt,metrics:liveSummarize(bestRows),full_month_verified:best.metrics.verified},history:hist,today:liveSummarize(todayRows),stld:{as_of:yesterday,metrics:liveSummarize(yesterdayRows)},stlw:{as_of:week,metrics:liveSummarize(weekRows)},last_minute:liveSummarize(velocity),series:{current:liveSeries(current,ms,month),stlm:liveSeries(prior,stlmAt,lastMonth),stbm:liveSeries(bestRows,bestAt,best.month)},gateways,stream};
}
async function liveAdvance(db,b,ms=Date.now()){
 await ensureWorkspace(db);
 const rows=await all(db,'SELECT * FROM mapping_versions ORDER BY kind,record_key,version'),versions=rows.map(v=>({...v,active:!!v.active,data:JSON.parse(v.data_json),data_json:undefined}));
 await liveSeed(db,ms,versions);
 const gateway=['ALL',...WORKSPACE_GATEWAYS].includes(b.gateway)?b.gateway:'ALL';
 // Automatic polling is deduplicated globally per 12-second interval.
 // An explicit open or refresh creates a fresh synthetic, uniquely identified pulse.
 if(b.advance!==false){const manual=b.trigger==='open'||b.trigger==='refresh',id=manual?'P_'+ms+'_'+uid().replaceAll('-',''):'T_'+Math.floor(ms/12000),n=manual?1+liveHash(id)%3:1,rows=Array.from({length:n},(_,i)=>liveBuildRecord(id+'_'+i,ms,versions,'pulse'));await liveInsert(db,rows).run()}
 return gateway;
}
async function livePulse(db,b,ms=Date.now()){
 const gateway=await liveAdvance(db,b,ms);return liveSnapshot(db,ms,gateway);
}
async function liveDetail(db,id,ms=Date.now()){
 const row=await db.prepare('SELECT * FROM demo_live_payments WHERE payment_key=? AND received_at<=?').bind(key(id),ms).first();
 if(!row)throw Error('Simulated payment not found');
 const detail=JSON.parse(row.detail_json),final=row.evidence_at<=ms;
 return {simulation:true,gateway:row.gateway,received_at:row.received_at,evidence_at:final?row.evidence_at:null,record:{...detail.record,result:final?detail.record.result:detail.initial_result},settlements:final?detail.settlements:[],source:detail.source,origin:row.origin};
}
