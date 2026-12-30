'use strict'
const restores=new Map(),issues=new Map(),slots=new Map()
let previewLoading=false,pending=null,serverConfig=null,latestBackup='',demoSource=false,deskPassword='',lastError='',report=null
const records=()=>({schema:'rs-backup/2',log,issues:[...issues],slots:[...slots],pending})
const findRec=id=>log.find(x=>x.id===id)
const currentIssue=r=>issues.get(r?.id)?.at(-1)
const isReal=p=>p.scope!=='test'
const identity=()=>({scope:v('scope'),org:v('org')||'모의 운영기관',project:v('project')||'TEST'})
const fmtMsg=e=>e?.message||String(e)
const errorBox=e=>{if($('pendingInfo')){$('pendingInfo').className='err';put('pendingInfo',fmtMsg(e))}put('workflow',fmtMsg(e));$('workflow').className='err';if($('dlg').open){let b=$('dialogError');if(!b){b=document.createElement('p');b.id='dialogError';b.className='err';$('dc').append(b)}b.textContent=fmtMsg(e)}else toast(fmtMsg(e))}
const workflow=t=>{if($('pendingInfo')){$('pendingInfo').className='';put('pendingInfo',t)}put('workflow',t);$('workflow').className=''}
const bridge=async (path,data)=>{
 check(WITH_SERVER,'온라인 버전에서 이용할 수 있습니다.')
 const res=await fetch('/api/draw/'+path,{cache:'no-store',redirect:'error',...(data?{method:'POST',headers:{'Content-Type':'application/json','X-Draw-Token':v('token')},body:JSON.stringify(data)}:{})})
 let result;try{result=await res.json()}catch{throw Error('서버 응답을 확인할 수 없습니다. 연결을 확인하고 같은 회차로 다시 시도하세요.')}
 check(res.ok,result.error||'발급 서버 연결을 확인하세요.')
 return result
}
function checkZipLimits(b){
 const dv=new DataView(b.buffer,b.byteOffset,b.length)
 let pos=b.length-22
 for(;pos>=0&&pos>b.length-65558;pos--)if(dv.getUint32(pos,true)===0x06054b50)break
 check(pos>=0&&dv.getUint32(pos,true)===0x06054b50,'압축 파일 헤더 오류')
 const count=dv.getUint16(pos+10,true)
 let ptr=dv.getUint32(pos+16,true),sum=0
 check(count<=10000,'압축 항목이 너무 많습니다.')
 for(let i=0;i<count;i++){
  check(ptr+46<=pos&&dv.getUint32(ptr,true)===0x02014b50,'잘못된 압축 항목')
  sum+=dv.getUint32(ptr+24,true)
  check(sum<=192*1024*1024,'압축을 푼 크기가 192MB를 초과합니다.')
  ptr+=46+dv.getUint16(ptr+28,true)+dv.getUint16(ptr+30,true)+dv.getUint16(ptr+32,true)
 }
}
function refreshScope(){
 const online=v('scope')==='online'
 show('online',online);show('disclosure',online)
 const note=online?(serverConfig?.mock?'온라인 모의 발급':'온라인 인증서 · 승인 필요'):v('scope')==='test'?'모의 추첨 · 실제 선발 효력 없음':'오프라인 · 자체 확인서 발급'
 put('scopeNote',note+'　/　'+(online?'원본 명단은 기기에서만 처리합니다.':'QR 조회를 지원하지 않습니다.'))
 $('topStatus').className='spread '+(v('scope')==='test'||(online&&serverConfig?.mock)?'test':online?'':'offline')
 if(online&&!serverConfig)bridge('config').then(c=>{
  serverConfig=c;put('serverStatus',c.mock?'개발용 모의 발급':'온라인 인증서 발급');refreshScope()
 }).catch(e=>{put('serverStatus','발급 서버에 연결할 수 없습니다.');errorBox(e)})
}
function syncSummary(){
 const policy=v('numberPolicy')
 put('policyNote',policy==='summary'?'요약 수치만 발급합니다.':policy==='generated'?'별도 코드를 생성합니다. 내부용 명단의 대응표를 확인하세요.':policy==='column'?'연결한 공개번호만 출력합니다.':!tab?'생성한 추첨 번호를 사용합니다.':mapped()&&idx('col4')?'연결한 공개번호를 사용합니다.':'공개번호를 새로 생성합니다. 내부 명단에서 대응표를 확인하세요.')
 put('draw',v('scope')==='test'?'모의 추첨 조건 확인':v('scope')==='online'?'추첨 조건 확인 및 승인 요청':'추첨 조건 확인')
 show('issuedCard',false)
}
function manualToggle(i,b){
 const r=rows[i]
 if(!b){let why=prompt('제외를 취소하는 사유를 입력하세요.');if(!why?.trim())return reviewRows();restores.set(r.id,why.trim())}
 else restores.delete(r.id)
 manual.set(r.id,b?v('reason')||'개별 제외':'');update();reviewRows()
}
$('quotaFile').onchange=async e=>{
 const f=e.target.files[0];if(!f)return
 try{
  const w=await read(f),[h,...r]=parseSheet(w.Sheets[w.SheetNames[0]]).filter(a=>a.some(Boolean))
  const heads=h.map(k=>k.replace(/\s/g,'')),find=re=>heads.findIndex(x=>re.test(x))
  const g=find(/^(그룹|그룹명|모집유형)$/),a=find(idx('method')===5?/^(배정|배정수|순번수)$/:/^(본선정|본선정수)$/),b=find(/^예비(수|선정수)?$/)
  check(a>=0&&g>=0,'그룹명과 배정 수 또는 본선정 수 열을 확인하세요.')
  const m=new Map(r.map(x=>[x[g],[number(x[a]),b===-1||idx('method')===5?0:number(x[b]||'0')]]))
  check(r.length===m.size&&m.size===groups.length&&groups.every(x=>m.has(x)),'명단과 정원표의 그룹명이 다르거나 중복됩니다.')
  qmap=m;$('allocation').selectedIndex=0;update()
 }catch(e){errorBox(e)}finally{$('quotaFile').value=''}
}
function demo(){
 if(wait)return
 $('scope').value='test';refreshScope();$('org').value='모의 운영기관';$('project').value='DEMO-950';$('title').value='모의 청년 행정체험연수 순번 배정'
 $('mode').selectedIndex=0;$('mode').onchange();$('paste').selectedIndex=1
 $('head').value=1;$('first').value=2;$('names').value=['접수번호\t성명\t그룹\t공개번호',...Array.from({length:950},(_,j)=>{let n=String(j+1).padStart(4,'0');return 'IN-'+n+'\t테스트'+n+'\t'+(j<380?'특별선발':'일반선발')+'\tP-'+n})].join('\n')
 $('numberPolicy').value='auto';$('publishGroups').checked=true;$('method').selectedIndex=0;source(1)
 $('method').selectedIndex=5;qmap.set('특별선발',[64,0]);qmap.set('일반선발',[96,0]);special()
 $('round').value=1+Math.max(0,...log.filter(l=>Draw.matchProject(l.pre,identity())).map(l=>l.pre.round))
 demoSource=true;workflow('예시가 준비되었습니다. 특별선발 64명 · 일반선발 96명')
}
function deskPlan(){
 check(plan,'명단과 추첨 조건을 확인하세요.')
 const p={...structuredClone(plan),...identity(),round:n('round',1,1000000000),internal:{},parent:'',reason:'',action:'신규 추첨',salt:Draw.hex(Draw.random(16)),groupsPublic:ck('publishGroups'),rules:'2.0'}
 ;['목적','장소','담당자','입회자','확인자','내부 의견'].forEach((k,i)=>p.internal[k]=v('internal'+i))
 p.restores=Array.from(restores).filter(([id])=>manual.get(id)==='')
 if(isReal(p)){
  check(v('org')&&v('project')&&v('title'),'실제 추첨 전에 기관, 사업 ID, 추첨 제목을 입력하세요.')
  check((p.scope==='online'&&serverConfig?.mock)||!(demoSource&&tab===1&&v('names').includes('IN-0001\t테스트0001')),'예시는 모의 추첨으로만 사용할 수 있습니다.')
 }
 const policy=v('numberPolicy')
 const col=mapped()?idx('col4')-1:-1
 if(policy==='column')check(col>=0,'공개번호 열을 지정하세요.')
 Draw.applyCodes(p,policy==='auto'?(!tab?'number':col>=0?'column':'generated'):policy,col)
 const previous=log.filter(x=>Draw.matchProject(x.pre,p))
 if(previous.length){
  const last=previous.at(-1)
  if(!isReal(p)&&p.round<=last.pre.round)p.round=last.pre.round+1
  check(p.round>last.pre.round,'이미 사용한 회차입니다. 이력에서 다시 받거나 새 회차를 지정하세요.')
  if(isReal(p)){const why=prompt('이 사업의 다음 회차를 진행하는 사유를 입력하세요.');check(why?.trim(),'회차 사유가 필요합니다.');p.reason=why.trim()}
  p.action='후속 추첨';p.parent=last.id
 }
 return p
}
async function previewHash(custom=null){
 if(wait||loading||previewLoading)return
 previewLoading=true
 try{
  check(globalThis.crypto?.subtle,'최신 Chrome 또는 Edge에서 파일을 직접 열어 주세요.')
  const p=custom||deskPlan()
  check([p.org,p.title,p.project].every(Draw.safeText)&&(!p.groupsPublic||p.q.every(x=>Draw.safeText(x[0]))),'공개할 제목·기관·사업 ID·분류명에서 연락처와 특수문자를 제거하세요.')
  if(p.scope==='online'){
   check(WITH_SERVER,'온라인 버전을 사용하세요.')
   if(!serverConfig)serverConfig=await bridge('config')
   if(!v('token')){$('token').focus();throw Error('상단에 실행자 토큰을 입력하세요. 연습은 모의 추첨을 선택하세요.')}
   check(/^[!-~]{16,256}$/.test(v('token')),'실행자 토큰 형식을 확인하세요.')
  }
  check(!isReal(p)||v('vaultPass').length>=10,'복구 암호를 10자 이상 입력하세요.')
  if(v('vaultPass'))check(v('vaultPass').length>=10,'복구 암호를 10자 이상 입력하세요.')
  check(!pending,'먼저 이전 등록 건을 이어서 진행하거나 보관하세요.')
  p.mock=p.scope==='test'||(p.scope==='online'&&serverConfig.mock)
  p.prev=log.at(-1)?.hash||'';p.no=log.length+1
  check(!p.groupsPublic||p.q.every(q=>q[0].length<=95),'공개하는 그룹명은 95자 이내로 정리하세요.')
  check(Draw.safeText(p.unit),'표시 단위에 개인정보나 특수문자를 넣을 수 없습니다.')
  await checkPDFText([p.title,p.org,p.method,p.action,p.unit,...(p.groupsPublic?p.q.map(q=>q[0]):[]),...(p.policy==='summary'?[]:p.rows.map(r=>r.code))])
  const groups=Draw.prepare(p),seals=await Draw.seal(p),ord=Draw.orderOnly(p),valid=p.rows.filter(r=>!r.x).length
  const preview=Draw.publicData({pre:p,out:[],time:new Date().toISOString()},{issued:new Date().toISOString(),version:1})
  const cols=preview.heads
  if(p.scope==='online'&&p.policy!=='summary'){
   const maxLabel=p.q.reduce((n,[s])=>Math.max(n,p.groupsPublic?Draw.enc(JSON.stringify(s)).length:24),24)
   const maxCode=p.rows.reduce((n,r)=>Math.max(n,Draw.enc(r.code).length),0)
   const upper=(maxLabel+maxCode+30)*(p.a+p.b)+Draw.enc(JSON.stringify(preview.groups)).length+4096
   check(upper<=16*1024*1024,'공개 결과가 너무 큽니다. 그룹명·공개번호를 줄이거나 요약 발급을 선택하세요.')
  }
  const title=p.mock?'모의 추첨 · 실제 선발 효력 없음':p.scope==='online'?'온라인 인증서 · 승인 요청':'오프라인 · 추첨 결과 확인서'
  dialog('추첨 조건 최종 확인','<div class="paperDemo"><small>'+title+'</small><h2>'+E(p.title)+'</h2><p>'+E(p.org+'  /  '+p.project+'  /  '+p.round+'회 · '+p.method+' · '+p.action)+'</p>'+
  '<b>등록 '+p.rows.length+' · 제외 '+(p.rows.length-valid)+' · 유효 '+valid+' · '+(ord?'배정 ':'본선정 ')+p.a+(ord?'':' · 예비 '+p.b)+'</b><p>동일 명칭 '+p.dupCount+'건 '+(p.skipDup?'제거':'유지')+' · 수동 복원 '+p.restores.length+'건</p>'+
  '<div class="scroll">'+table(['공개 구분','유효',ord?'배정':'본선정','예비'],preview.groups)+'</div>'+
  (p.policy==='summary'?'<p>공개 명단 생략</p>':'<small>별첨 예시 · 실제 추첨 전</small>'+table(cols,[ord?['유형 1',1,'P-예시']:['유형 1','본선정',1,'P-예시']])+'<p class="hint">번호 형식 예시　'+E(p.rows[0].code)+' · 공개 전용 번호인지 확인하세요.</p>')+
  '<small>입력 봉인값</small><code>'+seals.before+'</code></div>'+
  '<p>'+(p.scope==='online'?'승인 후 한 번만 실행합니다. QR 코드로 누구나 '+(p.policy==='summary'?'집계 결과':'선정된 공개번호와 집계 결과')+'를 조회할 수 있습니다.':'확정된 결과는 변경할 수 없습니다. 기기 밖의 다른 추첨은 확인할 수 없습니다.')+'</p>'+
  '<button id="execute" class="primary">'+(p.scope==='online'?'이 조건으로 승인 요청':p.mock?'모의 추첨 실행 및 결과 발급':'추첨 실행 및 결과 발급')+'</button>')
  $('execute').onclick=()=>{if(wait)return;$('dlg').close();pending={p,seals,key:crypto.randomUUID()};perform()}
 }catch(e){errorBox(e)}finally{previewLoading=false}
}
async function checkpoint(label){
 if(!v('vaultPass'))return false
 try{
  const data=await Papers.protect(records(),v('vaultPass'))
  const id=latestBackup||('기록 '+stamp(new Date().toISOString())+' · '+crypto.randomUUID().slice(0,8))
  await Papers.local('store',id,data);latestBackup=id;return true
 }catch{return false}
}
function pendingCard(){
 // Freeze the exact form associated with the registration while the approval is pending.
 for(const el of document.querySelectorAll('main > .title,main aside,article > .panel:first-child,#mode'))el.inert=!!pending
 if(!pending){html('onlineMsg','');return}
 const p=pending.p,o=pending.online
 html('onlineMsg','<p><b>'+E(p.title)+'</b> · '+E(o?'확인코드 '+o.code:'입력 확정')+'</p><p id="pendingInfo">'+(o?'승인 대기 중입니다. 승인자에게 위 확인코드를 전달하세요.':'서버 등록을 완료하지 못했습니다. 같은 조건으로 다시 시도하세요.')+'</p><button class="primary" id="resume" onclick="perform()">'+(o?'승인 확인 후 추첨 실행 및 발급':'요청 재시도')+'</button> <button onclick="pauseWork()">기록 보관 후 닫기</button>')
 show('online',true)
}
async function pauseWork(){if(await saveLog()){pending=null;latestBackup='';pendingCard();refreshScope()}}
async function perform(){
 if(wait||!pending)return
 lock(true)
 const task=pending,p=task.p,parent=findRec(p.parent)
 try{
  workflow('명단 확정 · 복구 기록 준비 중')
  check((await Draw.seal(p)).before===task.seals.before,'조건이 변경되었습니다. 다시 확인하세요.')
  if(isReal(p))check(v('vaultPass').length>=10,'복구 암호를 입력하세요.')
  if(p.prev!==(log.at(-1)?.hash||''))throw Error('이력 변경 · 실행 중지')
  let server=null
  if(p.scope==='online'){
   if(!serverConfig)serverConfig=await bridge('config')
   check(p.mock===serverConfig.mock,'발급 서버 모드 불일치')
   const groupSizes=Draw.binsFor(p,parent).map(t=>[t.bin.length,t.a+t.b])
   if(!task.online){
    if(!await checkpoint())await saveLog()
    task.online=await bridge('plan',{org:p.org,project:p.project,title:p.title,round:p.round,action:p.action,seal:task.seals.before,groups:groupSizes,requestId:task.key,disclosure:{summary:p.policy==='summary',method:p.method,orderOnly:Draw.orderOnly(p),groupsPublic:p.groupsPublic}})
    workflow('승인 대기 · 승인 후 상단에서 실행하세요.')
    if(!await checkpoint())await saveLog()
    pendingCard();$('online').scrollIntoView();return
   }
   const tries=28
   for(let i=0;i<tries;i++){
    workflow(i?'외부 난수를 확인하고 있습니다. 잠시 기다려 주세요.':'승인 상태를 확인하고 있습니다.')
    server=await bridge('run',{id:task.online.id})
    if(server.status!=='waiting')break
    if(i===tries-1)throw Error(server.message||'난수 대기 중입니다. 같은 회차로 다시 확인하세요.')
    await new Promise(r=>setTimeout(r,1800))
   }
   check(server.id===task.online.id&&['drawn','issued'].includes(server.status)&&await DrawTrust.check(server,serverConfig)&&Draw.same(server.groups,groupSizes),'서명 또는 등록 상태 불일치 · 발급 보류')
  }else if(isReal(p)){
   const key='draw-lock-'+await Draw.digest([p.org,p.project,p.round,p.action])
   const enter=async()=>{try{check(!localStorage.getItem(key),'이 기기에서 실행한 회차입니다. 이력 복구를 이용하세요.');localStorage.setItem(key,task.key)}catch(e){if(e.message.startsWith('이 기기'))throw e;if(!confirm('이 브라우저에서 중복 방지 기록을 저장할 수 없습니다. 한 창에서만 진행하시겠습니까?'))throw Error('실행 중단')}}
   if(navigator.locks)await navigator.locks.request(key,enter);else await enter()
  }
  if(server?.status==='issued'){
   const existing=await bridge('record/'+server.code)
   check(existing.issues?.length&&await DrawTrust.status(existing,serverConfig),'기존 발급 이력 불일치')
   const prev=existing.issues.at(-1).manifest
   const rec=await Draw.run(p,parent,server)
   const slot=Papers.newIssue(rec,{...prev,firstIssued:existing.issues[0].manifest.issued},p.org,'기존 발급 이력에서 재생성')
   log.push(rec);dirty=true;pending=null;pendingCard();slots.set(rec.id,slot);lastError='이미 발급된 회차입니다. 이전 백업에서 원본을 복구하거나 새 버전으로 재생성하세요.'
   await checkpoint();historyList();openLog(log.length-1);return
  }
  const rec=await Draw.run(p,parent,server)
  log.push(rec);dirty=true;pending=null;pendingCard()
  slots.set(rec.id,Papers.newIssue(rec));workflow('추첨 완료 · 원본 보관 중')
  if(v('vaultPass')&&!await checkpoint()&&isReal(p))await saveLog()
  await issueCurrent(rec)
 }catch(e){
  if(p.scope==='online'&&pending)pendingCard();else pending=null
  errorBox(e)
 }finally{lock(false)}
}
async function issueCurrent(rec){
 const slot=slots.get(rec.id)
 if(!slot)return
 try{
  workflow('추첨 완료 · PDF와 엑셀 생성 중')
  const a=await Papers.issue(rec,slot,async (manifest,publicResult)=>{
   const s=await bridge('issue',{id:rec.id,manifest,publicResult,reason:slot.reason?'문서 정정 '+slot.version+'차':''})
   const cfg=serverConfig||await bridge('config')
   check(await DrawTrust.signed(s,cfg)&&s.manifest.id===rec.id&&s.manifest.seal===rec.before&&s.manifest.publicHash===await Draw.digest(publicResult),'공개 결과 또는 발급 서명이 일치하지 않습니다.')
   return s
  })
  issues.set(rec.id,[...(issues.get(rec.id)||[]),a]);slots.delete(rec.id)
  const persisted=await checkpoint()
  workflow(persisted?'발급 완료 · 이 기기에 암호화 저장됨':'발급 완료 · 창을 닫기 전에 암호화 백업을 받으세요.')
  lastError=''
 }catch(e){lastError=fmtMsg(e);workflow('결과 확정 · 문서 미발급. 같은 결과로 다시 생성할 수 있습니다.')}
 historyList();openLog(log.indexOf(rec))
}
async function retryIssue(){
 if(wait||!cur)return
 lock(true);try{await issueCurrent(cur)}finally{lock(false)}
}
function correction(){
 const r=cur,a=currentIssue(r)
 dialog('문서 정정 발급','<p>추첨 결과와 실행 일시는 바뀌지 않습니다. 새 문서 번호를 부여합니다.</p><label>발급기관 표기<input id="correctOrg" value="'+E(a.org)+'" maxlength="64" '+(r.server?'readonly':'')+'></label><label>사유<input id="correctReason" maxlength="120"></label><button id="correctGo" class="primary">새 버전 발급</button>')
 $('correctGo').onclick=async()=>{
 if(wait||slots.has(r.id))return errorBox('진행 중인 문서 생성을 먼저 마치세요.')
 try{await checkPDFText([v('correctOrg')])}catch(e){return errorBox(e)}
 if(!v('correctReason')||!Draw.safeText(v('correctOrg')))return errorBox('기관과 정정 사유를 확인하세요.')
 slots.set(r.id,Papers.newIssue(r,a,v('correctOrg'),v('correctReason')));$('dlg').close();await checkpoint();retryIssue()}
}
