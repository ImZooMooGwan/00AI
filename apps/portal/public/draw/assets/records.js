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
 (old?'<p>기존 기록 해시 일치 · 추첨 재현 자료 없음</p>':'')+retry+(a?
 '<div class="hint">'+E(a.number+' · '+stamp(cur.time)+' KST'+(cur.server?' · 확인코드 '+cur.server.code:''))+ '</div>'+link+
 '<div class="bar downloads"><button id="dlZip" class="primary" onclick="downloadIssue(\'zip\')">PDF·엑셀 함께 받기</button><button id="dlPdf" onclick="downloadIssue(\'pdf\')">PDF만 받기</button><button id="dlExcel" onclick="downloadIssue(\'xlsx\')">공개 엑셀</button></div>'+
 '<p class="hint">공개본은 아래 조회 필터의 영향을 받지 않습니다. '+(p.policy==='summary'?'명단을 제외한 요약본입니다.':'공개번호만 포함됩니다.')+'</p>'+
 (p.rules==='3.0'?'<div class="row"><button onclick="exportEvidence()">감사 자료 ZIP</button><span class="hint">'+(DrawCapture.get(cur.id)?.video?'공개용 진행 영상 포함 · 창을 닫기 전 저장하세요.':E(DrawCapture.get(cur.id)?.reason||'현재 기기에 영상이 없습니다. 검증 JSON은 별도로 저장됩니다.'))+'</span></div>':'')+
 '<div class="row"><button id="verifyNow" onclick="verifyNow()">검증하기</button><button id="openStage" onclick="present()">발표 화면</button>'+(liveRecord(cur)&&p.rules==='3.0'?'<button onclick="correction()">정정 발급</button>':'')+'<button onclick="saveLog()">암호화 백업</button></div>'+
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
 dialog('재추첨 · 충원','<p>'+E(p.title)+' · '+p.round+'회에서 이어서 실행합니다.</p><label>처리 방식<select id="redo"><option>동일 조건 전체 재추첨</option><option>기존 선정·예비 제외 후 추가 추첨</option>'+(Draw.orderOnly(p)?'':'<option>선정 취소 후 무작위 대체</option><option>예비순위 승계</option>')+'</select></label><label>추가 인원 (추가 추첨만 해당)<input id="more" type="number" value="1"></label><label>취소할 본선정 접수번호 (충원·대체)<input id="cancel"></label><label>처리 사유<input id="why" maxlength="120"></label><button class="primary" onclick="redo()">변경 조건 확인</button>')
}
function redo(){
 try{
 const k=idx('redo'),reason=v('why'),old=cur.pre
 check(reason,'처리 사유를 입력하세요.')
 let p
 if(k>=2)p=Draw.substitute(cur,k===2?'replace':'succession',v('cancel'),reason)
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
async function saveLog(){
 try{
  check(log.length||pending,'저장할 기록이 없습니다.')
  if(v('vaultPass').length<10){
   dialog('기록 보호','<p>명단과 내부 원본, 발급 파일을 암호화합니다. 복구 암호는 별도로 보관하세요.</p><label>복구 암호<input type="password" id="newSecret" autocomplete="new-password"></label><button class="primary" id="makeBackup" onclick="if(v(\'newSecret\').length>=10){$(\'vaultPass\').value=v(\'newSecret\');$(\'dlg\').close();saveLog()}else errorBox(\'10자 이상 필요합니다.\')">암호화 백업 받기</button>')
   return false
  }
  const b=await Papers.protect(records(),v('vaultPass'))
  save(new Blob([b]),'내부_추첨기록_'+(log.at(-1)?.id||pending.key).slice(0,12)+'.rsb')
  dirty=false;toast('백업 다운로드 요청 · 저장된 파일을 확인하세요.');return true
 }catch(e){errorBox(e);return false}
}
async function vault(){
 dialog('이력 복구 · 불러오기','<p>보관한 .rsb 파일 또는 구버전 JSON을 엽니다. 기존 JSON은 읽기 전용입니다.</p><label>복구 파일<input id="restoreFile" type="file" accept=".rsb,.json"></label><label>또는 이 기기에 암호화해 저장한 이력<select id="localKeys"><option value="">선택 안 함</option></select></label><label>복구 암호<input type="password" id="restorePass" autocomplete="off"></label><button class="primary" id="unlockBtn" onclick="loadRecords()">검사 후 불러오기</button><button onclick="deleteVault()">선택한 기기 사본 삭제</button><p class="hint">파일 선택이 우선합니다. 브라우저 데이터 삭제 시 기기 사본이 사라질 수 있습니다.</p>')
 try{const keys=await Papers.local('list');if($('localKeys'))$('localKeys').innerHTML+=options(keys.reverse())}catch{}
}
async function deleteVault(){if(v('localKeys')&&confirm('이 기기의 선택한 사본만 삭제할까요? 별도 백업을 먼저 확인하세요.')){await Papers.local('delete',v('localKeys'));if(latestBackup===v('localKeys'))latestBackup='';$('dlg').close();vault()}}
async function inspectBackup(obj){
 check(obj.schema==='rs-backup/2'&&Array.isArray(obj.log)&&(obj.log.length||obj.pending),'지원하지 않는 백업입니다.')
 const archive=new Map(obj.issues),all=obj.log,seen=new Map()
 const legacy=all.filter(r=>!r.schema)
 if(legacy.length)await verify(legacy)
 for(const [i,r] of all.entries()){
  if(r.schema){
   check(r.pre.prev===(all[i-1]?.hash||''),'회차 연결 불일치')
   await Draw.replay(r,seen.get(r.pre.parent))
   DrawLedger.validate(r.pre)
   for(const a of archive.get(r.id)||[])await Papers.checkFiles(a)
  }
  seen.set(r.id,r)
 }
 if(obj.pending)DrawLedger.validate(obj.pending.p)
 if(obj.pending)check((await Draw.seal(obj.pending.p)).before===obj.pending.seals.before,'승인 요청 조건 불일치')
}
async function loadRecords(){
 const f=$('restoreFile').files[0],k=v('localKeys'),password=v('restorePass')
 try{
  check(f||k,'파일이나 기기 사본을 선택하세요.')
  $('unlockBtn').disabled=true;check(!f||f.size<=268435456,'백업이 너무 큽니다.')
  let obj
  if(f&&/\.json$/i.test(f.name)){const old=JSON.parse(await f.text());await verify(old);obj={log:old,issues:[],slots:[]}}
  else{obj=await Papers.unlock(f?new Uint8Array(await f.arrayBuffer()):await Papers.local('get',k),password);await inspectBackup(obj)}
  if((log.length||pending)&&!confirm('현재 화면의 기록을 교체합니다. 별도 백업을 확인했습니까?'))return
  log=obj.log;issues.clear();slots.clear();for(const [id,x] of obj.issues)issues.set(id,x);for(const [id,x] of obj.slots)slots.set(id,x)
  latestBackup=f?'':k;pending=obj.pending?.p?.scope==='online'&&obj.pending.p.mock===false?obj.pending:null;$('vaultPass').value=password
  $('dlg').close();refreshScope();pendingCard();historyList();dirty=false
  if(log.length)openLog(log.length-1)
  if(pending){
   await recoverTask(pending)
   $('online').scrollIntoView()
  }
  workflow('보관 자료 검사를 마쳤습니다.');toast('기록을 불러왔습니다.')
 }catch(e){errorBox(e)}finally{if($('unlockBtn'))$('unlockBtn').disabled=false}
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
