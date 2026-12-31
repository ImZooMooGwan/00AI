// Run from the repository root with the same Playwright installation as screens.mjs.
// All network traffic is intercepted. Each service uses a disposable in-memory DB.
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
page.on('pageerror',e=>errors.push(e.message));
page.on('dialog',d=>d.accept());
const desk=templates({frame:worker('frame.html'),publicPage:worker('public.html'),css:worker('base.css')+worker('ui.css'),issuer:'https://draw-verify.hayahoyeho.chatgpt.site'});
await page.route('**/*',async route=>{
 const req=route.request(),path=new URL(req.url()).pathname;
 if(path.startsWith('/api/')){
  const payload=req.postData();
  if(/동명|신청 철회|비공개|내부 근거|오전|오후/.test(payload||''))errors.push('Unexpected private data in '+path);
  const res=await services(req.url(),req.method(),payload);
  return route.fulfill({status:res.status,headers:{'Access-Control-Allow-Origin':'https://00ai.kr','Content-Type':'application/json'},body:await res.text()});
 }
 if(path.startsWith('/draw/verify/'))return route.fulfill({contentType:'text/html; charset=utf-8',body:worker('public.html')});
 if(path==='/draw/work')return route.fulfill({contentType:'text/html; charset=utf-8',body:desk(path,'T•••@korea.kr')});
 if(path==='/draw/rules.js')return route.fulfill({contentType:'text/javascript',body:worker('rules.mjs').replace('export function drawRules','function drawRules')+'\nglobalThis.DrawRules=drawRules();'});
 if(path.startsWith('/draw/')&&path.endsWith('.js'))return route.fulfill({contentType:'text/javascript',body:readFileSync('apps/portal/public'+path)});
 return route.fulfill({status:404,body:''});
});
try{
 page.setDefaultTimeout(15000);
 await page.goto('https://00ai.kr/draw/work');
 for(const [id,v] of Object.entries({org:'검증 기관',project:'QA-LEDGER',title:'신청 내역 검증',vaultPass:'fixture-only-012345'})){
  await page.locator('#'+id).fill(v);
 }
 await page.click('#tabs button:nth-child(3)');
 const file=(name,text)=>({name,mimeType:'text/csv',buffer:Buffer.from(text)});
 const work='접수번호,성명,제외 여부,1지망,2지망\n비공개1001,동명,,오전,오후\n비공개1002,동명,,오전,오후\n비공개1003,예시,,오후,오전\n비공개1004,철회,Y,,';
 const ledger='접수번호,상태,사유\n비공개1001,유효,\n비공개1002,유효,\n비공개1003,유효,\n비공개1004,철회,내부 근거';
 const load=async(id,data)=>{
  await page.setInputFiles('#'+id,file(id+'.csv',data));
  await page.waitForFunction(()=>!loading);
 };
 await load('upload',work);
 await page.click('#ledgerPanel summary');
 await load('ledgerFile',work);
 assert(await page.isDisabled('#draw'));
 await load('ledgerFile',ledger);
 await page.check('#ledgerConfirm');
 await page.selectOption('#method',{index:2});
 await page.click('#prefsPanel summary');
 await page.selectOption('#preferenceMode','choice');
 await page.fill('#capacities','오전, 1\n오후, 1');
 await page.check('#preferenceConfirm');
 assert(await page.evaluate(()=>plan.ledger.counts.eligible===3&&plan.rows.length===4));
 await page.fill('#exclude','비공개1002');
 assert(await page.evaluate(()=>!plan&&differences.length===1));
 assert(await page.isDisabled('#draw'));
 await page.fill('#exclude','');
 assert(await page.evaluate(()=>plan.ledger.counts.eligible===3&&plan.rows.length===4));
 await page.check('#preflight');await page.check('#dataCheck');
 await page.evaluate(()=>previewHash());
 assert(await page.locator('#execute').count(),await page.locator('#workflow').textContent());
 await page.click('#execute');
 await page.click('#selfApprove');
 await page.waitForFunction(()=>document.querySelector('#selfApprove')===null);
 await page.click('#resume');
 await page.waitForSelector('#resultURL',{timeout:30000}).catch(async e=>{console.log('issue status',await page.locator('#workflow').textContent());throw e});
 const target=await page.locator('#resultURL').getAttribute('href');
 const download=async selector=>{
  const [item]=await Promise.all([page.waitForEvent('download'),page.click(selector)]);
  return readFileSync(await item.path());
 };
 for(const selector of ['#ledgerBook','#preferenceBook'])assert.equal((await download(selector)).subarray(0,2).toString(),'PK');
 await page.click('#recheckLedger');
 await page.setInputFiles('#ledgerOriginal',file('close.csv',ledger));
 await page.waitForFunction(()=>document.querySelector('#ledgerVerdict').textContent.includes('원본 파일과 항목 일치'));
 await page.setInputFiles('#ledgerOriginal',file('other.csv',ledger.replace('내부 근거','사유 변경')));
 await page.waitForFunction(()=>document.querySelector('#ledgerVerdict').textContent.includes('불일치'));
 await page.click('#dlg .close');
 await page.click('#receiptIssue');
 await page.fill('#privateKeyInput','비공개1004');
 await page.check('#identityChecked');
 await page.click('#createReceipt');
 await page.waitForFunction(()=>document.querySelector('#dialogError')?.textContent.includes('포함되지 않았습니다'));
 await page.fill('#privateKeyInput','비공개1002');
 assert(!await page.isChecked('#identityChecked'));
 await page.check('#identityChecked');
 const receipt=await download('#createReceipt');
 const data=JSON.parse(receipt);
 assert.equal(data.schema,'00DRAW/inclusion/1');
 assert(!/비공개|동명|내부 근거|오전|오후/.test(receipt.toString()));
 await page.setViewportSize({width:390,height:844});
 await page.goto(target);
 await page.waitForFunction(()=>document.querySelector('#proofState')?.textContent.includes('순위 일치'));
 await page.setInputFiles('#receiptFile',{name:'receipt.json',mimeType:'application/json',buffer:receipt});
 await page.waitForFunction(()=>document.querySelector('#receiptState').textContent.includes('포함되어 있습니다'));
 assert((await page.locator('#receiptState').textContent()).includes(data.ticket));
 assert.deepEqual(errors,[]);
 console.log('Private ledger, original comparison, preference export and mobile membership check passed');
}finally{await browser.close()}
