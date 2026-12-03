import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../dist/server/index.js';
const db = new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('../drizzle/0000_reconcile.sql',import.meta.url),'utf8'));
db.exec(readFileSync(new URL('../drizzle/0001_operations_v2.sql',import.meta.url),'utf8'));
db.exec(readFileSync(new URL('../drizzle/0002_mapping_workspace.sql',import.meta.url),'utf8'));
db.exec(readFileSync(new URL('../drizzle/0003_lifecycle_evidence.sql',import.meta.url),'utf8'));
db.exec(readFileSync(new URL('../drizzle/0004_live_simulation.sql',import.meta.url),'utf8'));
function prepare(sql,args=[]){return {bind(...args){return prepare(sql,args)},all:async()=>({results:db.prepare(sql).all(...args)}),first:async()=>db.prepare(sql).get(...args),run:async()=>db.prepare(sql).run(...args)}}
const env={DB:{prepare,batch:async stmts=>{db.exec('BEGIN');try{for(const stmt of stmts)await stmt.run();db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}}}};
createServer(async(req,res)=>{
 try {const chunks=[];for await(const chunk of req)chunks.push(chunk);const body=Buffer.concat(chunks);const init={method:req.method,headers:req.headers};if(body.length)init.body=body;const r=await worker.fetch(new Request('http://localhost'+req.url,init),env);res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()))}
 catch(e){res.writeHead(500);res.end(String(e))}
}).listen(Number(process.argv[process.argv.indexOf('--port')+1] && process.argv.includes('--port') ? process.argv[process.argv.indexOf('--port')+1] : process.env.PORT||3000),'0.0.0.0',()=>console.log('Reconcile360 preview running'));
