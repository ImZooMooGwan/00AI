import {DatabaseSync} from 'node:sqlite';
import {randomBytes,generateKeyPairSync} from 'node:crypto';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {api} from '../registry/server.mjs';
import {BASE,sha,emitted,validateResult} from '../registry/core.mjs';
import '../../portal/public/draw/verify-client.js';
import '../../portal/public/draw/assets/engine.js';
import '../../portal/public/draw/assets/qr.js';
const db=new DatabaseSync(':memory:');
db.exec(readFileSync('drizzle/0000_crazy_toad_men.sql','utf8'));
const DB={
 prepare(sql,params=[]){
  const s=db.prepare(sql);
  return {bind:(...p)=>DB.prepare(sql,p),first:()=>s.get(...params),all:()=>({results:s.all(...params),success:true})};
 },
 batch(queries){db.exec('BEGIN');try{const res=queries.map(s=>s.all());db.exec('COMMIT');return res}catch(e){db.exec('ROLLBACK');throw e}}
};
const {privateKey,publicKey}=generateKeyPairSync('ed25519');
const op=randomBytes(32).toString('base64url'),ad=randomBytes(32).toString('base64url');
const env={DB,DRAW_OPERATOR:await sha(op),DRAW_APPROVER:await sha(ad),DRAW_SIGNING_KEY:privateKey.export({type:'pkcs8',format:'der'}).toString('base64'),DRAW_PUBLIC_KEY:publicKey.export({type:'spki',format:'der'}).toString('base64')};
const portal='https://00ai.kr';
let checks=0;
async function call(path,body,token='',expected=200){
 const grant=randomBytes(32).toString('hex');
 const req=new Request(BASE+'/api/'+path,{method:body?'POST':'GET',headers:{Origin:portal,'X-Draw-Token':token,'X-Draw-Grant':grant,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
 const delegate=globalThis.fetch;
 let used=0;
 globalThis.fetch=async (url,opts)=>{
  if(url!=='https://00ai.kr/api/draw-login/consume')return delegate(url,opts);
  assert.deepEqual(JSON.parse(opts.body),{operation:path,grant});
  assert.equal(++used,1);
  return Response.json({ok:true,operation:path});
 };
 try{
  const res=await api(req,env),reply=await res.json();
  assert.equal(res.status,expected,path+' '+(reply.error||''));
  assert.equal(used,body||path==='history'?1:0);
  checks++;
  return reply;
 }finally{globalThis.fetch=delegate;}
}
const cross=(origin,method,path='plan',auth={})=>api(new Request(BASE+'/api/'+path,{method,headers:{Origin:origin,'Access-Control-Request-Method':'GET',...auth}}),env);
assert.equal((await cross(portal,'OPTIONS')).status,403);
assert.equal((await cross(portal,'OPTIONS','plan',{'Access-Control-Request-Method':'POST'})).status,204);
assert.equal((await cross('https://00ai.kr.example.org','OPTIONS','config')).status,403);
assert.equal((await cross(portal,'OPTIONS','config')).status,204);
assert.equal((await cross(portal,'GET','config')).headers.get('Access-Control-Allow-Origin'),portal);
assert.equal((await cross('https://example.org','GET','config')).headers.get('Access-Control-Allow-Origin'),null);
for (const path of ['history','plan','approve','revoke','run','issue']) {
 const role={'X-Draw-Token':['revoke','approve','history'].includes(path)?ad:op};
 const method=path==='history'?'GET':'POST';
 assert.equal((await cross(portal,method,path,role)).status,401);
 assert.equal((await cross(portal,method,path,{...role,'oai-authenticated-user-id':'x','oai-authenticated-user-email':'test@korea.kr'})).status,401);
 assert.equal((await cross(BASE,method,path,{...role,'X-Draw-Grant':'0'.repeat(64)})).status,403);
}
console.log('Grant requirement, CORS restrictions, independent role checks OK');
const cfg=await call('config');
assert((await call('status')).ready);
await call('history',null,'',401);
await call('history',null,op,403);
await call('record/000000000000000000',null,'',404);
const s=await call('record/'+cfg.exampleCode);
assert(await DrawTrust.status(s,cfg));assert(await DrawTrust.check(s,cfg));assert.equal(s.publicResult.rows.length,160);
for(const ext of ['xlsx','pdf'])assert.equal(s.issues[0].manifest[ext],await sha(readFileSync('../portal/public/draw/sample.'+ext)));
let savedTimes=Date.now;
Date.now=()=>emitted(38)+500;
const b={round:42,signature:'95a9f9f5b231b7714de1553105d8ffdf3dcda24cfdb1e689319bccf79a9c8ce430a91b811fbfaf763900bc998b5d686a'};
const prev=globalThis.fetch;
globalThis.fetch=async()=>{throw Error('relay unavailable')};
const p={m:0,a:3,b:1,method:'일반 · 본선정 및 예비선정',scope:'online',org:'검수 기관',project:'QA',title:'서명 연동 시험',action:'신규 추첨',round:1,q:[],salt:Draw.hex(Draw.random(16)),groupsPublic:false,rows:Array.from({length:10},(_,i)=>({id:'A'+i,name:'비공개이름'+i,g:'',data:[],x:''}))};
Draw.applyCodes(p,'number');
const payload={org:p.org,project:p.project,title:p.title,round:1,action:p.action,seal:(await Draw.seal(p)).before,groups:[[10,4]],disclosure:{method:p.method,groupsPublic:false,summary:false,orderOnly:false},requestId:crypto.randomUUID()};
await call('plan',payload,'',401);
await call('plan',payload,ad,403);
const {id,code}=await call('plan',payload,op);
assert.equal((await call('plan',payload,op)).id,id);
await call('plan',{...payload,requestId:crypto.randomUUID()},op,409);
const state=async()=>{const r=await call('record/'+code);assert(await DrawTrust.status(r,cfg));if(r.result)assert(await DrawTrust.check(r,cfg));return r};
assert.equal((await state()).status,'pending');
assert.equal((await call('history',null,ad)).records.length,1);
await call('approve',{id},op,403);
await call('run',{id},op,409);
await call('approve',{id},ad);
const wait=await call('run',{id},op);
assert.equal(wait.status,'waiting');assert.equal(wait.receipt.data.beaconRound,42);
Date.now=()=>emitted(42)+100;
assert.equal((await call('run',{id},op)).status,'waiting');
globalThis.fetch=async url=>{assert.equal(url,'https://api.drand.sh/v2/beacons/quicknet/rounds/42');return Response.json(b)};
const d=await call('run',{id},op);
assert.equal(d.status,'drawn');assert(await DrawTrust.check(d,cfg));
assert.deepEqual((await call('run',{id},op)).indices,d.indices);
assert.equal((await call('beacon/'+code)).verified,true);
Date.now=savedTimes;globalThis.fetch=prev;
const rec=await Draw.run(p,null,d);assert.equal(await Draw.replay(rec,null),4);
const data=Draw.publicData(rec,{number:'TEST',issued:new Date().toISOString(),version:1});
assert.equal(data.url,'https://00ai.kr/draw/verify/'+code+'?number=TEST');
assert(data.qr.length>20);
assert.equal(Draw.verifyLink({...d,url:'https://invalid.example/'},'TEST'),'');
assert.equal(Draw.verifyLink(s,s.number),'https://00ai.kr/draw/verify/'+s.code+'?number='+s.number);
const {counts,groups,rows,orderOnly,method,heads}=data;
const publicResult={counts,groups,rows,orderOnly,method,heads,summary:false};
const number='RS-'+d.time.slice(0,10).replaceAll('-','')+'-'+d.id.replaceAll('-','').slice(0,12).toUpperCase()+'-V';
const manifest=n=>({number:number+n,issued:new Date().toISOString(),pdf:'a'.repeat(64),xlsx:'b'.repeat(64),pdfBytes:123,xlsxBytes:432,pdfName:number+n+'.pdf',xlsxName:number+n+'.xlsx'});
const body={id,publicResult,manifest:manifest(1)};
await call('issue',{...body,publicResult:{...publicResult,names:['x']}},op,400);
await call('issue',body,op);
await call('issue',body,op);
const valid=await state();assert.equal(valid.issues.length,1);assert(!JSON.stringify(valid).includes('비공개이름'));
const tamper=structuredClone(valid);tamper.publicResult.rows[0][3]='Other';assert(!await DrawTrust.status(tamper,cfg));
await call('issue',{...body,manifest:manifest(2),reason:'정정'},op);
const updated=await state();assert.equal(updated.issues.length,2);assert.equal(updated.number,number+2);
await call('revoke',{id,reason:'QA'},op,403);
await call('revoke',{id,reason:'QA'},ad);
assert.equal((await state()).status,'revoked');
await call('run',{id},op,409);
await call('issue',body,op,409);
db.exec("UPDATE results SET data='{}'");await call('record/'+code,null,'',409);
console.log(checks+' API checks passed. Signed demo, real BLS vector 42, issuance lifecycle, tamper checks, access boundaries OK.');
