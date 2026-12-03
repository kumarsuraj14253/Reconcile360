// Read-only preflight followed by an explicit, revalidated commit.
function reviewCSV(text){
 const rows=[];let row=[],value='',quoted=false;
 for(let i=0;i<text.length;i++){const c=text[i];if(quoted){if(c==='"'){if(text[i+1]==='"'){value+='"';i++}else quoted=false}else value+=c}
 else if(c==='"'&&value==='')quoted=true;else if(c===','){row.push(value);value=''}else if(c==='\n'||(c==='\r'&&text[i+1]!=='\n')){row.push(value);rows.push(row);row=[];value=''}else if(c!=='\r')value+=c}
 if(quoted)throw Error('CSV contains an unclosed quoted field. Correct the file and try again.');
 if(row.length||value){row.push(value);rows.push(row)}
 return rows.filter(r=>r.some(v=>v.trim()));
}
function reviewFields(name,text,mode){
 const E=engine2(),isJSON=mode==='v2'&&(/\.json$/i.test(name)||/^\s*[\[{]/.test(text));
 if(isJSON){
  let doc;try{doc=JSON.parse(text.replace(/^\uFEFF/,''))}catch{throw Error('Invalid JSON file. Correct the JSON and try again.')}
  let raw=Array.isArray(doc)?doc:Array.isArray(doc?.transactions)?doc.transactions:doc?.payment_id?[doc]:null;
  if(!raw)throw Error('JSON must contain a transaction object or transactions array.');
  const fields=globalThis.ReconIntake.headers;
  return {headers:[...fields,'original_row_json'],rows:raw.map((r,i)=>({row:i+1,id:r?.payment_id??'',original:[r?.payment_id,r?.loan_id,r?.value_date,r?.kind,r?.channel,r?.transaction_type,r?.gateway,r?.pg_account_id,r?.lender_id,r?.gross?.value,r?.gross?.unit,JSON.stringify(r?.evidence??{}),JSON.stringify(r)],convert:()=>E.validatePacket(r)}))};
 }
 const data=reviewCSV(text.replace(/^\uFEFF/,'')),head=data.shift();if(!head)throw Error('File is empty.');
 const h=head.map(s=>s.trim().toLowerCase()),required=mode==='v2'?globalThis.ReconIntake.headers.slice(0,11):HEADERS;
 const missing=required.filter(x=>!h.includes(x));if(missing.length)throw Error('Missing columns: '+missing.join(', '));
 if(new Set(h).size!==h.length)throw Error('Duplicate CSV column names.');
 const metadata=new Set(['error_code','error_message','row_number','extra_columns_json']);
 const keep=h.map((x,i)=>metadata.has(x)?-1:i).filter(i=>i>=0);const extra=data.some(r=>r.length>h.length);
 return {headers:[...keep.map(i=>head[i]),...(extra?['extra_columns_json']:[])],rows:data.map((r,i)=>({row:i+2,id:r[h.indexOf('payment_id')]||'',original:[...keep.map(i=>r[i]??''),...(extra?[r.length>h.length?JSON.stringify(r.slice(h.length)):'']:[])],convert:()=>{
  if(r.length!==h.length)throw Error('Incorrect column count: expected '+h.length+', got '+r.length);
  let o=Object.fromEntries(h.map((k,i)=>[k,r[i]]));if(mode==='legacy')return Object.fromEntries(HEADERS.map(k=>[k,str(o[k])]));
  return E.validatePacket({payment_id:o.payment_id,loan_id:o.loan_id,value_date:o.value_date,kind:o.kind,channel:o.channel,transaction_type:o.transaction_type,gateway:o.gateway,pg_account_id:Number(o.pg_account_id),lender_id:Number(o.lender_id),gross:E.M(o.gross_amount,o.gross_unit),evidence:o.evidence_json?JSON.parse(o.evidence_json):{}});
 }}))};
}
const reviewQuote=(x,safe=false)=>{let t=String(x??'');if(safe&&/^[=+\-@\t\r]/.test(t))t="'"+t;return '"'+t.replace(/"/g,'""')+'"'};
function reviewCSVString(headers,rows,safe=false){return [headers,...rows].map(r=>r.map(x=>reviewQuote(x,safe)).join(',')).join('\r\n')+'\r\n'}
async function reviewImport(db,b){
 const name=str(b.filename||'transactions.csv'),text=b.csv;
 if(typeof text!=='string'||new TextEncoder().encode(text).length>1000000)throw Error('Upload a CSV or JSON file of at most 1 MB.');
 const mode=isV2File(name,text.replace(/^\uFEFF/,''))?'v2':'legacy',parsed=reviewFields(name,text,mode),limit=mode==='v2'?50:200;
 if(!parsed.rows.length||parsed.rows.length>limit)throw Error('File must contain 1–'+limit+' transactions.');
 const stored=mode==='v2'?await v2rows(db,'SELECT * FROM v2_transactions'):await all(db,'SELECT id FROM movements');
 const existing=new Map(stored.map(x=>[x.id,x])),seen=new Set(),accepted=[],out=[],E=engine2(),settings=mode==='v2'?await v2settings(db):null;
 const refs=mode==='v2'?v2refCounts(stored):new Map();
 // Parse every row independently; reference conflicts between uploaded payments
 // are considered before any row is marked valid, including across batches.
 const candidates=parsed.rows.map(r=>{try{let p=r.convert();return {...r,p,id:p.payment_id}}catch(e){return {...r,error:e.message}}});
 if(mode==='v2'){for(const r of candidates){if(!r.p||existing.has(r.id))continue;const key=E.reference(r.p);if(key)refs.set(key,(refs.get(key)||0)+1)}}
 for(const r of candidates){
  let code='',message='',status='INVALID';
  if(r.error){code='INVALID_ROW';message=r.error}
  else if(existing.has(r.id)){code='DUPLICATE_PAYMENT_ID';message='Payment ID already exists. Use the existing transaction or edit its evidence.';status='DUPLICATE'}
  else if(seen.has(r.id)){code='DUPLICATE_PAYMENT_ID';message='Payment ID appears more than once in this file.';status='DUPLICATE'}
  else try{
    seen.add(r.id);
    const ref=mode==='v2'?E.reference(r.p):null,result=mode==='v2'?E.evaluate(r.p,{settings,duplicate_reference:!!ref&&refs.get(ref)>1}):evaluate(r.p);
    status=result.status;
    if(status==='READY'){accepted.push(r);status='VALID'}
    else {const checks=result.checks.filter(x=>!['PASS','NOT_APPLICABLE','pass'].includes(x.state));
      code=status==='EXCEPTION'?'RECONCILIATION_FAILED':status==='REVIEW'?'REVIEW_REQUIRED':status==='NEEDS_EVIDENCE'?'MISSING_EVIDENCE':'PENDING_EVIDENCE';
      message=checks.map(x=>(x.id?x.id+' · ':'')+(x.title||x.name)+': '+x.detail).join(' | ')||'Payment is not ready for reconciliation.';
    }
  }catch(e){code='INVALID_ROW';message=e.message;status='INVALID'}
  out.push({row_number:r.row,payment_id:r.id,status,error_code:code,error_message:message});
 }
 const failed=out.filter(r=>r.status!=='VALID');
 const csv=reviewCSVString([...parsed.headers,'row_number','error_code','error_message'],failed.map(r=>[...candidates.find(c=>c.row===r.row_number).original,r.row_number,r.error_code,r.error_message]),true);
 const signature=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([name,text,out.map(r=>[r.row_number,r.payment_id,r.status,r.error_code])]))))).map(x=>x.toString(16).padStart(2,'0')).join('');
 const preview={mode,filename:name,total_rows:out.length,valid_rows:accepted.length,failed_rows:failed.length,failed,failed_csv:csv,signature};
 if(!b.commit)return preview;
 if(b.signature!==signature)throw Error('Validation results changed. Select the file again to review the latest results before importing.');
 if(!accepted.length)throw Error('No valid rows to reconcile.');
 let result;
 if(mode==='legacy'){result=await ingest(db,name,reviewCSVString(HEADERS,accepted.map(r=>HEADERS.map(h=>r.p[h]))));}
 else {const p=accepted.map(r=>r.p),a=await v2add(db,p),s=await v2run(db,p.map(x=>x.payment_id));result={inserted:a.added,skipped:a.skipped,mode:'v2',batch_id:s.runs[0].id,summary:s.runs[0].summary,redirect:'/operations'};}
 return {...result,rows:out.length,failed_rows:failed.length,valid_rows:accepted.length,mode};
}
