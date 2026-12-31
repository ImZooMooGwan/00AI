// Isolated v5 authority, city office, evidence and registry integration.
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
const env={DRAW_LOGIN,ACCOUNT_AUTH:{async fetch(req){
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
const p={m:0,a:3,b:2,method:'일반 · 본선정 및 예비선정',scope:'online',org:'검수 기관',project:'QA',title:'서명 연동 시험',action:'신규 추첨',round:1,q:[],salt:Draw.hex(Draw.random(16)),groupsPublic:false,rows:Array.from({length:10},(_,i)=>({id:'A'+i,name:'비공개이름'+i,g:'',data:[],x:''}))};
Draw.applyCodes(p,'number');
const payload={org:p.org,project:p.project,title:p.title,round:1,action:p.action,seal:(await Draw.seal(p)).before,groups:[[10,5]],disclosure:{method:p.method,groupsPublic:false,summary:false,orderOnly:false},requestId:crypto.randomUUID()};

const dept='검토부서',org=p.org;
const role=(user,role,dep=dept)=>send(manager,'member',{email:user+'@korea.kr',org,dept:dep,role});
await role('writer','operator');await role('reader','auditor');await role('review','reviewer');await role('other','reviewer','타부서');
const writer=await auth('writer@korea.kr'),reader=await auth('reader@korea.kr'),review=await auth('review@korea.kr'),other=await auth('other@korea.kr');
const notice=notice=>({notice,revision:0,url:'https://example.org/1',deadline:'2020-01-01T00:00:00.000Z',requireLedger:false});
import {sign} from 'node:crypto';
import {board,safeDisclosure} from '../../portal/worker/draw/office.mjs';
import '../../portal/public/draw/assets/ledger.js';
const registered={org,dept,notice:{...notice(p.project),requireLedger:true},project:p.project,rate:0,review:'사전검토-1',dual:true,preflight:true,witness:true,minimum:2,
 vacancy:{from:0,to:1,mode:'hold',hours:24}};
const minutes=60000;
let checkPolicy,expectedRoster,authorityCalls=0;
const cityKeys={};
await send(manager,'register',registered,503);
assert.equal(local.prepare('SELECT COUNT(*) AS n FROM draw_projects').get().n,0);
env.DRAW_TIER='agency';env.DRAW_ENVIRONMENT_ID='1'.repeat(64);
for(const service of ['AUTHORITY','CLOSE','ANCHOR','WITNESS']){
 const {privateKey,publicKey}=generateKeyPairSync('ed25519');
 cityKeys[service]=env['DRAW_'+service+'_PUBLIC_KEY']=publicKey.export({type:'spki',format:'der'}).toString('base64');
 env['DRAW_'+service]={fetch:async req=>{
  const {service:purpose,input,hash,challenge}=await req.json();
  assert.equal(service,purpose);
  assert.equal(hash,await digest(input));
  const at=Date.now(),officer=(service==='AUTHORITY'?'1':service==='CLOSE'?'2':'3').repeat(64);
  const x={hash,service,challenge,at,expires:at+minutes,ok:true,officer};
  if(service==='AUTHORITY'){
   authorityCalls++;
   Object.assign(x,{...input,policy:checkPolicy,active:mode!=='departed',until:mode==='expired'?at-1:at+minutes,
    approved:true,environment:env.DRAW_ENVIRONMENT_ID,approval:input.review,mfa:mode!=='nomfa'});
   if(input.purpose==='staff-check')x.staffCheck=true;
  }else if(service==='CLOSE'){
   Object.assign(x,{differences:input.roster===expectedRoster?0:1,verifiedRoster:true,sourceApproved:true,
    eligibilityMatched:mode!=='eligibility',previous:input.previous});
  }else if(service==='ANCHOR'){
   if(mode==='outage'&&input.kind==='waiting')return Response.json({}, {status:503});
   Object.assign(x,{reference:await digest(input),immutable:true});
  }else Object.assign(x,{attended:mode!=='absent',agreed:true,custody:true});
  const msg=await digest(['00DRAW/authority/v5',x]);
  return Response.json({body:x,signature:sign(null,Buffer.from(mode==='invalid'?'wrong':msg),privateKey).toString('base64')});
 }};
}
const ref=await digest([org.replaceAll(' ',''),p.project.toLowerCase()]);
const published=await digest(['00DRAW/public/v5',ref,registered.notice.notice,0]);
const office={version:5,published,minimum:2,witness:true,environment:env.DRAW_ENVIRONMENT_ID,keys:await digest(Object.values(cityKeys)),unit:'person'};
checkPolicy=await digest({ref,notice:registered.notice,review:registered.review,office,vacancy:registered.vacancy,org,dept,project:p.project,approvalKey:''});
await send(manager,'register',{...registered,dual:false},400);
await send(manager,'register',{...registered,witness:false},403);
for(mode of ['invalid','nomfa','departed','expired'])await send(manager,'register',registered,403);
mode='';
const {published:out}=await send(manager,'register',registered);
assert.equal((await send(writer,'dashboard',{})).projects.length,1);
mode='departed';
const locked=await send(writer,'dashboard',{});
assert(locked.staffPending&&!locked.projects.length&&!locked.rows.length);
await send(writer,'archive',{},403);
await send(manager,'history',{},403);
mode='';
assert.equal(out,published);
const guard=await send(writer,'policy',payload);
assert.deepEqual(guard.office,office);
assert(guard.dual&&guard.requireLedger);
p.rows.forEach((r,i)=>{r.id='INTERNAL-'+i;r.code='P-'+String(100+i).padStart(12,'A')});
const sheet=[['접수번호','상태','사유'],...p.rows.map(r=>[r.id,'유효',''])];
const ledger=DrawLedger.readLedger(sheet,await digest(sheet));
ledger.counts=DrawLedger.compare(ledger.entries,p.rows).counts;
const register={...ledger.counts,commitment:await digest(['00DRAW/local-close/v1',p.salt,ledger.digest])};
guard.register=await digest(['00DRAW/close/v1',register.commitment,10,10,0,0,0]);
Object.assign(p,{ledger,guard,columns:[0],rules:'3.0',policy:'generated'});
DrawLedger.validate(p);
const twin=structuredClone(p);
twin.rows[0].id='DIFFERENT';
assert.throws(()=>DrawLedger.validate(twin));
p.layoutHash=await digest(await DrawRules.create(Draw,p));
Object.assign(payload,{register,preflight:true,seal:(await Draw.seal(p)).before,proof:await DrawRules.packageProof(Draw,p)});
assert.throws(()=>safeDisclosure({...office,minimum:4},payload.disclosure,payload.proof.layout));
await send(writer,'plan',payload,409);
const {compareClose,unpackClose}=await import('../tools/close-v5.mjs');
const {gzipSync}=await import('node:zlib');
globalThis.fflate={gzipSync};
await import('../../portal/public/draw/assets/files.js');
const bundle={schema:'00draw-close/1',p,layout:payload.proof.layout,seal:payload.seal};
const source={schema:'00draw-source/1',org,project:p.project,notice:registered.notice,unit:'person',ledgerDigest:p.ledger.digest,
 quotas:[['',3,2]],rows:sheet.slice(1).map(a=>[...a,''])};
const encrypted=await Papers.protect(bundle,'local-demo-only');
await assert.rejects(unpackClose(encrypted,'wrong-demo-only'));
const clear=await unpackClose(encrypted,'local-demo-only');
const verified=compareClose(clear,source);
for(const change of [s=>s.rows[0][0]='NEW-ID',s=>s.rows[1][0]=s.rows[0][0],s=>s.rows[0][3]='분류 변경',s=>s.notice.revision++,s=>s.quotas[0][1]++,s=>s.rows[0][1]='철회']){
 const copy=structuredClone(source);change(copy);
 assert.throws(()=>compareClose(clear,copy));
}
expectedRoster=verified.roster;
assert.equal(expectedRoster,payload.proof.roster);
assert.equal(verified.seal,payload.seal);
console.log('Private intake review matched. Wrong password, roster replacement, duplicate, category, revision, quota and withdrawal rejected.');
mode='eligibility';await send(writer,'plan',payload,409);mode='';
const {id,code}=await send(writer,'plan',payload);
assert.equal((await send(writer,'plan',payload)).id,id);
await send(writer,'approve',{id,self:true},403);
await send(other,'approve',{id},403);
await send(manager,'approve',{id},403);
await send(review,'approve',{id});
const saved=Date.now;
try{
 Date.now=()=>emitted(38)+500;
 mode='nomfa';await send(writer,'run',{id},403);
 mode='outage';await send(writer,'run',{id},503);
 mode='';
 const waiting=await send(writer,'run',{id});
 assert.equal(waiting.receipt.data.beaconRound,42);
 Date.now=()=>emitted(42)+100;
 const d=await send(writer,'run',{id});
 assert.equal(d.status,'drawn');
 Date.now=saved;
 const rec=await Draw.run(p,null,d);assert.equal(await Draw.replay(rec,null),5);
 const {counts,groups,heads,rows,orderOnly,method}=Draw.publicData(rec,{issued:new Date().toISOString(),version:1});
 const proof=await DrawRules.packageProof(Draw,p,null,rec);
 const number='RS-'+d.time.slice(0,10).replaceAll('-','')+'-'+id.replaceAll('-','').slice(0,12).toUpperCase()+'-V1';
 const body={id,proof,manifest:{number,issued:new Date().toISOString(),pdf:'a'.repeat(64),xlsx:'b'.repeat(64),pdfBytes:123,xlsxBytes:432,pdfName:number+'.pdf',xlsxName:number+'.xlsx'},publicResult:{counts,groups,heads,rows,orderOnly,method,summary:false}};
 mode='absent';await send(writer,'issue',body,409);mode='';
 await send(writer,'issue',{...body,manifest:{...body.manifest,number:'INTERNAL-DO-NOT-PUBLISH'}},409);
 assert.equal((await send(writer,'issue',body)).status,'issued');
 assert.equal((await send(writer,'issue',body)).version,1);
 const boardUrl=root+'secure/board?id='+published;
 const view=await (await gate(new Request(boardUrl),env)).json();
 assert.equal(view.items.filter(e=>e.kind==='started').length,1);
 for(const k of ['held','waiting','approved','drawn','issued'])assert(view.items.some(e=>e.kind===k&&e.reference),k);
 assert(!/INTERNAL-|비공개이름|officer|@korea.kr/.test(JSON.stringify(view)));
 const evidence=await send(reader,'office-export',{ref,part:'evidence'});
 assert.equal(evidence.data.length,2);
 const events=await send(reader,'office-export',{ref,part:'events'});
 {
  const {verifyOffice}=await import('../tools/office-v5.mjs');
  const internal={events:events.data,evidence:evidence.data,registration:events.registration};
  const record=await (await fetch(BASE+'/api/record/'+code)).json();
  const evidenceKeys={services:cityKeys,issuerKeys:[signing.DRAW_PUBLIC_KEY]};
  const checked=verifyOffice(internal,evidenceKeys,[{record,proof}]);
  assert.deepEqual(checked.gaps,[]);
  assert.equal(checked.issuedRounds,1);assert.equal(checked.publicProofsMatched,1);
  assert(verifyOffice(internal,evidenceKeys).gaps.length);
  const missing=structuredClone(internal);
  missing.events[0].receipt=null;
  assert(verifyOffice(missing,evidenceKeys).gaps.length);
  for(const edit of [
   x=>x.evidence=x.evidence.filter(row=>row.kind!=='witness'),
   x=>x.evidence=x.evidence.filter(row=>row.kind!=='close'),
   x=>x.registration.scope.office.witness=false,
   x=>x.events[0].seq+=1,
   x=>x.registration.context.actor='unknown'
  ]){
   const copy=structuredClone(internal);
   edit(copy);assert.throws(()=>verifyOffice(copy,evidenceKeys));
  }
  console.log('Independent internal inspection matched public proof and',checked.signedReceipts,'signatures. Missing and inconsistent evidence flagged.');
 }
 if(process.env.DRAW_SYNTHETIC_EXPORT){
  const {writeFileSync}=await import('node:fs');
  writeFileSync(process.env.DRAW_SYNTHETIC_EXPORT,JSON.stringify({events:events.data,evidence:evidence.data,registration:events.registration,cityKeys}));
 }
 // Reissue twice. A correction changes the document, never the selected indices.
 for(const ver of [2,3]){
  const newNumber=number.replace(/-V1$/,'-V'+ver);
  const changed={...body,reason:'문서 정정',manifest:{...body.manifest,number:newNumber,pdfName:newNumber+'.pdf',xlsxName:newNumber+'.xlsx',
   pdf:String(ver).repeat(64),xlsx:String(5+ver).repeat(64)}};
  assert.equal((await send(writer,'issue',changed)).version,ver);
  assert.equal((await send(writer,'issue',changed)).version,ver);
  const now=await (await fetch(BASE+'/api/record/'+code)).json();
  assert.deepEqual(now.publicResult,body.publicResult);
  assert.deepEqual(now.indices,d.indices);
  assert.equal(now.issues.length,ver);
  assert.equal(now.issues[0].manifest.number,number);
  const changedEvidence=await send(reader,'office-export',{ref,part:'evidence'});
  const changedEvents=await send(reader,'office-export',{ref,part:'events'});
  const {verifyOffice}=await import('../tools/office-v5.mjs');
  const out=verifyOffice({registration:changedEvents.registration,events:changedEvents.data,evidence:changedEvidence.data},
   {services:cityKeys,issuerKeys:[signing.DRAW_PUBLIC_KEY]},[{record:now,proof}]);
  assert.deepEqual(out.gaps,[]);
  assert.equal(out.publicProofsMatched,1);
 }
 console.log('Official V1 to V2 to V3, duplicate acknowledgments, unchanged rows and indices, all signed receipts matched');
 await send(writer,'office-export',{ref,part:'events'},403);
 mode='departed';await send(writer,'recover',{archive:true,id,seal:d.seal},403);mode='';
 const old=await session(new Request(portal,{headers:{cookie:writer}}),env);
 const {mint}=await import('../../portal/worker/draw/account.mjs');
 const grant=await mint(DRAW_LOGIN,old,'run',false,null,{ref,target:id,role:'operator',operation:'run',binding:await digest(['run',{id}])});
 mode='departed';
 const refused=await accountApi(new Request(root+'consume',{method:'POST',headers:{'Content-Type':'application/json','X-Draw-Exchange':'1'},body:JSON.stringify({operation:'run',grant})}),env);
 assert.equal(refused.status,403);mode='';
 await role('writer','blocked');await send(writer,'run',{id},401);
 console.log('Official v5 registration, MFA, staff offboarding, close reconciliation, reserved round recovery, witness, archive and public board passed.',authorityCalls,'authority checks');
}finally{Date.now=saved;globalThis.fetch=real}
