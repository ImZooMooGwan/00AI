/* Original binary files are retained in the encrypted backup. */
globalThis.Papers=(()=>{
'use strict'
const {sha,enc,dec,must,hex,random,canon}=Draw
const clean=x=>typeof x==='string'?x.replace(/[\u0000-\u0008\u000b-\u001f]/g,' ').replace(/^(\s*[=@+\-])/,"'$1"):x
const jsonBytes=o=>enc(JSON.stringify(o,null,2))
function worksheet(w,title,data,widths){
 const sh=XLSX.utils.aoa_to_sheet(data.map(row=>row.map(clean)))
 sh['!cols']=widths.map(wch=>({wch}))
 if((title==='공개 결과'||title==='베타 공개 결과')&&data.length>1)sh['!autofilter']={ref:sh['!ref']}
 XLSX.utils.book_append_sheet(w,sh,title)
}
function excel(d){
 const beta=d.org?.startsWith('[베타·소속 미확인] ')
 const w=XLSX.utils.book_new()
 const [all,ex,valid,a,b,rest]=d.counts
 const meta=[['항목','내용'],['서비스','공공 선정 시스템 00 DRAW'],['문서 구분','추첨 결과 인증서'],['발급번호',d.number],['주최 기관',d.org],['추첨명',d.title],['추첨 ID',d.drawId],['회차',d.round],['추첨 시각',d.time],['최초 발급 시각',d.firstIssued||d.issued],['문서 발급 시각',d.issued],['이전 문서',d.previous||''],['시각 기준',d.online?'발급 서버 (추첨) · 기기 (문서 작성)':'기기 시각'],['방법',d.method],['처리',d.action],['엔진',d.algorithm],['전체',all],['제외',ex],['유효',valid],[d.orderOnly?'배정':'본선정',a],['예비',b],['미배정',rest],['명단 봉인',d.hashes[0]],['설정 봉인',d.hashes[1]],['결과 검증값',d.hashes[2]],['비고',d.note]]
 if(beta){
  meta[2][1]='베타 테스트 결과서 · 공식 선정용 사용 불가'
  meta[4][0]='입력 소속'
  meta.splice(3,0,['확인 범위','본인이 입력한 소속입니다. 재직 여부와 기관 승인은 확인되지 않았습니다.'])
 }
 if(d.channel)meta.push(['처리 구분',d.channel])
 if(d.online)meta.push(['확인코드',d.code],['발급 내역',d.url],['난수 출처',d.beacon])
 worksheet(w,beta?'베타 발급 정보':'발급 정보',meta,[22,beta?132:90])
 worksheet(w,beta?'베타 공개 결과':'공개 결과',[d.heads,...d.rows],d.heads.map(()=>29))
 worksheet(w,beta?'베타 유형별 집계':'유형별 집계',[['구분','유효',d.orderOnly?'배정':'본선정','예비'],...d.groups],[36,18,18,18])
 const x=XLSX.write(w,{bookType:'xlsx',type:'array',compression:true})
 return new Uint8Array(x)
}
const base64=b=>{let a='';for(let i=0;i<b.length;i+=32768)a+=String.fromCharCode(...b.subarray(i,i+32768));return btoa(a)}
const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
function newIssue(rec,prior=null,org='',reason=''){
 const version=(prior?.version||0)+1
 const issued=new Date().toISOString()
 return {firstIssued:prior?.firstIssued||prior?.issued||issued,number:'RS-'+rec.time.slice(0,10).replaceAll('-','')+'-'+rec.id.replace(/-/g,'').slice(0,12).toUpperCase()+'-V'+version,version,issued,org:org||prior?.org||rec.pre.org,previous:prior?.number||'',reason}
}
function bundle(issue){
 const {manifest,proof,pdf,xlsx}=issue
 const data={[manifest.pdfName]:decode(pdf),[manifest.xlsxName]:decode(xlsx),'manifest.json':jsonBytes(manifest)}
 if(proof)data['signature.json']=jsonBytes(proof)
 return fflate.zipSync(data,{level:0})
}
async function issue(rec,slot,sign){
 must(rec.pre.scope==='online'&&rec.server&&!rec.pre.mock&&!rec.server.mock,'승인된 온라인 추첨만 발급할 수 있습니다.')
 const d=Draw.publicData(rec,slot)
 if(rec.pre.org?.startsWith('[베타·소속 미확인] '))must(d.org===rec.pre.org,'베타 테스트 발급 소속이 변경되었습니다.')
 d.channel=d.org?.startsWith('[베타·소속 미확인] ')?'베타 테스트 · 소속 직접 입력 · 공식 선정용 사용 불가':rec.pre.guard?.office?'기관 등록 · 분리 승인':rec.pre.guard?.managed?'이전 등록 사업':'개인 업무 · 기관 소속 미확인'
 const xlsx=slot.prepared?decode(slot.prepared.xlsx):excel(d)
 d.hashes[3]=await sha(xlsx)
 const pdf=slot.prepared?decode(slot.prepared.pdf):await makePDF(d)
 must(pdf?.length>500,'PDF 파일을 만들지 못했습니다.')
 const prefix=slot.number
 const manifest={number:slot.number,issued:slot.issued,pdf:await sha(pdf),xlsx:d.hashes[3],pdfBytes:pdf.length,xlsxBytes:xlsx.length,pdfName:prefix+'.pdf',xlsxName:prefix+'.xlsx'}
 let proof=null,final=manifest
 if(rec.server){
  // Deliberately copy only the same public fields that appear in the certificate.
  const {counts,groups,orderOnly,heads,rows,method}=d
  const publicResult={counts,groups,orderOnly,heads,rows,method,summary:rec.pre.policy==='summary'}
  const prepared=slot.prepared||{pdf:base64(pdf),xlsx:base64(xlsx),manifest}
  must(Draw.same(prepared.manifest,manifest),'보관한 발급 파일이 변경되었습니다.')
  let signed=await sign(manifest,publicResult,prepared)
  must(signed.manifest?.pdf===manifest.pdf&&signed.manifest?.xlsx===manifest.xlsx&&signed.manifest?.number===slot.number,'등록한 파일 검증값 불일치')
  proof={keyId:signed.keyId,signature:signed.signature};final=signed.manifest
 }
 const {prepared,...meta}=slot
 const result={...meta,manifest:final,proof,pdf:base64(pdf),xlsx:base64(xlsx)}
 bundle(result)
 return result
}
async function checkFiles(issue){
 must(issue?.manifest&&issue.pdf&&issue.xlsx,'원본 파일 자료 없음')
 must(await sha(decode(issue.pdf))===issue.manifest.pdf,'PDF 불일치')
 must(await sha(decode(issue.xlsx))===issue.manifest.xlsx,'엑셀 불일치')
}
const prefix=enc('RS-AUDIT-2\n')
async function keyFor(password,salt){
 const raw=await crypto.subtle.importKey('raw',enc(password),'PBKDF2',false,['deriveKey'])
 return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},raw,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
}
async function protect(data,password){
 must(password.length>=10,'복구 암호를 10자 이상 입력하세요.')
 const salt=random(16),iv=random(12),key=await keyFor(password,salt)
 const packed=fflate.gzipSync(enc(JSON.stringify(data)),{level:1})
 const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:prefix},key,packed)
 const result=new Uint8Array(prefix.length+28+encrypted.byteLength)
 result.set(prefix);result.set(salt,prefix.length);result.set(iv,prefix.length+16);result.set(new Uint8Array(encrypted),prefix.length+28)
 return result
}
async function unlock(bytes,password){
 must(bytes.length<=256*1024*1024&&bytes.length>64&&prefix.every((v,i)=>bytes[i]===v),'지원하지 않는 백업 형식입니다.')
 let q=prefix.length
 const key=await keyFor(password,bytes.slice(q,q+16))
 try{
  const clear=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(q+16,q+28),additionalData:prefix},key,bytes.slice(q+28))
  must(new DataView(clear).getUint32(clear.byteLength-4,true)<=512*1024*1024,'자료 크기 초과')
  return JSON.parse(dec.decode(fflate.gunzipSync(new Uint8Array(clear))))
 }catch{throw Error('암호가 다르거나 복구 파일이 손상되었습니다.')}
}
function local(action,id,value){
 return new Promise((resolve,reject)=>{
  const q=indexedDB.open('drawRecordsV2',1)
  q.onupgradeneeded=()=>q.result.createObjectStore('vault')
  q.onerror=()=>reject(q.error)
  q.onsuccess=()=>{
   const db=q.result,tx=db.transaction('vault','readwrite'),obj=tx.objectStore('vault')
   let req=action==='list'?obj.getAllKeys():action==='store'?obj.put(value,id):action==='delete'?obj.delete(id):obj.get(id)
   tx.oncomplete=()=>{db.close();resolve(req.result)}
   tx.onabort=()=>{db.close();reject(tx.error)}
  }
 })
}
return {newIssue,bundle,issue,excel,checkFiles,base64,decode,protect,unlock,local,clean}
})()
