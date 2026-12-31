// Synthetic read-only board on loopback. No remote target or credentials are accepted.
// Runs from the repo root or apps/draw. The 20-reader baseline is an assumption.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync, readFileSync, copyFileSync, rmSync} from 'node:fs';
import {Agent,createServer,get} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {performance} from 'node:perf_hooks';
import {DatabaseSync,backup} from 'node:sqlite';
import {gate} from '../../portal/worker/draw/gate.mjs';

const peak=20,concurrency=peak*2,duration=10_000;
const dir=mkdtempSync(join(tmpdir(),'draw-v5-local-'));
const schema=readFileSync(new URL('../login/schema.sql',import.meta.url),'utf8');
const hex=s=>createHash('sha256').update(s).digest('hex');
const id=hex('demo-board'),path='/api/draw-login/secure/board?id='+id;
const start=Date.parse('2026-01-01T00:00:00Z'),expiry='2027-01-01T00:00:00.000Z';
const kinds=['started','sealed','pending','approved','reserved','waiting','drawn','publication','issued'];
const now=()=>performance.now();
const round=x=>Number(x.toFixed(2));
const original=globalThis.fetch;
globalThis.fetch=async()=>{throw Error('External fetch disabled')};
let db;
function seed(){
 db.exec(schema);
 db.exec('BEGIN');
 const project=db.prepare('INSERT INTO draw_projects(ref,org,project,dept,dual,rate,review,key,created) VALUES(?,?,?,?,1,0,?,?,?)');
 const policy=db.prepare('INSERT INTO draw_v5_policy(ref,rules,office,signed_registration,published) VALUES(?,?,?,?,?)');
 const notice=db.prepare('INSERT INTO draw_notices(ref,org,norm,notice,revision,deadline,url,require_ledger) VALUES(?,?,?,?,0,?,?,1)');
 const add=db.prepare('INSERT INTO draw_v5_events(ref,round,attempt,kind,at,fingerprint,body,receipt) VALUES (?,?,?,?,?,?,?,?)');
 const issue=db.prepare('INSERT INTO draw_receipts(code,number,issued) VALUES(?,?,?)');
 for(const tag of ['demo-board','unrelated']){
  const key=hex(tag),ref=hex('private-'+tag),org='private-'+tag;
  project.run(ref,org,tag,'private-team','private-review','',start);
  policy.run(ref,'{}',JSON.stringify({appealUntil:expiry,environment:'private-env'}),'private-attestation',key);
  notice.run(ref,org,tag,tag,start,'https://example.invalid/notice/'+tag);
  for(let r=1;r<=14;r++){
   const code=hex(tag+r).slice(0,18).toUpperCase(),number='SYNTH-'+tag+'-'+r;
   const seal=hex('seal-'+code),attempt=hex('attempt-'+code).slice(0,8)+'-private-uuid';
   for(const [i,kind] of kinds.entries()){
    const at=start+r*100000+i*1000;
    const body=JSON.stringify({ref,round:r,attempt,kind,seal,
     ...(i>=2?{code}:{}),...(i>=7?{number}:{}),
     ...(kind==='waiting'?{beaconRound:42,release:at+3000}:{}),note:'private-review'});
    // A synthetic fixture of the fields read by board(), not proof of external attestation.
    const receipt=JSON.stringify({body:{reference:hex('ref-'+body),officer:'private-officer'},signature:'private-placeholder'});
    add.run(ref,r,attempt,kind,at,hex(body),body,receipt);
    if(kind==='issued')issue.run(code,number,at);
   }
  }
  const held={ref,round:15,attempt:hex(tag+'held').slice(0,8)+'-private-uuid',kind:'held',seal:hex(tag+'hold')};
  add.run(ref,15,held.attempt,'held',start+1500000,hex(JSON.stringify(held)),JSON.stringify(held),null);
 }
 db.exec('COMMIT');
}
const env={DRAW_LOGIN:{prepare(sql,args=[]){
 const statement=db.prepare(sql);
 return {bind:(...values)=>env.DRAW_LOGIN.prepare(sql,values),first:()=>statement.get(...args),all:()=>({results:statement.all(...args)})};
}}};
const local='127.0.0.1';
const server=createServer(async(req,res)=>{
 try{
  assert.equal(req.method,'GET');
  assert(req.url.startsWith('/api/draw-login/secure/board?'));
  // The worker checks its origin. A Web Request carries the origin as local data only.
  const response=await gate(new Request('https://00ai.kr'+req.url),env);
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(await response.text());
 }catch{res.writeHead(500);res.end()}
});
const agent=new Agent({keepAlive:true,maxSockets:concurrency});
const read=(requestPath=path)=>new Promise((resolve,reject)=>{
 const req=get({host:local,port:server.address().port,path:requestPath,agent},res=>{
  let data='';res.setEncoding('utf8');
  res.on('data',part=>{data+=part});res.on('error',reject);
  res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,data}));
 });
 req.setTimeout(5000,()=>req.destroy(Error('loopback timed out')));req.on('error',reject);
});
async function board(){
 const first=await read();
 assert.equal(first.status,200);assert.match(first.headers['cache-control'],/no-store/);
 const a=JSON.parse(first.data);
 assert.equal(a.id,id);assert.equal(a.url,'https://example.invalid/notice/demo-board');assert.equal(a.appealUntil,expiry);
 assert.equal(a.items.length,100);assert.equal(a.more,true);
 const last=await read(path+'&after='+a.items.at(-1).seq);
 assert.equal(last.status,200);
 const b=JSON.parse(last.data);assert.equal(b.items.length,27);assert.equal(b.more,false);
 const rows=[...a.items,...b.items];
 assert.equal(rows.filter(e=>e.kind==='issued').length,14);
 assert.equal(rows.at(-1).kind,'held');assert.equal(rows.at(-1).reference,null);
 for(const [i,event] of rows.entries()){
  assert.equal(event.seq,i+1);assert.equal(event.round,Math.floor(i/kinds.length)+1);
  assert.equal(event.attempt.length,8);
  if(i<126){
   assert.equal(event.kind,kinds[i%kinds.length]);
   assert.match(event.reference,/^[a-f0-9]{64}$/);
  }
 }
 assert.doesNotMatch(first.data+last.data,/private-|unrelated/);
 return [first.data,last.data];
}
function snapshot(){
 assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
 assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
 const tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all();
 return hex(JSON.stringify(tables.map(({name})=>[name,db.prepare('SELECT * FROM "'+name.replaceAll('"','""')+'" ORDER BY rowid').all()])));
}
async function load(expected){
 // One client per concurrent loop; keep-alive; warm-up excluded. Time to full body.
 await Promise.all(Array.from({length:concurrency},async()=>assert.equal((await read()).data,expected)));
 const latencies=[];let failures=0,high=process.memoryUsage.rss();
 const sample=setInterval(()=>{high=Math.max(high,process.memoryUsage.rss())},50);
 const usage=process.cpuUsage(),begin=now();
 try{
  await Promise.all(Array.from({length:concurrency},async()=>{
   while(now()-begin<duration){
    const t=now();
    try{
     const result=await read();
     if(result.status!==200||result.data!==expected){failures++;continue}
     latencies.push(now()-t);
    }catch{failures++}
   }
  }));
 }finally{clearInterval(sample)}
 const elapsed=now()-begin,cpu=process.cpuUsage(usage);
 high=Math.max(high,process.memoryUsage.rss());
 latencies.sort((a,b)=>a-b);
 const at=p=>round(latencies[Math.ceil(p*latencies.length)-1]||0);
 const total=latencies.length+failures;
 console.log(JSON.stringify({test:'loopback-board',assumedPeak:peak,concurrency,seconds:round(elapsed/1000),
  eventsPerResponse:100,bytesPerResponse:Buffer.byteLength(expected),requests:total,failures,
  errorPercent:round(100*failures/total),successPerSecond:round(1000*latencies.length/elapsed),
  p50ms:at(.5),p95ms:at(.95),p99ms:at(.99),cpuUserMs:round(cpu.user/1000),cpuSystemMs:round(cpu.system/1000),
  cpuPercentOneCore:round((cpu.user+cpu.system)/(10*elapsed)),peakSampledRssMiB:round(high/1048576)}));
 assert(total>0);assert.equal(failures,0);
}
try{
 db=new DatabaseSync(join(dir,'fixture.db'));seed();
 await new Promise((ok,err)=>server.once('error',err).listen(0,local,ok));
 const expected=await board();
 assert.equal((await read(path+'&after=-1')).status,400);
 assert.equal((await read(path+'0')).status,400);
 assert.equal((await read(path.replace(id,hex('missing')))).status,404);
 const expectedHash=snapshot(),copy=join(dir,'copy.db');
 await backup(db,copy);
 await load(expected[0]);
 assert.equal(snapshot(),expectedHash);
 const restores=[];
 for(let i=1;i<=2;i++){
  const t0=now();db.close();
  assert.equal((await read()).status,503);
  const restored=join(dir,'restore-'+i+'.db');
  copyFileSync(copy,restored);db=new DatabaseSync(restored);
  assert.equal(snapshot(),expectedHash);
  assert.deepEqual(await board(),expected);
  restores.push(round(now()-t0));
 }
 console.log(JSON.stringify({test:'local-sqlite-restore',restoreMs:restores,boards:2,totalEvents:254,receipts:28,
  lostRows:0,gateWhileDisconnected:503,restoredPagesIdentical:true}));
}finally{
 agent.destroy();server.closeAllConnections();
 if(server.listening)await new Promise(ok=>server.close(ok));
 if(db?.isOpen)db.close();rmSync(dir,{recursive:true,force:true});globalThis.fetch=original;
}
