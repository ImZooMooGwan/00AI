import {DatabaseSync} from 'node:sqlite';
import {randomBytes,generateKeyPairSync} from 'node:crypto';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {api} from '../registry/server.mjs';
import {BASE,sha,emitted,digest,signatureService} from '../registry/core.mjs';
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
const signing={DB,DRAW_SIGNING_KEY:privateKey.export({type:'pkcs8',format:'der'}).toString('base64'),DRAW_PUBLIC_KEY:publicKey.export({type:'spki',format:'der'}).toString('base64')};

import {audit} from '../tools/audit.mjs';
import {gate} from '../../portal/worker/draw/gate.mjs';
import {drawRules} from '../../portal/worker/draw/rules.mjs';
import {accountApi,session} from '../../portal/worker/draw/account.mjs';
globalThis.DrawRules=drawRules();
const local=new DatabaseSync(':memory:');
local.exec(readFileSync('login/schema.sql','utf8'));
const DRAW_LOGIN={
 prepare(sql,params=[]){
  const s=local.prepare(sql);
  return {bind:(...p)=>DRAW_LOGIN.prepare(sql,p),first:()=>s.get(...params),all:()=>({results:s.all(...params)}),run:()=>({meta:s.run(...params)})};
 },
 batch(queries){return queries.map(s=>s.run())}
};
const portal='https://00ai.kr', root=portal+'/api/draw-login/';
let calls=0,mode='ok',cookie='';
let email='test@korea.kr'; const pin='123456';
const env={DRAW_LEGACY_FIXTURES:()=>true,DRAW_LOGIN,ACCOUNT_AUTH:{async fetch(req){
 calls++;
 assert.equal(new URL(req.url).origin,'https://note.00ai.kr');
 assert(!req.headers.has('Cookie')&&!req.headers.has('Authorization'));
 if(req.url.endsWith('/api/health'))return Response.json({auth:true});
 assert.equal(req.headers.get('Origin'),'https://note.00ai.kr');
 const data=await req.json();
 assert.equal(data.email,email);
 if(mode==='cooldown')return Response.json({error:'방금 코드를 요청했습니다.'},{status:429});
 if(mode==='offline')throw new Error();
 if(req.url.endsWith('/request-code'))return Response.json({ok:true});
 if(data.code!==pin)return Response.json({error:'인증번호가 올바르지 않습니다.'},{status:401});
 return Response.json({ok:true,user:{email:mode==='wrong'?'other@korea.kr':email}},{headers:{'Set-Cookie':'account=private'}});
}}};

const auth=async address=>{
 email=address;
 const res=await accountApi(new Request(root+'verify-code',{method:'POST',headers:{'Content-Type':'application/json',Origin:portal},body:JSON.stringify({email,code:pin})}),env);
 const value=res.headers.get('set-cookie').split(';')[0];
 return value;
};
const manager=await auth('super@korea.kr');
const who=await session(new Request(portal,{headers:{cookie:manager}}),env);
local.prepare('UPDATE draw_session_actors SET actor=? WHERE session_id=?').run(who.approver,who.key);
const send=async(cookie,op,b={},expected=200)=>{
 const res=await gate(new Request(root+'secure/'+op,{method:'POST',headers:{'Content-Type':'application/json',Origin:portal,cookie},body:JSON.stringify(b)}),env);
 const data=await res.json();
 assert.equal(res.status,expected,op+' '+JSON.stringify(data.error));return data;
};
const fixture={round:42,signature:'95a9f9f5b231b7714de1553105d8ffdf3dcda24cfdb1e689319bccf79a9c8ce430a91b811fbfaf763900bc998b5d686a'};

