// Daejeon winter rollovers. No external networks, official IDs, user data or real issuances.
// Registry API uses local SQLite, fixed drand evidence, and test-only file digests.
import {fileURLToPath} from 'node:url';
import {verifyOffice} from '../tools/office-v5.mjs';
import {safeDisclosure} from '../../portal/worker/draw/office.mjs';
import {verifyArchive} from '../tools/independent-v5.mjs';
import '../../portal/public/draw/assets/ledger.js';
process.chdir(fileURLToPath(new URL('../',import.meta.url)));
import {DatabaseSync} from 'node:sqlite';
import {generateKeyPairSync,sign} from 'node:crypto';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {api} from '../registry/server.mjs';
import {BASE,emitted} from '../registry/core.mjs';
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
let calls=0,mode='ok';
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
const dept='검토부서',org="격리 시험기관";
const role=(user,role,dep=dept)=>send(manager,'member',{email:user+'@korea.kr',org,dept:dep,role});
await role('writer','operator');await role('reader','auditor');await role('review','reviewer');await role('other','reviewer','타부서');
const writer=await auth('writer@korea.kr'),reader=await auth('reader@korea.kr'),review=await auth('review@korea.kr'),other=await auth('other@korea.kr');
const notice=notice=>({notice,revision:0,url:'https://example.org/1',deadline:'2020-01-01T00:00:00.000Z',requireLedger:false});
const fixtures=[
 [100,850,32,32,48,48],
 [64,886,32,32,48,48],
 [43,907,32,11,48,69],
 [33,917,32,1,48,79],
 [32,918,32,0,48,80],
 [25,925,25,0,55,80],
 [0,950,0,0,80,80]
];
const totals={initial:0,same:0,paused:0,na:0};
const trust={issuerKeys:[signing.DRAW_PUBLIC_KEY]};
let serial=0;
let institution;
const snapshots=[];
async function registration(fixture,mode='hold',summary=false){
 const [special,ordinary,a,b,c,d]=fixture,project='WINTER-'+(++serial);
 const vacancy={mode,from:0,to:1,hours:24};
 const entry={org,dept,notice:{...notice(project),requireLedger:true},project,rate:0,review:'사전검토',dual:true,preflight:true,vacancy};
 if(institution)await institution.configure(entry);
 await send(manager,'register',entry);
 const meta={org,project,round:1};
 const guard=await send(writer,'policy',meta);
 assert(guard.dual&&guard.managed&&guard.requireLedger);
 assert.deepEqual(guard.vacancy,vacancy);
 const q=[['특별',32,32],['일반',48,48]];
 const move=DrawRules.transfer(q,[special,ordinary],'특별','일반');
 assert.deepEqual(q,[['특별',a,b],['일반',c,d]]);
 const rows=Array.from({length:950},(_,i)=>({id:'R-'+i,g:i<special?'특별':'일반',name:'익명',x:'',data:[],code:'T-'+String(i+1)}));
 const reg=[['접수번호','상태','사유'],...rows.map(r=>[r.id,'유효',''])];
 const ledger=DrawLedger.readLedger(reg,await Draw.digest(reg));
 ledger.counts=DrawLedger.compare(ledger.entries,rows).counts;
 const salt=Draw.hex(Draw.random(16)),commitment=await DrawRules.digest(['00DRAW/local-close/v1',salt,ledger.digest]);
 const register={...ledger.counts,commitment};
 guard.register=await DrawRules.digest(['00DRAW/close/v1',commitment,950,950,0,0,0]);
 const p={...meta,scope:'online',title:'합성 검토',action:'신규 추첨',method:'그룹별 선정',m:1,a:80,b:80,q,move,guard,rows,salt,ledger,groupsPublic:false,columns:[0],skipDup:false,policy:summary?'summary':'generated',restores:[],dupCount:0,mock:false,rules:'3.0',unit:'명'};
 return execute(p,null,register);
}
async function execute(p,parent,register,{blocked=false,race=false}={}){
 const prior=parent?.rec,previous=parent?.record,previousProof=parent?.proof;
 const {org,project,round,action,title}=p,summary=p.policy==='summary';
 const meta={org,project,round,action,title,preflight:true,disclosure:{method:p.method,orderOnly:false,groupsPublic:false,summary}};
 if(parent){
  p.move=null;
  Object.assign(meta,{reasonCode:'선정 포기',parentCode:previous.code});
  p.guard=await send(writer,'policy',meta);
 }
 Draw.prepare(p);DrawLedger.validate(p);
 p.layoutHash=await Draw.digest(await DrawRules.create(Draw,p,prior));
 const {before:seal}=await Draw.seal(p);
 const groups=Draw.binsFor(p,prior).map(t=>[t.bin.length,t.a+t.b]);
 const plan={...meta,register,requestId:crypto.randomUUID(),proof:await DrawRules.packageProof(Draw,p,prior),seal,groups};
 if(blocked){
  assert.match((await send(writer,'plan',plan,409)).error,/기한/);
  return;
 }
 if(institution)institution.expectedRoster=plan.proof.roster;
 let planned;
 if(race){
  const invoke=async body=>gate(new Request(root+'secure/plan',{method:'POST',headers:{Origin:portal,'Content-Type':'application/json',cookie:writer},body:JSON.stringify(body)}),env);
  const rivals=[plan,{...plan,requestId:crypto.randomUUID()}];
  const results=await Promise.all(rivals.map(invoke));
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  const index=results.findIndex(r=>r.status===200);
  planned=await results[index].json();
  plan.requestId=rivals[index].requestId;
 }else planned=await send(writer,'plan',plan);
 const {id,code}=planned;
 if(race){
  const again=await send(writer,'plan',plan);
  assert.equal(again.id,id);
  await send(writer,'plan',{...plan,requestId:crypto.randomUUID()},409);
 }
 await send(writer,'approve',{id,self:true},403);
 await send(other,'approve',{id},403);
 assert.equal((await send(review,'approve',{id})).approvalMode,'designated');
 const saved=Date.now;
 let drawn;
 try{
  if(!parent)Date.now=()=>emitted(38)+500;
  assert.equal((await send(writer,'run',{id})).status,'waiting');
  if(!parent)Date.now=()=>emitted(42)+100;
  drawn=await send(writer,'run',{id});assert.equal(drawn.status,'drawn');
 }finally{Date.now=saved}
 const rec=await Draw.run(p,prior,drawn);
 assert.equal(await Draw.replay(rec,prior),p.a+p.b);
 assert.equal(new Set(rec.out.map(t=>t.i)).size,p.a+p.b);
 assert.equal(rec.out.filter(t=>!t.rank).length,80);
 assert.equal(rec.out.filter(t=>t.rank).length,p.b);
 for(const [g,n,r] of p.q){
   assert.equal(rec.out.filter(o=>o.g===g&&!o.rank).length,n);
   assert.deepEqual(rec.out.filter(o=>o.g===g&&o.rank).map(o=>o.rank),Array.from({length:r},(_,j)=>j+1));
 }
 const proof=await DrawRules.packageProof(Draw,p,prior,rec);
 const {counts,rows,groups:pubGroups,heads,method,orderOnly}=Draw.publicData(rec,{issued:new Date().toISOString(),version:1});
 const publicResult={counts,rows,groups:pubGroups,heads,method,orderOnly,summary};
 if(parent){
  assert.equal(drawn.beacon.chainHash,'ordered');
  assert.deepEqual(drawn.indices,[[]]);assert.deepEqual(rec.tape,[]);
  const damaged=structuredClone(proof.layout);
  damaged.vacancy.promoted++;
  await assert.rejects(()=>DrawRules.verifyVacancy(damaged,previous,previousProof));
  await assert.rejects(()=>DrawRules.verifyVacancy(proof.layout,previous,null));
  if(summary){
   assert.deepEqual(rows,[]);
   assert.equal(proof.layout.vacancy.order.length,p.a+p.b);
   assert(!JSON.stringify(proof).includes('"T-'));
   const broken=structuredClone(proof.layout);
   broken.vacancy.order.reverse();
   await assert.rejects(()=>DrawRules.verifyVacancy(broken,previous,previousProof));
  }
 }
 const number='RS-'+drawn.time.slice(0,10).replaceAll('-','')+'-'+id.replaceAll('-','').slice(0,12).toUpperCase()+'-V1';
 const manifest={number,issued:new Date().toISOString(),pdf:'a'.repeat(64),xlsx:'b'.repeat(64),pdfBytes:123,xlsxBytes:432,pdfName:number+'.pdf',xlsxName:number+'.xlsx'};
 const issue={id,proof,manifest,publicResult};
 assert.equal((await send(writer,'issue',issue)).status,'issued');
 if(race)assert.equal((await send(writer,'issue',issue)).number,number);
 const record=await (await fetch(BASE+'/api/record/'+code)).json();
 assert.equal(record.issues.length,1);
 const bundle={record,proof,previous,previousProof};
 assert.equal(await audit(bundle,signing.DRAW_PUBLIC_KEY,'',async()=>record.beacon),summary?'summary':parent?'linked':'full');
 assert.equal(verifyArchive(bundle,trust).scope,summary?(parent?'sealed-order':'summary'):(parent?'linked':'full'));
 return {rec,record,proof,bundle};
}
function next(parent,g,details){
 const old=parent.rec.out.find(o=>o.g===g&&!o.rank);
 const id=parent.rec.pre.rows[old.i].id;
 return Draw.substitute(parent.rec,'succession',id,'내부 확인',details);
}
async function promote(parent,g,to=g,rank=1,details,opts){
 const chosen=parent.rec.out.find(o=>o.g===to&&o.rank===rank);
 const after=await execute(next(parent,g,details),parent,null,opts);
 const former=await (await fetch(BASE+'/api/record/'+parent.record.code)).json();
 assert.equal(former.number,parent.record.number);
 assert.deepEqual(former.publicResult,parent.record.publicResult);
 const history=await (await gate(new Request(root+'secure/evidence?code='+parent.record.code),env)).json();
 assert(history.rounds.some(r=>r.code===after.record.code&&r.prior===former.code&&r.status==='issued'));
 assert.equal(verifyArchive({...parent.bundle,record:former},trust).snapshot,'issued');
 assert(after.rec.out.some(o=>o.i===chosen.i&&o.g===to&&!o.rank));
 assert.equal(after.rec.out.filter(o=>o.rank).length,parent.rec.pre.b-rank);
 return after;
}
try{
 for(const sample of fixtures)for(const g of ['특별','일반']){
  const a=await registration(sample);
  totals.initial++;
  assert.equal(a.rec.out.length,160);
  if(sample[0]===33)assert.throws(()=>safeDisclosure({minimum:5},a.record.disclosure,a.proof.layout),/소수/);
  const [label,n,r]=a.rec.pre.q.find(t=>t[0]===g);
  let operation;
  if(!n){totals.na++;operation='none'}
  else if(!r){
   assert.throws(()=>next(a,label),/같은 그룹/);totals.paused++;operation='hold';
  }else{
   const after=await promote(a,g);
   if(g==='특별'&&sample[0]===33)assert.throws(()=>next(after,g),/같은 그룹/);
   totals.same++;operation='promoted';
  }
  console.log('WINTER',sample.join('/'),g,operation);
 }
 assert.deepEqual(totals,{initial:14,same:11,paused:2,na:1});
 for(const summary of [false,true]){
  const first=await registration(fixtures[3],'transfer',summary);
  const second=await promote(first,'특별');
  assert.deepEqual(second.rec.pre.q,[['특별',32,0],['일반',48,79]]);
  const third=await promote(second,'특별','일반',1,undefined,{race:true});
  assert.deepEqual(third.rec.pre.q,[['특별',31,0],['일반',49,78]]);
  assert.equal(third.record.round,3);
  snapshots.push({second,third});
  const invalid=structuredClone(third.proof.layout);
  invalid.policy.vacancy.mode='hold';
  await assert.rejects(()=>DrawRules.verifyVacancy(invalid,second.record,second.proof));
 }
 const a=await registration(fixtures[0]);
 await execute(next(a,'특별',{type:'연락 두절',contact:new Date().toISOString()}),a,null,{blocked:true});
 const skip=k=>({id:a.rec.pre.rows[a.rec.out.find(o=>o.g==='특별'&&o.rank===k).i].id,type:'자격 미달',note:'내부 사유'});
 assert.throws(()=>next(a,'특별',{skips:[skip(2)]}),/앞 순번/);
 const b=await promote(a,'특별','특별',2,{skips:[skip(1)]});
 assert.equal(b.rec.pre.b,78);
 assert(!JSON.stringify(b.proof).includes('내부 사유'));
 assert(!JSON.stringify(b.record).includes('내부 사유'));
 console.log('WINTER',JSON.stringify(totals),'33 repeat, transfer/full & summary, deadline, policy, source order, duplicate requests, independent replay passed');
 if(process.argv.includes('--browser'))await browserReplay();
 await officeCheck();
}finally{globalThis.fetch=real}

