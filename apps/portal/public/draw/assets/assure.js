'use strict'
async function drawPolicy(data){
 const res=await fetch('/api/draw-login/secure/policy',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),redirect:'error'})
 const item=await res.json()
 check(res.ok,item.error||'기관 정책 확인 오류')
 return item
}
// Record a separate public-safe progress board. Never capture the desktop, microphone or names.
const DrawCapture=(()=>{
 let current=null
 const files=new Map()
 function frame(){
  const s=current
  if(!s?.ctx)return
  const c=s.ctx
  c.fillStyle='#0b2149';c.fillRect(0,0,960,540)
  c.fillStyle='#7bdbff';c.font='bold 26px sans-serif';c.fillText('00 DRAW    /    공개 진행 기록',54,72)
  c.fillStyle='white';c.font='bold 42px sans-serif';c.fillText(s.state,54,185)
  c.font='24px sans-serif';c.fillText('확인코드  '+s.code+'    ·    '+s.beacon,54,265)
  c.font='19px monospace';c.fillText('입력 봉인값',54,340);c.fillText(s.seal,54,382)
  c.fillStyle='#9ebce9';c.fillText(new Date().toISOString()+'   UTC',54,475)
 }
 function start(d,seal){
  const s=current={id:d.id,code:d.code,seal,state:'승인 확인',beacon:'난수 대기',events:[],chunks:[]}
  try{
   const canvas=document.createElement('canvas');canvas.width=960;canvas.height=540
   s.ctx=canvas.getContext('2d');frame()
   const stream=s.stream=canvas.captureStream(5)
   const recorder=s.rec=new MediaRecorder(stream,{mimeType:'video/webm',videoBitsPerSecond:450000})
   recorder.ondataavailable=e=>{if(e.data.size)s.chunks.push(e.data)}
   recorder.start(1000);s.timer=setInterval(frame,250)
  }catch{s.reason='이 브라우저에서 진행 영상 녹화를 지원하지 않습니다.';if(s.stream)s.stream.getTracks().forEach(t=>t.stop())}
 }
 function mark(d){
  if(!current)return
  current.state=({waiting:'공개 난수 대기',drawn:'추첨 결과 확정',issued:'발급 완료',revoked:'회차 취소'})[d.status]||'상태 확인'
  current.beacon=d.receipt?.data.beaconRound?'drand #'+d.receipt.data.beaconRound:'지정 순위 승계'
  const status=d.status
  if(current.events.at(-1)?.status!==status)current.events.push({status,time:new Date().toISOString(),round:d.receipt?.data.beaconRound||0})
  frame()
 }
 async function finish(drop=false){
  const s=current;if(!s)return
  try{
   if(s.rec?.state==='recording'){
    if(!drop)await new Promise(r=>setTimeout(r,750))
    await new Promise(resolve=>{s.rec.onstop=resolve;setTimeout(resolve,1800);s.rec.stop()})
   }
   if(!drop){
    const video=s.chunks.length?new Uint8Array(await new Blob(s.chunks).arrayBuffer()):null
    files.set(s.id,{events:s.events,video,reason:video?'':s.reason||'녹화 자료가 없어 진행 상태만 보관했습니다.',hash:video?await Draw.sha(video):null})
   }
  }catch{if(!drop)files.set(s.id,{events:s.events,reason:'영상 저장 중 오류가 발생했습니다.'})}finally{clearInterval(s.timer);s.stream?.getTracks().forEach(t=>t.stop());current=null}
 }
 return {start,mark,finish,get:id=>files.get(id)}
})()
async function previousEvidence(code){
 const read=async part=>{
  const res=await fetch('/api/draw-login/secure/evidence?code='+encodeURIComponent(code)+(part===undefined?'':'&part='+part),{cache:'no-store',redirect:'error',credentials:'omit'})
  check(res.ok,'직전 회차 증거를 확인할 수 없습니다.')
  return res.json()
 }
 const {chunks,proof}=await read()
 if(!chunks)return proof
 check(Number.isSafeInteger(chunks.count)&&chunks.count>0&&chunks.count<=256&&chunks.bytes<=32*1024*1024,'직전 회차 증거의 분할 목록이 올바르지 않습니다.')
 const parts=[]
 let chars=0
 for(let i=0;i<chunks.count;i++){
  const {part,text}=await read(i)
  check(part===i&&typeof text==='string'&&text.length&&(chars+=text.length)<=chunks.bytes,'직전 회차 증거 일부가 없습니다.')
  parts.push(text)
 }
 const joined=parts.join('')
 check(Draw.enc(joined).length===chunks.bytes&&await Draw.sha(joined)===chunks.digest,'직전 회차 증거 파일이 일치하지 않습니다.')
 return JSON.parse(joined)
}
async function exportEvidence(){
 try{
  const r=cur,cap=DrawCapture.get(r.id),a=currentIssue(r)
  await Draw.replay(r,findRec(r.pre.parent))
  const record=await bridge('record/'+r.server.code),cfg=await bridge('config')
  check(await DrawTrust.status(record,cfg)&&await DrawTrust.check(record,cfg),'서명 확인 실패')
  const proof=await DrawRules.packageProof(Draw,r.pre,findRec(r.pre.parent),r)
  const previous=r.pre.guard?.prior?await bridge('record/'+r.pre.guard.prior):null
  if(previous)check(previous.code===r.pre.guard.prior&&previous.org===record.org&&previous.project===record.project&&previous.round+1===record.round&&await DrawTrust.status(previous,cfg),'이전 회차 증거의 서명이 일치하지 않습니다.')
  const previousProof=proof.layout.vacancy&&previous?await previousEvidence(previous.code):undefined
  await DrawRules.verifyResult(record,record.publicResult,proof,previous,previousProof)
  const res=await fetch('/api/draw-login/secure/evidence?code='+r.server.code,{cache:'no-store'})
  check(res.ok,'발급 이력을 조회할 수 없습니다. 같은 회차에서 다시 시도하세요.')
  const evidence=await res.json()
  check(record.status==='issued'&&a?.number===record.number&&!evidence.legacy,'취소 상태와 최신 문서 번호를 확인하세요.')
  await Papers.checkFiles(a)
  check(Draw.same(a.manifest,record.issues.at(-1).manifest),'원본 파일과 발급 대장이 일치하지 않습니다.')
  const capture=cap?.video&&cap.hash===evidence.media?'진행 영상 일치':cap?.reason||'이번 기기에서 일치하는 영상 자료를 찾지 못했습니다.'
  const files={'proof.json':Draw.enc(JSON.stringify({record,proof,previous,previousProof,signature:evidence.signature,media:evidence.media,capture,events:cap?.events||[]})),
   'issuer.json':Draw.enc(JSON.stringify(cfg)),[a.manifest.pdfName]:Papers.decode(a.pdf),[a.manifest.xlsxName]:Papers.decode(a.xlsx)}
  if(cap?.video&&cap.hash===evidence.media)files['progress.webm']=cap.video
  save(new Blob([fflate.zipSync(files,{level:0})],{type:'application/zip'}),'00DRAW-'+r.server.code+'-audit.zip')
 }catch(e){errorBox(e)}
}
