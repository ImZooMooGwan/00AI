'use strict'
const restores=new Map(),issues=new Map(),slots=new Map()
let previewLoading=false,pending=null,serverConfig=null,latestBackup='',deskPassword='',lastError='',report=null
// The previous hash stays sealed even if that round belongs to another project.
let chainStart='',checkpointSeal=''
const backupParents=new Map()
const records=()=>({schema:'rs-backup/3',log,issues:[...issues],slots:[...slots],pending,chainStart,parents:[...backupParents]})
const findRec=id=>log.find(x=>x.id===id)||backupParents.get(id)
const currentIssue=r=>issues.get(r?.id)?.at(-1)
const identity=()=>({scope:'online',org:v('org'),project:v('project')})
const liveRecord=r=>!!(r?.server&&!r.server.mock&&!r.pre.mock&&r.pre.scope==='online')
const fmtMsg=e=>e?.message||String(e)
const errorBox=e=>{if($('pendingInfo')){$('pendingInfo').className='err';put('pendingInfo',fmtMsg(e))}put('workflow',fmtMsg(e));$('workflow').className='err';if($('dlg').open){let b=$('dialogError');if(!b){b=document.createElement('p');b.id='dialogError';b.className='err';$('dc').append(b)}b.textContent=fmtMsg(e)}else toast(fmtMsg(e))}
const workflow=t=>{if($('pendingInfo')){$('pendingInfo').className='';put('pendingInfo',t)}put('workflow',t);$('workflow').className=''}
const bridge=async (path,data)=>{
 check(WITH_SERVER,'온라인 버전에서 이용할 수 있습니다.')
 const res=await drawRequest(path,{cache:'no-store',redirect:'error',...(data?{method:'POST',body:JSON.stringify(data)}:{})})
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
async function refreshScope(){
 show('disclosure',true)
 try{
  serverConfig=serverConfig||await bridge('config')
  check(serverConfig.mock===false,'온라인 발급 설정을 확인하세요.')
  put('serverStatus','발급 서버 연결됨')
  $('serverStatus').dataset.state='ok'
 }catch(e){
  serverConfig=null
  put('serverStatus','발급 서버 연결 실패')
  $('serverStatus').dataset.state='failed'
  errorBox(e)
 }
}
function syncSummary(){
 const policy=v('numberPolicy')
 put('policyNote',policy==='summary'?'요약 수치만 발급합니다.':policy==='generated'?'별도 코드를 생성합니다. 내부용 명단의 대응표를 확인하세요.':policy==='column'?'연결한 공개번호만 출력합니다.':!tab?'생성한 추첨 번호를 사용합니다.':mapped()&&idx('col4')?'연결한 공개번호를 사용합니다.':'공개번호를 새로 생성합니다. 내부 명단에서 대응표를 확인하세요.')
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
function deskPlan(){
 check(plan,'명단과 추첨 조건을 확인하세요.')
 const p={...structuredClone(plan),...identity(),round:n('round',1,1000000000),internal:{},parent:'',reason:'',action:'신규 추첨',salt:Draw.hex(Draw.random(16)),groupsPublic:ck('publishGroups'),rules:'2.0'}
 ;['목적','장소','담당자','입회자','확인자','내부 의견'].forEach((k,i)=>p.internal[k]=v('internal'+i))
 p.restores=Array.from(restores).filter(([id])=>manual.get(id)==='')
 check(v('org')&&v('project')&&v('title'),'추첨 제목, 주최 기관과 사업 ID를 입력하세요.')
 const policy=v('numberPolicy')
 const col=mapped()?idx('col4')-1:-1
 if(policy==='column')check(col>=0,'공개번호 열을 지정하세요.')
 Draw.applyCodes(p,policy==='auto'?(!tab?'number':col>=0?'column':'generated'):policy,col)
 const previous=log.filter(x=>Draw.matchProject(x.pre,p))
 if(previous.length){
  const last=previous.at(-1)
  check(p.round>last.pre.round,'이미 사용한 회차입니다. 이력에서 다시 받거나 새 회차를 지정하세요.')
  const why=prompt('이 사업의 다음 회차를 진행하는 사유를 입력하세요.')
  check(why?.trim(),'회차 사유가 필요합니다.')
  p.reason=why.trim()
  p.action='후속 추첨';p.parent=last.id
 }
 return p
}
async function registerSummary(p){
 const data=DrawLedger.summaryData(p)
 if(!data)return null
 const {digest,...counts}=data
 return {...counts,commitment:await DrawRules.digest(['00DRAW/local-close/v1',p.salt,digest])}
}
async function previewHash(custom=null){
 if(wait||loading||previewLoading)return
 previewLoading=true
 try{
  check(globalThis.crypto?.subtle,'최신 브라우저에서 보안 연결로 접속하세요.')
  if(!custom){
   for(const id of ['title','org','project']){
    if(!v(id)){$(id).focus();throw Error('추첨 제목, 주최 기관과 사업 ID를 입력하세요.')}
   }
  }
  const p=custom||deskPlan()
  if(betaOrg)check(p.org===betaOrg,'현재 베타 소속과 다릅니다. 소속을 확인하고 다시 진행하세요.')
  check([p.org,p.title,p.project].every(Draw.safeText)&&(!p.groupsPublic||p.q.every(x=>Draw.safeText(x[0]))),'공개할 제목·기관·사업 ID·분류명에서 연락처와 특수문자를 제거하세요.')
  check(WITH_SERVER&&p.scope==='online'&&!p.mock,'이전 방식으로 발급한 기록은 조회만 가능합니다.')
  if(!serverConfig)serverConfig=await bridge('config')
  check(serverConfig.mock===false,'온라인 발급 설정을 확인하세요.')
  if(v('vaultPass').length<10){$('vaultPass').focus();throw Error('복구 암호를 10자 이상 입력하세요.')}
  check(!pending,'먼저 이전 등록 건을 이어서 진행하거나 보관하세요.')
  p.mock=false
  p.prev=log.at(-1)?.hash||chainStart;p.no=(log.at(-1)?.pre.no||log.length)+1
  delete p.backupLink
  if(p.change)p.backupLink=await Draw.digest(['00DRAW/parent/v1',parentWitness(p,findRec(p.parent))])
  check(!p.groupsPublic||p.q.every(q=>q[0].length<=95),'공개하는 그룹명은 95자 이내로 정리하세요.')
  check(Draw.safeText(p.unit),'표시 단위에 개인정보나 특수문자를 넣을 수 없습니다.')
  await checkPDFText([p.title,p.org,p.method,p.action,p.unit,...(p.groupsPublic?p.q.map(q=>q[0]):[]),...(p.policy==='summary'?[]:p.rows.map(r=>r.code))])
  Draw.prepare(p)
  check(ck('preflight')&&ck('dataCheck'),'사전 점검 두 항목을 확인하세요.')
  if(p.round>1&&p.action==='신규 추첨')p.action='후속 추첨'
  p.rules='3.0'
  if(p.change||p.action==='추가 추첨')p.move=null
  const reasonCode=v('reasonCode')||(p.change?'선정 포기':p.action==='추가 추첨'?'추가 모집':'')
  const policy=await drawPolicy({org:p.org,project:p.project,round:p.round,dual:ck('dual'),reasonCode})
  if(betaOrg)check(policy.beta===true&&!policy.managed&&!policy.office,'베타 소속을 다시 확인하세요.')
  if(policy.office){
   check(officeReady===policy.office.published,'사업 관리에서 공식 업무 시작을 선택하고 인증을 확인하세요.')
   check(!p.groupsPublic,'모집유형 실제 명칭을 숨겨 주세요.')
   check(['generated','summary'].includes(p.policy),'무작위 공개번호 또는 요약 발급을 선택하세요.')
  }
  p.guard=policy
  DrawLedger.validate(p)
  const register=await registerSummary(p)
  if(register)policy.register=await DrawRules.digest(['00DRAW/close/v1',register.commitment,register.total,register.eligible,register.duplicate,register.excluded,register.withdrawn])
  p.layoutHash=await Draw.digest(await DrawRules.create(Draw,p,findRec(p.parent)))
  const seals=await Draw.seal(p),ord=Draw.orderOnly(p),valid=p.rows.filter(r=>!r.x).length
  const preview=Draw.publicData({pre:p,out:[],time:new Date().toISOString()},{issued:new Date().toISOString(),version:1})
  if(p.policy!=='summary'){
   const maxLabel=p.q.reduce((n,[s])=>Math.max(n,p.groupsPublic?Draw.enc(JSON.stringify(s)).length:24),24)
   const maxCode=p.rows.reduce((n,r)=>Math.max(n,Draw.enc(r.code).length),0)
   const upper=(maxLabel+maxCode+30)*(p.a+p.b)+Draw.enc(JSON.stringify(preview.groups)).length+4096
   check(upper<=16*1024*1024,'공개 결과가 너무 큽니다. 그룹명·공개번호를 줄이거나 요약 발급을 선택하세요.')
  }
  const title=policy.beta?'베타 테스트 · 공식 선정용 사용 불가':'온라인 인증서 · 승인 요청'
  dialog('추첨 조건 최종 확인','<div class="paperPreview"><small>'+title+'</small><h2>'+E(p.title)+'</h2><p>'+E(p.org+'  /  '+p.project+'  /  '+p.round+'회 · '+p.method+' · '+p.action)+'</p>'+
  '<b>등록 '+p.rows.length+' · 제외 '+(p.rows.length-valid)+' · 유효 '+valid+' · '+(ord?'배정 ':'본선정 ')+p.a+(ord?'':' · 예비 '+p.b)+'</b><p>동일 명칭 '+p.dupCount+'건 '+(p.skipDup?'제거':'유지')+' · 수동 복원 '+p.restores.length+'건</p>'+
  '<div class="scroll">'+table(['공개 구분','유효',ord?'배정':'본선정','예비'],preview.groups)+'</div>'+
  (p.policy==='summary'?'<p>공개 명단 생략</p>':'<p class="hint">공개번호 형식　'+E(p.rows.find(r=>!r.x)?.code)+' · 공개 전용 번호인지 확인하세요.</p>')+
  '<p>'+E((policy.beta?'베타 · 본인 입력 소속':policy.managed?'기관 등록 사업':'미등록 개인 업무 · 기관 소속 미확인')+' · '+(policy.dual?'분리 승인 필수':'직접 승인 가능')+' · '+policy.reason+(policy.prior?' · 이전 '+policy.prior:'')+(p.move?' · 이월 본선정 '+p.move[4]+' / 예비 '+p.move[5]:''))+'</p>'+
  (policy.office?'<p>기관 공식 공고 · '+(policy.office.witness?'입회 서명 필수':'입회 선택')+' · 공개 최소 '+policy.office.minimum+'명 · 결원 처리 '+E(({hold:'중단',transfer:'유형 전환',unfilled:'미충원',renotice:'재공고'})[policy.vacancy.mode])+'</p>':'')+
  '<p>'+E(DrawLedger.summary(p))+'</p>'+
  '<small>입력 봉인값</small><code>'+seals.before+'</code></div>'+
  '<p>승인 후 한 번만 실행합니다. QR 코드로 누구나 '+(p.policy==='summary'?'집계 결과':'선정된 공개번호와 집계 결과')+'를 조회할 수 있습니다.</p>'+
  (policy.office&&p.round===1?'<details><summary>접수 책임자용 마감 대조 파일</summary><p>이 파일에는 첫 회차 내부 명부와 자격 정보가 포함됩니다. 기관 내부 경로에서만 전달하고 별도 암호를 사용하세요.</p><label>검토 전용 암호<input id="closePassword" type="password" autocomplete="new-password"></label><button id="closeDownload" type="button">마감 대조 파일 암호화 저장</button><p role="status" id="closeStatus"></p></details>':'')+
  '<button id="execute" class="primary">이 조건으로 승인 요청</button>')
  if($('closeDownload'))$('closeDownload').onclick=async e=>{
   const button=e.currentTarget,status=$('closeStatus')
   button.disabled=true
   try{
    const pass=v('closePassword')
    check(pass.length>=10&&pass!==v('vaultPass'),'복구 암호와 다른 10자 이상의 검토 암호를 설정하세요.')
    const layout=await DrawRules.create(Draw,p,null)
    check(p.layoutHash===await Draw.digest(layout),'봉인값을 확인하세요.')
    const bytes=await Papers.protect({schema:'00draw-close/1',p,layout,seal:seals.before},pass)
    check(button.isConnected&&$('dlg').open,'검토 화면을 다시 여세요.')
    save(new Blob([bytes]),'내부마감대조_'+seals.before.slice(0,12)+'.rsc')
    $('closePassword').value=''
    status.textContent='파일과 암호를 별도로 전달하세요. 조건을 다시 만들면 새 파일로 대조해야 합니다.'
   }catch(err){status.textContent=err.message}finally{button.disabled=false}
  }
  $('execute').onclick=()=>{if(wait)return;$('dlg').close();pending={p,seals,key:crypto.randomUUID()};perform()}
 }catch(e){errorBox(e)}finally{previewLoading=false}
}
async function checkpoint(target=pending||log.at(-1)){
 if(!target||!v('vaultPass'))return false
 try{
  // Never reuse the same IndexedDB entry across rounds or overwrite a legacy archive.
  const scoped=roundBackup(target),seal=target.before||target.seals.before
  const data=await Papers.protect(scoped,v('vaultPass'))
  const id=(checkpointSeal===seal&&latestBackup)||('회차 '+stamp(new Date().toISOString())+' · '+seal.slice(0,12))
  await Papers.local('store',id,data);latestBackup=id;checkpointSeal=seal;return true
 }catch{return false}
}
function pendingCard(){
 // Freeze the exact form associated with the registration while the approval is pending.
 for(const el of document.querySelectorAll('main aside,#params'))el.inert=!!pending
 if(!pending){html('onlineMsg','');return}
 const p=pending.p,o=pending.online
 const needsApproval=o&&o.status==='pending',dual=p.guard?.dual||pending.transferred
 const finished=['drawn','issued','revoked'].includes(o?.status)
 const label=({pending:'승인 상태 확인',approved:'추첨 실행 및 발급',waiting:'예정된 난수 확인',drawn:'확정된 결과로 발급 계속',issued:'기존 발급 이력 확인',revoked:'취소 상태 확인'})[o?.status]||'등록 상태 확인 및 재시도'
 const guidance=!o?'서버 등록을 완료하지 못했습니다. 같은 조건으로 다시 시도하세요.':
  needsApproval&&dual?'분리 승인 회차입니다. 다른 승인자가 사업 관리에서 확인코드와 봉인값을 대조한 뒤 승인해야 합니다.':needsApproval?'본인 회차는 직접 승인할 수 있습니다. 별도 검토가 필요하면 지정된 승인자에게 확인코드와 입력 봉인값을 전달하고 승인을 기다리세요.':
  o.status==='approved'?'승인 완료 · 아래 실행 버튼을 눌러 추첨을 시작하세요.':finished?'결과를 다시 추첨하지 않습니다. 발급 이력을 대조하세요.':'등록된 난수 회차로 이어서 진행하세요.'
 html('onlineMsg','<p><b>'+E(p.title)+'</b> · '+E(o?'확인코드 '+o.code:'입력 확정')+'</p>'+
  (o?'<p class="hint">입력 봉인값 <code>'+E(pending.seals.before)+'</code></p>':'')+
  '<p id="pendingInfo">'+guidance+'</p>'+
  (needsApproval&&!dual?'<button type="button" id="selfApprove" onclick="approveOwn()">직접 승인</button> ':'')+
  '<button class="primary" id="resume" onclick="perform()">'+label+'</button> <button onclick="pauseWork()">이 회차 저장 후 닫기</button>'+
  (o?'<button id="handoffPending" onclick="handoffDialog(pending)">' + (p.guard?.managed?'이 회차만 인계':'이 회차만 보관') + '</button>':''))
 show('online',true)
}
// Reconcile the server-signed plan against the local (possibly restored) copy.
// Approval only changes the status. The draw always needs a separate action.
async function approveOwn(){
 if(wait||pending?.online?.status!=='pending')return
 lock(true)
 const task=pending,p=task.p,o=task.online
 try{
  const cfg=serverConfig||await bridge('config')
  const d=await bridge('record/'+o.code)
  check(d.mock===false&&d.id===o.id&&d.code===o.code&&await DrawTrust.status(d,cfg)&&
   d.seal===task.seals.before&&d.seal===(await Draw.seal(p)).before&&
   d.org===p.org&&d.project===p.project&&d.title===p.title&&d.round===p.round&&d.action===p.action&&
   Draw.same(d.groups,Draw.binsFor(p,findRec(p.parent)).map(t=>[t.bin.length,t.a+t.b]))&&
   Draw.same(d.disclosure,{summary:p.policy==='summary',method:p.method,orderOnly:Draw.orderOnly(p),groupsPublic:p.groupsPublic}),
   '저장한 조건과 서버 등록 내용이 일치하지 않습니다. 승인 요청을 확인하세요.')
  check(d.status!=='revoked','취소된 회차입니다.')
  if(d.status==='pending'){
   const valid=p.rows.filter(r=>!r.x).length
   const counts='대상 '+valid+p.unit+' · '+(Draw.orderOnly(p)?'배정 '+p.a+p.unit:'본선정 '+p.a+p.unit+' · 예비선정 '+p.b+p.unit)
   if(!confirm(d.title+' · 제'+d.round+'회\n'+d.org+' / '+d.project+'\n'+counts+
    '\n\n직접 승인하시겠습니까? 처리 이력에 본인 승인으로 기록됩니다. 추첨은 별도로 실행해야 합니다.'))return
   const approved=await bridge('approve',{id:d.id,self:true})
   check(approved.id===d.id&&approved.code===d.code&&approved.status==='approved','회차 상태가 바뀌었습니다. 승인 상태를 다시 확인하세요.')
   o.status='approved'
  }else o.status=d.status
  await checkpoint()
  pendingCard()
 }catch(e){errorBox(e)}finally{lock(false);if(o.status==='approved')$('resume')?.focus()}
}
async function pauseWork(){
 if(!wait&&pending&&await saveCheckpointFile(pending)){
  if(!log.length){chainStart='';backupParents.clear()}
  pending=null;latestBackup='';checkpointSeal='';pendingCard();refreshScope()
 }
}
// Check the live signed state before resuming. Looking up a pending task
// cannot itself reserve randomness, issue a document or allocate a new round.
async function recoverTask(task){
 const {state,status,transferred}=await bridge('recover',{requestId:task.key,seal:task.seals.before})
 if(!state){
  check(!task.online&&['locking','unregistered'].includes(status),'서버와 보관 기록이 일치하지 않습니다. 등록 상태를 확인하세요.')
  return null
 }
 const cfg=serverConfig||await bridge('config')
 const p=task.p
 check(state.mock===false&&await DrawTrust.status(state,cfg)&&state.seal===task.seals.before&&
  (!task.online||(task.online.id===state.id&&task.online.code===state.code))&&
  p.org===state.org&&p.project===state.project&&p.title===state.title&&p.round===state.round&&p.action===state.action&&
  Draw.same(state.groups,Draw.binsFor(p,findRec(p.parent)).map(t=>[t.bin.length,t.a+t.b])),
  '승인 요청과 발급 대장이 일치하지 않습니다. 원래 백업을 확인하세요.')
 task.online={id:state.id,code:state.code,status:state.status};task.transferred=!!transferred
 pendingCard()
 return state
}
async function perform(){
 if(wait||!pending)return
 lock(true)
 const task=pending,p=task.p,parent=findRec(p.parent)
 try{
  workflow('명단 확정 · 복구 기록 준비 중')
  check((await Draw.seal(p)).before===task.seals.before,'조건이 변경되었습니다. 다시 확인하세요.')
  check(WITH_SERVER&&p.scope==='online'&&p.mock===false,'온라인 추첨만 실행할 수 있습니다.')
  check(v('vaultPass').length>=10,'복구 암호를 입력하세요.')
  if(p.prev!==(log.at(-1)?.hash||chainStart))throw Error('이력 변경 · 실행 중지')
  let server=null
  if(!serverConfig)serverConfig=await bridge('config')
  check(serverConfig.mock===false,'온라인 발급 설정을 확인하세요.')
  DrawLedger.validate(p)
  const groupSizes=Draw.binsFor(p,parent).map(t=>[t.bin.length,t.a+t.b])
  const initial=task.online?.status
  const state=await recoverTask(task)
  if(state){
   check(state.status!=='revoked','취소된 회차입니다. 발급 이력을 확인하세요.')
   if(state.status==='pending'||!initial||(state.status==='approved'&&initial!=='approved')){
    await checkpoint();pendingCard();return
   }
   if(['drawn','issued'].includes(state.status))server=state
  }
  if(!task.online){
   if(!await checkpoint())check(await saveCheckpointFile(task),'복구 자료를 저장하지 못했습니다. 저장 공간을 확인하세요.')
   task.online=await bridge('plan',{register:await registerSummary(p),proof:await DrawRules.packageProof(Draw,p,parent),parentCode:parent?.server?.code||'',reasonCode:p.guard.reason,dual:p.guard.dual,preflight:true,org:p.org,project:p.project,title:p.title,round:p.round,action:p.action,seal:task.seals.before,groups:groupSizes,requestId:task.key,disclosure:{summary:p.policy==='summary',method:p.method,orderOnly:Draw.orderOnly(p),groupsPublic:p.groupsPublic}})
   workflow('')
   if(!await checkpoint())check(await saveCheckpointFile(task),'복구 자료를 저장하지 못했습니다. 저장 공간을 확인하세요.')
   pendingCard();$('online').scrollIntoView();return
  }
  if(!server)DrawCapture.start(task.online,task.seals.before)
  const tries=28
  for(let i=0;!server&&i<tries;i++){
   workflow(i?'외부 난수를 확인하고 있습니다. 잠시 기다려 주세요.':'승인 상태를 확인하고 있습니다.')
   server=await bridge('run',{id:task.online.id})
   DrawCapture.mark(server)
   if(server.status!=='waiting')break
   if(task.online.status!=='waiting'){task.online.status='waiting';await checkpoint();pendingCard()}
   server=null
   if(i===tries-1)throw Error('난수 대기 중입니다. 같은 회차로 다시 확인하세요.')
   await new Promise(r=>setTimeout(r,1800))
  }
  check(server.mock===false&&server.id===task.online.id&&['drawn','issued'].includes(server.status)&&await DrawTrust.check(server,serverConfig)&&Draw.same(server.groups,groupSizes),'서명 또는 등록 상태 불일치 · 발급 보류')
  await DrawCapture.finish()
  if(server?.status==='issued'){
   const existing=state?.status==='issued'?state:await bridge('record/'+server.code)
   check(existing.issues?.length&&await DrawTrust.status(existing,serverConfig),'기존 발급 이력 불일치')
   const prev=existing.issues.at(-1).manifest
   const rec=await Draw.run(p,parent,server)
   const repaired=await bridge('issue',{id:rec.id,reconcileOnly:true,proof:await DrawRules.packageProof(Draw,p,parent,rec)})
   check(repaired.number===prev.number&&await DrawTrust.signed(repaired,serverConfig),'원본 발급번호가 바뀌었습니다. 다시 확인하세요.')
   const slot=Papers.newIssue(rec,{...prev,firstIssued:existing.issues[0].manifest.issued},p.org,'기존 발급 이력에서 재생성')
   slot.requiresCorrection=true
   log.push(rec);dirty=true;pending=null;pendingCard();slots.set(rec.id,slot);lastError='이미 발급된 회차입니다. 원본이 있는 백업을 먼저 찾아보세요. 새 버전은 명시적으로 정정할 때만 발급합니다.'
   await checkpoint();historyList();openLog(log.length-1);return
  }
  const rec=await Draw.run(p,parent,server)
  log.push(rec);dirty=true;pending=null;pendingCard()
  slots.set(rec.id,Papers.newIssue(rec));workflow('추첨 완료 · 원본 보관 중')
  if(!await checkpoint(rec))check(await saveCheckpointFile(rec),'복구 자료를 저장하지 못했습니다. 저장 공간을 확인하세요.')
  await issueCurrent(rec)
 }catch(e){
  await DrawCapture.finish(true)
  if(pending){pendingCard();workflow('')}
  errorBox(e)
 }finally{lock(false)}
}
async function issueCurrent(rec){
 const slot=slots.get(rec.id)
 if(!slot)return
 try{
  check(liveRecord(rec),'이전 방식으로 발급한 기록은 조회만 가능합니다.')
  workflow('추첨 완료 · PDF와 엑셀 생성 중')
  const a=await Papers.issue(rec,slot,async (manifest,publicResult,prepared)=>{
   // Keep the exact original bytes in the encrypted backup across a lost response.
   if(!slot.prepared){
    slot.prepared=prepared
    if(!await checkpoint(rec))check(await saveCheckpointFile(rec),'문서 원본을 보관한 뒤 다시 시도하세요.')
   }
   const evidence=await DrawRules.packageProof(Draw,rec.pre,findRec(rec.pre.parent),rec)
   const s=await bridge('issue',{proof:evidence,media:DrawCapture.get(rec.id)?.hash||'',id:rec.id,manifest,publicResult,reason:slot.reason?'문서 정정 '+slot.version+'차':''})
   const cfg=serverConfig||await bridge('config')
   check(await DrawTrust.signed(s,cfg)&&s.manifest.id===rec.id&&s.manifest.seal===rec.before&&s.manifest.publicHash===await Draw.digest(publicResult),'공개 결과 또는 발급 서명이 일치하지 않습니다.')
   return s
  })
  issues.set(rec.id,[...(issues.get(rec.id)||[]),a]);slots.delete(rec.id)
  const persisted=await checkpoint(rec)
  workflow(persisted?'발급 완료 · 이 기기에 암호화 저장됨':'발급 완료 · 창을 닫기 전에 암호화 백업을 받으세요.')
  lastError=''
 }catch(e){lastError=fmtMsg(e);workflow('결과 확정 · 발급 응답 확인 필요. 같은 문서로 상태를 확인하세요.')}
 historyList();openLog(log.indexOf(rec))
}
async function retryIssue(){
 if(wait||!cur)return
 const slot=slots.get(cur.id)
 if(slot?.requiresCorrection){
  const reason=prompt('이미 발급된 문서입니다. 원본이 있는 백업을 먼저 확인하세요. 새 버전으로 정정할 때만 내부 사유를 입력하세요.')
  if(!reason?.trim())return
  slot.reason=reason.trim().slice(0,120);delete slot.requiresCorrection
 }
 lock(true);try{await issueCurrent(cur)}finally{lock(false)}
}
function correction(){
 const r=cur,a=currentIssue(r)
 if(!liveRecord(r))return toast('이전 방식으로 발급한 기록은 조회만 가능합니다.')
 dialog('문서 정정 발급','<p>추첨 결과와 실행 일시는 바뀌지 않습니다. 새 문서 번호를 부여합니다.</p><label>발급기관 표기<input id="correctOrg" value="'+E(a.org)+'" maxlength="64" '+(r.server?'readonly':'')+'></label><label>사유<input id="correctReason" maxlength="120"></label><button id="correctGo" class="primary">새 버전 발급</button>')
 $('correctGo').onclick=async()=>{
 if(wait||slots.has(r.id))return errorBox('진행 중인 문서 생성을 먼저 마치세요.')
 try{await checkPDFText([v('correctOrg')])}catch(e){return errorBox(e)}
 if(!v('correctReason')||!Draw.safeText(v('correctOrg')))return errorBox('기관과 정정 사유를 확인하세요.')
 slots.set(r.id,Papers.newIssue(r,a,v('correctOrg'),v('correctReason')));$('dlg').close();await checkpoint(r);retryIssue()}
}

// Only the authenticated work route can inject the current declaration.
const betaOrg=decodeURIComponent($('officeMessage')?.dataset.betaOrg||'')
if(betaOrg){
 const bar=$('officeMessage'),strong=document.createElement('strong'),edit=document.createElement('a')
 strong.textContent=betaOrg
 edit.href='/draw/work?affiliation=edit';edit.textContent='소속 수정'
 edit.addEventListener('click',e=>{
  if((pending||dirty||v('title'))&&!confirm('소속 수정 화면으로 이동하면 저장하지 않은 작업이 사라집니다. 계속할까요?'))e.preventDefault()
 })
 bar.replaceChildren(strong,'　',edit,document.createElement('br'),'가상 자료만 사용하세요. 소속과 베타 결과는 QR로 공개되며 공식 선정에 사용할 수 없습니다.')
 $('org').value=betaOrg;$('org').readOnly=true;$('org').title=betaOrg
 $('orgLabel').textContent='베타 소속'
 $('project').value='B-'+crypto.randomUUID().slice(0,8).toUpperCase()
 $('approvalNote').textContent='사업 ID를 자동으로 만들었습니다. 같은 사업의 후속 회차는 기존 ID를 입력하세요.'
 $('preflight').parentElement.lastChild.textContent=' 테스트용 명부와 선정·예비 인원을 확인했습니다.'
 $('dataCheck').parentElement.lastChild.textContent=' 실제 개인정보를 넣지 않았고 소속과 결과가 공개됨을 확인했습니다.'
}
let officeReady=''
async function openOffice(){
 const ref=new URLSearchParams(location.search).get('office')
 if(!ref)return
 const area=document.querySelector('.layout'),msg=$('officeMessage')
 area.inert=true
 msg.textContent='기관 승인과 소속·재직·다중 인증 확인 중'
 try{
  const res=await fetch('/api/draw-login/secure/readiness',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ref}),redirect:'error'})
  const data=await res.json()
  check(res.ok&&data.published,data.error||'기관 확인 보류')
  for(const id of ['org','project']){$(id).value=data[id];$(id).readOnly=true}
  for(const id of ['publishGroups','dual']){$(id).checked=id==='dual';$(id).disabled=true}
  $('numberPolicy').value='generated'
  officeReady=data.published
  msg.textContent='기관 승인 확인 · '+data.org+' / '+data.project+' · 원장 대조와 분리 승인 필수'
  area.inert=false
 }catch{msg.textContent='공식 명부 입력을 보류합니다. 기관 승인과 담당자 인증을 확인한 뒤 다시 접속하세요.'}
}
openOffice()