const real=globalThis.fetch;
const simulatedFetch=async(url,opts)=>{
 if(url===root+'consume')return accountApi(new Request(url,opts),env);
 if(url.startsWith(BASE+'/api/'))return api(new Request(url,opts),signing);
 if(url.endsWith('/rounds/42'))return Response.json(fixture);
 throw Error('unexpected URL');
};
globalThis.fetch=simulatedFetch;
const p={m:0,a:3,b:1,method:'일반 · 본선정 및 예비선정',scope:'online',org:'검수 기관',project:'QA',title:'서명 연동 시험',action:'신규 추첨',round:1,q:[],salt:Draw.hex(Draw.random(16)),groupsPublic:false,rows:Array.from({length:10},(_,i)=>({id:'A'+i,name:'비공개이름'+i,g:'',data:[],x:''}))};
Draw.applyCodes(p,'number');
const payload={org:p.org,project:p.project,title:p.title,round:1,action:p.action,seal:(await Draw.seal(p)).before,groups:[[10,4]],disclosure:{method:p.method,groupsPublic:false,summary:false,orderOnly:false},requestId:crypto.randomUUID()};

const dept='검토부서',org=p.org;
const role=(user,role,dep=dept)=>send(manager,'member',{email:user+'@korea.kr',org,dept:dep,role});
await role('writer','operator');await role('reader','auditor');await role('review','reviewer');await role('other','reviewer','타부서');
const writer=await auth('writer@korea.kr'),reader=await auth('reader@korea.kr'),review=await auth('review@korea.kr'),other=await auth('other@korea.kr');
const notice=notice=>({notice,revision:0,url:'https://example.org/1',deadline:'2020-01-01T00:00:00.000Z',requireLedger:false});
await send(manager,'register',{org,dept,notice:notice(p.project),project:p.project,rate:99000,review:'사전검토-1',dual:true,preflight:true});
await send(manager,'register',{org,dept,notice:{...notice('QA-LEDGER'),requireLedger:true},project:'QA-LEDGER',rate:0,review:'대조',dual:true,preflight:true});
await send(writer,'plan',{...payload,project:'QA-LEDGER',preflight:true},400);
await send(manager,'register',{org,dept,notice:{...notice('QA-CLOSE'),deadline:'2099-03-04T00:00:00.000Z'},project:'QA-CLOSE',rate:0,review:'마감',dual:false,preflight:true});
await send(writer,'policy',{org,project:'QA-CLOSE',round:1},409);
const policy=await send(writer,'policy',payload);assert(policy.dual&&policy.managed);
p.guard=policy;p.rules='3.0';p.layoutHash=await Draw.digest(await DrawRules.create(Draw,p));
Object.assign(payload,{proof:await DrawRules.packageProof(Draw,p),seal:(await Draw.seal(p)).before,preflight:true});
await send(reader,'plan',payload,403);
await send(writer,'plan',{...payload,preflight:false},400);
await send(writer,'policy',{...payload,round:3},409);
const {id,code}=await send(writer,'plan',payload);
assert.equal((await send(writer,'plan',payload)).code,code);
await send(writer,'plan',{...payload,requestId:crypto.randomUUID()},409);
await send(writer,'approve',{id,self:true},403);
await send(other,'approve',{id},403);
await send(reader,'approve',{id},403);
assert.equal((await send(review,'approve',{id})).approvalMode,'designated');
await send(review,'run',{id},403);
const saved=Date.now;
Date.now=()=>emitted(38)+500;
assert.equal((await send(writer,'run',{id})).status,'waiting');
Date.now=()=>emitted(42)+100;
const d=await send(writer,'run',{id});
Date.now=saved;
assert.equal(d.status,'drawn');
const rec=await Draw.run(p,null,d);assert.equal(await Draw.replay(rec,null),4);
const data=Draw.publicData(rec,{number:'TEST',issued:new Date().toISOString(),version:1});
assert.equal(data.url,'https://00ai.kr/draw/verify/'+code+'?number=TEST');
assert(data.qr.length>20);
assert.equal(Draw.verifyLink({...d,url:'https://invalid.example/'},'TEST'),'');
const {counts,groups,rows,orderOnly,method,heads}=data;
const publicResult={counts,groups,rows,orderOnly,method,heads,summary:false};
const number='RS-'+d.time.slice(0,10).replaceAll('-','')+'-'+d.id.replaceAll('-','').slice(0,12).toUpperCase()+'-V';
const manifest=n=>({number:number+n,issued:new Date().toISOString(),pdf:'a'.repeat(64),xlsx:'b'.repeat(64),pdfBytes:123,xlsxBytes:432,pdfName:number+n+'.pdf',xlsxName:number+n+'.xlsx'});
const body={id,publicResult,manifest:manifest(1)};

