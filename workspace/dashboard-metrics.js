// Dashboard analytics: all financial totals remain integer paise.
// Current reconciliation outcomes are attributed to the original payment date,
// not presented as historical daily snapshots of status changes.
const DASH_DAY=86400000;
const dashDate=n=>new Date(n).toISOString().slice(0,10);
const dashTs=d=>/^\d{4}-\d{2}-\d{2}$/.test(d||'')?Date.parse(d+'T00:00:00Z'):NaN;
const dashGateway=r=>r.result.enriched?.payment_gateway||'Unmapped';
function dashRange(preset,from,to,now,records){
 const dates=records.map(r=>r.payload.payment_date).filter(d=>Number.isFinite(dashTs(d))).sort();
 const end=now, days={7:7,30:30,90:90}[preset];
 if(days){const t=dashTs(end);return {from:dashDate(t-(days-1)*DASH_DAY),to:end,compare:true}}
 if(preset==='custom'&&from&&to&&Number.isFinite(dashTs(from))&&Number.isFinite(dashTs(to))&&from<=to)return {from,to,compare:true};
 return {from:'',to:'',compare:false,first:dates[0]||'',last:dates.at(-1)||''};
}
function dashFilter(records,range,gateway='ALL'){
 return records.filter(r=>(gateway==='ALL'||dashGateway(r)===gateway)&&(!range.from||r.payload.payment_date>=range.from)&&(!range.to||r.payload.payment_date<=range.to));
}
function dashMetrics(records){
 const c={READY:0,PENDING:0,EXCEPTION:0,'NEEDS MAPPING':0,'NOT ELIGIBLE':0},gross=records.reduce((s,r)=>s+(r.payload.amount||0),0);
 let verified=0;
 for(const r of records){const s=r.result.status;c[s]=(c[s]||0)+1;if(s==='READY')verified+=r.payload.amount||0}
 const eligible=(c.READY||0)+(c.PENDING||0)+(c.EXCEPTION||0)+(c['NEEDS MAPPING']||0);
 return {counts:c,total:records.length,gross,verified,eligible,rate:eligible?100*c.READY/eligible:null,attention:c.EXCEPTION+c['NEEDS MAPPING']};
}
function dashPrevious(records,range,gateway){
 if(!range.compare)return null;
 const start=dashTs(range.from),end=dashTs(range.to),span=end-start+DASH_DAY;
 return dashMetrics(dashFilter(records,{from:dashDate(start-span),to:dashDate(start-DASH_DAY)},gateway));
}
function dashBuckets(records,range){
 if(!records.length)return [];
 const dates=records.map(r=>r.payload.payment_date).filter(d=>Number.isFinite(dashTs(d))).sort();
 if(!dates.length)return [];
 const start=dashTs(range.from||dates[0]),end=dashTs(range.to||dates.at(-1)),n=Math.round((end-start)/DASH_DAY)+1;
 // 14–31 bins for longer ranges; real zero-volume periods stay zero.
 const step=n<=31?1:n<=120?7:Math.max(14,Math.ceil(n/24/7)*7),size=Math.ceil(n/step);
 const buckets=Array.from({length:size},(_,i)=>({date:dashDate(start+i*step*DASH_DAY),end:dashDate(Math.min(end,start+(i+1)*step*DASH_DAY-DASH_DAY)),gross:0,verified:0,count:0,ready:0}));
 for(const r of records){const idx=Math.floor((dashTs(r.payload.payment_date)-start)/(step*DASH_DAY)),b=buckets[idx];if(!b)continue;b.gross+=r.payload.amount||0;b.count++;if(r.result.status==='READY'){b.verified+=r.payload.amount||0;b.ready++}}
 return buckets;
}
function dashLifecycle(records,cases){
 const ids=new Set(records.map(r=>r.payment_key)),linked=cases.filter(c=>c.has_transaction&&ids.has(c.id.replace(/^payment:/,'')));
 return {linked:linked.length,lender:linked.filter(c=>c.tracks.lender.state==='pass').length,refund:linked.filter(c=>c.tracks.refund.state==='pass').length,closed:new Set(linked.filter(c=>c.loan_id&&c.tracks.closure.state==='pass'&&['COMPLETED','SETTLED'].includes(c.tracks.closure.status)).map(c=>c.loan_id.toLowerCase())).size,findings:linked.reduce((n,c)=>n+c.findings,0),reviews:linked.reduce((n,c)=>n+c.reviews,0)};
}
