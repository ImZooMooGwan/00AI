import {chromium} from '/tmp/drawqa/node_modules/playwright-core/index.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {templates} from '../../portal/worker/draw/templates.mjs';
const worker=name=>readFileSync('apps/portal/worker/draw/'+name,'utf8');
const browser=await chromium.launch({channel:'chrome',args:['--no-sandbox']});
const page=await browser.newPage();
const errors=[];
page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
const desk=templates({frame:worker('frame.html'),publicPage:worker('public.html'),css:worker('base.css')+worker('ui.css'),issuer:'https://draw-verify.hayahoyeho.chatgpt.site'});
await page.route('**/*',async route=>{
 const path=new URL(route.request().url()).pathname;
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
 for(const [id,v] of Object.entries({org:'검증 기관',project:'QA01',title:'승인 요청 테스트',vaultPass:'fixture-only-012345'}))await page.locator('#'+id).fill(v);
 await page.check('#preflight');await page.check('#dataCheck');
 await page.evaluate(()=>previewHash());
 console.log('preview',await page.locator('#workflow').textContent(),await page.locator('#error').textContent());
 assert(await page.locator('#execute').count());
 assert(await page.evaluate(async()=>{DrawCapture.start({code:'000000000000000000',id:'fixture'},'a'.repeat(64));DrawCapture.mark({status:'drawn',receipt:{data:{beaconRound:42}}});await DrawCapture.finish();return !!DrawCapture.get('fixture')?.hash}));
 await page.goto('https://00ai.kr/draw/console');await page.locator('#me').getByText('총괄 관리자').waitFor();
 await page.setViewportSize({width:390,height:844});
 await page.goto('https://00ai.kr/draw/verify');assert(await page.locator('#code').isVisible());
 await page.goto('https://00ai.kr/draw/manual');assert.equal(await page.locator('article').count(),4);
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);
 console.log('Chrome preview, WebM capture, console and mobile verification entry passed');
}finally{await browser.close()}
