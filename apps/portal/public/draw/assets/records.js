function historyList(){
 const search=v('query').toLowerCase()
 put('count',log.length+'회')
 html('history',log.map((l,i)=>{
  const a=currentIssue(l),p=l.pre
  const heading=[(p.round||p.no)+'회',p.title,p.project||'',p.action,stamp(l.time),l.server?.code||'',a?.number||'',p.mock?'모의 추첨':''].join(' · ')
  return heading.toLowerCase().includes(search)?'<div class="hrow"><span>'+E(heading)+'</span><button onclick="openLog('+i+')">결과 보기</button></div>':''
 }).reverse().join('')||'표시할 기록이 없습니다.')
}
function openLog(i){
 cur=log[i];page=0;$('filter').selectedIndex=0;$('sort').selectedIndex=0;$('privacy').selectedIndex=0
 show('empty',false);show('result',true);show('issuedCard',true)
 fields();render()
 const a=currentIssue(cur),old=!cur.schema,p=cur.pre,versions=issues.get(cur.id)||[]
 show('redraw',liveRecord(cur))
 const retry=liveRecord(cur)&&slots.has(cur.id)?'<div class="err">추첨 결과는 확정되었습니다. 같은 결과로 파일을 다시 만듭니다.<br>'+E(lastError)+'</div><button class="primary" id="retryIssue" onclick="retryIssue()">'+(slots.get(cur.id)?.requiresCorrection?'정정 사유 입력 후 새 버전 발급':'문서 생성 재시도')+'</button>':''
 const signedUrl=cur.server&&a?.proof&&WITH_SERVER?Draw.verifyLink(cur.server,a.number):''
 const link=signedUrl?'<div class="publicLink"><div><a id="resultURL" target="_blank" rel="noopener" href="'+E(signedUrl)+'">공개 결과와 발급 상태 확인</a><p class="hint">PDF의 QR 코드를 스캔하거나 이 링크를 공유하세요. 원본 파일은 조회 화면에서 별도로 대조할 수 있습니다.</p></div><button onclick="copyResultURL()">조회 링크 복사</button></div>':''
 html('issuedCard','<div class="spread"><h2>'+E(p.title)+'</h2><span class="tag">'+(old?'구버전 이력':p.mock?'모의 추첨':cur.server?'온라인 발급':'자체 확인')+'</span></div>'+
 (old?'<p>기존 기록 해시 일치 · 추첨 재현 자료 없음</p>':'')+retry+
 (liveRecord(cur)?'<button id="handoffCurrent" onclick="handoffDialog(cur)">'+(!a&&p.guard?.managed?'이 회차만 인계':'이 회차만 보관')+'</button>':'')+(a?
 '<div class="hint">'+E(a.number+' · '+stamp(cur.time)+' KST'+(cur.server?' · 확인코드 '+cur.server.code:''))+ '</div>'+link+
 '<div class="bar downloads"><button id="dlZip" class="primary" onclick="downloadIssue(\'zip\')">PDF·엑셀 함께 받기</button><button id="dlPdf" onclick="downloadIssue(\'pdf\')">PDF만 받기</button><button id="dlExcel" onclick="downloadIssue(\'xlsx\')">공개 엑셀</button></div>'+
 '<p class="hint">공개본은 아래 조회 필터의 영향을 받지 않습니다. '+(p.policy==='summary'?'명단을 제외한 요약본입니다.':'공개번호만 포함됩니다.')+'</p>'+
 (p.rules==='3.0'?'<div class="row"><button onclick="exportEvidence()">감사 자료 ZIP</button><span class="hint">'+(DrawCapture.get(cur.id)?.video?'공개용 진행 영상 포함 · 창을 닫기 전 저장하세요.':E(DrawCapture.get(cur.id)?.reason||'현재 기기에 영상이 없습니다. 검증 JSON은 별도로 저장됩니다.'))+'</span></div>':'')+
 '<div class="row"><button id="verifyNow" onclick="verifyNow()">검증하기</button><button id="openStage" onclick="present()">발표 화면</button>'+(liveRecord(cur)&&p.rules==='3.0'?'<button onclick="correction()">정정 발급</button>':'')+'<button onclick="saveLog()">전체 백업 · 개인 보관용</button></div>'+
 (versions.length>1?'<details><summary>이전 발급본과 정정 사유</summary>'+versions.map((x,k)=>'<div class="hrow">'+E(x.number+' · '+x.reason)+' <button onclick="downloadIssue(\'zip\','+k+')">v'+x.version+' 받기</button></div>').join('')+'</details>':''):''))
 $('issuedCard').scrollIntoView({block:'nearest'})
}
async function copyResultURL(){
 const link=$('resultURL')?.href
 if(!link)return
 try{await navigator.clipboard.writeText(link);toast('조회 링크를 복사했습니다.')}
 catch{dialog('공개 조회 링크','<textarea id="linkText" readonly rows="3"></textarea>');$('linkText').value=link;$('linkText').select()}
}
function downloadIssue(type,index){
 try{
 const a=index===undefined?currentIssue(cur):issues.get(cur.id)[index]
 check(a,'문서 생성이 필요합니다.')
 const zip=type==='zip'
 save(new Blob([zip?Papers.bundle(a):Papers.decode(a[type])],{type:zip?'application/zip':type==='pdf'?'application/pdf':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),zip?a.manifest.pdfName.slice(0,-4)+'.zip':a.manifest[type+'Name'])
 toast('다운로드를 요청했습니다. 브라우저의 저장 상태를 확인하세요.')
 }catch(e){errorBox(e)}
}
function again(){
 if(!cur?.schema||!liveRecord(cur))return toast('기존 이력은 열람 전용입니다.')
 const p=cur.pre
 if(log.filter(l=>Draw.matchProject(l.pre,p)).at(-1)!==cur)return toast('이 사업의 마지막 회차에서만 가능합니다.')
 if(p.guard?.vacancy){
  if(![0,1].includes(p.m))return toast('이 공고의 배정 방식은 대기 순번 승계를 지원하지 않습니다.')
  const rule=p.guard.vacancy
  const fallback=rule.mode==='transfer'?p.q[rule.from][0]+' 소진 시 '+p.q[rule.to][0]+' 순번 적용':({hold:'승계 보류',renotice:'재공고 절차',unfilled:'미충원 결재'})[rule.mode]
  dialog('공고 기준 예비순위 승계','<p>'+E(p.title)+' · '+p.round+'회</p><p>유형별 차순위 우선 · '+E(fallback)+' · 응답 기한 '+rule.hours+'시간</p>'+
   '<label>취소할 본선정 접수번호<input id="cancel" autocomplete="off"></label>'+
   '<label>결원 사유<select id="vacancyKind"><option>포기</option><option>자격 미달</option><option>서류 미제출</option><option>연락 두절</option></select></label>'+
   '<label>최초 요청 시각 (한국 시간, 미제출·연락 두절 시 필수)<input type="datetime-local" id="vacancyContact"></label>'+
   '<label>처리 근거 (내부 보관, 개인정보 제외)<input id="why" maxlength="120" autocomplete="off"></label>'+
   '<label>앞선 대기자를 제외할 때만 순서대로 한 줄씩 입력<textarea rows="3" id="vacancySkips" placeholder="접수번호,사유,근거,최초 요청 시각"></textarea></label>'+
   '<p class="hint">사유는 포기, 자격 미달, 서류 미제출, 연락 두절 중 하나입니다. 미제출 또는 연락 두절이면 요청 시각도 2027-01-02 09:00 형태로 입력하세요. 서버가 기한 경과를 확인합니다.</p>'+
   '<button class="primary" onclick="redo()">승계 대상 확인</button>')
  return
 }
 dialog('재추첨 · 충원','<p>'+E(p.title)+' · '+p.round+'회에서 이어서 실행합니다.</p><label>처리 방식<select id="redo"><option>동일 조건 전체 재추첨</option><option>기존 선정·예비 제외 후 추가 추첨</option>'+(Draw.orderOnly(p)?'':'<option>선정 취소 후 무작위 대체</option><option>예비순위 승계</option>')+'</select></label><label>추가 인원 (추가 추첨만 해당)<input id="more" type="number" value="1"></label><label>취소할 본선정 접수번호 (충원·대체)<input id="cancel"></label><label>처리 사유<input id="why" maxlength="120"></label><button class="primary" onclick="redo()">변경 조건 확인</button>')
}
function redo(){
 try{
 const old=cur.pre,k=old.guard?.vacancy?3:idx('redo'),reason=v('why')
 check(reason,'처리 사유를 입력하세요.')
 let p
 if(old.guard?.vacancy){
  const koreaTime=value=>{
   if(!value)return ''
   const stamp=value.replace(' ','T')
   check(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(stamp)&&Number.isFinite(Date.parse(stamp+'Z'))&&new Date(stamp+'Z').toISOString().slice(0,16)===stamp,'요청 시각 형식을 확인하세요.')
   return stamp+':00+09:00'
  }
  const skips=v('vacancySkips').split(/\r?\n/).filter(line=>line.trim()).map(line=>{
   const parts=line.split(',').map(x=>x.trim())
   check(parts.length>=3&&parts.length<=4&&parts[0]&&parts[1],'제외할 대기자의 접수번호, 사유, 근거를 확인하세요.')
   const [id,type,note,when]=parts
   return {id,type,note,contact:koreaTime(when)}
  })
  p=Draw.substitute(cur,'succession',v('cancel'),reason,{type:v('vacancyKind'),contact:koreaTime(v('vacancyContact')),skips})
  const chosen=cur.out[Draw.changeOrder(p,cur).promoted]
  const next=old.rows[chosen.i]
  if(!confirm((p.change.cross?'공고에 따른 유형 전환':'같은 유형 승계')+' · '+(chosen.g||'전체')+' 대기 '+chosen.rank+'순위, 접수번호 '+next.id+'\n대기자 제외 '+skips.length+'건의 근거를 확인했습니까?'))return
 }else if(k>=2)p=Draw.substitute(cur,k===2?'replace':'succession',v('cancel'),reason)
 else{
  p=structuredClone(old);delete p.change
  Object.assign(p,{parent:cur.id,reason,round:p.round+1,salt:Draw.hex(Draw.random(16)),action:k?'추가 추첨':'전체 재추첨'})
  if(k){
   const prior=new Set(log.filter(l=>Draw.matchProject(l.pre,p)).flatMap(Draw.used))
   p.rows.forEach(r=>{if(prior.has(r.id))r.x='이전 배정'})
   Object.assign(p,{m:0,q:[],a:n('more',1),b:0,method:'전체 잔여 대상 추가 선정'})
  }
 }
 Draw.prepare(p);$('dlg').close();previewHash(p)
 }catch(e){errorBox(e)}
}
function filtered(){
 if(confirm('내부 조회 결과에는 원본 정보가 포함될 수 있습니다. 저장할까요?'))workbook([['내부 조회',[pubHead,...displayed().map(pub)]]],'내부조회_'+(cur.pre.mock?'모의_':'')+cur.id)
}
// A successor needs the prior rank/index mapping for replay, never its private rows,
// attachments or prior working file. Digest this projection before sealing new plans.
function parentWitness(p,parent){
 check(parent&&p.parent===parent.id&&Draw.matchProject(p,parent.pre)&&p.round===parent.pre.round+1,'직전 회차의 연결 증거가 필요합니다.')
 const {org,project,scope,round}=parent.pre
 const out=parent.out.map(({i,g,order,groupOrder,rank})=>({i,g,order,groupOrder,rank}))
 return {id:parent.id,pre:{org,project,scope,round},server:{code:parent.server.code},out}
}
function roundBackup(target,transfer=false){
 const task=target===pending?target:null
 const p=task?task.p:target.pre
 const only=map=>!task&&map.has(target.id)?[[target.id,map.get(target.id)]]:[]
 const parents=p.change?[[p.parent,parentWitness(p,findRec(p.parent))]]:[]
 return {schema:transfer?'rs-transfer/1':'rs-checkpoint/1',chainStart:p.prev||'',parents,
   log:task?[]:[target],issues:only(issues),slots:only(slots),pending:task}
}
async function saveCheckpointFile(target){
 try{
  const b=await Papers.protect(roundBackup(target),v('vaultPass'))
  save(new Blob([b]),'회차복구_'+(target.before||target.seals.before).slice(0,12)+'.rsb')
  toast('이 회차의 복구 파일을 저장했습니다. 전체 보관은 별도로 진행하세요.');return true
 }catch(e){errorBox(e);return false}
}
function handoffDialog(target){
 if(wait||!target)return
 const p=target===pending?target.p:target.pre,seal=target.before||target.seals.before
 const transfer=p.guard?.managed&&(target===pending||!currentIssue(target))
 dialog(transfer?'회차 인계 파일 만들기':'이 회차만 보관',
  '<p><b>'+E(p.org+' / '+p.project+' / '+p.round+'회')+'</b></p><p>'+E(p.title)+'</p><code>'+E(seal)+'</code>'+
  '<p class="hint">이 회차의 내부 명부와 문서, 검증에 필요한 연결 증거만 저장합니다. '+(transfer?'관리자가 인계를 요청하기 전에 저장하세요. 인수자가 인계 승인 후 열 수 있습니다.':'개인 업무 또는 발급된 회차는 실행권 인계 대상이 아닙니다.')+'</p>'+
  '<label>회차 전용 암호 · 10자 이상<input type="password" id="handoffPassword" autocomplete="new-password"></label>'+
  '<p class="hint">전체 보관용 암호와 다르게 설정하세요. 암호를 가진 사람은 다운로드한 내용을 복호화할 수 있습니다. 권한이 확인된 수신자에게 파일과 암호를 따로 전달하세요.</p>'+
  '<button class="primary" id="handoffDownload">선택 회차만 암호화 저장</button>')
 const button=$('handoffDownload')
 button.onclick=async()=>{
  try{
   const password=v('handoffPassword')
   check(password.length>=10&&password!==v('vaultPass'),'기존 암호와 다른 10자 이상의 전용 암호를 설정하세요.')
   button.disabled=true
   check(target===pending||log.includes(target),'회차가 바뀌었습니다.')
   const obj=structuredClone(roundBackup(target,true))
   await inspectBackup(obj)
   const bytes=await Papers.protect(obj,password)
   check(button.isConnected&&$('dlg').open,'저장 창을 다시 열어 주세요.')
   save(new Blob([bytes]),(transfer?'회차인계_':'선택회차_')+p.round+'_'+seal.slice(0,12)+'.rsb')
   $('handoffPassword').value='';$('dlg').close();toast('회차별 파일을 요청했습니다. 저장 상태를 확인하세요.')
  }catch(e){errorBox(e)}finally{button.disabled=false}
 }
}
async function saveLog(){
 try{
  check(log.length||pending,'저장할 기록이 없습니다.')
  if(v('vaultPass').length<10){
   dialog('기록 보호','<p>명단과 내부 원본, 발급 파일을 암호화합니다. 복구 암호는 별도로 보관하세요.</p><label>복구 암호<input type="password" id="newSecret" autocomplete="new-password"></label><button class="primary" id="makeBackup" onclick="if(v(\'newSecret\').length>=10){$(\'vaultPass\').value=v(\'newSecret\');$(\'dlg\').close();saveLog()}else errorBox(\'10자 이상 필요합니다.\')">암호화 백업 받기</button>')
   return false
  }
  if(!confirm('현재 열린 모든 사업의 내부 명부와 원본을 함께 저장합니다. 개인 보관용이며 인계할 수 없습니다. 계속할까요?'))return false
  const b=await Papers.protect(records(),v('vaultPass'))
  save(new Blob([b]),'전체_개인보관_인계금지_'+(log.at(-1)?.id||pending.key).slice(0,12)+'.rsb')
  dirty=false;toast('백업 다운로드 요청 · 저장된 파일을 확인하세요.');return true
 }catch(e){errorBox(e);return false}
}
async function vault(){
 dialog('이력 복구 · 불러오기','<p>보관한 .rsb 파일 또는 구버전 JSON을 엽니다. 기존 JSON은 읽기 전용입니다. 인계 파일은 승인 후 인수 계정으로 여세요. 온라인 회차는 복구 전에 담당 권한을 확인합니다.</p><label>복구 파일<input id="restoreFile" type="file" accept=".rsb,.json"></label><label>또는 이 기기에 암호화해 저장한 이력<select id="localKeys"><option value="">선택 안 함</option></select></label><label>복구 암호<input type="password" id="restorePass" autocomplete="off"></label><label>회차 인계·선택 파일을 열 때만 입력 · 새 보관 암호 (10자 이상)<input type="password" id="privateRecovery" autocomplete="new-password"></label><button class="primary" id="unlockBtn" onclick="loadRecords()">검사 후 불러오기</button><button onclick="deleteVault()">선택한 기기 사본 삭제</button><p class="hint">파일 선택이 우선합니다. 브라우저 데이터 삭제 시 기기 사본이 사라질 수 있습니다.</p>')
 try{const keys=await Papers.local('list');if($('localKeys'))$('localKeys').innerHTML+=options(keys.reverse())}catch{}
}
async function deleteVault(){if(v('localKeys')&&confirm('이 기기의 선택한 사본만 삭제할까요? 별도 백업을 먼저 확인하세요.')){await Papers.local('delete',v('localKeys'));if(latestBackup===v('localKeys')){latestBackup='';checkpointSeal=''};$('dlg').close();vault()}}
// Check the original seals, role and exact file versions before replacing the
// workspace. A password permits decryption; it never confers execution rights.
async function inspectBackup(obj){
 const scoped=['rs-transfer/1','rs-checkpoint/1'].includes(obj.schema)
 const legacy=obj.schema==='rs-backup/2'
 check((legacy||scoped||obj.schema==='rs-backup/3')&&Array.isArray(obj.log)&&(obj.log.length||obj.pending),'지원하지 않는 백업입니다.')
 const all=obj.log,seen=new Map(),usedLinks=new Set(),start=legacy?'':obj.chainStart
 check(start===''||/^[a-f0-9]{64}$/.test(start),'시작 연결값이 올바르지 않습니다.')
 check(!scoped||all.length+Number(!!obj.pending)===1,'회차별 파일에 다른 이력이 섞여 있습니다.')
 const ids=new Set(all.map(r=>r.id))
 check(ids.size===all.length,'백업에서 회차가 중복되었습니다.')
 function pairs(a){
  check(Array.isArray(a)&&a.every(x=>Array.isArray(x)&&x.length===2),'백업 구성 오류')
  const m=new Map(a)
  check(m.size===a.length,'백업 항목이 중복되었습니다.')
  return m
 }
 const archive=pairs(obj.issues),queued=pairs(obj.slots),parents=pairs(legacy?[]:obj.parents)
 check([...archive.keys(),...queued.keys()].every(id=>ids.has(id)),'다른 회차 문서가 섞여 있습니다.')
 const old=all.filter(r=>!r.schema)
 if(old.length){check(!scoped,'구버전 이력은 개인 보관용으로만 열 수 있습니다.');await verify(old)}
 let cfg=null
 const config=async()=>cfg??(cfg=await bridge('config'))
 async function prior(p){
  if(!p.change)return undefined
  const local=seen.get(p.parent),w=parentWitness(p,local||parents.get(p.parent))
  check(!p.guard?.prior||p.guard.prior===w.server.code,'이전 회차 코드 불일치')
  if(!local){
   check(Draw.same(w,parents.get(p.parent)),'연결 증거에 추가 정보가 있습니다.')
   usedLinks.add(p.parent)
  }
  if(p.backupLink){
   check(p.backupLink===await Draw.digest(['00DRAW/parent/v1',w]),'부모 회차 순위 증거 불일치')
  }else if(!local){
   // Existing v4 plans did not commit a projected parent. Use its signed
   // public rows or fail closed. Never silently widen the scope of the file.
   check(p.guard?.prior===w.server.code,'이전 발급 자료 확인 필요')
   const d=await bridge('record/'+w.server.code)
   const pub=Draw.publicData({pre:p,out:w.out,time:d.time},{issued:d.time,version:1})
   check(await DrawTrust.status(d,await config())&&d.id===w.id&&d.code===w.server.code&&d.org===p.org&&d.project===p.project&&
     d.round===w.pre.round&&d.publicResult&&!d.publicResult.summary&&Draw.same(pub.rows,d.publicResult.rows),
     '부모 순위를 검증할 수 없습니다. 원본 전체 백업을 기관에서 확인하세요.')
  }
  return w
 }
 for(const [i,r] of all.entries()){
  if(r.schema){
   check(r.pre.prev===(i?all[i-1].hash:start),'회차 연결 불일치')
   await Draw.replay(r,await prior(r.pre))
   DrawLedger.validate(r.pre)
   let state=null
   if(liveRecord(r)){
    const info=await bridge('recover',{archive:true,id:r.id,seal:r.before})
    state=info.state
    const keys=await config()
    check(state&&state.mock===false&&state.id===r.id&&r.server.id===r.id&&state.code===r.server.code&&state.seal===r.before&&
      state.round===r.pre.round&&state.org===r.pre.org&&state.project===r.pre.project&&
      await DrawTrust.status(state,keys)&&await DrawTrust.check(r.server,keys),'발급 대장과 복구 회차가 다릅니다.')
   }else check(!scoped,'온라인 회차의 인계 파일이 필요합니다.')
   for(const a of archive.get(r.id)||[]){
    await Papers.checkFiles(a)
    if(state)check(a.number===a.manifest.number&&a.manifest.id===r.id&&a.manifest.seal===r.before&&
      state.issues.some(x=>Draw.same(x.manifest,a.manifest))&&await DrawTrust.signed({...a.proof,manifest:a.manifest},await config()),
      '서버에 등록된 문서와 서명이 다릅니다.')
   }
   const slot=queued.get(r.id)
   if(slot?.prepared){
    await Papers.checkFiles(slot.prepared)
    check(slot.number===slot.prepared.manifest.number&&slot.number.startsWith('RS-'+r.time.slice(0,10).replaceAll('-','')+'-'+r.id.replaceAll('-','').slice(0,12).toUpperCase()+'-V'),'다른 회차의 대기 문서입니다.')
   }
  }
  seen.set(r.id,r)
 }
 if(obj.pending){
  const task=obj.pending,p=task.p
  check(p.prev===(all.at(-1)?.hash||start),'대기 회차 연결 불일치')
  const parent=await prior(p)
  DrawLedger.validate(p)
  if(p.rules==='3.0')check(p.layoutHash===await Draw.digest(await DrawRules.create(Draw,p,parent)),'승인 요청 명단 불일치')
  check((await Draw.seal(p)).before===task.seals.before,'승인 요청 조건 불일치')
  if(p.scope==='online'&&p.mock===false){
   const {state,status,transferred}=await bridge('recover',{requestId:task.key,seal:task.seals.before})
   if(!state)check(!task.online&&obj.schema!=='rs-transfer/1'&&['locking','unregistered'].includes(status),'등록된 회차를 확인하세요.')
   else{
    check(state.mock===false&&await DrawTrust.status(state,await config())&&state.seal===task.seals.before&&
      (!task.online||task.online.id===state.id&&task.online.code===state.code)&&state.org===p.org&&state.project===p.project&&state.round===p.round&&
      state.action===p.action&&state.title===p.title&&Draw.same(state.groups,Draw.binsFor(p,parent).map(t=>[t.bin.length,t.a+t.b])),
      '서버 등록 상태와 승인 조건이 다릅니다.')
    task.online={id:state.id,code:state.code,status:state.status};task.transferred=!!transferred
   }
  }else check(!scoped,'등록된 회차만 인계할 수 있습니다.')
 }
 check(usedLinks.size===parents.size,'불필요한 원회차 자료가 있습니다.')
}
function clearPreviousInputs(){
 // Restoring a scoped file must also clear any previously staged roster in this tab.
 for(const input of document.querySelectorAll('main aside input,main aside textarea,#params input,#params textarea')){
  if(input.type==='checkbox'||input.type==='radio')input.checked=input.defaultChecked
  else input.value=input.type==='file'?'':input.defaultValue
 }
 for(const sel of document.querySelectorAll('main aside select,#params select'))sel.selectedIndex=0
 wb=null;groups=[];headers=[];closeLedger=null;ledgerFailure='';plan=null
 for(const id of ['sheet','cols','special','quotas','meta','fields','ledgerNote','duplicate','rosterPreview'])html(id,'')
 delete $('fields').dataset.key
 $('query').value=''
 source(0)
}
async function loadRecords(){
 const f=$('restoreFile').files[0],k=v('localKeys'),password=v('restorePass')
 const unlock=$('unlockBtn')
 try{
  check(f||k,'파일이나 기기 사본을 선택하세요.')
  unlock.disabled=true;check(!f||f.size<=268435456,'백업이 너무 큽니다.')
  let obj
  if(f&&/\.json$/i.test(f.name)){const old=JSON.parse(await f.text());await verify(old);obj={log:old,issues:[],slots:[]}}
  else{
   obj=await Papers.unlock(f?new Uint8Array(await f.arrayBuffer()):await Papers.local('get',k),password)
   await inspectBackup(obj)
  }
  check(unlock.isConnected&&$('dlg').open&&!wait&&!loading,'복구 창이 닫혔거나 작업 중입니다.')
  const handoff=obj.schema==='rs-transfer/1'
  const privatePass=handoff?v('privateRecovery'):password
  check(!handoff||privatePass.length>=10&&privatePass!==password,'인수 후 자동 저장에 사용할 새 암호를 입력하세요. 인계 파일 암호와 달라야 합니다.')
  if((log.length||pending||wb||closeLedger||v('names')||v('title'))&&!confirm('기록과 입력 중인 명부·설정을 교체합니다. 별도 백업을 확인했습니까?'))return
  clearPreviousInputs()
  log=obj.log;issues.clear();slots.clear();backupParents.clear()
  for(const [id,x] of obj.issues)issues.set(id,x)
  for(const [id,x] of obj.slots)slots.set(id,x)
  chainStart='';cur=null;lastError='';report=null
  if(obj.schema&&obj.schema!=='rs-backup/2'){
   chainStart=obj.chainStart
   for(const [id,x] of obj.parents)backupParents.set(id,x)
  }
  latestBackup=!f&&obj.schema==='rs-checkpoint/1'?k:''
  checkpointSeal=latestBackup?(log[0]?.before||obj.pending?.seals.before):''
  pending=obj.pending?.p?.scope==='online'&&obj.pending.p.mock===false?obj.pending:null
  const restored=pending?.p||log.at(-1)?.pre
  if(restored?.scope==='online'){
   $('org').value=restored.org;$('project').value=restored.project;$('round').value=restored.round;$('title').value=restored.title
  }
  $('vaultPass').value=privatePass;$('restorePass').value='';$('privateRecovery').value=''
  $('dlg').close();html('dc','')
  show('empty',true);show('result',false);show('issuedCard',false);html('issuedCard','');html('list','')
  refreshScope();pendingCard();historyList();dirty=false
  if(log.length)openLog(log.length-1)
  if(pending)$('online').scrollIntoView()
  workflow((handoff?'선택 회차 복구 완료 · 별도 암호로 이 회차만 저장합니다.':'보관 자료 검사를 마쳤습니다.')+' 발급·취소 상태는 공개 조회에서 확인하세요.')
 }catch(e){errorBox(e)}finally{unlock.disabled=false}
}
function verifyDesk(){
 dialog('공개 ZIP · 파일 대조','<p>배포 받은 원본 ZIP을 선택하세요. 파일을 이 기기에서 검사합니다. 온라인 발급본은 서명과 현재 발급 상태도 확인합니다.</p><label>공개 ZIP<input id="verifyZip" type="file" accept=".zip"></label><button class="primary" onclick="checkArchive()">파일 검사</button><div id="zipResult"></div>')
}
async function checkArchive(){
 try{
  const file=$('verifyZip').files[0];check(file&&file.size<=134217728,'128MB 이하의 ZIP을 선택하세요.')
  const bytes=new Uint8Array(await file.arrayBuffer());checkZipLimits(bytes)
  const z=fflate.unzipSync(bytes),parse=k=>JSON.parse(Draw.dec.decode(z[k]))
  check(z['manifest.json'],'검증 목록 없음')
  const m=parse('manifest.json')
  check(m.pdfName!==m.xlsxName&&/^[^/\\]+\.pdf$/.test(m.pdfName)&&/^[^/\\]+\.xlsx$/.test(m.xlsxName)&&Object.keys(z).every(n=>['manifest.json','signature.json',m.pdfName,m.xlsxName].includes(n)),'목록과 압축 내용이 다릅니다.')
  check(!m.code||z['signature.json'],'온라인 서명 자료 없음')
  for(const k of ['pdf','xlsx']){const b=z[m[k+'Name']];check(b,k+' 자료 없음');check(b.length===m[k+'Bytes']&&await Draw.sha(b)===m[k],k+' 불일치')}
  let note='서명 없음 · 묶음 내부 일치만 확인'
  if(z['signature.json']){
   note='서명 미확인 · 온라인 조회 필요'
   if(WITH_SERVER){
    const cfg=await bridge('config');check(await DrawTrust.signed({...parse('signature.json'),manifest:m},cfg),'발급 서명 불일치')
    note=(cfg.mock?'개발용 모의 ':'')+'발급 서명 일치 · '+await checkStatus(m)
   }
  }
  put('zipResult','PDF와 엑셀 원본 해시 일치 · '+note)
 }catch(e){put('zipResult',fmtMsg(e))}
}
async function checkStatus(m){
 const state=await bridge('record/'+encodeURIComponent(m.code)),cfg=await bridge('config')
 check(await DrawTrust.status(state,cfg)&&state.statusProof.data.id===m.id&&state.issues.some(a=>Draw.same(a.manifest,m)),'발급 상태 서명 불일치')
 return state.status==='revoked'?'취소된 문서':state.statusProof.data.number!==m.number?'정정 전 문서':'현재 등록본'
}
async function verifyNow(){
 const r=cur,a=currentIssue(r),items=[]
 let status='해당 없음',external='해당 없음'
 try{
  if(r.server){
   status='미확인 · 등록 서버 필요';external=r.server.mock?'모의 난수 · 외부 확인 없음':'외부 출처 미확인'
   if(WITH_SERVER){
    try{
     const cfg=await bridge('config')
     check(await DrawTrust.check(r.server,cfg)&&await DrawTrust.signed({...a.proof,manifest:a.manifest},cfg)&&a.manifest.seal===r.before,'발급 서명 불일치')
     status=(cfg.mock?'개발용 모의 ':'')+'서명 일치 · '+await checkStatus(a.manifest)
     if(!cfg.mock&&r.server.beacon.round){
      try{const c=await bridge('beacon/'+r.server.code);external=c.verified?(c.randomness===r.server.beacon.randomness&&c.round===r.server.beacon.round?'외부 출처 일치':'외부 출처 불일치'):'외부 출처 미확인'}catch{external='외부 출처 미확인'}
     }
    }catch(e){status='미확인 또는 불일치 · '+fmtMsg(e)}
   }
  }
  items.push(['서명 및 상태',status])
  await Papers.checkFiles(a);items.push(['발급 파일','PDF · 엑셀 해시 일치'])
  const n=await Draw.replay(r,findRec(r.pre.parent))
  items.push(['명단 및 설정','입력 봉인값 일치'],['난수 근거',r.pre.change?.kind==='succession'?'승계 · 난수 미사용':(r.server?'시드 대조 일치':'기기 난수열 재생')+' / '+external],['추첨 재현',n+'건 순번 및 결과 일치'])
 }catch(e){items.push(['검증 중단',fmtMsg(e)])}
 report={number:a?.number,items}
 dialog('검증 결과',table(['검사 항목','판정'],items)+(r.pre.sourceDigest?'<label>최초 등록한 명단 파일 대조 · 선택<input id="compareSource" type="file"></label><p id="compareNote">원본 파일 선택 전 · 미확인</p>':'')+'<p class="hint">자체 검증은 자료의 일관성을 확인합니다. 신청 자격이나 다른 기기의 추첨은 확인할 수 없습니다.</p><button onclick="save(new Blob([json(report)],{type:\'application/json\'}),\'검증보고서.json\')">검증 보고서 받기</button>')
 if($('compareSource'))$('compareSource').onchange=async e=>{
  let f=e.target.files[0];if(!f)return
  const msg=f.size<=41943040&&await Draw.sha(await f.arrayBuffer())===r.pre.sourceDigest?'원본 명단 파일 일치':'원본 명단 파일 불일치'
  put('compareNote',msg);report.source=msg
 }
}
