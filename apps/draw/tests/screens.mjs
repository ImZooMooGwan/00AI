import {chromium} from '/tmp/drawqa/node_modules/playwright-core/index.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {templates} from '../../portal/worker/draw/templates.mjs';
const worker=name=>readFileSync('apps/portal/worker/draw/'+name,'utf8');
const originalDir=process.cwd();
process.chdir('apps/draw');
const services=await (await import('./assurance.mjs')).syntheticServices();
process.chdir(originalDir);
const browser=await chromium.launch({...(process.env.DRAW_CHROME?{executablePath:process.env.DRAW_CHROME}:{channel:'chrome'}),args:['--no-sandbox']});
const page=await browser.newPage();
const errors=[];
page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
const desk=templates({frame:worker('frame.html'),publicPage:worker('public.html'),css:worker('base.css')+worker('ui.css'),issuer:'https://draw-verify.hayahoyeho.chatgpt.site'});
let dropped=null,allowOffice=false;
await page.route('**/*',async route=>{
 const path=new URL(route.request().url()).pathname;
 if(path.endsWith('/secure/readiness'))return route.fulfill(allowOffice?{json:{published:'b'.repeat(64),org:'검증 기관',project:'QA05'}}:{status:403,json:{error:'조직 미승인'}});
 if(path.startsWith('/api/')&&!path.endsWith('/dashboard')){
  const req=route.request();
  const res=await services(req.url(),req.method(),req.postData());
  if(path.endsWith('/secure/issue')&&res.ok){
   const manifest=(await res.clone().json()).manifest;
   if(!dropped){dropped=manifest;return route.abort('failed')}
   assert.deepEqual(manifest,dropped);
  }
  return route.fulfill({status:res.status,headers:{'Access-Control-Allow-Origin':'https://00ai.kr','Content-Type':'application/json'},body:await res.text()});
 }
 if(path.startsWith('/draw/verify/'))return route.fulfill({contentType:'text/html; charset=utf-8',body:worker('public.html')});
 const html={'/draw/work':desk('/draw/work','T•••@korea.kr'),'/draw/console':worker('console.html'),'/draw/verify':worker('public.html'),'/draw/manual':worker('manual.html')}[path];
 if(html)return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
 if(path.endsWith('/config'))return route.fulfill({json:{mock:false}});
 if(path.endsWith('/dashboard'))return route.fulfill({json:{rows:[],totals:[],projects:[],role:'manager'}});
 if(path.endsWith('/policy'))return route.fulfill({json:{managed:false,dual:false,reason:'최초',key:'',prior:''}});
 if(path==='/draw/rules.js')return route.fulfill({contentType:'text/javascript',body:worker('rules.mjs').replace('export function drawRules','function drawRules')+'\nglobalThis.DrawRules=drawRules();'});
 if(path.startsWith('/draw/')&&path.endsWith('.js'))return route.fulfill({contentType:'text/javascript',body:readFileSync('apps/portal/public'+path)});
 return route.fulfill({status:404,body:''});
});
try{
 page.setDefaultTimeout(7000);
 await page.goto('https://00ai.kr/draw/work');
 for(const [id,v] of Object.entries({total:'950',pick:'160',back:'40',org:'검증 기관',project:'QA01',title:'승인 요청 테스트',vaultPass:'fixture-only-012345'}))await page.locator('#'+id).fill(v);
 await page.check('#preflight');await page.check('#dataCheck');
 await page.evaluate(()=>previewHash());
 console.log('preview',await page.locator('#workflow').textContent(),await page.locator('#error').textContent());
 assert(await page.locator('#execute').count());
 assert(await page.evaluate(async()=>{DrawCapture.start({code:'000000000000000000',id:'fixture'},'a'.repeat(64));DrawCapture.mark({status:'drawn',receipt:{data:{beaconRound:42}}});await DrawCapture.finish();return !!DrawCapture.get('fixture')?.hash}));
 page.on('dialog',d=>d.accept());
 await page.click('#execute');
 await page.waitForSelector('#selfApprove',{timeout:15000}).catch(async e=>{console.log('work',await page.locator('#workflow').textContent());throw e});
 await page.click('#selfApprove');
 await page.waitForFunction(()=>document.querySelector('#selfApprove')===null);
 await page.click('#resume');
 await page.waitForSelector('#retryIssue',{timeout:30000});
 assert(dropped);await page.click('#retryIssue');
 await page.waitForSelector('#resultURL',{timeout:30000}).catch(async e=>{console.log('work',await page.locator('#workflow').textContent(),await page.locator('#issuedCard').textContent());throw e});
 const target=await page.locator('#resultURL').getAttribute('href');
 const download=page.waitForEvent('download',{timeout:20000});
 await page.evaluate(()=>exportEvidence());
 assert((await download).suggestedFilename().endsWith('-audit.zip'));
 await page.goto(target);
 await page.waitForFunction(()=>document.querySelector('#proofState').textContent.includes('순위 일치'),null,{timeout:12000}).catch(async e=>{console.log(await page.locator('#msg').textContent(),await page.locator('#proofState').textContent());throw e});
 console.log('950 applicants, 160 winners + 40 reserves · self approval, digital issue, ZIP and full QR replay passed');
 const url='https://00ai.kr/draw/work?office='+'a'.repeat(64);
 await page.goto(url);
 await page.getByText('공식 명부 입력을 보류합니다.',{exact:false}).waitFor();
 assert(await page.locator('.layout').evaluate(el=>el.inert));
 allowOffice=true;
 await page.goto(url);
 await page.getByText('기관 승인 확인 · 검증 기관',{exact:false}).waitFor();
 assert(!await page.locator('.layout').evaluate(el=>el.inert));
 assert(await page.isDisabled('#dual')&&await page.isChecked('#dual'));
 assert(await page.isDisabled('#publishGroups')&&!await page.isChecked('#publishGroups'));
 assert.equal(await page.inputValue('#project'),'QA05');
 assert.equal(await page.inputValue('#numberPolicy'),'generated');
 console.log('Office readiness blocks input on denial and fixes official fields on authorization');
 await page.goto('https://00ai.kr/draw/console');await page.locator('#me').getByText('총괄 관리자').waitFor();
 await page.setViewportSize({width:390,height:844});
 await page.goto('https://00ai.kr/draw/verify');assert(await page.locator('#code').isVisible());
 await page.goto('https://00ai.kr/draw/manual');assert.equal(await page.locator('article').count(),7);assert.match(await page.locator('article').last().innerText(),/발표를 멈춰야 하는 경우/);
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);
 console.log('Chrome preview, WebM capture, console and mobile verification entry passed');
}finally{await browser.close()}
