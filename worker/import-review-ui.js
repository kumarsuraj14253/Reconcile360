(function(root){
 const e=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 async function request(filename,csv,signature){
  let r=await fetch('/api/import-review',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({filename,csv,...(signature?{commit:true,signature}:{})})});
  let d;try{d=await r.json()}catch{throw Error('Unexpected server response. Please try again.')}
  if(!r.ok)throw Error(d.error||'Import validation failed.');return d;
 }
 function show(p){
  const n=x=>Number(x).toLocaleString('en-IN');
  const stat=(label,val,color,bg)=>'<div style="min-width:100px;flex:1;padding:14px;border-radius:10px;border:1px solid #dce5e9;background:'+bg+'"><div style="color:#475569;font-size:13px;font-weight:600">'+label+'</div><strong style="display:block;color:'+color+';font-size:26px;line-height:1.4">'+n(val)+'</strong></div>';
  return '<div role="status" style="margin:16px 0"><div style="display:flex;align-items:center;gap:8px;margin-bottom:8px"><strong style="font-size:16px">Validation complete</strong><span style="font-size:12px;font-weight:600;border-radius:20px;padding:4px 10px;background:'+(p.failed_rows?'#fff0e5;color:#9a3412':'#e5f7ef;color:#166534')+'">'+(p.failed_rows?'Action required':'All rows valid')+'</span></div><p style="font-size:14px;color:#475569;margin:0 0 12px">'+(p.failed_rows?n(p.failed_rows)+' of '+n(p.total_rows)+' rows cannot proceed.':'All '+n(p.total_rows)+' rows passed reconciliation checks.')+' No transactions have been imported yet.</p><div style="display:flex;gap:8px;flex-wrap:wrap">'+stat('Total rows',p.total_rows,'#1e293b','#f8fafc')+stat('Valid rows',p.valid_rows,'#047857','#f0fdf4')+stat('Failed rows',p.failed_rows,'#b91c1c','#fef2f2')+'</div>'+
   (p.failed_rows?'<details style="margin-top:12px;border:1px solid #e2e8f0;border-radius:10px;padding:10px" open><summary style="cursor:pointer;font-weight:600">Failed row details ('+n(p.failed_rows)+')</summary><div style="max-height:220px;overflow:auto;margin-top:8px">'+p.failed.map(x=>'<div style="padding:9px 0;border-bottom:1px solid #e2e8f0"><div style="font-size:13px"><strong>Row '+e(x.row_number)+(x.payment_id?' · '+e(x.payment_id):'')+'</strong> <span style="color:#b91c1c">'+e(x.error_code.replaceAll('_',' '))+'</span></div><p style="font-size:13px;color:#475569;margin:4px 0;overflow-wrap:anywhere">'+e(x.error_message)+'</p></div>').join('')+'</div></details><p style="color:#475569;font-size:13px;margin-top:10px">Failed rows include rule mismatches, malformed records, missing or pending evidence, and duplicates. Only rows that fully pass will be imported.</p>':'')+'</div>';
 }
 function download(p){const a=document.createElement('a'),url=URL.createObjectURL(new Blob(['\uFEFF',p.failed_csv],{type:'text/csv;charset=utf-8'}));a.href=url;a.download=p.filename.replace(/\.(csv|json)$/i,'')+'-failed-rows.csv';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)}
 root.ReconImportReview={request,show,download};
})(globalThis);
