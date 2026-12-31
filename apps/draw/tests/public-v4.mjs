// Run with Node 24 after installing playwright-core as in screens.mjs.
// A temporary signing key and intercepted network isolate every browser request.
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {chromium} from '/tmp/drawqa/node_modules/playwright-core/index.mjs';
import {BASE,clock,finishDraw,issueEntry,sha,signatureService,signedRecord} from '../registry/core.mjs';
import {prepareEvidence} from '../../portal/worker/draw/evidence.mjs';
import {drawRules} from '../../portal/worker/draw/rules.mjs';

import '../../portal/public/draw/assets/ledger.js';
import '../../portal/public/draw/assets/engine.js';
import '../../portal/public/draw/assets/qr.js';
const rules=globalThis.DrawRules=drawRules();
const {privateKey,publicKey}=generateKeyPairSync('ed25519');
const keys=await signatureService({
  DRAW_SIGNING_KEY:privateKey.export({type:'pkcs8',format:'der'}).toString('base64'),
  DRAW_PUBLIC_KEY:publicKey.export({type:'spki',format:'der'}).toString('base64')
});
const code='1234567890ABCDEF12',id=crypto.randomUUID(),count=22000;
const rows=Array.from({length:count},(_,i)=>({id:'접수-'+i,g:'',x:'',data:[],name:'합성',code:'TEST-'+String(i+1)}));
const register=[['접수번호','상태','사유'],...rows.map(r=>[r.id,'유효',''])];
const ledger=DrawLedger.readLedger(register,await Draw.digest(register));
ledger.counts=DrawLedger.compare(ledger.entries,rows).counts;
const salt=Draw.hex(Draw.random(16)),commitment=await rules.digest(['00DRAW/local-close/v1',salt,ledger.digest]);
const policy={managed:false,dual:false,prior:'',key:'',reason:'최초',register:await rules.digest(['00DRAW/close/v1',commitment,count,count,0,0,0])};
const method='일반 · 본선정 및 예비선정';
const info={org:'검증 기관',project:'QA01',round:1,title:'합성 자료 검증',action:'신규 추첨'};
const p={...info,ledger,rows,columns:[0],sourceDigest:'1'.repeat(64),scope:'online',guard:policy,m:0,a:2,b:1,q:[],unit:'명',
 method,rules:'3.0',policy:'generated',groupsPublic:false,salt};
