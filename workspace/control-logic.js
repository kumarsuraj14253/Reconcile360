// Interactive workflow explorer. Node content and outcome precedence come from
// the backend's canonical catalog; all dry runs use its actual engine.
const flow={mid:'MID_TEST_RZP_01',date:today(),amount:'10000',loan:'',scenario:'matched',mode:'simulate',payment:'',selected:'mapping',response:null,token:0,scale:null,panX:0,panY:0,expanded:false,loading:false,error:'',timer:null};
const flowScenarios=[['matched','Both credits received'],['awaiting','No settlement received'],['authorised','Awaiting capture'],['failed','Failed — no credit'],['refunded','Refunded after settlement'],['amount_mismatch','Amount mismatch'],['fee_mismatch','Gateway fee mismatch'],['wrong_beneficiary','Wrong beneficiary'],['split_mismatch','Split mismatch (₹0.01)'],['missing_utr','Missing UTR'],['duplicate_order','Duplicate order'],['duplicate_payment','Repeated payment ID'],['bad_input','Invalid input']];
const flowGlyphs={trigger:'<path d="m9 5 11 7-11 7z"/>',control:'<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11z"/><path d="m9 11 2 2 4-4"/>',data:'<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v7c0 2 4 3 8 3s8-1 8-3V5M4 12v7c0 2 4 3 8 3s8-1 8-3v-7"/>',calculation:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8m-8 5h2m4 0h2m-8 4h2m4 0h2"/>',decision:'<path d="M12 2 22 12 12 22 2 12zM12 7v5l4 4"/>',hold:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',error:'<circle cx="12" cy="12" r="9"/><path d="M12 7v6m0 4h.01"/>',neutral:'<circle cx="12" cy="12" r="9"/><path d="M8 12h8"/>',success:'<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>'};
const flowIco=kind=>'<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(flowGlyphs[kind]||flowGlyphs.control)+'</svg>';
const uiSvg=paths=>'<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+paths+'</svg>';
const flowTool=(label,action,glyph)=>'<button class="flow-tool" type="button" data-action="'+action+'" aria-label="'+esc(label)+'" title="'+esc(label)+'">'+uiSvg(glyph)+'</button>';
function flowCatalog(){return state.control_logic||{version:'—',nodes:[],outcomes:[],intakeOutcomes:[],order:[]}}
function flowRecord(){return flow.response?.record||null}
function flowMap(){const r=flowRecord();if(r?.mapping_snapshot)return r.mapping_snapshot;return null}
function flowNode(id){const c=flowCatalog();return [...c.nodes,...c.intakeOutcomes,...c.outcomes].find(n=>n.id===id)}
function flowScope(){return flow.mode==='transaction'?'Imported transaction · read-only re-evaluation':'Synthetic simulation · no records saved'}
function flowPositions(c){
 const out={},xs=[32,350,668,986],ys=[152,326,500],w=250,h=100;
 c.order.forEach((id,i)=>{let row=Math.floor(i/4),col=i%4;if(row%2===1)col=3-col;out[id]={x:xs[col],y:ys[row],w,h}});
 c.intakeOutcomes.forEach((n,i)=>out[n.id]={x:350+i*318,y:20,w:250,h:82});
 c.outcomes.forEach((n,i)=>out[n.id]={x:24+i*250,y:682,w:232,h:96});return out;
}
function flowDetails(id){
 const r=flowRecord(),x=r?.result,p=r?.payload,m=flowMap(),e=x?.expected;
 switch(id){
 case'receive':return p?esc(p.payment_id)+' · '+money(p.amount):'CSV / settlement upload';
 case'intake':return 'Required fields · duplicate IDs';
 case'mapping':return m?esc(m.merchant.data.payment_gateway)+' · MID v'+m.merchant.version+' / LP v'+m.partner.version:p?esc(p.merchant_id):'Merchant ID · effective date';
 case'evidence':return x?.credits?Object.values(x.credits).filter(v=>v?.amount!=null).length+' of 2 credits present':'Payment / amount / batch';
 case'status':return p?esc(p.payment_status)+' · '+(m?m.partner.data.cooling_off_days+'d cooling-off':'eligibility'):'Capture · eligibility · hold';
 case'amount':return p?money(p.amount)+' / '+money(p.gateway_amount):'Exact value · non-zero';
 case'fee':return m?m.merchant.data.gateway_fee_percent+'% + '+m.merchant.data.gst_percent+'% GST · '+money(e?.fee):'Expected fee & tolerance';
 case'beneficiary':return m?'Platform + lending partner':'Mapped credit accounts';
 case'split':return m?m.partner.data.lending_partner_share_percent+' : '+(100-m.partner.data.lending_partner_share_percent)+' · net '+money(e?.net):'Lending partner / platform';
 case'utr':return 'Unique references · batch-aware';
 case'duplicates':return 'Order ID · capture check';
 case'decision':return x?esc(x.status):'Apply outcome precedence';
 default:return '';
 }
}
function flowState(n){
 const r=flowRecord(),status=r?.result.status;
 if(n.status)return status===n.status?'chosen':'unselected';
 return r?.result.trace?.[n.id]?.state||((status==='REJECTED'||status==='SKIPPED')?'skipped':'idle');
}
const flowStateLabel={pass:'Passed',error:'Finding',hold:'Held',wait:'Awaiting evidence',skipped:'Not evaluated',chosen:'Selected outcome',unselected:'Other outcome',idle:'Control'};
function flowGraph(){
 const c=flowCatalog(),pos=flowPositions(c),nodes=[...c.nodes,...c.intakeOutcomes,...c.outcomes],status=flowRecord()?.result.status;
 const edge=(a,b,path,label,lx,ly,terminal=false)=>{
  const on=terminal?status===flowNode(b)?.status:!!flowRecord()&&(!['REJECTED','SKIPPED'].includes(status)||b==='intake'),tone=terminal&&on?({'EXCEPTION':'error','REJECTED':'error','PENDING':'hold','NEEDS MAPPING':'hold','NOT ELIGIBLE':'neutral','SKIPPED':'neutral'}[status]||'on'):'on',cls=on?'flow-edge '+tone:'flow-edge';
  const title=(flowNode(a)?.title||a)+' → '+(flowNode(b)?.title||b),description=terminal?(on?'Selected outcome at the current evaluation.':'Alternative outcome; not selected in the current evaluation.'):'Next control evaluated in the documented sequence. Inspect the destination for its recorded check.';return '<g role="button" tabindex="0" data-action="viz-flow" data-from="'+esc(a)+'" data-to="'+esc(b)+'" data-info="'+esc(description)+'" data-tooltip="'+esc(title+' · '+description)+'" aria-label="'+esc(title)+'"><title>'+esc(title)+'</title><path class="viz-line-hit" d="'+path+'"/><path class="'+cls+'" d="'+path+'" marker-end="url(#'+(on?'flow-arrow-'+tone:'flow-arrow')+')"/>'+(label?'<g class="flow-edge-label"><rect x="'+(lx-38)+'" y="'+(ly-10)+'" width="76" height="20" rx="6"/><text x="'+lx+'" y="'+(ly+4)+'">'+esc(label)+'</text></g>':'')+'</g>';
 };
 let edges='';
 c.order.slice(0,-1).forEach((a,i)=>{let b=c.order[i+1],p=pos[a],q=pos[b],path;
 if(p.y===q.y){let right=q.x>p.x;path='M'+(right?p.x+p.w:p.x)+' '+(p.y+p.h/2)+' H'+(right?q.x:q.x+q.w)}
 else path='M'+(p.x+p.w/2)+' '+(p.y+p.h)+' V'+q.y;
 edges+=edge(a,b,path);
 });
 let intake=pos.intake;
 if(intake)c.intakeOutcomes.forEach(n=>{let q=pos[n.id],x=intake.x+intake.w/2;edges+=edge('intake',n.id,'M'+x+' '+intake.y+' V124 H'+(q.x+q.w/2)+' V'+(q.y+q.h),'',0,0,true)});
 let d=pos.decision;
 if(d)c.outcomes.forEach(n=>{let q=pos[n.id],x=d.x+d.w/2;edges+=edge('decision',n.id,'M'+x+' '+(d.y+d.h)+' V641 H'+(q.x+q.w/2)+' V'+q.y,'',0,0,true)});
 const markup=nodes.map(n=>{const q=pos[n.id],s=flowState(n);if(!q)return'';return '<button aria-label="'+esc(n.title+' — '+flowStateLabel[s])+'" class="flow-node '+n.kind+' '+s+(flow.selected===n.id?' selected':'')+'" data-action="flow-node" data-node="'+n.id+'" style="left:'+q.x+'px;top:'+q.y+'px;width:'+q.w+'px;height:'+q.h+'px"><span class="flow-node-top"><span class="flow-node-icon">'+flowIco(n.kind)+'</span><span><small>'+esc(n.subtitle)+'</small><strong>'+esc(n.title)+'</strong></span></span>'+(n.status?'<span class="flow-node-detail">'+(s==='chosen'?'● '+esc(n.status):esc(n.status))+'</span>':'<span class="flow-node-detail">'+flowDetails(n.id)+'</span>')+'<span class="flow-node-port"></span></button>'}).join('');
 return '<div id="flow-stage" class="flow-stage" style="width:1260px;height:800px"><svg class="flow-connectors" width="1260" height="800" viewBox="0 0 1260 800" role="group" aria-label="Clickable control-flow connectors"><defs><marker id="flow-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0 8 4 0 8z" fill="#a2b2bd"/></marker><marker id="flow-arrow-on" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0 8 4 0 8z" fill="#10867b"/></marker><marker id="flow-arrow-error" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0 8 4 0 8z" fill="#bd4256"/></marker><marker id="flow-arrow-hold" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0 8 4 0 8z" fill="#b88b29"/></marker><marker id="flow-arrow-neutral" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0 8 4 0 8z" fill="#788c99"/></marker></defs>'+edges+'</svg><div class="flow-lane" style="top:118px">01 · Intake &amp; context</div><div class="flow-lane" style="top:290px">02 · Validation controls — read right to left</div><div class="flow-lane" style="top:464px">03 · Allocation, references &amp; decision</div><div class="flow-lane" style="top:650px">04 · Reconciliation outcomes</div>'+markup+'</div>';
}
function flowItems(){
 let c=flowCatalog(),r=flowRecord(),m=flowMap(),x=r?.result,n=flowNode(flow.selected)||c.nodes[0];if(!n)return'';
 let tr=x?.trace?.[n.id],s=flowState(n),data=[];
 const item=(k,v)=>{if(v!==undefined&&v!==null)data.push([k,String(v)])};
 if(n.id==='mapping'||n.id==='fee'||n.id==='beneficiary'||n.id==='split'||n.id==='status'){
  if(m){
   if(n.id==='mapping'){item('Payment gateway',m.merchant.data.payment_gateway);item('Merchant ID',m.merchant.data.merchant_id);item('Merchant version','v'+m.merchant.version+' · '+m.merchant.effective_from);item('Lending partner',m.partner.data.partner_name);item('Partner version','v'+m.partner.version+' · '+m.partner.effective_from);if(m.override)item('Loan override','v'+m.override.version+' · '+m.override.data.reason)}
   if(n.id==='fee'){item('Gateway fee rate',m.merchant.data.gateway_fee_percent+'%');item('GST',m.merchant.data.gst_percent+'%');item('Flat fee','₹'+m.merchant.data.flat_fee);item('Fee tolerance','₹'+m.merchant.data.fee_tolerance);item('Expected fee',money(x.expected?.fee));item('Reported / derived fee',money(x.enriched?.gateway_fee))}
   if(n.id==='beneficiary'){item('Platform beneficiary',m.platform_account);item('Lending partner beneficiary',m.lending_partner_account);item('Platform credit account',x.credits?.platform?.account||'Not received');item('Lending partner credit account',x.credits?.lending_partner?.account||'Not received')}
   if(n.id==='split'){item('Lending partner share',m.partner.data.lending_partner_share_percent+'%');item('Platform share',(100-m.partner.data.lending_partner_share_percent)+'%');item('Net amount',money(x.expected?.net));item('Expected lending partner',money(x.expected?.lending_partner_amount));item('Expected platform',money(x.expected?.platform_amount));item('Actual lending partner',money(x.credits?.lending_partner?.amount));item('Actual platform',money(x.credits?.platform?.amount))}
   if(n.id==='status'){item('Payment status',r.payload.payment_status);item('Cooling-off',m.partner.data.cooling_off_days+' days');item('Payment date',r.payload.payment_date)}
  }
 }
 if(n.id==='amount'&&r){item('Payment amount',money(r.payload.amount));item('Gateway amount',money(r.payload.gateway_amount));item('Difference',money(r.payload.amount-r.payload.gateway_amount))}
 if(['utr','evidence'].includes(n.id)&&x){for(const side of ['platform','lending_partner']){item((side==='platform'?'Platform':'Lending partner')+' credit',money(x.credits?.[side]?.amount));item((side==='platform'?'Platform':'Lending partner')+' UTR',x.credits?.[side]?.utr||'Not supplied')}}
 if(n.id==='duplicates'&&r)item('Order ID',r.payload.order_id||'Not supplied');
 if(n.id==='decision'&&x)item('Outcome',x.status);
 let actButton=n.action==='merchant'?button(m?'Edit merchant mapping':'Open merchant mapping','flow-edit','primary','data-kind="merchant"'):n.action==='lending_partner'?button(m?'Edit lending partner':'Open lending partner rules','flow-edit','primary','data-kind="lending_partner"'):n.action?button('Open '+(n.action==='batches'?'batch history':n.action==='results'?'results':'import'),'nav','','data-page="'+n.action+'"'):'';
 if(n.id==='mapping'&&m)actButton+=button('View mapping history','flow-history','','data-kind="merchant"');
 const message=tr?.findings?.length?tr.findings:n.status&&n.status===x?.status?x.reasons:[];
 return '<div class="flow-inspector-head"><div class="flow-node-icon '+n.kind+'">'+flowIco(n.kind)+'</div><div><div class="eyebrow">CONTROL INSPECTOR</div><h2>'+esc(n.title)+'</h2></div>'+('<span class="flow-state '+s+'">'+esc(flowStateLabel[s])+'</span>')+'</div><p class="flow-desc">'+esc(n.description)+'</p>'+(data.length?'<div class="flow-values">'+data.map(([k,v])=>'<div><span>'+esc(k)+'</span><b>'+esc(v)+'</b></div>').join('')+'</div>':'')+(message.length?'<div class="flow-findings '+s+'"><b>Execution findings</b><ul>'+message.map(v=>'<li>'+esc(v)+'</li>').join('')+'</ul></div>':'')+(tr?.warnings?.length?'<div class="flow-findings hold"><b>Warnings</b><ul>'+tr.warnings.map(v=>'<li>'+esc(v)+'</li>').join('')+'</ul></div>':'')+(n.checks?.length?'<div class="flow-checks"><h3>Rule conditions</h3><ul>'+n.checks.map(v=>'<li>'+esc(v)+'</li>').join('')+'</ul></div>':'')+(actButton?'<div class="row flow-inspector-actions">'+actButton+'</div>':'');
}
function flowSummary(){
 let r=flowRecord(),x=r?.result,e=x?.expected;
 if(flow.loading)return '<div class="flow-summary-placeholder"><span class="live-dot"></span> Evaluating controls on the backend…</div>';
 if(flow.error)return '<div class="notice error">'+esc(flow.error)+'</div>';
 if(!x)return '<div class="flow-summary-placeholder">Run a simulation or select an imported transaction to inspect the approval route.</div>';
 return '<div class="flow-result-block"><div><span class="flow-mini-label">Decision · '+esc(flowScope())+'</span><div class="flow-result-status" role="button" tabindex="0" data-action="flow-node" data-node="decision" data-tooltip="Inspect the final reconciliation decision">'+chip(x.status)+'<span>'+esc(x.reasons[0]||'')+'</span></div>'+(flow.mode==='transaction'&&flow.response.stored_status!==x.status?'<small>Stored result: '+esc(flow.response.stored_status)+' · preview uses today’s evidence and cooling-off clock</small>':'')+'</div><div class="flow-figures"><div role="button" tabindex="0" data-action="flow-node" data-node="fee" data-tooltip="Inspect gateway fee calculation"><small>Expected fee</small><b>'+money(e?.fee)+'</b></div><div role="button" tabindex="0" data-action="flow-node" data-node="split" data-tooltip="Inspect lending partner share calculation"><small>Lending partner</small><b>'+money(e?.lending_partner_amount)+'</b></div><div role="button" tabindex="0" data-action="flow-node" data-node="split" data-tooltip="Inspect platform share calculation"><small>Platform</small><b>'+money(e?.platform_amount)+'</b></div></div></div>';
}
function businessRules(){
 let c=flowCatalog(),merchants=latest('merchant'),r=flowRecord();
 if(!merchants.some(v=>key(v.data.merchant_id)===key(flow.mid))&&key(flow.mid)!=='mid_demo_unmapped'&&merchants.length)flow.mid=merchants[0].data.merchant_id;
 
 const txOptions=state.transactions.slice().reverse().map(t=>[t.payload.payment_id,t.payload.payment_id+' · '+t.result.status]);
 if(txOptions.length&&!txOptions.some(([k])=>k===flow.payment))flow.payment=txOptions[0][0];
 return pageHead('RECONCILIATION GOVERNANCE','Business rules','Visualise the active transaction approval process, from intake to settlement reconciliation.',button('Manage mappings','nav','','data-page="mappings"','mappings'))+
 '<div class="tabs"><button class="tab active" aria-current="page">Control logic</button></div>'+
 '<section class="flow-workbench'+(flow.expanded?' expanded':'')+'" id="flow-workbench"><div class="flow-header"><div class="flow-title"><div class="flow-title-icon">'+flowIco('decision')+'</div><div><h2>Transaction approval flow</h2><p>Reconciliation engine · read-only control view</p></div></div><div class="flow-header-actions"><span class="flow-version">v'+esc(c.version)+'</span><span class="flow-active"><span class="live-dot"></span> Live rules</span><span class="flow-revision" title="Current database workspace revision">Revision '+state.revision+'</span>'+button('Refresh logic','flow-refresh')+'</div></div>'+
 '<div class="flow-filter"><label class="field">Inspect<select id="flow-mode">'+selectOptions([['simulate','Simulate a payment'],['transaction','Imported transaction']],flow.mode)+'</select></label>'+
 (flow.mode==='simulate'?'<label class="field flow-mid">Merchant ID<select id="flow-mid">'+selectOptions([...merchants.map(v=>[v.data.merchant_id,v.data.merchant_id+' · '+v.data.payment_gateway]),['MID_DEMO_UNMAPPED','Unknown merchant ID']],flow.mid)+'</select></label><label class="field">Payment date<input type="date" id="flow-date" value="'+esc(flow.date)+'"></label><label class="field">Amount (₹)<input type="number" min="0" step="0.01" id="flow-amount" value="'+esc(flow.amount)+'"></label><label class="field flow-loan">Loan ID (optional)<input id="flow-loan" placeholder="For loan override" value="'+esc(flow.loan)+'"></label><label class="field flow-scenario">Scenario<select id="flow-scenario">'+selectOptions(flowScenarios,flow.scenario)+'</select></label>':'<label class="field flow-mid">Transaction<select id="flow-payment">'+(txOptions.length?selectOptions(txOptions,flow.payment):'<option value="">No imported transactions</option>')+'</select></label>')+
 button('Run trace','flow-run','primary',flow.mode==='transaction'&&!txOptions.length?'disabled':'')+'</div>'+
 '<div id="flow-summary" class="flow-summary">'+flowSummary()+'</div>'+
 '<div class="flow-canvas-top"><div class="flow-legend"><span><i class="legend-dot pass"></i> Passed</span><span><i class="legend-dot error"></i> Finding</span><span><i class="legend-dot hold"></i> Held</span><span><i class="legend-dot idle"></i> Not evaluated</span></div><span class="flow-hint">Select a node or connector to inspect · drag to pan · scroll to zoom</span></div>'+
 '<div class="flow-body"><div class="flow-canvas-column"><div class="flow-toolbar"><div class="flow-tools">'+flowTool('Zoom in','flow-zoom-in','<path d="M12 5v14M5 12h14"/>')+'<span id="flow-zoom-label">100%</span>'+flowTool('Zoom out','flow-zoom-out','<path d="M5 12h14"/>')+'<div class="flow-tool-divider"></div>'+flowTool('Fit workflow','flow-fit','<path d="M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6"/>')+flowTool(flow.expanded?'Exit expanded view':'Expand workspace','flow-expand',flow.expanded?'<path d="M4 9h5V4m6 0v5h5M9 20v-5H4m16 0h-5v5"/>':'<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>')+'</div><div class="flow-mini-map" aria-hidden="true"><div class="flow-mini-grid">'+Object.values(flowPositions(c)).map(p=>'<i style="left:'+(p.x/1260*100)+'%;top:'+(p.y/800*100)+'%;width:'+(p.w/1260*100)+'%;height:'+(p.h/800*100)+'%"></i>').join('')+'</div><span>FLOW OVERVIEW</span></div></div><div id="flow-canvas" class="flow-canvas" aria-label="Interactive transaction approval workflow"><div id="flow-viewport" class="flow-viewport">'+flowGraph()+'</div></div></div><aside id="flow-inspector" class="flow-inspector">'+flowItems()+'</aside></div><div class="flow-footer"><span><span class="live-dot"></span> Rules and versions are loaded from the active backend. Mapping edits refresh this flow automatically.</span><span>Approval means reconciled, not a transfer instruction.</span></div></section>';
}
function flowTransform(){const stage=$('flow-stage');if(!stage)return;stage.style.transform='translate('+flow.panX+'px,'+flow.panY+'px) scale('+flow.scale+')';if($('flow-zoom-label'))$('flow-zoom-label').textContent=Math.round(flow.scale*100)+'%'}
function flowFit(){const el=$('flow-canvas');if(!el)return;let w=el.clientWidth,h=el.clientHeight;flow.scale=Math.min((w-28)/1260,(h-26)/800,1);flow.scale=Math.max(.23,flow.scale);flow.panX=(w-1260*flow.scale)/2;flow.panY=(h-800*flow.scale)/2;flowTransform()}
function flowZoom(mult,x,y){const el=$('flow-canvas');if(!el)return;let old=flow.scale,scale=Math.max(.23,Math.min(1.8,old*mult));x=x??el.clientWidth/2;y=y??el.clientHeight/2;flow.panX=x-(x-flow.panX)*scale/old;flow.panY=y-(y-flow.panY)*scale/old;flow.scale=scale;flowTransform()}
function flowPaint(){if(page!=='business'||!$('flow-viewport'))return;$('flow-viewport').innerHTML=flowGraph();$('flow-inspector').innerHTML=flowItems();$('flow-summary').innerHTML=flowSummary();flowTransform()}
async function flowRun(){
 if(page!=='business')return;
 if(flow.mode==='transaction'&&!flow.payment){flow.response=null;flow.error='Import a transaction first, or use the simulation.';flowPaint();return}
 let payload=flow.mode==='transaction'?{mode:'transaction',payment_id:flow.payment}:{mode:'simulate',merchant_id:flow.mid,payment_date:flow.date,amount:flow.amount,loan_id:flow.loan,scenario:flow.scenario};
 const token=++flow.token;flow.loading=true;flow.error='';if($('flow-summary'))$('flow-summary').innerHTML=flowSummary();
 try{let r=await api('/control-logic',payload);if(token!==flow.token)return;flow.response=r;if(r.revision!==state.revision){state=await api('/state');if(token!==flow.token)return;nav();if($('flow-workbench')){$('flow-workbench').querySelector('.flow-revision').textContent='Revision '+state.revision}}}
 catch(e){if(token!==flow.token)return;flow.error=e.message;flow.response=null}
 finally{if(token===flow.token){flow.loading=false;flowPaint()}}
}
function flowWire(){
 let el=$('flow-canvas');if(!el)return;
 if(flow.scale==null)requestAnimationFrame(flowFit);else flowTransform();
 let drag=null;
 el.addEventListener('pointerdown',e=>{if(e.button!==0||e.target.closest('[data-action]'))return;drag={x:e.clientX,y:e.clientY,px:flow.panX,py:flow.panY};el.setPointerCapture(e.pointerId);el.classList.add('dragging')});
 el.addEventListener('pointermove',e=>{if(!drag)return;flow.panX=drag.px+e.clientX-drag.x;flow.panY=drag.py+e.clientY-drag.y;flowTransform()});
 const end=()=>{drag=null;el.classList.remove('dragging')};el.addEventListener('pointerup',end);el.addEventListener('pointercancel',end);
 el.addEventListener('wheel',e=>{if(e.target.closest('.flow-tools'))return;e.preventDefault();let r=el.getBoundingClientRect();flowZoom(e.deltaY<0?1.1:.91,e.clientX-r.left,e.clientY-r.top)},{passive:false});
 if((!flow.response||flow.response.revision!==state.revision)&&!flow.loading)flowRun();
}
function flowAction(action,d){
 switch(action){
 case'flow-node':flow.selected=d.node;flowPaint();break;
 case'flow-run':clearTimeout(flow.timer);flowRun();break;
 case'flow-refresh':refresh().then(()=>flowRun()).catch(e=>notify(e.message,true));break;
 case'flow-zoom-in':flowZoom(1.2);break;case'flow-zoom-out':flowZoom(1/1.2);break;
 case'flow-fit':flowFit();break;
 case'flow-expand':flow.expanded=!flow.expanded;render();requestAnimationFrame(flowFit);break;
 case'flow-edit':{let m=flowMap(),id=d.kind==='merchant'?(m?.merchant.data.merchant_id||flowRecord()?.payload.merchant_id||flow.mid):m?.partner.data.partner_code;if(!id){go('mappings');tab='lending_partner';render();break}let v=lookup(d.kind,id);mappingForm(d.kind,v,v?{}:{merchant_id:id,effective_from:'2020-01-01'});break}
 case'flow-history':{let m=flowMap();if(m)history('merchant',m.merchant.record_key);break}
 }
}
function flowChange(e){
 const v=e.target;
 if(!v.id.startsWith('flow-'))return;
 let name=v.id.slice(5);
 if(!['mode','mid','date','amount','loan','scenario','payment'].includes(name))return;
 flow[name]=v.value;
 if(name==='mode'){flow.response=null;flow.error='';render();return}
 clearTimeout(flow.timer);flow.timer=setTimeout(flowRun,120);
}
// A second browser tab or another update path may commit a mapping. Refresh
// only the control workspace and never interrupt a modal edit or active import.
setInterval(async()=>{if(page!=='business'||drawerMode||working||flow.loading||document.hidden)return;try{const next=await api('/state');if(next.revision!==state.revision){state=next;render()}}catch{}},12000);
