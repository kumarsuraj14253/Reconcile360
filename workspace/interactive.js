// Shared evidence explorer: exact chart cohorts, keyboard-accessible marks,
// frozen as-of times and server-paginated records.
let vizState=null,vizToken=0,vizDetailBack=null;
const vizDate=ms=>new Date(ms+19800000).toISOString().slice(0,10);
const vizStart=d=>Date.parse(d+'T00:00:00+05:30');
const vizMonthStart=m=>vizStart(m+'-01');
const vizMetricNames={total:'Payments received',gross:'Payment value',verified:'Reconciled gross',rate:'Reconciliation rate',attention:'Needs attention',eligible:'Eligible payments'};
const vizDefinitions={total:'Count of received payments, including all outcomes.',gross:'Sum of original payment amounts before fees or allocation, including all outcomes.',verified:'Sum of original payment amounts for READY payments; not net payout.',rate:'READY payments divided by eligible payments. NOT ELIGIBLE payments are excluded.',attention:'Distinct payments with EXCEPTION or NEEDS MAPPING outcomes.',eligible:'All received payments other than NOT ELIGIBLE.'};
const vizStatusFor=m=>({verified:'READY',rate:'ELIGIBLE',attention:'ATTENTION',eligible:'ELIGIBLE'}[m]||'ALL');
const vizFormat=(m,v)=>m==='rate'?dashPct(v):['gross','verified'].includes(m)?money(v):dashNum(v);
function vizLive(s,period='current',metric='total',opts={}){
 const p=period==='current'?{month:s.month,as_of:s.as_of,metrics:s.current}:s[period],t=p?.as_of??s.as_of,day=['today','stld','stlw'].includes(period),start=period==='last_minute'?t-60000:day?vizStart(vizDate(t)):vizMonthStart(p?.month||s.month);
 const names={current:'Current MTD',stlm:'STLM · '+liveMonthLabel(s.stlm.month),stbm:'STBM · '+liveMonthLabel(s.stbm.month),today:'Today',stld:'STLD · yesterday',stlw:'STLW · last week',last_minute:'Last 60 seconds'};
 return {source:'simulation',period:names[period],start,end:t,cutoff:t,gateway:s.gateway,status:vizStatusFor(metric),metric,...opts};
}
function vizImported(metric='total',opts={}){
 const rr=dashRange(dash.preset,dash.from,dash.to,today(),state.transactions);
 return {source:'uploaded',period:'Selected imported payment dates',from:rr.from,to:rr.to,gateway:dash.gateway,status:vizStatusFor(metric),metric,...opts};
}
const vizAttrs=(spec,label,description='',focus=false)=>'data-action="viz-open" data-viz="'+esc(JSON.stringify(spec))+'" data-tooltip="'+esc(label+(description?' · '+description:'')+' · Click to inspect')+'" aria-label="'+esc(label+' — inspect underlying data')+'" '+(focus?'role="button" tabindex="0"':'');
const vizInfoAttrs=(title,detail,focus=false)=>'data-action="viz-info" data-title="'+esc(title)+'" data-info="'+esc(detail)+'" data-tooltip="'+esc(title+' · '+detail)+'" aria-label="'+esc(title+' — view explanation')+'" '+(focus?'role="button" tabindex="0"':'');
const vizCell=(text,spec,description='')=>'<button type="button" class="viz-cell" '+vizAttrs(spec,String(text),description)+'>'+esc(text)+'</button>';
const vizLegend=(color,label,spec,description='')=>'<button type="button" class="viz-legend" '+vizAttrs(spec,label,description)+'><i style="background:'+color+'"></i>'+esc(label)+'</button>';
function vizMark(spec,label,extra,contents){return '<g '+vizAttrs(spec,label,extra,true)+'><title>'+esc(label+' · Click to inspect')+'</title>'+contents+'</g>'}
function vizScope(b){return b.source==='simulation'?liveTime(b.start,true)+' – '+liveTime(b.end,true)+' IST · outcomes at '+liveTime(b.cutoff,true)+' IST':(b.from||'Earliest')+' – '+(b.to||'Latest')+' payment date · latest stored outcomes'}
function vizOpen(spec){vizState={spec,page:0,query:'',data:null};vizFetch()}
async function vizFetch(){
 const v=vizState,token=++vizToken,b=v.spec;drawer(b.title||vizMetricNames[b.metric]||DASH_LABELS[b.status]||'Payment evidence',b.period+' · '+(b.gateway==='ALL'?'All gateways':b.gateway),'<div class="loading">Loading exact matching records…</div>',button('Close','close'),'viz-loading',null);
 try{const d=await api('/explore',{...b,page:v.page,query:v.query});if(token!==vizToken||drawerMode!=='viz-loading')return;v.data=d;vizRender()}catch(e){if(token===vizToken&&drawerMode==='viz-loading')drawer('Unable to inspect metric',b.period,'<div class="notice error">'+esc(e.message)+'</div>',button('Retry','viz-retry')+button('Close','close','primary'),'viz-error',null)}
}
function vizRender(){
 const v=vizState,b=v.spec,d=v.data,m=d.cohort,a=d.stats,pages=Math.max(1,Math.ceil(d.matched/d.size)),start=d.matched?d.page*d.size+1:0,end=Math.min(d.matched,(d.page+1)*d.size),label=b.title||vizMetricNames[b.metric]||DASH_LABELS[b.status]||'Payment evidence';
 const summary='<div class="viz-summary">'+[['Matching payments',dashNum(d.total)],['Matching gross',money(a.gross)],['Cohort ready / eligible',dashNum(m.ready)+' / '+dashNum(m.n-m.notEligible)],['Cohort rate',dashPct(m.rate)]].map(([k,n])=>'<div><small>'+k+'</small><strong>'+esc(n)+'</strong></div>').join('')+'</div>';
 const definition=b.definition||vizDefinitions[b.metric]||'Recorded reconciliation outcome of the payments in this exact selection.';
 const table='<div class="table-wrap"><table class="viz-evidence"><thead><tr><th>Payment / loan</th><th>Gateway / date</th><th>Gross</th><th>Outcome</th><th>Recorded finding</th></tr></thead><tbody>'+d.evidence.map((r,i)=>'<tr class="clickable" role="button" tabindex="0" data-action="viz-detail" data-index="'+i+'"><td><button class="link-btn mono" data-action="viz-detail" data-index="'+i+'">'+esc(r.id)+'</button><small>'+esc(r.loan)+'</small></td><td>'+esc(r.gateway)+'<small>'+esc(r.time||r.date)+'</small></td><td class="num">'+money(r.gross)+'</td><td>'+chip(r.status)+'</td><td>'+esc(r.findings.join(' | ')||'No blocking findings')+'</td></tr>').join('')+'</tbody></table></div>';
 const filters='<div class="viz-filter"><label>Search this selection<input id="viz-query" value="'+esc(v.query)+'" placeholder="Payment, loan, MID, UTR or finding"></label>'+button('Search','viz-search')+(v.query?button('Clear','viz-clear'):'')+'</div>';
 const pager='<div class="product-pager"><span>Showing '+start+'–'+end+' of '+dashNum(d.matched)+' matching records</span><div class="row">'+button('Previous','viz-page','', 'data-page="'+(d.page-1)+'" '+(d.page===0?'disabled':''))+'<span>'+ (d.page+1)+' / '+pages+'</span>'+button('Next','viz-page','','data-page="'+(d.page+1)+'" '+(d.page>=pages-1?'disabled':''))+'</div></div>';
 drawer(label,(b.source==='simulation'?'Synthetic API ledger':'Imported register')+' · '+b.period,'<div class="notice"><b>'+esc(definition)+'</b><p>'+esc(vizScope(b))+' · '+esc(b.gateway==='ALL'?'All gateways':b.gateway)+' · '+esc(b.status==='ALL'?'All outcomes':b.status)+'</p>'+(b.metric==='rate'?'<p>Both numerator and denominator are represented below; the cohort rate is not recalculated from a searched subset.</p>':'')+'</div>'+summary+filters+(d.matched?table:empty('No matching records','This selection has no records. Zero is not a missing or invented value.'))+pager,button('Export this page','viz-export')+button('Close','close','primary'),'viz',null);
}
function vizInfo(title,detail,body='',foot=''){drawer(title,'Inspect the underlying meaning and evidence','<div class="notice">'+esc(detail)+'</div>'+body,foot+button('Close','close','primary'),'viz-info',null)}
function vizAction(action,d){
 if(action==='viz-open'){vizOpen(JSON.parse(d.viz));return}
 if(action==='viz-info'){vizInfo(d.title,d.info);return}
 if(action==='viz-retry'){vizFetch();return}
 if(action==='viz-back'){vizRender();return}
 if(action==='viz-detail'){const r=vizState?.data?.evidence?.[+d.index];if(r)renderEvidenceDetail(r,'viz-back','Back to selected records');return}
 if(action==='viz-page'){vizState.page=Math.max(0,+d.page);vizFetch();return}
 if(action==='viz-search'||action==='viz-clear'){vizState.query=action==='viz-clear'?'':$('viz-query')?.value||'';vizState.page=0;vizFetch();return}
 if(action==='viz-export'){const rows=vizState.data.evidence;downloadCSV('reconcile360-selection-page.csv',['id','loan','date','time','gateway','mid','lender','status','gross_rupees','findings','cutoff'],rows.map(r=>({...r,gross_rupees:(r.gross/100).toFixed(2),findings:r.findings.join(' | ')})));return}
 if(action==='viz-mapping'){vizMapping(d.key);return}
 if(action==='viz-batch'){vizBatches(d.key);return}
 if(action==='viz-import'){vizImport(d.key,d.reason);return}
 if(action==='viz-batch-open'){if(d.key==='files'){batchDetail(d.id);return}batchDetail(d.id);vizImport(d.key,'',d.id);return}
 if(action==='viz-import-back'){const b=vizImportBack;if(!b)return;drawerMode=b.mode;drawerContext=b.context;$('overlay').dataset.mode=b.mode;$('drawer-header').innerHTML=b.header;$('drawer-body').innerHTML=b.body;$('drawer-footer').innerHTML=b.foot;return}
 if(action==='viz-import-export'){downloadRows('reconcile360-selected-rows.csv',drawerContext.rows,false);return}
 if(action==='viz-file-row'){const rows=drawerMode==='viz-import-selection'?drawerContext.rows:drawerMode==='batch'?drawerContext.rows:preview?.data?.rows,r=rows?.find(x=>x.row_number===+d.row);if(r){const el=document.getElementById('viz-row-'+d.row);if(el)el.hidden=!el.hidden}return}
 if(action==='viz-bank'){const r=state.settlements[+d.index];if(r)vizInfo('Bank credit · '+(r.utr||'No UTR'),money(r.amount)+' · '+r.credit_date+' · '+r.bank+' · '+r.beneficiary_account,'<div class="details-list">'+r.matches.map(m=>{const x=state.transactions.find(t=>t.payload.payment_id===m.payment_id);return x?vizRecordRow(m.payment_id,money(m.amount)+' · '+m.status,'result',idAttr(x.payment_key)):'<div>'+esc(m.payment_id)+' · '+money(m.amount)+'</div>'}).join('')+'</div><pre style="white-space:pre-wrap">'+esc(JSON.stringify(r,null,2))+'</pre>');return}
 if(action==='viz-life'){vizLife(d.key,d.scope);return}
 if(action==='viz-lifecover'){vizLifeCoverage(d.track);return}
 if(action==='viz-flow'){const a=flowNode(d.from),b=flowNode(d.to);vizInfo((a?.title||d.from)+' → '+(b?.title||d.to),d.info, '<div class="row">'+button('Inspect source control','viz-flow-node','','data-node="'+esc(d.from)+'"')+button('Inspect destination control','viz-flow-node','','data-node="'+esc(d.to)+'"')+'</div>');return}
 if(action==='viz-flow-node'){close();flowAction('flow-node',{node:d.node});return}
 if(action==='viz-rule'){const r=[...(lifeData?.rules||[]),...(lifeData?.design_rules||[])].find(r=>r.id===d.id);if(r)vizInfo(r.id+' · '+r.title,r.condition,'<div class="details-list"><div><b>Track</b><span>'+esc(lifeTrackName(r.track))+'</span></div><div><b>Rulebook reference</b><span>'+esc(r.refs)+'</span></div><div><b>Mode</b><span>'+esc(r.mode||r.tag||'Design')+'</span></div></div>');return}
}
let vizTip=null,vizTipTarget=null;
function vizHideTip(){if(vizTip)vizTip.hidden=true;vizTipTarget=null}
function vizTipAt(el,x,y){if(!vizTip){vizTip=document.createElement('div');vizTip.className='viz-tooltip';vizTip.setAttribute('role','tooltip');document.body.appendChild(vizTip)}vizTipTarget=el;vizTip.textContent=el.dataset.tooltip;vizTip.hidden=false;vizTip.style.left=Math.max(8,Math.min(x+12,window.innerWidth-vizTip.offsetWidth-12))+'px';vizTip.style.top=Math.max(8,Math.min(y+14,window.innerHeight-vizTip.offsetHeight-10))+'px'}
document.addEventListener('pointerover',e=>{const el=e.target.closest?.('[data-tooltip]');if(el)vizTipAt(el,e.clientX,e.clientY)});
document.addEventListener('pointermove',e=>{if(vizTipTarget&&e.target.closest?.('[data-tooltip]')===vizTipTarget)vizTipAt(vizTipTarget,e.clientX,e.clientY)});
document.addEventListener('pointerout',e=>{if(vizTipTarget&&!vizTipTarget.contains(e.relatedTarget))vizHideTip()});
document.addEventListener('focusin',e=>{const el=e.target.closest?.('[data-tooltip]');if(el){const r=el.getBoundingClientRect();vizTipAt(el,r.left,r.bottom)}});
document.addEventListener('focusout',vizHideTip);document.addEventListener('click',vizHideTip);document.addEventListener('scroll',vizHideTip,true);
document.addEventListener('keydown',e=>{if(e.target.id==='viz-query'&&e.key==='Enter'){e.preventDefault();vizAction('viz-search',{})}});
const vizRecordRow=(title,detail,action,attrs)=>'<div class="viz-static-row" data-action="'+action+'" '+attrs+' role="button" tabindex="0"><div><b>'+esc(title)+'</b><small>'+esc(detail)+'</small></div><span aria-hidden="true">↗</span></div>';
const vizStaticAttr=(action,k,label)=>'data-action="'+action+'" data-key="'+esc(k)+'" data-tooltip="'+esc(label+' · Click to inspect')+'"';
function vizMapping(k){
 const merchants=latest('merchant'),ps=partners();
 const row=v=>vizRecordRow(v.data[keyField[v.kind]],kindLabel[v.kind]+' · v'+v.version+' · '+mappingState(v),'edit-mapping','data-kind="'+v.kind+'" '+idAttr(v.record_key));
 if(k==='gateway'){const groups=[...new Set(merchants.map(v=>v.data.payment_gateway))];vizInfo('Payment gateways',groups.length+' distinct gateways configured across the merchant records.',groups.map(g=>'<details class="panel" style="padding:12px"><summary><b>'+esc(g)+'</b> · '+merchants.filter(v=>v.data.payment_gateway===g).length+' merchant IDs</summary>'+merchants.filter(v=>v.data.payment_gateway===g).map(row).join('')+'</details>').join(''));return}
 if(k==='merchant'||k==='lending_partner'){const rows=k==='merchant'?merchants:ps;vizInfo(k==='merchant'?'Merchant ID mappings':'Lending partner records',rows.length+' current records; select one to edit or inspect its version history.',rows.map(row).join('')||empty('No records','Create or import a mapping.'));return}
 if(k==='unmapped'){vizInfo('Unmapped merchant IDs',state.unmapped.length+' distinct merchant IDs requiring mapping from the uploaded transaction ledger.',state.unmapped.map(mid=>vizRecordRow(mid,state.transactions.filter(r=>key(r.payload.merchant_id)===key(mid)&&r.result.status==='NEEDS MAPPING').length+' held payment(s)','create-mapping','data-mid="'+esc(mid)+'"')).join('')||empty('No unmapped IDs','All uploaded MIDs have an effective mapping.'));return}
 let changes=state.versions.filter(v=>v.actor!=='Approved demo configuration'&&Date.now()-Date.parse(v.changed_at)<30*86400000).sort((a,b)=>Date.parse(b.changed_at)-Date.parse(a.changed_at)),unique=[...new Map(changes.reverse().map(v=>[v.kind+':'+v.record_key,v])).values()].reverse();
 vizInfo('Recently changed mappings',unique.length+' distinct records changed in the past 30 days. Select a record for its complete audit history.',unique.map(v=>vizRecordRow(v.data[keyField[v.kind]],kindLabel[v.kind]+' · '+dateText(v.changed_at),'history','data-kind="'+v.kind+'" '+idAttr(v.record_key))).join('')||empty('No recent changes','No non-seed change was recorded in the past 30 days.'));
}
const vizBatchLabels={total:'Total rows',new:'New / valid intake',skipped:'Skipped rows',rejected:'Rejected rows',needs_mapping:'Needs mapping',files:'Import batches'};
function vizBatches(k){const batches=state.batches.filter(b=>k==='files'||(b.summary[k]||0)>0),total=k==='files'?batches.length:batches.reduce((n,b)=>n+(b.summary[k]||0),0);
 vizInfo(vizBatchLabels[k],dashNum(total)+' '+(k==='files'?'files':'original import rows')+' across '+batches.length+' batches. These audit values are fixed at import, not current reconciliation outcomes.',batches.map(b=>vizRecordRow(b.filename,dateText(b.created_at)+' · '+(k==='files'?b.summary.total+' rows':b.summary[k]+' matching rows'),'viz-batch-open',idAttr(b.id)+' data-key="'+esc(k)+'"')).join('')||empty('No matching batches','No data for this intake outcome.'));
}
let vizImportBack=null;
function vizImport(k,reason='',batchId=''){
 const b=batchId?state.batches.find(x=>x.id===batchId):drawerMode==='batch'?drawerContext:preview?.data;
 if(!b)return;const all=b.rows||[],rows=all.filter(r=>k==='total'||k==='files'||k==='new'&&!['REJECTED','SKIPPED'].includes(r.status)||k==='skipped'&&r.status==='SKIPPED'||k==='rejected'&&r.status==='REJECTED'||k==='needs_mapping'&&r.status==='NEEDS MAPPING'||k==='status'&&r.status===reason||k==='reason'&&r.status!=='READY'&&r.reasons.includes(reason));
 vizImportBack={mode:drawerMode,context:drawerContext,header:$('drawer-header').innerHTML,body:$('drawer-body').innerHTML,foot:$('drawer-footer').innerHTML};
 drawer(vizBatchLabels[k]||reason,rows.length+' matching original file rows · '+esc(b.filename||preview?.filename||'Selected import'),'<div class="notice">These are the stored or previewed validation results, not a new import. Select the row to see the original values.</div>'+outcomeTable(rows),button('Back','viz-import-back','primary')+button('Download matching rows','viz-import-export'),'viz-import-selection',{rows});
}
function vizLife(k,scope='register'){
 let cases=lifeData?.cases||[];if(scope==='dashboard'){const ids=new Set(dashFilter(state.transactions,dashRange(dash.preset,dash.from,dash.to,today(),state.transactions),dash.gateway).map(r=>r.payment_key));cases=cases.filter(c=>c.has_transaction&&ids.has(c.id.replace(/^payment:/,'')))}
 const label={all:scope==='dashboard'?'Control findings':'Tracked cases',findings:'Open findings',reviews:'Review items',lender:'Verified lender transfers',refund:'Refunds with proof',closure:'Closed loans'}[k];
 const rows=cases.filter(c=>k==='all'?scope==='dashboard'?c.findings>0:true:k==='findings'?c.findings>0:k==='reviews'?c.reviews>0:k==='closure'?(scope!=='dashboard'||c.loan_id)&&c.tracks.closure.state==='pass'&&['COMPLETED','SETTLED'].includes(c.tracks.closure.status):c.tracks[k].state==='pass');
 const total=k==='closure'?new Set(rows.map(c=>key(c.loan_id))).size:k==='findings'||(k==='all'&&scope==='dashboard')?rows.reduce((n,c)=>n+c.findings,0):k==='reviews'?rows.reduce((n,c)=>n+c.reviews,0):rows.length;
 vizInfo(label,total+' '+(k==='closure'?'distinct loan IDs':k==='findings'||k==='all'&&scope==='dashboard'?'recorded findings':k==='reviews'?'review items':'cases')+' across '+rows.length+' matching cases. Select a case for the underlying evidence and timeline.',rows.map(c=>vizRecordRow(c.payment_id||c.loan_id||c.id, (c.loan_id||'No loan ID')+' · '+c.overall+' · '+c.findings+' findings · '+c.reviews+' reviews','life-case',idAttr(c.id))).join('')||empty('No matching lifecycle evidence','No case meets the selected evidence criteria.'));
}
function vizLifeCoverage(track){const t=lifeData.tracks.find(t=>t.id===track),rows=lifeData.events.filter(e=>lifeData.types[e.event_type]?.track===track);vizInfo(t.title+' · evidence coverage',rows.length+' uploaded source events. This is a count of evidence events, not a count of distinct verified payments.',rows.map(e=>'<details class="panel" style="padding:12px"><summary><b>'+esc(e.event_type)+'</b> · '+esc(e.status)+' · '+esc(e.event_id)+'</summary><pre style="white-space:pre-wrap">'+esc(JSON.stringify(e,null,2))+'</pre></details>').join('')||empty('No uploaded events','Import source evidence for this lifecycle track.'),button('Event schemas','life-templates'))}
