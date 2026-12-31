// Exercise the production Worker route and UI with in-memory sessions and registry.
// All browser and Worker requests are served inside the test. No email or external issuance.
import {chromium} from '/tmp/drawqa/node_modules/playwright-core/index.mjs';
import {registerHooks} from 'node:module';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {generateKeyPairSync} from 'node:crypto';
import assert from 'node:assert/strict';
import {BASE,emitted} from '../registry/core.mjs';
import {api} from '../registry/server.mjs';
import {betaPrefix} from '../../portal/worker/draw/beta.mjs';
const hook=registerHooks({load(url,context,next){
 if(url.endsWith('?raw'))return {shortCircuit:true,format:'module',source:'export default '+JSON.stringify(readFileSync(new URL(url),'utf8'))};
 return next(url,context);
}});
const {handleDraw}=await import('../../portal/worker/draw/index.ts');
hook.deregister();
const db=script=>{
 const sqlite=new DatabaseSync(':memory:');
 sqlite.exec('PRAGMA foreign_keys=ON;');sqlite.exec(readFileSync('apps/draw/'+script,'utf8'));
 function prepare(sql,args=[]){
  const q=sqlite.prepare(sql);
  return {bind:(...v)=>prepare(sql,v),first:()=>q.get(...args),all:()=>({results:q.all(...args)}),run:()=>({meta:q.run(...args)})};
 }
 return {prepare,batch(queries){
  sqlite.exec('BEGIN');
  try{const result=queries.map(q=>q.all());sqlite.exec('COMMIT');return result}
  catch(error){sqlite.exec('ROLLBACK');throw error}
 }};
};
const {privateKey,publicKey}=generateKeyPairSync('ed25519');
const signing={DB:db('drizzle/0000_crazy_toad_men.sql'),DRAW_SIGNING_KEY:privateKey.export({type:'pkcs8',format:'der'}).toString('base64'),DRAW_PUBLIC_KEY:publicKey.export({type:'spki',format:'der'}).toString('base64')};
const origin='https://00ai.kr',auth=origin+'/api/draw-login/',secure=auth+'secure/',work=origin+'/draw/work';
const store=db('login/schema.sql');
const env={DRAW_LOGIN:store,ACCOUNT_AUTH:{async fetch(req){
 assert.equal(new URL(req.url).origin,'https://note.00ai.kr');
 const {email,code}=await req.json();
 if(req.url.endsWith('/request-code'))return Response.json({ok:true});
 assert.equal(code,'123456');return Response.json({ok:true,user:{email}});
}},ASSETS:{fetch(req){
 const file=new URL(req.url).pathname;
 assert(/^\/draw\/(?:assets\/)?[a-z0-9-]+\.(?:js|svg)$/.test(file));
 return new Response(readFileSync('apps/portal/public'+file),{headers:{'Content-Type':file.endsWith('.svg')?'image/svg+xml':'text/javascript'}});
}}};
const send=req=>handleDraw(req,new URL(req.url),env);
const post=(url,body,cookie='')=>send(new Request(url,{method:'POST',body:JSON.stringify(body),headers:{Origin:origin,'Content-Type':'application/json',Cookie:cookie}}));
const realFetch=globalThis.fetch,clock=Date.now;
globalThis.fetch=async(url,opts)=>{
 if(url===auth+'consume')return send(new Request(url,opts));
 if(url.startsWith(BASE+'/api/'))return api(new Request(url,opts),signing);
 if(url.endsWith('/rounds/42'))return Response.json({round:42,signature:'95a9f9f5b231b7714de1553105d8ffdf3dcda24cfdb1e689319bccf79a9c8ce430a91b811fbfaf763900bc998b5d686a'});
 throw Error('Unexpected test request');
};
const declared={agency:'테스트기관',department:'지원부서'},org=betaPrefix+'테스트기관 / 지원부서';
const browser=await chromium.launch({...(process.env.DRAW_CHROME?{executablePath:process.env.DRAW_CHROME}:{channel:'chrome'}),args:['--no-sandbox']});
const page=await browser.newPage({viewport:{width:390,height:844}});
const errors=[],called=[];let runs=0;
page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
page.setDefaultTimeout(10000);
await page.route('**/*',async route=>{
 const q=route.request(),url=q.url(),{pathname,origin:host}=new URL(url);
 const headers=await q.allHeaders();
 try{
  assert(host===origin||host===BASE);
  const req=new Request(url,{method:q.method(),headers,body:q.postData()||undefined});
  if(url===secure+'run'){const t=runs++?emitted(42)+100:emitted(38)+500;Date.now=()=>t}
  called.push(pathname);
  const r=await (host===origin?send(req):api(req,signing));
  if(!r.ok)console.log(pathname,r.status,(await r.clone().text()).slice(0,130));
  await route.fulfill({status:r.status,headers:Object.fromEntries(r.headers),body:Buffer.from(await r.arrayBuffer())});
 }catch(e){errors.push(e.message);await route.abort()}
 finally{Date.now=clock}
});
try{
 assert.equal((await post(secure+'beta-save',declared)).status,401);
 await page.goto(work);
 await page.fill('#email','beta-test@korea.kr');await page.click('#send');
 await page.fill('#code','123456');await page.click('#verify');
 await page.waitForSelector('#agency:enabled');
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 const cookie=(await page.context().cookies()).map(c=>c.name+'='+c.value).join('; ');
 const securePost=(op,b={})=>post(secure+op,b,cookie);
 const claim={org,project:'B-TEST',round:1};
 assert.equal((await securePost('policy',claim)).status,403);
 for(const bad of [{department:''},{agency:'a@korea.kr'},{department:'010-1234-5678'},{role:'manager'},{agency:'기관/부서'}])
  assert.equal((await securePost('beta-save',{...declared,...bad})).status,400);
 await page.fill('#agency',declared.agency);await page.fill('#department',declared.department);
 assert.equal(await page.textContent('#betaPreview'),org);
 await page.click('#betaStart');
 await page.waitForSelector('#org[readonly]');assert.equal(await page.inputValue('#org'),org);
 assert.match(await page.inputValue('#project'),/^B-[A-F0-9]{8}$/);
 assert.equal((await securePost('policy',{...claim,org:declared.agency})).status,403);
 assert.equal((await securePost('plan',{...claim,org:org+'2'})).status,403);
 assert.equal((await securePost('register',claim)).status,400);
 assert.equal((await securePost('agency-enroll',{email:'beta-test@korea.kr'})).status,403);
 assert.equal((await securePost('readiness',{ref:'a'.repeat(64)})).status,403);
 assert.equal((await send(new Request(work+'?office='+'a'.repeat(64),{headers:{cookie}}))).status,403);
 const policy=await (await securePost('policy',claim)).json();
 assert(policy.beta&&!policy.managed&&!policy.office&&!policy.dual);
 await page.getByRole('link',{name:'소속 수정'}).click();await page.waitForSelector('#department:enabled');
 assert.equal(await page.inputValue('#department'),declared.department);
 await page.fill('#department','실험부서');await page.click('#betaStart');await page.waitForSelector('#org[readonly]');
 assert.equal((await securePost('policy',claim)).status,403);
 const actual=betaPrefix+'테스트기관 / 실험부서';
 assert.equal(await page.inputValue('#org'),actual);
 for(const [id,v] of Object.entries({total:'10',pick:'3',back:'2',title:'베타 공개 시험',vaultPass:'fixture-only-012345'}))await page.fill('#'+id,v);
 await page.check('#preflight');await page.check('#dataCheck');await page.evaluate(()=>previewHash());
 await page.click('#execute');await page.click('#selfApprove');await page.waitForSelector('#selfApprove',{state:'detached'});
 await page.click('#resume');await page.waitForSelector('#resultURL',{timeout:32000});
 const link=await page.getAttribute('#resultURL','href');
 const dashboard=await (await securePost('dashboard')).json();
 assert.equal(dashboard.rows[0].org,actual);assert.equal(dashboard.rows[0].status,'issued');
 assert.equal(dashboard.totals.length,0);assert.equal(dashboard.role,'personal');
 assert.equal(store.prepare('SELECT count(*) AS n FROM draw_members').first().n,0);
 const other=await post(auth+'verify-code',{email:'other-test@korea.kr',code:'123456'});
 const second=other.headers.get('set-cookie').split(';')[0];
 assert.equal((await (await post(secure+'beta-profile',{},second)).json()).profile,null);
 await post(secure+'beta-save',{agency:declared.agency,department:'실험부서'},second);
 assert.equal((await (await post(secure+'dashboard',{},second)).json()).rows.length,0);
 assert.equal((await post(secure+'run',{id:dashboard.rows[0].id},second)).status,403);
 assert.equal((await post(auth+'logout',{},cookie)).status,200);
 assert.equal(store.prepare('SELECT count(*) AS n FROM draw_beta_sessions').first().n,1);
 assert.equal((await securePost('beta-profile')).status,401);
 await page.goto(link);
 await page.waitForFunction(()=>document.querySelector('#proofState')?.textContent.includes('순위 일치'),null,{timeout:15000});
 assert((await page.innerText('#issuer')).includes(actual));
 assert.match(await page.innerText('#status'),/베타/);
 assert(!called.some(path=>path.includes('agency-')));
 assert.deepEqual(errors,[]);
 console.log('Mobile beta passed: login, declaration, edit, isolated access, approval, online issue, excluded totals, public QR after logout.');
}catch(e){
 console.error(errors,called.slice(-7),await page.locator('#error,#workflow,#msg,#pendingInfo,#notice,#issuedCard,#proofState').allTextContents());throw e;
}finally{globalThis.fetch=realFetch;Date.now=clock;await browser.close()}