DrawLedger.validate(p);
p.layoutHash=await Draw.digest(await rules.create(Draw,p));
const {before:seal}=await Draw.seal(p);
const plan={...info,id,code,mock:false,url:BASE+'/verify/'+code,seal,groups:[[count,3]],disclosure:{groupsPublic:false,method,orderOnly:false,summary:false}};
const chainHash='c'.repeat(64);
const receipt=await keys.seal({...plan,beaconRound:42,chainHash,registered:clock()});
const d=await finishDraw({...plan,receipt},{round:42,chainHash,randomness:'a'.repeat(64)},keys);
const rec=await Draw.run(p,null,d);
const proof=await rules.packageProof(Draw,p,null,rec);
const pub=Draw.publicData(rec,{number:'TEST',issued:clock(),version:1});
const publicResult={method,summary:false,orderOnly:false,counts:pub.counts,groups:pub.groups,heads:pub.heads,rows:pub.rows};
const prefix='RS-'+d.time.slice(0,10).replaceAll('-','')+'-'+id.replaceAll('-','').slice(0,12).toUpperCase()+'-V';
const issues=[];
for(let v=1;v<=2;v++){
  const number=prefix+v;
  const manifest={number,issued:clock(),pdf:await sha('doc'+v),xlsx:await sha('xls'+v),pdfName:number+'.pdf',xlsxName:number+'.xlsx',pdfBytes:4,xlsxBytes:4};
  issues.push(await issueEntry(d,{manifest,publicResult},keys));
  Object.assign(d,{status:'issued',number,version:v});
}
const issued=await signedRecord(d,issues,[],publicResult,keys);
const revoked=await signedRecord({...d,status:'revoked'},issues,[{at:clock(),kind:'revoked'}],publicResult,keys);
const i=rows.findIndex((_,i)=>!d.indices[0].includes(i));
const slip=await DrawLedger.receipt(rec,rows[i].id);
assert(!JSON.stringify([slip,proof,issued]).includes('접수-'));
const prepared=await prepareEvidence((sql,code,digest,part,content)=>({code,digest,part,content}),code,proof);
const {chunks}=JSON.parse(prepared.index);
assert(chunks.bytes>=1450000&&chunks.count>=2);
const parts=prepared.tasks.map((v,i)=>{
  assert(v.code===code&&v.digest===chunks.digest&&v.part===i);
  return v.content;
});
const meta={rounds:[{round:1,code,status:'issued',reason:'최초'}],prior:'',dual:false};
const worker=name=>readFileSync(new URL('../../portal/worker/draw/'+name,import.meta.url),'utf8');
const browser=await chromium.launch({...(process.env.DRAW_CHROME?{executablePath:process.env.DRAW_CHROME}:{channel:'chrome'}),args:['--no-sandbox']});
try{
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const errors=[],requests=[];
  const boardId='4'.repeat(64);
  let record=issued,mode='chunks';
  page.setDefaultTimeout(8000);
  page.on('pageerror',err=>errors.push(err.message));
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname;
    requests.push(req.url());
    assert.equal(req.method(),'GET');
    const send=json=>route.fulfill({json,headers:{'Access-Control-Allow-Origin':'https://00ai.kr'}});
    if(path==='/draw/verify')return route.fulfill({contentType:'text/html; charset=utf-8',body:worker('public.html')});
    if(path==='/api/draw-login/secure/board'){
      const before=url.searchParams.get('after')==='0';
      return send({id:boardId,url:'https://agency.invalid/notice',appealUntil:'2027-01-02T04:00:00.000Z',
        more:before,items:[{seq:before?1:2,round:1,at:Date.now(),attempt:'ddffaabb',seal:'a'.repeat(64),
        kind:before?'held':'issued',reference:before?null:'c'.repeat(64),code,number:prefix+2}]});
    }
    if(path==='/api/config')return send(keys.cfg);
    if(path==='/api/record/'+code)return send(record);
    if(path==='/api/draw-login/secure/evidence'){
      if(mode==='legacy')return send({legacy:true});
      if(mode==='direct')return send({...meta,proof});
      if(url.searchParams.has('part')){
        const part=Number(url.searchParams.get('part'));
        return send({part,text:mode==='corrupt'&&!part?parts[0].replace('layout','lAyout'):parts[part]});
      }
      return send({...meta,chunks});
    }
    if(path==='/draw/verify/'+code)return route.fulfill({contentType:'text/html; charset=utf-8',body:worker('public.html')});
    if(path==='/draw/rules.js')return route.fulfill({contentType:'text/javascript',body:worker('rules.mjs').replace('export function drawRules','function drawRules')+'\nglobalThis.DrawRules=drawRules();'});
    if(/^\/draw\/[\w-]+\.js$/.test(path))return route.fulfill({contentType:'text/javascript',body:readFileSync(new URL('../../portal/public'+path,import.meta.url))});
    return route.fulfill({status:404,body:''});
  });
  const open=async(version=2)=>page.goto('https://00ai.kr/draw/verify/'+code+'?number='+prefix+version);
  const expect=async(id,txt)=>page.waitForFunction(([id,txt])=>document.getElementById(id).textContent===txt,[id,txt]);
  const offer=(id,data,name='test.json')=>page.locator('#'+id).setInputFiles({name,mimeType:name.endsWith('json')?'application/json':'application/pdf',buffer:Buffer.from(typeof data==='string'?data:JSON.stringify(data))});
  await open();
  await expect('replayState','순위 일치');
  await expect('documentState','현재 유효');
  await expect('originalState','미확인');
  await expect('personalState','확인서 필요');
  assert.equal(requests.filter(x=>x.includes('&part=')).length,chunks.count);
  for(const width of [320,390,1100]){
    await page.setViewportSize({width,height:844});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await page.setViewportSize({width:390,height:844});
  const n=requests.length;
  await offer('receiptFile',slip);
  await expect('personalState','확인서 번호 포함');
  assert((await page.textContent('#receiptState')).includes(slip.ticket));
  await page.click('#receiptClear');
  await expect('personalState','확인서 필요');
  assert(!(await page.textContent('#receiptState')).includes(slip.ticket));
  await offer('receiptFile',{...slip,code:'FFFFFFFFFFFFFFFFFF'});
  await expect('personalState','대조 불가');
  await page.click('#receiptClear');
  await offer('receiptFile',{...slip,nonce:'c'.repeat(64)});
  await expect('personalState','대조 불가');
  assert.equal(requests.length,n,'Receipt must not generate any network requests');
  await page.fill('#findNumber',slip.ticket+'-missing');
  assert((await page.textContent('#listSize')).includes('접수처에 확인'));
  await offer('file','doc2','source.pdf');
  await expect('originalState','파일 일치');
  await offer('file','other','altered.pdf');
  await expect('originalState','파일 불일치');
  await page.selectOption('#number','0');
  await expect('originalState','미확인');
  mode='corrupt';
  await open();
  await expect('replayState','재현 미완료');
  assert(await page.isDisabled('#receiptFile'));
  await offer('proofFile',{record:issued,proof},'proof.json');
  await expect('replayState','순위 일치');
  await offer('proofFile',{record:issued,proof:{...proof,config:'a'.repeat(64)}},'bad.json');
  await expect('replayState','재현 미완료');
  assert(await page.isDisabled('#receiptFile'));
  assert(!await page.isVisible('#saveProof'));
  mode='direct';
  await open(1);
  await expect('documentState','정정 전 문서');
  await expect('replayState','순위 일치');
  assert(await page.isDisabled('#receiptFile'));
  assert(!await page.isVisible('#results'));
  await offer('file','doc1','prior.pdf');
  await expect('originalState','파일 일치');
  assert((await page.textContent('#match')).includes('유효한 문서가 아닙니다'));
  record=revoked;
  await open();
  await expect('documentState','취소됨');
  await expect('replayState','순위 일치');
  assert(await page.isDisabled('#receiptFile'));
  assert(!await page.isVisible('#results'));
  record=issued;
  mode='legacy';
  await open();
  await expect('replayState','이전 발급분');
  await expect('documentState','현재 유효');
  assert(await page.isDisabled('#receiptFile'));
  record={...issued,seal:'c'.repeat(64)};
  await open();
  await page.waitForFunction(()=>document.querySelector('#msg').classList.contains('bad'));
  assert(!await page.isVisible('#card'));
  await page.goto('https://00ai.kr/draw/verify?board='+boardId);
  await page.getByRole('status').filter({hasText:'1건 표시'}).waitFor();
  assert.match(await page.textContent('#boardItems'),/확인 중단.*기록 대기/);
  assert.match(await page.textContent('#appeal'),/접수하지 않습니다.*2027/);
  assert.equal(await page.getByRole('link',{name:'원공고와 접수처 확인'}).getAttribute('href'),'https://agency.invalid/notice');
  await page.getByRole('button',{name:'다음 기록 더 보기'}).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('status').filter({hasText:'2건 표시'}).waitFor();
  assert.equal(await page.getByRole('link',{name:'발급 상태 보기'}).getAttribute('href'),'/draw/verify/'+code+'?number='+prefix+2);
  assert(await page.isHidden('#boardMore'));
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.goto('https://00ai.kr/draw/verify?board=invalid');
  await page.getByRole('status').filter({hasText:'다시 시도'}).waitFor();
  assert.deepEqual(errors,[]);
  console.log('390px public board, ARIA statuses, keyboard paging, appeal, held attempts, issued link and errors passed');
  console.log(count+' synthetic applicants, '+chunks.bytes+' bytes in '+chunks.count+' parts: mobile QR, signed statuses, local inclusion, document comparison, chunk validation and recovery passed');
}finally{await browser.close();}
