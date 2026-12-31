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
  }catch{if(s.stream)s.stream.getTracks().forEach(t=>t.stop())}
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
    files.set(s.id,{events:s.events,video,hash:video?await Draw.sha(video):null})
   }
  }catch{}finally{clearInterval(s.timer);s.stream?.getTracks().forEach(t=>t.stop());current=null}
 }
 return {start,mark,finish,get:id=>files.get(id)}
})()
async function exportEvidence(){
 try{
  const r=cur,cap=DrawCapture.get(r.id),a=currentIssue(r)
  await Draw.replay(r,findRec(r.pre.parent))
  const record=await bridge('record/'+r.server.code),cfg=await bridge('config')
  check(await DrawTrust.status(record,cfg)&&await DrawTrust.check(record,cfg),'서명 확인 실패')
  const proof=await DrawRules.packageProof(Draw,r.pre,findRec(r.pre.parent),r)
  const previous=r.pre.change?await bridge('record/'+r.pre.guard.prior):null
  await DrawRules.verifyResult(record,record.publicResult,proof,previous)
  const evidence=await (await fetch('/api/draw-login/secure/evidence?code='+r.server.code,{cache:'no-store'})).json()
  const files={'proof.json':Draw.enc(JSON.stringify({record,proof,previous,signature:evidence.signature,media:evidence.media,events:cap?.events||[]})),
   'issuer.json':Draw.enc(JSON.stringify(cfg)),[a.manifest.pdfName]:Papers.decode(a.pdf),[a.manifest.xlsxName]:Papers.decode(a.xlsx)}
  if(cap?.video&&cap.hash===evidence.media)files['progress.webm']=cap.video
  save(new Blob([fflate.zipSync(files,{level:0})],{type:'application/zip'}),'00DRAW-'+r.server.code+'-audit.zip')
 }catch(e){errorBox(e)}
}
