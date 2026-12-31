/* Selection engine. Public views are built only from the sealed data. */
globalThis.Draw=(()=>{
'use strict'
const te=new TextEncoder(),dec=new TextDecoder(),enc=s=>te.encode(s)
const must=(b,msg)=>{if(!b)throw Error(msg)}
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('')
const bytes=s=>Uint8Array.from(s.match(/../g)||[],x=>parseInt(x,16))
const sha=async b=>hex(await crypto.subtle.digest('SHA-256',typeof b==='string'?enc(b):b))
const random=n=>crypto.getRandomValues(new Uint8Array(n))
const same=(a,b)=>canon(a)===canon(b)
const canon=v=>{
 if(v===null || ['number','string','boolean'].includes(typeof v)){
  must(typeof v!=='number'||Number.isFinite(v),'잘못된 숫자')
  return JSON.stringify(v)
 }
 if(Array.isArray(v))return '['+v.map(canon).join(',')+']'
 must(typeof v==='object','정규화할 수 없는 값')
 return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canon(v[k])).join(',')+'}'
}
const digest=v=>sha(canon(v))
const grouped=p=>p.m===1||p.m===5
const orderOnly=p=>[2,5].includes(p.m)
const used=(rec)=>rec.out.map(o=>rec.pre.rows[o.i].id)
const matchProject=(p,q)=>p.project===q.project&&p.org===q.org&&p.scope===q.scope
const split=(p)=>{
 const map=new Map()
 for(const [i,r] of p.rows.entries())if(!r.x){
  const g=grouped(p)?r.g:''
  if(!map.has(g))map.set(g,[])
  map.get(g).push(i)
 }
 return (grouped(p)?p.q:[['',p.a,p.b]]).map(([g,a,b])=>({g,a,b,bin:map.get(g)||[]}))
}
function prepare(p) {
 must(p.rows.length>0&&p.rows.length<=100000&&new Set(p.rows.map(r=>r.id)).size===p.rows.length&&p.rows.every(r=>r.id),'식별번호 누락 또는 중복')
 const groups=split(p)
 must(groups.length>0&&groups.length<=500&&(!grouped(p)||new Set(groups.map(b=>b.g)).size===groups.length),'그룹 수 또는 이름 오류')
 for(const {g,a,b,bin} of groups){
  must(Number.isInteger(a)&&Number.isInteger(b)&&a>=0&&b>=0&&a+b<=bin.length&&(!grouped(p)||!!g),'정원 오류 · '+g)
  must(!orderOnly(p)||b===0,'순번 배정에 예비 정원이 있습니다.')
 }
 const sum=key=>groups.reduce((s,g)=>s+g[key],0)
 must(sum('a')===p.a&&sum('b')===p.b&&p.a>0&&groups.reduce((s,g)=>s+g.bin.length,0)===p.rows.filter(r=>!r.x).length,'인원 합계 불일치')
 if(p.m===3||p.m===4)must(p.q.reduce((s,q)=>s+q[1],0)===p.a&&new Set(p.q.map(x=>x[0])).size===p.q.length,'팀·등급 오류')
 return groups
}
const safeText=s=>typeof s==='string'&&s.length>0&&!(/[@<>\x00-\x1f]|(?:0\d{1,2}[- .]?\d{3,4}[- .]?\d{4})|\d{6}[- ]?\d{7}|^[=+\-]/.test(s))
function applyCodes(p,policy,column=-1){
 const taken=new Set()
 for(const [i,r] of p.rows.entries()){
  let code
  if(policy==='generated'||policy==='summary'){
   do{code='P-'+hex(random(6)).toUpperCase()}while(taken.has(code)||!safeText(code)||code===r.name)
  }else code=policy==='number'?r.id:r.data[column]
  must(code&&/^[A-Za-z0-9가-힣][A-Za-z0-9가-힣_.-]{0,35}$/.test(code)&&safeText(code)&&code!==r.name&&(!/[가-힣]/.test(code)||/[0-9]/.test(code)),(i+1)+'번째 공개번호를 확인하세요. 연락처·이름 대신 공개 전용 번호를 사용하세요.')
  must(!taken.has(code),(i+1)+'번째 공개번호 중복')
  taken.add(code);r.code=code
 }
 p.policy=policy
}
async function seal(p){
 const {rows,...settings}=p
 const roster=await digest(['roster-v2',p.salt,rows]),config=await digest(['plan-v2',settings])
 return {roster,config,before:p.rules==='3.0'?await DrawRules.seal(roster,config,p.layoutHash):await digest([roster,config])}
}
function binsFor(p,parent){
 let base=prepare(p)
 if(p.change){
  must(parent&&parent.id===p.parent&&matchProject(parent.pre,p),'변경 원회차 누락')
  const old=parent.out.find(o=>o.i===p.change.cancel&&!o.rank)
  must(old,'취소 대상이 본선정자가 아닙니다.')
  const taken=new Set(parent.out.map(o=>o.i))
  const bin=base.find(b=>b.g===(grouped(p)?old.g:'')).bin.filter(i=>!taken.has(i))
  if(p.change.kind==='succession')return [{g:old.g,a:0,b:0,bin:[0]}]
  must(bin.length,'같은 모집유형에 대체할 미선정자가 없습니다.')
  return [{g:old.g,a:1,b:0,bin}]
 }
 return base
}
function changeOrder(p,parent){
 const groups=grouped(p)?p.q.map(([g,a,b])=>[g,0,a,b]):[['',0,p.a,p.b]]
 const old=parent.out.map(o=>[o.g,o.rank?'예비':'본선정',o.rank||o.groupOrder,o.i])
 return DrawRules.vacancyRows(groups,old,parent.out.findIndex(o=>o.i===p.change.cancel),
  p.change.decision.skipped,p.guard.vacancy)
}
function substitute(parent,kind,id,reason,decision={}){

 const p=structuredClone(parent.pre)
 must(!orderOnly(p)&&['succession','replace'].includes(kind),'순번 배정에 승계 규칙이 없습니다.')
 const old=parent.out.find(o=>!o.rank&&p.rows[o.i].id===id)
 must(old&&reason.trim(),'취소할 본선정 번호와 사유를 확인하세요.')
 p.rows[old.i].x='취소 · '+reason
 p.change={kind,cancel:old.i}
 p.parent=parent.id;p.reason=reason;p.round++;p.salt=hex(random(16))
 if(p.guard?.vacancy){
  must(kind==='succession'&&(p.m===0||p.m===1),'이 공고는 예비순위 승계만 허용합니다.')
  const rule=p.guard.vacancy
  const entry=(e,note)=>{
   const type=e.type||'포기'
   must(['포기','자격 미달','서류 미제출','연락 두절'].includes(type)&&typeof note==='string'&&note.trim()&&note.length<=160,'제외 근거를 160자 이내로 입력하세요.')
   const timed=['서류 미제출','연락 두절'].includes(type)
   const start=timed?Date.parse(e.contact):0
   must(!timed||Number.isSafeInteger(start)&&start>0,'연락·서류 요청 시각을 한국 시간으로 입력하세요.')
   return {type,note:note.trim(),start,deadline:timed?start+rule.hours*3600000:0}
  }
  const entries=[entry(decision,reason)]
  const skips=decision.skips||[]
  const byId=new Map(parent.out.map((o,i)=>[p.rows[o.i].id,i]))
  const skipped=skips.map(s=>{
   entries.push(entry(s,s.note))
   return byId.get(s.id)
  })
  const originSalt=parent.pre.change?.decision?.originSalt||parent.pre.salt
  p.change.decision={skipped,entries,originSalt}
  const picked=changeOrder(p,parent)
  p.change.cross=picked.cross
  p.b-=skipped.length+1
  for(const [j,i] of [...skipped,picked.promoted].entries()){
   const o=parent.out[i]
   if(i!==picked.promoted)p.rows[o.i].x='예비 제외 · '+entries[j+1].note
   if(grouped(p))p.q.find(q=>q[0]===o.g)[2]--
  }
  if(picked.cross){
   p.q.find(q=>q[0]===old.g)[1]--
   p.q.find(q=>q[0]===parent.out[picked.promoted].g)[1]++
  }
 }else if(kind==='succession'){
  must(parent.out.some(o=>o.g===old.g&&o.rank>0),'같은 그룹의 유효 예비자가 없습니다.')
  p.b--
  if(grouped(p))p.q.find(q=>q[0]===old.g)[2]--
 }
 p.action=kind==='succession'?'예비순위 승계':'무작위 대체'
 return p
}
function select(p,parent,word){
 const bins=binsFor(p,parent),indices=[],out=[]
 const add=(i,g,groupOrder,rank)=>out.push({i,g,order:out.length+1,groupOrder,rank})
 function take(bound){
  let x,limit=Math.floor(4294967296/bound)*bound
  do{x=word();must(Number.isInteger(x)&&x>=0&&x<4294967296,'난수열 형식 또는 길이 오류')}while(x>=limit)
  return x%bound
 }
 for(const {g,a,b,bin} of bins){
  const perm=Array.from({length:bin.length},(_,i)=>i)
  for(let j=0;j<a+b;j++){
   const k=j+take(bin.length-j)
   ;[perm[j],perm[k]]=[perm[k],perm[j]]
  }
  let chosen=perm.slice(0,a+b)
  indices.push(chosen)
  if(p.change?.decision){
   const {rows}=changeOrder(p,parent)
   for(const [g,stage,n,i] of rows)add(i,g,n,stage==='예비'?n:0)
  }else if(p.change){
   const old=parent.out.find(o=>o.i===p.change.cancel)
   const next=parent.out.filter(o=>o.g===old.g&&o.rank).sort((x,y)=>x.rank-y.rank)[0]
   const promote=p.change.kind==='succession',replacement=promote?next.i:bin[chosen[0]]
   for(const o of parent.out){
    if(promote&&o.i===replacement)continue
    const sameGroup=promote&&o.g===old.g&&o.rank
    add(o===old?replacement:o.i,o.g,o.groupOrder,sameGroup?o.rank-1:o.rank)
   }
  }else if(p.m===3||p.m===4){
   let k=0
   for(const [label,n] of p.q)for(let z=1;z<=n;z++)add(bin[chosen[k++]],label,z,0)
  }else chosen.forEach((pos,j)=>add(bin[pos],g,j+1,j<a?0:j-a+1))
 }
 must(out.length===p.a+p.b&&new Set(out.map(o=>o.i)).size===out.length&&out.every(o=>!p.rows[o.i].x),'선정 수·중복·제외 검증 실패')
 return {indices,out}
}
async function aesWords(seed,count){
 must(/^[0-9a-f]{64}$/i.test(seed),'온라인 시드 형식 오류')
 const key=await crypto.subtle.importKey('raw',bytes(seed),'AES-CTR',false,['encrypt'])
 const v=new DataView(await crypto.subtle.encrypt({name:'AES-CTR',counter:new Uint8Array(16),length:128},key,new Uint8Array((count+1024)*4)))
 let i=0
 return ()=>v.getUint32((i++)*4,false)
}
async function run(p,parent,server=null){
 const seals=await seal(p)
 const tape=[], buf=new Uint32Array(1)
 const src=server?await aesWords(server.seed,p.a+p.b):()=>crypto.getRandomValues(buf)[0]
 const {indices,out}=select(p,parent,()=>{const r=src();tape.push(r);return r})
 if(server)must(same(indices,server.indices)&&seals.before===server.seal,'온라인 인덱스 또는 입력 봉인 불일치')
 const rec={schema:2,id:server?.id||crypto.randomUUID(),time:server?.time||new Date().toISOString(),pre:p,...seals,out,tape,server}
 rec.hash=await digest(rec)
 return rec
}
async function replay(rec,parent){
 const {hash,...payload}=rec,p=rec.pre
 must(rec.schema===2,'추첨 재현 자료 없음')
 if(p.rules==='3.0')must(p.layoutHash===await digest(await DrawRules.create(Draw,p,parent)),'원명부와 공개번호 연결 불일치')
 const seals=await seal(p)
 for(const k of Object.keys(seals))must(rec[k]===seals[k],k==='roster'?'명단 불일치':'조건 또는 봉인 불일치')
 let n=0
 const src=rec.server?await aesWords(rec.server.seed,p.a+p.b):null
 const {out,indices}=select(p,parent,()=>{
   let x=rec.tape[n++];if(src)must(x===src(),'시드 대조 불일치');return x
 })
 must(rec.tape.length===n,'남는 난수 기록')
 if(rec.server)must(same(indices,rec.server.indices)&&rec.server.seal===rec.before,'서버 인덱스 불일치')
 must(rec.out.length===out.length,'배정 수 불일치')
 out.forEach((o,i)=>must(same(o,rec.out[i]),(i+1)+'번째 결과 불일치'))
 must(hash===await digest(payload),'결과 기록 해시 불일치')
 return out.length
}
// The signed receipt keeps its registry URL. Only the public lookup link changes.
function verifyLink(server,number){
 if(!server||!/^[A-F0-9]{18}$/.test(server.code)||server.url!=='https://draw-verify.hayahoyeho.chatgpt.site/verify/'+server.code)return ''
 return 'https://00ai.kr/draw/verify/'+server.code+'?number='+encodeURIComponent(number)
}
function publicData(rec,issue){
 const p=rec.pre,order=orderOnly(p),summary=p.policy==='summary',groupedMode=grouped(p)
 const parts=prepare(p),valid=parts.reduce((s,t)=>s+t.bin.length,0)
 const labels=new Map(p.q.map(([g],i)=>[g,p.groupsPublic?g:(p.m===3?'팀 ':p.m===4?'등급 ':'유형 ')+(i+1)]))
 const alias=g=>labels.get(g)||'전체'
 const heads=order?['모집유형','유형 내 순번','공개번호']:['모집유형','구분','순번 / 예비순위','공개번호']
 const rows=summary?[]:rec.out.map(o=>order?[alias(o.g),o.groupOrder,p.rows[o.i].code]:[alias(o.g),o.rank?'예비':p.m===3?'편성':p.m===4?'배정':'본선정',o.rank||o.groupOrder,p.rows[o.i].code])
 if(p.m===2)heads[1]='순번'
 const groups=parts.map(t=>[alias(t.g),t.bin.length,t.a,t.b])
 if([3,4].includes(p.m))heads[0]=p.m===3?'팀':'등급'
 const server=rec.server
 const url=verifyLink(server,issue.number)
 if(server)must(url,'발급 서버 주소 또는 확인코드가 일치하지 않습니다.')
 const kst=t=>new Date(Date.parse(t)+32400000).toISOString().slice(0,19).replace('T',' ')+' KST'
 return {unit:p.unit,version:issue.version,mock:p.scope==='test'||!!server?.mock,online:!!server,org:issue.org||p.org,title:p.title,drawId:rec.id,round:p.round,number:issue.number,time:kst(rec.time),issued:kst(issue.issued),firstIssued:kst(issue.firstIssued||issue.issued),previous:issue.previous||'',method:p.method,action:p.action,
 algorithm:p.change?.kind==='succession'?(p.change.cross?'공고에 따른 유형 전환 승계':'동일 그룹 예비순위 승계'):(server?'AES-CTR':'Web Crypto')+' · Fisher–Yates v2',
 code:server?.code||'',url,beacon:p.change?.kind==='succession'?'예비순위 승계 · 난수 미사용':server?(server.mock?'모의 난수':'drand')+' #'+server.beacon.round:'',qr:url?qrMatrix(url):null,
 counts:[p.rows.length,p.rows.length-valid,valid,p.a,p.b,valid-p.a-p.b],groups,orderOnly:order,hashes:[rec.roster,rec.config,rec.hash,''],heads,rows,note:[summary?'명단 비공개 · 요약 발급':'',issue.version>1?'정정 또는 재생성본 v'+issue.version:''].filter(Boolean).join(' · ')}
}
return {must,hex,random,te,dec,enc,canon,sha,digest,bytes,prepare,same,safeText,binsFor,applyCodes,substitute,changeOrder,select,seal,run,replay,orderOnly,used,matchProject,verifyLink,publicData}
})()
