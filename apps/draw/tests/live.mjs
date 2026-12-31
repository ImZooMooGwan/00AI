import assert from 'node:assert/strict';
import {chromium} from '/tmp/drawqa/node_modules/playwright-core/index.mjs';
import '../../portal/public/draw/verify-client.js';
const host='https://00ai.kr',registry='https://draw-verify.hayahoyeho.chatgpt.site/api/';
async function read(url,opts={},expected=200){
 const res=await fetch(url,{...opts,signal:AbortSignal.timeout(30000)});
 console.log(res.status,url.split('?')[0],res.headers.get('content-type'));
 assert.equal(res.status,expected,url);
 return res;
}
let published=false;
for(let i=0;i<30;i++){
 try{
  const res=await fetch(host+'/draw/manual',{signal:AbortSignal.timeout(16000)});
  if(res.ok&&(await res.text()).includes('개인별 포함 확인서')){published=true;break}
 }catch{}
 await new Promise(r=>setTimeout(r,10000));
}
assert(published,'Manual not published');
const checks=[
 ['/draw/','/draw/manual'],['/draw/verify','공정성 재검증'],['/draw/work','login.js?v=30'],['/draw/admin','login.js?v=30'],['/draw/console','login.js?v=30'],
 ['/draw/rules.js?v=40','globalThis.DrawRules=drawRules();'],['/draw/assets/ledger.js?v=40','DrawLedger'],['/draw/assets/console.js?v=40','dashboard'],['/draw/assets/assure.js?v=40','DrawCapture'],
 ['/draw/registry-client.js?v=40','/secure/'],['/draw/public.js?v=40','showAssurance'],['/draw/assets/manual.pdf','%PDF-']
];
for(const [path,token] of checks){
 const res=await read(host+path);
 assert((await res.text()).includes(token),path+' missing current marker');
}
const health=await (await read(host+'/api/draw-login/health')).json();assert(health.ok&&health.account&&health.storage);
const state=await (await read(registry+'status?account=1')).json();assert(state.ready&&state.account&&state.signer&&state.database);
console.log('Authentication, storage and signing service ready');
const c=await (await read(registry+'config')).json();
const d=await (await read(registry+'record/'+c.exampleCode)).json();
assert(d.mock&&await DrawTrust.status(d,c)&&await DrawTrust.check(d,c));
assert((await (await read(host+'/api/draw-login/secure/evidence?code='+c.exampleCode)).json()).legacy);
await read(host+'/api/draw-login/secure/dashboard',{method:'POST',headers:{Origin:host,'Content-Type':'application/json'},body:'{}'},401);
const browser=await chromium.launch({...(process.env.DRAW_CHROME?{executablePath:process.env.DRAW_CHROME}:{channel:'chrome'}),args:['--no-sandbox']});
try{
 const errors=[];
 const page=await browser.newPage({isMobile:true,hasTouch:true,viewport:{width:390,height:844}});
 page.on('pageerror',e=>errors.push(e.message));
 page.on('requestfailed',r=>console.log('network',new URL(r.url()).pathname,r.failure()?.errorText));
 await page.goto(host+'/draw/verify/'+d.code+'?number='+encodeURIComponent(d.number));
 await page.locator('#card').waitFor({state:'visible',timeout:24000}).catch(async e=>{console.log(await page.locator('#msg').textContent(),errors);throw e});
 assert(await page.locator('#results').isVisible());
 assert(await page.evaluate(()=>typeof DrawRules.verifyResult==='function'));
 await page.locator('#file').setInputFiles('apps/portal/public/draw/sample.pdf');
 await page.waitForFunction(()=>document.querySelector('#match').classList.contains('warn'),null,{timeout:16000});
 console.log('Mobile sample QR, signed rows and PDF comparison',await page.locator('#match').textContent());
 await page.goto(host+'/draw/console');
 assert((await page.locator('#task').textContent()).includes('사업 관리'));
 assert.deepEqual(errors,[]);
 console.log('00ai.kr live v4 checked without signing in, sending mail or creating a draw.');
}finally{await browser.close()}