async function browserReplay(){
 const {chromium}=await import('/tmp/drawqa/node_modules/playwright-core/index.mjs');
 const {templates}=await import('../../portal/worker/draw/templates.mjs');
 const worker=name=>readFileSync('../portal/worker/draw/'+name,'utf8');
 const desk=templates({frame:worker('frame.html'),publicPage:worker('public.html'),css:worker('base.css')+worker('ui.css'),issuer:new URL(BASE).origin});
 const browser=await chromium.launch({...(process.env.DRAW_CHROME?{executablePath:process.env.DRAW_CHROME}:{channel:'chrome'}),args:['--no-sandbox']});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const errors=[],dialogs=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
  page.on('dialog',async d=>{dialogs.push(d.message());await d.accept()});
  page.setDefaultTimeout(10000);
  await page.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url()),path=url.pathname;
   const send=async res=>route.fulfill({status:res.status,contentType:'application/json',body:await res.text(),headers:{'Access-Control-Allow-Origin':portal}});
   if(req.url().startsWith(BASE+'/api/')&&req.method()==='GET')return send(await api(new Request(req.url(),{headers:{Origin:portal}}),signing));
   if(path.endsWith('/dashboard'))return route.fulfill({json:{rows:[],totals:[],projects:[],role:'operator'}});
   if(path.startsWith('/api/draw-login/secure/')&&['evidence','policy'].includes(path.split('/').at(-1))){
    return send(await gate(new Request(req.url(),{method:req.method(),headers:{Origin:portal,'Content-Type':'application/json',cookie:writer},body:req.postData()}),env));
   }
   if(path.startsWith('/draw/verify/'))return route.fulfill({contentType:'text/html;charset=utf-8',body:worker('public.html')});
   if(path==='/draw/work')return route.fulfill({contentType:'text/html;charset=utf-8',body:desk(path,'시범 계정')});
   if(path==='/draw/rules.js')return route.fulfill({contentType:'text/javascript',body:worker('rules.mjs').replace('export function drawRules','function drawRules')+'\nglobalThis.DrawRules=drawRules();'});
   if(/^\/draw\/(assets\/)?[\w-]+\.js$/.test(path))return route.fulfill({contentType:'text/javascript',body:readFileSync('../portal/public'+path)});
   return route.fulfill({status:404,body:''});
  });
  for(const {second,third} of snapshots){
   const target=Draw.verifyLink(third.record,third.record.number);
   await page.goto(target);
   await page.locator('#saveProof').waitFor().catch(async e=>{console.log(await page.locator('#proofState').textContent());throw e});
   const save=page.waitForEvent('download');
   await page.click('#saveProof');
   const bundle=JSON.parse(readFileSync(await (await save).path(),'utf8'));
   assert.equal(bundle.previous.code,second.record.code);
   assert.deepEqual(bundle.previousProof,second.proof);
   assert.equal(verifyArchive(bundle,trust).scope,third.record.disclosure.summary?'sealed-order':'linked');
   await page.goto(portal+'/draw/work');
   await page.fill('#vaultPass','fixture-only-012345');
   await page.check('#preflight');await page.check('#dataCheck');
   await page.evaluate(rec=>{log.push(rec);cur=rec;again()},second.rec);
   const first=second.rec.out.find(o=>o.g==='특별'&&!o.rank);
   await page.fill('#cancel',second.rec.pre.rows[first.i].id);
   await page.fill('#why','합성 시험');
   await page.getByRole('button',{name:'승계 대상 확인'}).click();
   await page.locator('#execute').waitFor().catch(async e=>{console.log(await page.locator('#workflow').textContent(),await page.locator('#dc').textContent());throw e});
   assert.match(dialogs.at(-1),/유형 전환/);
   assert.deepEqual(errors,[]);
  }
  console.log('WINTER mobile full/summary QR archives and cross-group approval previews verified');
 }finally{await browser.close()}
}

