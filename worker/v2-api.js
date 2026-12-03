// D1-backed operations adapter. Keeps legacy tables intact; does not post real money.
const engine2=()=>globalThis.ReconV2;
async function v2rows(db,sql,...args){return (await db.prepare(sql).bind(...args).all()).results||[]}
const v2event=(db,type,id,detail)=>db.prepare('INSERT INTO v2_events VALUES(?,?,?,?,?)').bind(uid(),now(),type,id||null,detail);
async function v2settings(db){const row=await db.prepare("SELECT value FROM v2_config WHERE key='rules'").first();return engine2().validateSettings(row?JSON.parse(row.value):{})}
async function v2state(db){
 const [rows,approvals,events,runs,settings]=await Promise.all([v2rows(db,'SELECT * FROM v2_transactions ORDER BY rowid DESC'),v2rows(db,'SELECT * FROM v2_approvals'),v2rows(db,'SELECT * FROM v2_events ORDER BY rowid DESC LIMIT 300'),v2rows(db,'SELECT * FROM v2_runs ORDER BY rowid DESC LIMIT 30'),v2settings(db)]);
 const by=new Map(approvals.map(a=>[a.payment_id,a]));
 return {mode:'SQLite',settings,transactions:rows.map(x=>({...x,packet:JSON.parse(x.packet),result:x.result?JSON.parse(x.result):null,approval:by.get(x.id)||null})),events,runs:runs.map(r=>({...r,settings:JSON.parse(r.settings),summary:JSON.parse(r.summary)}))};
}
function v2refCounts(rows){const E=engine2(),m=new Map();for(let x of rows){let k=E.reference(JSON.parse(x.packet));if(k)m.set(k,(m.get(k)||0)+1)}return m}
async function v2add(db,packets){
 const E=engine2();if(!Array.isArray(packets)||!packets.length||packets.length>50)throw Error('Import 1–50 transactions per hosted batch; split larger files.');
 const ps=packets.map((p,i)=>{try{return E.validatePacket(p)}catch(e){throw Error('Transaction '+(i+1)+': '+e.message)}}),old=await v2rows(db,'SELECT * FROM v2_transactions'),map=new Map(old.map(x=>[x.id,x])),seen=new Set(),stmts=[],t=now();let added=0,skipped=0;
 for(let p of ps){if(seen.has(p.payment_id))throw Error('Duplicate payment ID inside file: '+p.payment_id);seen.add(p.payment_id);let x=map.get(p.payment_id),packet=JSON.stringify(p);if(x){if(x.packet!==packet)throw Error('Payment ID '+p.payment_id+' already exists with different evidence; use Edit evidence.');skipped++;continue}
 stmts.push(db.prepare('INSERT INTO v2_transactions(id,revision,packet,added_at,updated_at) VALUES(?,1,?,?,?)').bind(p.payment_id,packet,t,t),v2event(db,'INTAKE',p.payment_id,'Transaction added to queue · '+E.money(E.paise(p.gross))));added++;map.set(p.payment_id,{id:p.payment_id,packet})}
 let counts=v2refCounts([...map.values()]);for(let x of old){let k=E.reference(JSON.parse(x.packet));if(k&&counts.get(k)>1&&x.result){stmts.push(db.prepare('UPDATE v2_transactions SET result=NULL,run_id=NULL,result_revision=NULL WHERE id=?').bind(x.id),v2event(db,'REEVALUATE',x.id,'Duplicate reference; rerun controls.'))}}
 if(stmts.length)await db.batch(stmts);return {added,skipped,...await v2state(db)}
}
async function v2run(db,ids,asOf){
 const E=engine2(),allRows=await v2rows(db,'SELECT * FROM v2_transactions ORDER BY rowid'),selected=ids==null?allRows:allRows.filter(x=>ids.includes(x.id));
 if(!selected.length)throw Error('No transactions selected.');if(selected.length>50)throw Error('Run at most 50 transactions at once; select a smaller batch.');
 let settings=await v2settings(db),refs=v2refCounts(allRows),rid=uid(),t=now(),summary={},stmts=[];
 for(let x of selected){let p=JSON.parse(x.packet),k=E.reference(p),r=E.evaluate(p,{settings,as_of:asOf||t,duplicate_reference:!!k&&refs.get(k)>1});summary[r.status]=(summary[r.status]||0)+1;
 stmts.push(db.prepare('INSERT INTO v2_run_items VALUES(?,?,?,?,?)').bind(rid,x.id,x.revision,x.packet,JSON.stringify(r)),db.prepare('UPDATE v2_transactions SET result=?,run_id=?,result_revision=? WHERE id=? AND revision=?').bind(JSON.stringify(r),rid,x.revision,x.id,x.revision),v2event(db,'RULES_COMPLETED',x.id,r.status+' · '+r.counts.PASS+' passed · '+r.findings.length+' findings/reviews'))}
 stmts.unshift(db.prepare('INSERT INTO v2_runs VALUES(?,?,?,?,?,?)').bind(rid,t,E.VERSION,JSON.stringify(settings),selected.length,JSON.stringify(summary)));stmts.push(v2event(db,'RUN_COMPLETED',null,selected.length+' transaction(s) evaluated · '+rid.slice(0,8)));await db.batch(stmts);return v2state(db)
}
async function v2edit(db,b){
 const E=engine2(),p=E.validatePacket(b.packet),x=await db.prepare('SELECT * FROM v2_transactions WHERE id=?').bind(b.id).first();if(!x||x.revision!==b.revision)throw Error('Evidence changed; reload transaction.');let old=JSON.parse(x.packet);if(p.payment_id!==b.id||['loan_id','kind','value_date','channel','gateway','pg_account_id','lender_id','transaction_type'].some(k=>String(p[k])!==String(old[k]))||E.paise(p.gross)!==E.paise(old.gross))throw Error('Intake identity and gross amount are immutable.');
 await db.batch([db.prepare('UPDATE v2_transactions SET revision=revision+1,packet=?,updated_at=?,result=NULL,run_id=NULL,result_revision=NULL WHERE id=? AND revision=?').bind(JSON.stringify(p),now(),b.id,b.revision),v2event(db,'EVIDENCE_UPDATED',b.id,'Evidence revised. Rerun controls.')]);return v2state(db)
}
async function v2approve(db,b){
 const E=engine2(),x=await db.prepare('SELECT * FROM v2_transactions WHERE id=?').bind(b.id).first();if(!x||x.revision!==b.revision||x.run_id!==b.run_id||!x.result||JSON.parse(x.result).status!=='READY')throw Error('Only current READY results may be approved.');
 let p=JSON.parse(x.packet),refs=v2refCounts(await v2rows(db,'SELECT packet FROM v2_transactions')),k=E.reference(p);if(E.evaluate(p,{settings:await v2settings(db),duplicate_reference:!!k&&refs.get(k)>1}).status!=='READY')throw Error('Revalidation blocked approval. Rerun controls.');
 const old=await db.prepare('SELECT * FROM v2_approvals WHERE payment_id=?').bind(b.id).first();if(old){if(old.run_id===b.run_id&&old.revision===b.revision)return v2state(db);throw Error('Historical approval exists; reviewed adjustment required.')}
 await db.batch([db.prepare('INSERT INTO v2_approvals VALUES(?,?,?,?,?,?)').bind(x.id,x.revision,x.run_id,now(),E.paise(p.gross),E.VERSION),v2event(db,'LOCAL_APPROVAL',x.id,'Approved sandbox reconciliation record; no external writeback')]);return v2state(db)
}
async function v2api(req,db,path){
 if(req.method==='GET'&&path==='/api/v2/state')return json(await v2state(db));
 if(req.method==='GET'&&path.startsWith('/api/v2/run/')){let id=path.split('/').pop(),rows=await v2rows(db,'SELECT * FROM v2_run_items WHERE run_id=? ORDER BY payment_id',id);return json({rule_version:engine2().VERSION,run_id:id,items:rows.map(x=>({...x,packet:JSON.parse(x.packet),result:JSON.parse(x.result)}))})}
 if(req.method!=='POST')return json({error:'Not found'},404);
 let b=await req.json();
 if(path==='/api/v2/add')return json(await v2add(db,b.packets));
 if(path==='/api/v2/run')return json(await v2run(db,b.ids,b.as_of));
 if(path==='/api/v2/edit')return json(await v2edit(db,b));
 if(path==='/api/v2/approve')return json(await v2approve(db,b));
 if(path==='/api/v2/settings'){let s=engine2().validateSettings(b.settings);await db.batch([db.prepare("INSERT INTO v2_config VALUES('rules',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(JSON.stringify(s)),db.prepare('UPDATE v2_transactions SET result=NULL,run_id=NULL,result_revision=NULL'),v2event(db,'CONFIG_UPDATED',null,'Control thresholds updated; rerun controls')]);return json(await v2state(db))}
 return json({error:'Not found'},404)
}
function isV2File(name,text){return /\.json$/i.test(name)||/^\s*[\[{]/.test(text)||(/\bvalue_date\b/i.test(text.split(/\r?\n/)[0])&&/\bgross_(amount|unit)\b/i.test(text.split(/\r?\n/)[0]))}
async function v2importFile(db,name,text){let p;try{p=globalThis.ReconIntake.parse(text,/^\s*[\[{]/.test(text)?'evidence.json':name)}catch(e){throw Error('V2 evidence file: '+e.message+'. Download the sample JSON from the V2 portal.')}
 let a=await v2add(db,p),result=await v2run(db,p.map(x=>x.payment_id));return {batch_id:result.runs[0].id,rows:p.length,inserted:a.added,skipped:a.skipped,mode:'v2',summary:result.runs[0].summary,redirect:'/operations'};}
