// Run from the repository root. All requests are local fixtures in a disposable DB.
import {chromium} from '/tmp/drawqa/node_modules/playwright-core/index.mjs';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {drawRules} from '../../portal/worker/draw/rules.mjs';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import assert from 'node:assert/strict';
const root=process.cwd(),read=name=>readFileSync(root+'/apps/portal/worker/draw/'+name,'utf8');
const {gate}=await import(root+'/apps/portal/worker/draw/gate.mjs');
const {session,principalId}=await import(root+'/apps/portal/worker/draw/account.mjs');
const sql=new DatabaseSync(':memory:');
sql.exec(readFileSync('apps/draw/login/schema.sql','utf8'));
const stmt=(q,...args)=>{
 const s=sql.prepare(q);
 return {bind:(...a)=>stmt(q,...a),first:()=>s.get(...args),all:()=>({results:s.all(...args)}),run:()=>({meta:s.run(...args)})};
};
const db={prepare:stmt,batch:queries=>{
 sql.exec('BEGIN');try{const result=queries.map(q=>q.run());sql.exec('COMMIT');return result}catch(e){sql.exec('ROLLBACK');throw e}
}},env={DRAW_LEGACY_FIXTURES:()=>true,DRAW_LOGIN:db};
const origin='https://00ai.kr';
const who={};
for(const [i,key] of ['manager','reviewer','operator','next'].entries()){
 const token=String(i+1).repeat(64);
 const hash=createHash('sha256').update(token).digest('hex');
 const actor=await principalId(db,key+'@korea.kr');
 who[key]={actor,cookie:'__Host-draw_session='+token};
 stmt('INSERT INTO draw_logins VALUES(?,?,?)',hash,'a•••@korea.kr',Date.now()+900000).run();
 stmt('INSERT INTO draw_session_actors VALUES(?,?)',hash,actor).run();
 if(key==='manager'){
  const u=await session(new Request(origin,{headers:{Cookie:who[key].cookie}}),env);
  stmt('UPDATE draw_session_actors SET actor=? WHERE actor=?',u.approver,actor).run();
 }else stmt('INSERT INTO draw_members VALUES(?,?,?,?,?)',actor,'사례기관','사례부서',key==='reviewer'?key:'operator',Date.now()).run();
}
let role='manager';
const {digest}=drawRules();
const serviceCalls=[];
function connectFixtures(){
 env.DRAW_TIER='agency';env.DRAW_ENVIRONMENT_ID='4'.repeat(64);
 for(const purpose of ['AUTHORITY','CLOSE','ANCHOR']){
  const pair=generateKeyPairSync('ed25519');
  env['DRAW_'+purpose+'_PUBLIC_KEY']=pair.publicKey.export({type:'spki',format:'der'}).toString('base64');
  env['DRAW_'+purpose]={fetch:async req=>{
   const {service,challenge,hash,input}=await req.json();
   assert.equal(await digest(input),hash);assert.equal(service,purpose);
   assert(['probe','enroll','staff-check'].includes(input.purpose));
   assert(!JSON.stringify(input).includes('@'));
   serviceCalls.push([service,input.purpose]);
   const at=Date.now(),body={service,challenge,hash,ok:true,at,expires:at+60000,environment:env.DRAW_ENVIRONMENT_ID,
    probe:input.purpose==='probe',enrollment:input.purpose==='enroll'};
   if(input.purpose==='staff-check')Object.assign(body,{...input,staffCheck:true,mfa:true,active:true,until:at+60000});
   const msg=await digest(['00DRAW/authority/v5',body]);
   return Response.json({body,signature:sign(null,Buffer.from(msg),pair.privateKey).toString('base64')});
  }};
 }
}
const browser=await chromium.launch({...(process.env.DRAW_CHROME?{executablePath:process.env.DRAW_CHROME}:{channel:'chrome'}),args:['--no-sandbox']});
const page=await browser.newPage({viewport:{width:390,height:844}});
page.setDefaultTimeout(12000);
const errors=[];
page.on('pageerror',e=>{errors.push(e.message);console.log(e.message)});
page.on('dialog',async d=>{if(d.type()==='prompt'){await d.accept(d.message().includes('사유 번호')?'1':'next@korea.kr')}else await d.accept()});
await page.route('**/*',async route=>{
 const req=route.request(),path=new URL(req.url()).pathname;
 if(path.startsWith('/api/')){
   const res=await gate(new Request(req.url(),{method:req.method(),headers:{Origin:origin,'Content-Type':'application/json',Cookie:who[role].cookie},body:req.postData()}),env);
   if(!res.ok)console.log('ERROR',res.status,await res.clone().text());
   return route.fulfill({status:res.status,contentType:'application/json',body:await res.text()});
 }
 if(path==='/draw/console')return route.fulfill({contentType:'text/html; charset=utf-8',body:read('console.html')});
 if(path==='/draw/rules.js')return route.fulfill({contentType:'text/javascript',body:read('rules.mjs').replace('export function drawRules','function drawRules')+'\nglobalThis.DrawRules=drawRules();'});
 if(path.startsWith('/draw/')&&path.endsWith('.js'))return route.fulfill({contentType:'text/javascript',body:readFileSync('apps/portal/public'+path)});
 return route.abort();
});
try{
 await page.goto(origin+'/draw/console');
 await page.locator('#me').getByText('총괄 관리자').waitFor();
 await page.locator('#agencyState').getByText('공식 사업 보류',{exact:false}).waitFor();
 assert(await page.isHidden('#agencyEnroll'));
 assert(await page.isDisabled('#agencyProbe'));
 assert(await page.isDisabled('#agencyPolicy'));
 assert(await page.isDisabled('#registerSubmit'));
 await page.getByText('기관 서명 담당자 최초 등록').click();
 const initialFile=page.waitForEvent('download');await page.click('#agencyId');
 const item=JSON.parse(readFileSync(await (await initialFile).path(),'utf8'));
 assert.equal(item.schema,'00draw-account-reference/1');
 assert.deepEqual(Object.keys(item).sort(),['actor','at','schema']);
 connectFixtures();
 const anchor=env.DRAW_ANCHOR,close=env.DRAW_CLOSE;
 delete env.DRAW_ANCHOR;delete env.DRAW_CLOSE;
 await page.click('#agencyRefresh');
 await page.locator('#agencyEnroll').waitFor({state:'visible'});
 assert(await page.isDisabled('#agencyPolicy')&&await page.isDisabled('#registerSubmit'));
 env.DRAW_ANCHOR=anchor;env.DRAW_CLOSE=close;
 await page.click('#agencyRefresh');
 await page.locator('#agencyState').getByText('기본 연동 설정 확인',{exact:false}).waitFor();
 assert.equal(await page.locator('#agencyChecks').getByText('설정됨 · 점검 전').count(),3);
 assert.equal(serviceCalls.length,0);
 await page.click('#agencyProbe');
 await page.locator('#agencyProbeStatus').getByText('서명 응답을 확인했습니다.',{exact:false}).waitFor();
 assert.equal(await page.locator('#agencyChecks').getByText('서명 응답 확인').count(),3);
 assert.equal(serviceCalls.length,3);
 await page.getByText('사업 등록 및 사전 검토').click();
 for(const [key,value] of Object.entries({notice:'공고 123',url:'https://example.org/schedule',deadline:'2026-01-01T11:30',org:'사례기관',dept:'사례부서',project:'사례-01',review:'결재-1'}))await page.fill('#register [name="'+key+'"]',value);
 await page.check('#register [name=preflight]');
 await page.check('#register [name=witness]');
 assert(await page.isDisabled('#agencyPolicy'));
 await page.uncheck('#register [name=witness]');
 const policyFile=page.waitForEvent('download');await page.click('#agencyPolicy');
 const policy=JSON.parse(readFileSync(await (await policyFile).path(),'utf8'));
 assert.equal(policy.schema,'00draw-policy/1');
 assert.equal(policy.hash,await digest(policy.scope));
 assert.equal(policy.scope.notice.deadline,'2026-01-01T02:30:00.000Z');
 assert.equal(stmt('SELECT count(*) AS n FROM draw_projects').first().n,0);
 assert.equal(await page.inputValue('#register [name=notice]'),'공고 123');
 await page.click('#registerSubmit');
 await page.getByText('저장했습니다.').waitFor();
 assert.equal(stmt('SELECT deadline FROM draw_notices').first().deadline,'2026-01-01T02:30:00.000Z');
 const ref=stmt('SELECT ref FROM draw_projects').first().ref;
 stmt('INSERT INTO draw_rounds(ref,round,org,project,dept,owner,dual,rate,request,seal,prior,reason,id,code,status,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',ref,1,'사례기관','사례-01','사례부서',who.operator.actor,1,99000,crypto.randomUUID(),'a'.repeat(64),'','최초',crypto.randomUUID(),'100000000000000000','pending',Date.now()).run();
 await page.reload();
 await page.getByText('인계 요청',{exact:true}).click();
 await page.getByText('요청 취소',{exact:true}).waitFor();
 role='reviewer';await page.reload();await page.getByText('대조 후 인계 승인').click();
 await page.getByText('인계를 승인했습니다.',{exact:false}).waitFor();
 assert.equal(stmt('SELECT status FROM draw_transfers').first().status,'accepted');
 await page.selectOption('#contract','monthly');
 await page.fill('#monthly','20000');await page.locator('#months input').first().check();
 await page.getByText('20,000원').waitFor();
 const download=page.waitForEvent('download');await page.click('#export');
 const json=JSON.parse(readFileSync(await (await download).path(),'utf-8'));
 assert.equal(json.transfers[0].status,'accepted');
 assert.equal(json.events.length,3);
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 assert.equal(await page.getByText('검토 후 승인').count(),0);
 await page.getByText('다른 승인자의 검토 필요').waitFor();
 role='next';await page.reload();await page.locator('#me').getByText('실행자',{exact:false}).waitFor();
 assert(await page.isHidden('#agencyProbe'));
 await page.fill('#agencyEmail','no@invalid.test');await page.click('#agencyDownload');
 assert.equal(await page.inputValue('#agencyEmail'),'');
 assert.equal(serviceCalls.length,3);
 await page.fill('#agencyEmail','next@korea.kr');
 const enrollFile=page.waitForEvent('download');await page.click('#agencyDownload');
 const enrolled=JSON.parse(readFileSync(await (await enrollFile).path(),'utf8'));
 assert.equal(enrolled.schema,'00draw-enrollment/1');
 assert.equal(enrolled.input.actor,who.next.actor);
 assert.equal(enrolled.input.role,'operator');
 assert(!JSON.stringify(enrolled).includes('@korea.kr'));
 assert.equal(await page.inputValue('#agencyEmail'),'');
 assert(!(await page.innerText('#agency')).includes(who.next.actor));
 assert(!await page.evaluate(()=>localStorage.length||sessionStorage.length));
 assert.deepEqual(serviceCalls.at(-1),['AUTHORITY','enroll']);
 await page.click('#agencyCheck');
 await page.locator('#agencyEnrollStatus').getByText('한국시간',{exact:false}).waitFor();
 assert.deepEqual(serviceCalls.at(-1),['AUTHORITY','staff-check']);
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 console.log('Agency panel on mobile: blocked configuration, signed probe, private enrollment, policy download, separate registration passed');
 await page.getByText('인계 · 분리 승인').waitFor();
 await page.setViewportSize({width:1360,height:940});
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 assert.deepEqual(errors,[]);
 console.log('Chrome management mobile registration, handover, review, archive download and monthly budget OK');
}finally{await browser.close()}