// Also exercise a real v5 gate with *simulated* institutional signers. The 25
// case fits minimum=5. Tiny 1-person queues were tested separately above.
async function officeCheck(){
 delete env.DRAW_LEGACY_FIXTURES;
 const keys={},hash=DrawRules.digest;
 env.DRAW_TIER='agency';env.DRAW_ENVIRONMENT_ID='9'.repeat(64);
 for(const service of ['AUTHORITY','CLOSE','ANCHOR','WITNESS']){
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  keys[service]=env['DRAW_'+service+'_PUBLIC_KEY']=publicKey.export({type:'spki',format:'der'}).toString('base64');
  env['DRAW_'+service]={async fetch(req){
   const {input,hash:requestHash,service:role,challenge}=await req.json();
   assert.equal(role,service);assert.equal(requestHash,await hash(input));
   const at=Date.now(),expires=at+60000;
   const body={service,hash:requestHash,challenge,at,expires,ok:true,officer:await hash([service])};
   if(service==='AUTHORITY')Object.assign(body,{...input,policy:institution.policy,active:true,
    until:expires,approved:true,environment:env.DRAW_ENVIRONMENT_ID,approval:input.review,mfa:true});
   if(service==='CLOSE'){
    assert.equal(input.roster,institution.expectedRoster);
    Object.assign(body,{differences:0,verifiedRoster:true,sourceApproved:true,eligibilityMatched:true,previous:input.previous});
   }
   if(service==='ANCHOR')Object.assign(body,{reference:await hash(input),immutable:true});
   if(service==='WITNESS')Object.assign(body,{attended:true,agreed:true,custody:true});
   const message=await hash(['00DRAW/authority/v5',body]);
   return Response.json({body,signature:sign(null,Buffer.from(message),privateKey).toString('base64')});
  }};
 }
 institution={async configure(entry){
  const {project,vacancy,notice,review}=entry;
  const ref=await hash([org.replaceAll(' ',''),project.replaceAll('-','').toLowerCase()]);
  const published=await hash(['00DRAW/public/v5',ref,notice.notice,0]);
  Object.assign(entry,{witness:true,minimum:5});
  const office={version:5,published,minimum:5,witness:true,environment:env.DRAW_ENVIRONMENT_ID,keys:await hash(Object.values(keys)),unit:'person'};
  this.policy=await hash({ref,notice,review,office,vacancy,org,dept,project,approvalKey:''});
  this.ref=ref;
 }};
 const first=await registration(fixtures[5],'transfer',true);
 const second=await promote(first,'특별','일반');
 assert.deepEqual(second.rec.pre.q,[['특별',24,0],['일반',56,79]]);
 const {ref}=institution;
 const proof=await send(reader,'office-export',{ref,part:'evidence'});
 const events=await send(reader,'office-export',{ref,part:'events'});
 assert(!events.more&&!proof.more);
 const checked=verifyOffice({registration:events.registration,events:events.data,evidence:proof.data},
   {...trust,services:keys},[first.bundle,second.bundle]);
 assert.deepEqual(checked.gaps,[]);
 assert.equal(checked.issuedRounds,2);assert.equal(checked.publicProofsMatched,2);
 console.log('WINTER 25 v5 office path, 2 blinded summary rounds, cross promotion and',checked.signedReceipts,'signed internal receipts independently matched');
}
