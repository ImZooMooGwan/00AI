// Node 24, Chromium and two isolated SQLite databases. There is no live routing.
import {DatabaseSync} from 'node:sqlite';
import {generateKeyPairSync} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {chromium} from '/tmp/drawqa/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
import {api} from '../registry/server.mjs';
import {BASE,emitted} from '../registry/core.mjs';
import {gate} from '../../portal/worker/draw/gate.mjs';
import {accountApi,session} from '../../portal/worker/draw/account.mjs';
import {templates} from '../../portal/worker/draw/templates.mjs';

function database(file){
 const db=new DatabaseSync(':memory:');
 db.exec(readFileSync(file,'utf8'));
 const adapter={
  prepare(sql,args=[]){
   const s=db.prepare(sql);
   return {
    bind:(...a)=>adapter.prepare(sql,a),first:()=>s.get(...args),
    run:()=>({meta:s.run(...args)}),all:()=>({results:s.all(...args),meta:db.prepare('SELECT changes() AS changes').get(),success:true})
   };
  },
  batch(queries){
   db.exec('BEGIN');
   try{
    const results=queries.map(s=>s.all());db.exec('COMMIT');return results;
   }catch(e){db.exec('ROLLBACK');throw e}
  }
 };
 return {db,adapter};
}
const worker=name=>readFileSync('apps/portal/worker/draw/'+name,'utf8');
const shell=templates({frame:worker('frame.html'),publicPage:worker('public.html'),css:worker('base.css')+worker('ui.css'),issuer:BASE});
const issuer=database('apps/draw/drizzle/0000_crazy_toad_men.sql');
const portal=database('apps/draw/login/schema.sql');
const {privateKey,publicKey}=generateKeyPairSync('ed25519');
const signing={DB:issuer.adapter,DRAW_SIGNING_KEY:privateKey.export({type:'pkcs8',format:'der'}).toString('base64'),DRAW_PUBLIC_KEY:publicKey.export({type:'spki',format:'der'}).toString('base64')};
const origin='https://00ai.kr',root=origin+'/api/draw-login/';
const env={DRAW_LOGIN:portal.adapter,DRAW_LEGACY_FIXTURES:()=>true,ACCOUNT_AUTH:{async fetch(req){
 assert.equal(new URL(req.url).origin,'https://note.00ai.kr');
 const {email,code}=await req.json();assert.equal(code,'123456');
 return Response.json({ok:true,user:{email}},{headers:{'Set-Cookie':'account=fixture'}});
}}};
const post=(op,body,cookie='')=>new Request(root+op,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',cookie},body:JSON.stringify(body)});
const login=async name=>{
 const response=await accountApi(post('verify-code',{email:name+'@korea.kr',code:'123456'}),env);
 assert.equal(response.status,200);
 return response.headers.get('set-cookie').split(';')[0];
};
const manager=await login('manager');
const who=await session(new Request(origin,{headers:{cookie:manager}}),env);
portal.db.prepare('UPDATE draw_session_actors SET actor=? WHERE session_id=?').run(who.approver,who.key);
const fixture={round:42,signature:'95a9f9f5b231b7714de1553105d8ffdf3dcda24cfdb1e689319bccf79a9c8ce430a91b811fbfaf763900bc998b5d686a'};
const originalFetch=globalThis.fetch;
globalThis.fetch=async(url,opts)=>{
 if(url===root+'consume')return accountApi(new Request(url,opts),env);
 if(url.startsWith(BASE+'/api/'))return api(new Request(url,opts),signing);
 if(url.endsWith('/rounds/42'))return Response.json(fixture);
 throw Error('Unexpected route');
};
const send=async(cookie,op,body,want=200)=>{
 const response=await gate(post('secure/'+op,body,cookie),env);
 const data=await response.json();
 assert.equal(response.status,want,op+' '+(data.error||''));return data;
};
const org='시험기관',dept='부서';
for(const [name,role] of [['first','operator'],['next','operator'],['review','reviewer']]){
 await send(manager,'member',{email:name+'@korea.kr',org,dept,role});
}
for(const project of ['CASE-A','CASE-B-CONFIDENTIAL']){
 const notice={notice:project,revision:0,url:'https://example.org/test',deadline:'2020-01-01T00:00:00.000Z',requireLedger:false};
 await send(manager,'register',{org,dept,project,notice,rate:0,review:'시험검토',dual:true,preflight:true});
}
const owner=await login('first'),next=await login('next'),review=await login('review');
const password='local-fixture-0',moving='selected-fixture-1',recipient='successor-fixture-2';
const browser=await chromium.launch({...(process.env.DRAW_CHROME?{executablePath:process.env.DRAW_CHROME}:{channel:'chrome'}),args:['--no-sandbox']});
const errors=[],started=new Set();let stopIssue=false,pendingFile;
async function device(cookie){
 const page=await browser.newPage();
 page.setDefaultTimeout(18000);
 page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
 page.on('dialog',dialog=>dialog.accept());
 await page.route('**/*',async route=>{
  const req=route.request(),url=req.url(),path=new URL(url).pathname;
  if(url.startsWith(BASE+'/api/')||url.startsWith(root+'secure/')){
   const body=req.postData()||'{}';
   if(stopIssue&&path.endsWith('/issue'))return route.fulfill({status:503,json:{error:'시험용 문서 보관 중단'}});
   const clock=Date.now;
   try{
    if(path.endsWith('/run')){
     const id=JSON.parse(body).id;
     const at=started.has(id)?emitted(42)+100:emitted(38)+500;
     Date.now=()=>at;started.add(id);
    }
    const response=url.startsWith(BASE+'/api/')?await api(new Request(url),signing):
     await gate(post('secure/'+path.split('/').at(-1),JSON.parse(body),cookie),env);
    const text=await response.text();
    return route.fulfill({status:response.status,headers:{'Access-Control-Allow-Origin':origin,'Content-Type':'application/json'},body:text});
   }finally{Date.now=clock}
  }
  if(path==='/draw/work')return route.fulfill({contentType:'text/html; charset=utf-8',body:shell(path,'담당자')});
  if(path==='/draw/rules.js')return route.fulfill({contentType:'text/javascript',body:worker('rules.mjs').replace('export function drawRules','function drawRules')+'\nglobalThis.DrawRules=drawRules();'});
  if(path.startsWith('/draw/')&&path.endsWith('.js'))return route.fulfill({contentType:'text/javascript',body:readFileSync('apps/portal/public'+path)});
  return route.fulfill({status:404,body:''});
 });
 await page.goto(origin+'/draw/work');
 return page;
}
async function register(page,project){
 await page.evaluate(async({project,org,password})=>{
  $('vaultPass').value=password;$('preflight').checked=$('dataCheck').checked=true;
  let p;
  if(project){
   const rows=Array.from({length:12},(_,i)=>({id:'R'+(i+1),name:project+'-신청자'+(i+1),g:'',data:[],x:''}));
   p={scope:'online',m:0,org,project,title:project,action:'신규 추첨',method:'일반 · 본선정 및 예비선정',rows,a:3,b:2,q:[],headers:[],internal:{},restores:[],dupCount:0,skipDup:false,round:1,parent:'',salt:Draw.hex(Draw.random(16)),unit:'명',groupsPublic:false};
   Draw.applyCodes(p,'generated');
  }else{
   const parent=log[0];
   p=Draw.substitute(parent,'succession',parent.pre.rows[parent.out[0].i].id,'시험 포기');
  }
  await previewHash(p);
  if(!$('execute'))throw Error($('workflow').textContent);
 },{project,org,password});
 await page.click('#execute');
 await page.waitForFunction(()=>pending?.online&&!wait).catch(async e=>{console.error(await page.locator('#workflow').textContent());throw e});
 const id=await page.evaluate(()=>pending.online.id);
 if(!project)pendingFile=await download(page,'#handoffPending',moving);
 await send(review,'approve',{id});
 await page.evaluate(()=>perform());
 await page.evaluate(()=>perform());
 const failure=await page.evaluate(()=>({status:$('workflow').textContent,info:$('issuedCard').innerText.slice(0,150),error:lastError}));
 assert.match(failure.status,stopIssue?/응답 확인 필요/:/발급 완료/,JSON.stringify(failure));
 return id;
}
async function download(page,selector,secret){
 await page.click(selector);await page.fill('#handoffPassword',secret);
 const data=page.waitForEvent('download');
 await page.click('#handoffDownload');
 const f=await data.catch(async e=>{console.error(await page.locator('#dc').innerText());throw e});
 return {name:f.suggestedFilename(),mimeType:'application/octet-stream',buffer:readFileSync(await f.path())};
}
async function restore(page,file,secret,fail=false){
 await page.evaluate(()=>vault());
 await page.setInputFiles('#restoreFile',file);
 await page.fill('#restorePass',secret);await page.fill('#privateRecovery',recipient);
 await page.evaluate(()=>loadRecords());
 if(fail){
  assert(await page.locator('#dialogError').count());
  assert.equal(await page.evaluate(()=>log.length),0);
  return;
 }
 assert.equal(await page.evaluate(()=>$('dlg').open),false,await page.locator('#dc').textContent());
}
const bytes=page=>page.evaluate(()=>{const a=currentIssue(cur)||slots.get(cur.id).prepared;return [a.pdf,a.xlsx]});
try{
 const page=await device(owner);
 await register(page,'CASE-A');
 await register(page,'CASE-B-CONFIDENTIAL');
 const oldFile={name:'legacy.rsb',mimeType:'application/octet-stream',buffer:Buffer.from(await page.evaluate(async password=>{
  const data={schema:'rs-backup/2',log,issues:[...issues],slots:[...slots],pending};
  return Papers.base64(await Papers.protect(data,password))
 },password),'base64')};
 const legacy=await device(owner);await restore(legacy,oldFile,password);
 assert.deepEqual(await legacy.evaluate(()=>[log.length,records().schema]),[2,'rs-backup/3']);
 await legacy.close();
 stopIssue=true;
 const id=await register(page,'');
 const originals=await bytes(page);
 assert.equal(Buffer.from(originals[0],'base64').subarray(0,4).toString(),'%PDF');
 assert.equal(Buffer.from(originals[1],'base64').subarray(0,2).toString(),'PK');
 assert(await page.evaluate(async password=>{
  const keys=await Papers.local('list');
  if(keys.length!==3)return false;
  const scoped=await Papers.unlock(await Papers.local('get',latestBackup),password);
  return scoped.chainStart===log[1].hash&&scoped.parents.length===1&&scoped.log.length===1&&
   scoped.parents[0][1].pre.rows===undefined&&!JSON.stringify(scoped).includes('CASE-B-CONFIDENTIAL');
 },password));
 const file=await download(page,'#handoffCurrent',moving);
 await page.evaluate(async({b64,secret})=>{
  const data=await Papers.unlock(Papers.decode(b64),secret);
  if(JSON.stringify(data).includes('CASE-B-CONFIDENTIAL')||data.log.length!==1||data.issues.length||data.slots.length!==1)throw Error('handover scope mismatch');
  const reject=async obj=>{let refused=false;try{await inspectBackup(obj)}catch{refused=true}if(!refused)throw Error('altered backup accepted')};
  const foreign=structuredClone(data);foreign.issues.push([log[1].id,issues.get(log[1].id)]);await reject(foreign);
  const linked=structuredClone(data);linked.parents[0][1].out[0].rank++;await reject(linked);
  const detached=structuredClone(data);detached.chainStart='';await reject(detached);
  const mixed=structuredClone(data);mixed.log.push(log[1]);await reject(mixed);
 },{b64:file.buffer.toString('base64'),secret:moving});
 const request={id,...await page.evaluate(()=>({code:cur.server.code,seal:cur.before})),email:'next@korea.kr',reason:'인사이동',checked:true};
 const transfer=await send(manager,'handover',request);
 await send(owner,'recover',{id,archive:true,seal:request.seal},409);
 await send(review,'approve',{id},409);
 await send(owner,'revoke',{id,reason:'검수'},403);
 await send(next,'cancel-transfer',{transferId:transfer.transferId},403);
 await send(manager,'cancel-transfer',{transferId:transfer.transferId});
 await send(review,'review-transfer',{...request,transferId:transfer.transferId},409);
 transfer.transferId=(await send(manager,'handover',request)).transferId;
 await send(review,'review-transfer',{...request,transferId:transfer.transferId});
 await send(owner,'recover',{id,archive:true,seal:request.seal},403);
 const waiting=await device(next);await restore(waiting,pendingFile,moving);
 assert.deepEqual(await waiting.evaluate(()=>[log.length,pending.transferred,pending.online.status,backupParents.size,JSON.stringify(records()).includes('CASE-B-CONFIDENTIAL')]),[0,true,'drawn',1,false]);
 await waiting.close();
 const blocked=await device(owner);await restore(blocked,file,moving,true);await blocked.close();
 stopIssue=false;
 const t0=performance.now(),first=await device(next);
 await restore(first,file,moving);
 assert.deepEqual(await bytes(first),originals);
 await first.evaluate(()=>retryIssue());
 assert.equal(await first.evaluate(()=>issues.get(cur.id)?.length),1,await first.locator('#issuedCard').innerText());
 assert.deepEqual(await bytes(first),originals);
 const t1=performance.now();
 const copy=await download(first,'#handoffCurrent',moving);
 const second=await device(next);
 await restore(second,copy,moving);
 assert.deepEqual(await bytes(second),originals);
 assert.deepEqual(await second.evaluate(async()=>{
  await Draw.replay(cur,findRec(cur.pre.parent));await Papers.checkFiles(currentIssue(cur));
  return [log.length,issues.size,slots.size,backupParents.size,JSON.stringify(records()).includes('CASE-B-CONFIDENTIAL')];
 }),[1,1,0,1,false]);
 const t2=performance.now();
 await first.evaluate(async secret=>{
  $('names').value='CASE-B-CONFIDENTIAL';$('internal3').value='CASE-B-CONFIDENTIAL';
  await vault();$('localKeys').value=latestBackup;$('restorePass').value=secret;
  await loadRecords();
  if($('dlg').open||v('names')||v('internal3')||JSON.stringify(records()).includes('CASE-B-CONFIDENTIAL'))throw Error('stale restored metadata');
 },recipient);
 assert.deepEqual(await bytes(first),originals);
 assert.equal(await first.evaluate(async()=>(await Papers.local('list')).length),1);
 assert.deepEqual(errors,[]);
 console.log('A1, B1, A2 isolated; v2 conversion, prior holder blocked, independent browser recoveries with original PDF/XLSX twice passed. Seconds:',((t1-t0)/1000).toFixed(2),((t2-t1)/1000).toFixed(2));
}finally{globalThis.fetch=originalFetch;await browser.close()}
