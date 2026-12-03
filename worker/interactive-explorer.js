// Read-only drilldowns use the identical ledger, IST cohort and outcome cutoff
// as the displayed metric. No synthetic records are created by inspection.
async function exploreWorkspace(db,b,ms=Date.now()){
 const source=b.source==='simulation'?'simulation':'uploaded',gateway=String(b.gateway||'ALL'),filter=String(b.status||'ALL');
 if(!['ALL','ELIGIBLE','ATTENTION',...liveStatuses].includes(filter))throw Error('Unknown outcome filter');
 let rows,cutoff=null;
 if(source==='simulation'){
  const start=Number(b.start),end=Number(b.end);cutoff=Number(b.cutoff);
  if(![start,end,cutoff].every(Number.isFinite)||start>end||end>cutoff||cutoff>ms+1000||end-start>124*LIVE_DAY)throw Error('Invalid snapshot time range. Refresh the dashboard and try again.');
  rows=(await askLiveRecords(db,{from:liveDay(start),to:liveDay(end)},cutoff)).filter(r=>r.received_at>=start&&r.received_at<=end);
 }else{
  rows=(await workspaceState(db)).records.map(askNormalized).filter(r=>(!b.from||r.date>=b.from)&&(!b.to||r.date<=b.to));
 }
 rows=rows.filter(r=>gateway==='ALL'||r.gateway===gateway);
 const cohort=askStats(rows);
 rows=rows.filter(r=>filter==='ALL'||filter==='ELIGIBLE'&&r.status!=='NOT ELIGIBLE'||filter==='ATTENTION'&&['EXCEPTION','NEEDS MAPPING'].includes(r.status)||r.status===filter);
 rows.sort((a,b)=>(b.received_at||0)-(a.received_at||0)||b.date.localeCompare(a.date)||a.key.localeCompare(b.key));
 const stats=askStats(rows),page=Math.max(0,Math.floor(Number(b.page)||0)),size=50,query=String(b.query||'').trim().toLowerCase();
 const matching=rows.filter(r=>!query||[r.id,r.loan,r.mid,r.order,r.gateway,r.lender,r.reason,r.status,r.partner_utr,r.platform_utr].join(' ').toLowerCase().includes(query));
 return {source,cutoff,cohort,stats,total:rows.length,matched:matching.length,page,size,evidence:askEvidence(matching.slice(page*size,(page+1)*size),source,String(b.period||'Selected period').slice(0,100),cutoff)};
}