body.proof=await DrawRules.packageProof(Draw,p,null,rec);
const wrong=structuredClone(body);wrong.publicResult.rows[0][3]='FAKE';
await send(writer,'issue',wrong,409);
const tampered=structuredClone(body);tampered.proof.layout.slots[0].reverse();
await send(writer,'issue',tampered,409);
const issued=await send(writer,'issue',body);assert.equal(issued.status,'issued');
const signedRecord=await (await fetch(BASE+'/api/record/'+code)).json();
const signedBundle={record:signedRecord,proof:body.proof};
assert.equal(await audit(signedBundle,signing.DRAW_PUBLIC_KEY,'',async()=>signedRecord.beacon),'full');
await assert.rejects(()=>audit({...signedBundle,proof:wrong.proof,record:{...signedRecord,publicResult:wrong.publicResult}},signing.DRAW_PUBLIC_KEY,'',async()=>signedRecord.beacon));
const evidence=await (await gate(new Request(root+'secure/evidence?code='+code),env)).json();
assert(!JSON.stringify(evidence).includes('비공개이름'));
assert.equal(await DrawRules.verifyResult(d,body.publicResult,evidence.proof),'full');
assert.equal((await send(reader,'dashboard')).totals[0].estimate,99000);
assert.equal((await send(other,'dashboard')).rows.length,0);
assert.equal((await send(writer,'policy',{...payload,round:2,reasonCode:'추가 모집'})).prior,code);
// A successor takes the cancelled main position without generating new luck.
const next=Draw.substitute(rec,'succession',p.rows[rec.out[0].i].id,'취소 확인');
next.guard=await send(writer,'policy',{org,project:p.project,round:2,reasonCode:'선정 포기'});
next.layoutHash=await Draw.digest(await DrawRules.create(Draw,next,rec));
const follow=await send(writer,'plan',{...payload,round:2,action:next.action,requestId:crypto.randomUUID(),parentCode:code,reasonCode:'선정 포기',groups:[[1,0]],proof:await DrawRules.packageProof(Draw,next,rec),seal:(await Draw.seal(next)).before});
await send(writer,'approve',{id:follow.id,self:true},403);
await send(review,'approve',{id:follow.id});
await send(writer,'run',{id:follow.id});
const successor=await send(writer,'run',{id:follow.id});
const promoted=await Draw.run(next,rec,successor);
const proof2=await DrawRules.packageProof(Draw,next,rec,promoted);
const pub2=Draw.publicData(promoted,{number:'TEST',issued:new Date().toISOString(),version:1});
assert.equal(await DrawRules.verifyResult(successor,{...pub2,summary:false},proof2,signedRecord),'linked');
const project2='QA-KEY';
await send(manager,'register',{org,dept,notice:notice(project2),project:project2,rate:0,review:'내부-2',key:signing.DRAW_PUBLIC_KEY,dual:false,preflight:true});
const keyed={...p,project:project2,guard:await send(writer,'policy',{org,project:project2,round:1})};
keyed.layoutHash=await Draw.digest(await DrawRules.create(Draw,keyed));
const kp=await send(writer,'plan',{...payload,project:project2,requestId:crypto.randomUUID(),seal:(await Draw.seal(keyed)).before,proof:await DrawRules.packageProof(Draw,keyed)});
await send(review,'approve',{id:kp.id},403);
const {sign}=await import('node:crypto');
const sig=sign(null,Buffer.from(DrawRules.authorization(kp.id,kp.code,kp.seal)),privateKey).toString('base64');
assert.equal((await send(review,'approve',{id:kp.id,signature:sig})).approvalMode,'designated');
console.log('Independent verification, priority succession and agency countersignature passed');
// End-to-end transfer, including the real one-use exchange and issuer audit.
await role('next','operator');
const nextUser=await auth('next@korea.kr');
const request={id:follow.id,code:follow.code,seal:follow.seal,email:'next@korea.kr',reason:'인사이동',checked:true};
const handover=await send(manager,'handover',request);
await send(writer,'run',{id:follow.id},409);
await send(nextUser,'run',{id:follow.id},409);
const accept={...request,transferId:handover.transferId};
await send(other,'review-transfer',accept,403);
await send(review,'review-transfer',accept);
await send(writer,'run',{id:follow.id},403);
await send(nextUser,'approve',{id:follow.id,self:true},403);
assert.equal((await send(nextUser,'run',{id:follow.id})).status,'drawn');
const movedResult={counts:pub2.counts,groups:pub2.groups,rows:pub2.rows,heads:pub2.heads,orderOnly:pub2.orderOnly,method:pub2.method,summary:false};
const movedNumber='RS-'+successor.time.slice(0,10).replaceAll('-','')+'-'+follow.id.replaceAll('-','').slice(0,12).toUpperCase()+'-V1';
const movedManifest={...manifest(1),number:movedNumber,pdfName:movedNumber+'.pdf',xlsxName:movedNumber+'.xlsx'};
const movedBody={id:follow.id,proof:proof2,manifest:movedManifest,publicResult:movedResult};
assert.equal((await send(nextUser,'issue',movedBody)).status,'issued');
const signedEvent=JSON.parse(db.prepare('SELECT event FROM audit WHERE id=? ORDER BY rev DESC LIMIT 1').get(follow.id).event);
assert.equal(signedEvent.data.transferId,handover.transferId);
assert.equal(signedEvent.data.actor,(await session(new Request(portal,{headers:{cookie:nextUser}}),env)).actor);
await role('next','blocked');
await send(nextUser,'issue',movedBody,401);
console.log('Handover executes in the successor account and retains the original actor');
await role('writer','blocked');await send(writer,'dashboard',{},401);
await send(await auth('writer@korea.kr'),'dashboard',{},403);
const q=[['특별',5,2],['일반',2,1]];
assert.deepEqual(DrawRules.transfer(q,[3,7],'특별','일반'),[0,1,5,2,2,2]);assert.deepEqual(q,[['특별',3,0],['일반',4,3]]);
assert.throws(()=>DrawRules.transfer(q,[1,7],'특별','일반'));
console.log('Scoped roles, prior round, atomic claim, signed draw, QR proof, modified rows, revocation, dashboard and rollover passed');
if(process.env.DRAW_RECOVERY==='1')await recoveryChecks();
globalThis.fetch=real;

