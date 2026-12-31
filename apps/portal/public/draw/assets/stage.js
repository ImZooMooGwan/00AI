let scene=null,recording=null,timer,rolling,background,ctxAudio
function publicView(){
 check(cur?.schema&&currentIssue(cur),'먼저 문서를 발급하세요.')
 const d=Draw.publicData(cur,currentIssue(cur));check(d.rows.length,'요약 전용 회차는 명단이 비공개입니다.');return d
}
function canvasPage(c,d,items,caption){
 const g=c.getContext('2d'),w=c.width,h=c.height
 g.fillStyle='#102344';g.fillRect(0,0,w,h)
 const line=(s,x,y,sz,color,align='left',width=w-140)=>{
  g.fillStyle=color;g.font='600 '+sz+'px "Malgun Gothic","Noto Sans CJK KR",sans-serif';g.textAlign=align;g.fillText(s,x,y,width)
 }
 line((d.mock?'모의 추첨　/　':'')+d.org,62,60,24,'#90c8ff')
 line(d.code||d.number,w-62,60,23,'#b8dcea','right',w*.45)
 line(d.title,62,129,40,'#fff')
 if(items.length===1){
  const a=items[0]
  line(a.slice(0,-1).join('　·　'),w/2,300,45,'#87e4d1','center')
  line(a.at(-1),w/2,464,108,'white','center')
 }else if(!items.length){
  line(caption,w/2,384,49,'white','center')
 }else{
  const sz=Math.min(39,395/items.length)
  items.forEach((r,i)=>{
   const y=206+i*sz*1.13
   line(r.slice(0,-1).join('　 · 　'),65,y,sz*.8,'#bbdbea','left',530)
   line(r.at(-1),w-65,y,sz,'#fff','right',530)
  })
 }
 line(caption,62,h-45,25,'#93daca');line(d.mock?'실제 선발 효력 없음':'공공 선정 시스템 00 DRAW',w-62,h-45,21,'#bdd2ee','right')
}
function present(){
 try{
  const d=publicView()
  scene={d,pos:0,seq:[],n:0,mode:idx('reveal'),auto:ck('auto'),sound:ck('sound'),dur:Number(v('duration'))*1000}
  if(scene.sound)try{ctxAudio??=new AudioContext();ctxAudio.resume()}catch{}
  show('notice',false);show('stage',true)
  document.querySelectorAll('main,header').forEach(x=>x.inert=true)
  html('stage','<canvas id="showCanvas" width="1280" height="720"></canvas><div class="row"><button id="next" onclick="advance()">결과 공개</button><button id="recordBtn" onclick="recordToggle()">녹화 시작</button><button onclick="full()">전체화면</button><button id="closeStage" onclick="endStage()">발표 종료</button></div><p id="stageStatus" aria-live="polite">공개 결과만 표시합니다. 녹화는 이 화면의 발표 영역만 저장합니다.</p>')
  canvasPage($('showCanvas'),d,[],'발표 대기　·　'+d.rows.length+'건')
 }catch(e){errorBox(e)}
}
function advance(){
 clearTimeout(timer)
 if(!scene||scene.pos>=scene.d.rows.length)return
 const s=scene,all=s.d.rows,start=s.pos
 let end=start+1
 if(s.mode===1)while(end<all.length&&all[end][0]===all[start][0])end++
 if(s.mode===2)end=all.length
 $('next').disabled=true
 function reveal(){
  clearInterval(rolling)
  if(scene!==s)return
  s.pos=end;s.seq=all.slice(start,end);s.n=0
  function page(){
   if(scene!==s)return
   const a=s.seq.slice(s.n,s.n+12)
   canvasPage($('showCanvas'),s.d,a,(start+s.n+1)+'–'+(start+s.n+a.length)+' / '+all.length)
   put('stageStatus',a.map(row=>row.join(' · ')).join('　 |　'))
   s.n+=a.length
   const more=s.n<s.seq.length
   const next=$('next');next.disabled=false;next.hidden=!more&&s.pos===all.length
   put('next',more?'다음 쪽':'다음 결과 공개')
   next.onclick=more?page:advance
   if(s.auto&&!next.hidden)timer=setTimeout(next.onclick,2300)
  }
  page()
  if(s.sound&&ctxAudio){const o=ctxAudio.createOscillator(),g=ctxAudio.createGain();g.gain.value=.05;o.connect(g).connect(ctxAudio.destination);o.start();o.stop(ctxAudio.currentTime+.15)}
 }
 if(s.dur){
  const t=Date.now()
  rolling=setInterval(()=>Date.now()-t>=s.dur?reveal():canvasPage($('showCanvas'),s.d,[],'공개까지 '+Math.ceil((s.dur-Date.now()+t)/1000)+'초'),90)
 }else reveal()
}
function recordToggle(){
 if(recording){recording.stop();recording=null;put('recordBtn','녹화 시작');return}
 try{
  const c=$('showCanvas'),d=scene.d,stream=c.captureStream(15)
  const rec=new MediaRecorder(stream,{mimeType:'video/webm'}),data=[]
  rec.ondataavailable=e=>{if(e.data.size)data.push(e.data)}
  rec.onstop=()=>{stream.getTracks().forEach(x=>x.stop());if(data.length)save(new Blob(data,{type:'video/webm'}),(d.mock?'모의_':'')+d.number+'_발표.webm')}
  rec.onerror=()=>{if($('stageStatus'))put('stageStatus','녹화 실패 · 발표는 계속할 수 있습니다.')}
  rec.start();recording=rec;put('recordBtn','녹화 종료')
  c.getContext('2d').drawImage(c,0,0)
 }catch{put('stageStatus','이 환경에서는 녹화할 수 없습니다. 발급 결과는 유지됩니다.')}
}
function endStage(){
 clearTimeout(timer);clearInterval(rolling)
 if(recording)recordToggle()
 scene=null
 html('stage','<h1>발표를 마쳤습니다.</h1><p>화면 공유를 먼저 중지하세요.</p><button id="returnDesk" onclick="show(\'stage\',false);lock(false)">업무 화면으로 돌아가기</button>')
}
async function copyPublic(nums){
 try{const d=publicView(),txt=d.rows.map(r=>nums?r.at(-1):r.join('\t')).join('\n')
 try{await navigator.clipboard.writeText(txt);toast('공개용 정보만 복사했습니다.')}catch{dialog('공개용 복사','<textarea rows="10" id="clip" readonly></textarea>');$('clip').value=txt;$('clip').select()}
 }catch(e){errorBox(e)}
}
function savePNG(){
 try{
  const d=publicView(),c=document.createElement('canvas');c.width=1280;c.height=720
  const k=Number(prompt('저장할 공개 결과 쪽 번호 (한 쪽에 12건, 총 '+Math.ceil(d.rows.length/12)+'쪽)','1'))
  check(Number.isInteger(k)&&k>=1&&k<=Math.ceil(d.rows.length/12),'쪽 번호 확인')
  canvasPage(c,d,d.rows.slice((k-1)*12,k*12),k+' / '+Math.ceil(d.rows.length/12))
  c.toBlob(b=>save(b,(d.mock?'모의_':'')+d.number+'_'+k+'.png'))
 }catch(e){errorBox(e)}
}
function help(){
 dialog('공공 선정 시스템 00 DRAW',
  '<h3>1. 대상과 조건 등록</h3><p>추첨 제목을 입력하고, 번호를 생성하거나 명단을 등록하세요. 명단은 10만 행, 그룹은 500개까지 사용할 수 있습니다. 그룹별 순번은 각 그룹의 1번부터 시작합니다.</p>'+
  '<h3>2. 승인 요청</h3><p>주최 기관과 사업 ID를 입력하고 공개 범위를 확인하세요. 복구 암호를 정하고 승인 요청을 보냅니다. 본인이 등록한 회차는 <b>직접 승인</b>을 누르고 조건을 확인하세요. 별도 검토가 필요하면 확인코드와 입력 봉인값을 지정된 승인자에게 전달하고 <a href="/draw/admin" target="_blank" rel="noopener">승인 관리</a>에서 승인할 때까지 기다리세요. 두 경우 모두 요청한 계정으로 <b>승인 확인 후 추첨 실행 및 발급</b>을 눌러야 추첨이 시작됩니다. 난수 확인이 지연되면 같은 회차에서 이어서 진행하세요.</p>'+
  '<h3>3. 발급과 보관</h3><p>공개할 PDF와 엑셀에는 지정한 범위의 결과만 담깁니다. 명단과 발급 파일은 암호화 백업을 받아 기관에서 보관하세요. 복구 암호를 잊으면 백업을 열 수 없습니다.</p>'+
  '<h3>4. 인증서 진위 확인</h3><p>누구나 PDF의 QR 코드를 스캔하거나 <a href="/draw/verify" target="_blank" rel="noopener">인증서 조회</a>에 확인코드를 입력해 발급 상태와 결과를 조회할 수 있습니다. 원본 여부는 조회 화면에서 PDF 또는 엑셀 파일을 선택해 확인하세요.</p>'+
  '<details><summary>오픈소스 사용권</summary><pre style="white-space:pre-wrap">'+E($('license').textContent)+'</pre></details>')
}
document.addEventListener('click',e=>{if(!$('toolsMenu').contains(e.target))$('toolsMenu').open=false})
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('toolsMenu').open)$('toolsMenu').open=false})
refreshScope();source(0)