async function recoveryChecks(){
 const resume=await auth('resume@korea.kr');
 // Drop each acknowledgement after the remote commit. All calls use
 // temporary keys and separate in-memory databases. No real accounts.
 const lose=async(operation,body)=>{
  let reached=false;
  globalThis.fetch=async(url,opts)=>{
   const res=await simulatedFetch(url,opts);
   if(url===BASE+'/api/'+operation&&res.ok){reached=true;throw Error('simulated connection loss')}
   return res;
  };
  try{await send(resume,operation,body,503);assert(reached)}finally{globalThis.fetch=simulatedFetch}
 };
 try{
 for(let i=0;i<10;i++){
  const test={...p,org:'복구 시험',project:'복구-'+i,salt:Draw.hex(Draw.random(16))};
  if(!i){
   test.a=160;test.b=40;
   test.rows=Array.from({length:950},(_,i)=>({id:'A'+i,name:'비공개이름'+i,g:'',data:[],x:''}));
   Draw.applyCodes(test,'number');
  }
  test.guard=await send(resume,'policy',{org:test.org,project:test.project,round:1});
  test.layoutHash=await Draw.digest(await DrawRules.create(Draw,test));
  const b={...payload,org:test.org,project:test.project,requestId:crypto.randomUUID(),groups:[[test.rows.length,test.a+test.b]],proof:await DrawRules.packageProof(Draw,test),seal:(await Draw.seal(test)).before};
  const restore=()=>send(resume,'recover',{requestId:b.requestId,seal:b.seal});
  await lose('plan',b);assert.equal((await restore()).status,'locking');
  const active=await send(resume,'plan',b),id=active.id;
  assert.equal((await restore()).state.id,id);
  await lose('approve',{id,self:true});assert.equal((await restore()).state.status,'approved');
  await send(resume,'approve',{id,self:true});
  Date.now=()=>emitted(38)+500;
  await lose('run',{id});const wait=(await restore()).state;
  assert.equal(wait.status,'waiting');assert.equal(wait.receipt.data.beaconRound,42);
  Date.now=()=>emitted(42)+100;
  await lose('run',{id});const fin=(await restore()).state;
  Date.now=saved;
  assert.equal(fin.status,'drawn');assert.deepEqual(fin.indices,(await send(resume,'run',{id})).indices);
  const rec=await Draw.run(test,null,fin),view=Draw.publicData(rec,{issued:new Date().toISOString(),version:1});
  const num='RS-'+fin.time.slice(0,10).replaceAll('-','')+'-'+id.replaceAll('-','').slice(0,12).toUpperCase()+'-V1';
  const req={id,publicResult:{counts:view.counts,groups:view.groups,heads:view.heads,rows:view.rows,orderOnly:view.orderOnly,method:view.method,summary:false},
   proof:await DrawRules.packageProof(Draw,test,null,rec),manifest:{...manifest(1),number:num,pdfName:num+'.pdf',xlsxName:num+'.xlsx'}};
  await lose('issue',req);
  const state=(await restore()).state;
  assert.equal(state.status,'issued');assert.equal(state.number,num);
  if(i===0){
   assert.equal(state.publicResult.rows.length,200);
   assert.equal(state.publicResult.rows.filter(row=>row[1]==='예비').length,40);
   assert.equal(await audit({record:state,proof:req.proof},signing.DRAW_PUBLIC_KEY,'',async()=>state.beacon),'full');
  }
  assert.equal((await send(resume,'issue',req)).number,num);
  const after=(await restore()).state;
  assert.equal(after.id,id);assert.equal(after.issues.length,1);
  for(const kind of ['pending','approved','waiting','drawn','issued'])assert.equal(after.timeline.filter(t=>t.kind===kind).length,1);
  assert.equal(local.prepare('SELECT count(*) AS n FROM draw_receipts WHERE code=?').get(active.code).n,1);
 }
 }finally{Date.now=saved}
 console.log('50 dropped acknowledgements recovered in 10 in-memory rounds, no duplicate transitions. Independent 950/160+40 replay passed.');
}

// Supply a disposable account and local issuer to the browser scenario.
// No browser traffic is forwarded to a real account or registry.
export async function syntheticServices(){
 const cookie=await auth('browser@korea.kr');
 let nextRound=false;
 return async function dispatch(url,method,body){
  globalThis.fetch=simulatedFetch;
  const date=Date.now;
  try{
   if(url.startsWith(BASE+'/api/'))return await api(new Request(url,{headers:{Origin:portal}}),signing);
   if(!url.startsWith(root+'secure/'))throw Error('Unexpected route');
   if(url.endsWith('/run')){
    const at=nextRound?emitted(42)+100:emitted(38)+500;
    Date.now=()=>at;nextRound=true;
   }
   const res=await gate(new Request(url,{method,headers:{Origin:portal,Cookie:cookie,'Content-Type':'application/json'},body:body||undefined}),env);
   if(!res.ok)console.log('Local response',method,new URL(url).pathname,res.status,await res.clone().text());
   return res;
  }finally{Date.now=date;globalThis.fetch=real;}
 }
}
