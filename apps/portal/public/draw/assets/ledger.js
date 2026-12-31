// Private desk calculations. No DOM, storage, network or participant identifiers in receipts.
globalThis.DrawLedger=(()=>{
'use strict'
const ensure=(b,m)=>{if(!b)throw Error(m)}
// Receipt keys are strings, not display labels. Neither 01 and 1 nor ① and 1 are interchangeable.
const keyOf=x=>String(x??'').trim()
const normalize=x=>keyOf(x).normalize('NFKC')
const headings=a=>a.map(v=>normalize(v).replace(/\s/g,''))
const statusMap=new Map([['유효','eligible'],['중복','duplicate'],['자격 제외','excluded'],['제외','excluded'],['철회','withdrawn']])
const sha256=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s)
function readLedger(sheet,digest){
 ensure(sha256(digest)&&sheet.length>1,'첫 시트에 접수 원장과 제목 행이 필요합니다.')
 const h=headings(sheet[0])
 const positions=['접수번호','상태','사유'].map(v=>h.indexOf(v))
 ensure(positions.every(j=>j>=0&&h.lastIndexOf(h[j])===j),'첫 행에 접수번호, 상태, 사유 열을 각각 한 번씩 넣으세요.')
 const entries=sheet.slice(1).filter(r=>r.some(Boolean)).map(r=>positions.map(j=>String(r[j]??'').trim()))
 ensure(entries.length>=1&&entries.length<=100000,'원장의 접수 건수는 1~100,000건이어야 합니다.')
 return {schema:1,digest,entries}
}
function compare(entries,rows){
 const counts={total:entries.length,eligible:0,duplicate:0,excluded:0,withdrawn:0}
 const differences=[],ledger=new Map(),used=new Set(),canonical=new Set()
 const report=(id,msg)=>differences.push([id,msg])
 for(const [j,[raw,status,reason]] of entries.entries()){
  const id=keyOf(raw),kind=statusMap.get(status)
  if(!id||id.length>150||/[\u0000-\u001f\u007f\u200b-\u200f\ufeff]/.test(id)){report((j+1)+'번째 접수 건','원장 접수번호 누락 또는 형식 오류');continue}
  if(canonical.has(normalize(id)))report(id,'원장의 접수번호 중복 또는 유사 표기')
  canonical.add(normalize(id))
  if(!ledger.has(id))ledger.set(id,status)
  if(!kind)report(id,'접수 상태 미확정')
  else{
   counts[kind]++
   if(kind!=='eligible'&&!reason.trim())report(id,'제외·중복·철회 근거 누락')
  }
  if(reason.length>240)report(id,'사유는 240자 이내로 입력')
 }
 for(const row of rows){
  const id=keyOf(row.id)
  if(used.has(id))report(id,'작업 명부의 접수번호 중복')
  used.add(id)
  if(!ledger.has(id))report(id,'작업 명부에만 있음')
  else if((ledger.get(id)==='유효')===Boolean(row.x))
   report(id,row.x?'유효 신청을 작업 명부에서 제외함':'원장에 유효로 표시되지 않은 신청을 추첨에 포함함')
 }
 for(const id of ledger.keys())if(!used.has(id))report(id,'작업 명부에서 누락됨')
 return {counts,differences}
}
function makePreference(p,mode,text){
 ensure(p.m===2&&p.a===p.rows.filter(r=>!r.x).length,'순서 배정 방식에서 전체 순서를 배정하세요.')
 ensure(mode==='rank'||mode==='choice','공고에 명시된 지망 배정 방식을 선택하세요.')
 const labels=new Set()
 const capacities=text.split(/\r?\n/).filter(s=>s.trim()).map(line=>{
  const fields=line.split(',').map(normalize)
  const [label,count]=fields
  ensure(fields.length===2&&label&&label.length<=60&&/^\d+$/.test(count)&&+count>=1&&+count<=100000,'한 줄에 모집명과 정원을 쉼표로 구분해 적으세요. 정원은 1~100,000명입니다.')
  ensure(!labels.has(label)&&label!=='미배정','모집명 중복 또는 예약어 ‘미배정’을 확인하세요.')
  labels.add(label)
  return [label,+count]
 })
 ensure(labels.size&&labels.size<=500,'모집명은 1~500개를 지정하세요.')
 const h=headings(p.headers),ranks=h.filter(k=>/^\d+지망$/.test(k))
 ensure(ranks.length>=1&&ranks.length<=20,'명부에 1지망부터 최대 20지망까지 열을 추가하세요.')
 const cols=ranks.map((_,i)=>h.indexOf((i+1)+'지망'))
 ensure(cols.every(i=>i>=0),'지망 열의 순번이 중복되거나 빠졌습니다.')
 const wishes=p.rows.map((r,i)=>{
  if(r.x)return []
  const a=cols.map(j=>normalize(r.data[j]))
  while(a.length&&!a.at(-1))a.pop()
  ensure(a.length&&a.every(x=>labels.has(x))&&new Set(a).size===a.length,(i+1)+'번째 대상의 지망 누락·중복 또는 모집명을 확인하세요.')
  return a
 })
 return {mode,capacities,wishes}
}
function assign(p,out){
 const {mode,capacities,wishes}=p.preference
 ensure(p.m===2&&p.a===out.length&&out.length===p.rows.filter(r=>!r.x).length&&
  new Set(out.map(o=>o.i)).size===out.length&&out.every((o,j)=>o.order===j+1&&p.rows[o.i]&&!p.rows[o.i].x),'검증된 전체 순서가 있어야 지망별 배정을 처리할 수 있습니다.')
 const remaining=new Map(capacities),allocated=new Map()
 function take(i,k){
  const label=wishes[i][k]
  if(!allocated.has(i)&&remaining.get(label)>0){
   remaining.set(label,remaining.get(label)-1)
   allocated.set(i,[label,k+1])
  }
 }
 if(mode==='rank'){
  for(const {i} of out)for(let k=0;k<wishes[i].length&&!allocated.has(i);k++)take(i,k)
 }else{
  ensure(mode==='choice','배정 규칙이 올바르지 않습니다.')
  const depth=wishes.reduce((n,x)=>Math.max(n,x.length),0)
  for(let k=0;k<depth;k++)for(const {i} of out)take(i,k)
 }
 return out.map(({i,order})=>[order,p.rows[i].id,...(allocated.get(i)||['미배정','']),wishes[i].join(' → ')])
}
const derived=p=>!!p.change||p.action==='추가 추첨'
function summaryData(p){
 if(!p.ledger||derived(p))return null
 return {digest:p.ledger.digest,...p.ledger.counts}
}
function validate(p){
 if(!derived(p)){
  ensure(!p.guard?.requireLedger||p.ledger,'이 사업은 별도로 마감한 접수 원장 대조가 필수입니다.')
  if(p.ledger){
   const {schema,digest,entries,counts}=p.ledger
   ensure(schema===1&&sha256(digest)&&digest!==p.sourceDigest&&entries.length>=1&&entries.length<=100000,'작업 명부와 별도로 확정한 원장 파일을 선택하세요.')
   ensure(!p.skipDup&&p.columns?.[0]>=0,'접수번호 열을 지정하고 동명이인을 유지하세요.')
   const result=compare(entries,p.rows)
   ensure(!result.differences.length&&Draw.same(result.counts,counts),'접수 원장과 작업 명부의 차이를 해결하세요.')
   const ids=new Set(p.rows.map(r=>normalize(r.id)))
   ensure(p.rows.every(r=>!r.code||!ids.has(normalize(r.code))),'접수번호와 다른 공개 전용 번호를 사용하세요.')
  }
 }
 if(p.preference){
  const {mode,capacities}=p.preference
  const pref=makePreference(p,mode,capacities.map(c=>c.join(',')).join('\n'))
  ensure(Draw.same(pref,p.preference),'봉인한 지망 정보가 달라졌습니다.')
 }
}
function summary(p){
 const s=summaryData(p)
 const text=s?'원장 대조 완료 · 접수 '+s.total+' / 유효 '+s.eligible+' / 중복 '+s.duplicate+' / 자격 제외 '+s.excluded+' / 철회 '+s.withdrawn:
  derived(p)?'후속 처리 · 이번 회차의 원장 대조 없음':'원장 미대조 · 자격과 누락 여부는 접수기관에서 확인하세요.'
 return text+(p.preference?' · 내부 지망 배정 ('+(p.preference.mode==='rank'?'순번 우선':'지망 우선')+') '+p.preference.capacities.map(([g,n])=>g+' '+n).join(' / '):'')
}
async function receipt(rec,id){
 const p=rec.pre
 ensure(p.rules==='3.0'&&p.ledger&&!derived(p)&&rec.server&&rec.server.seal===rec.before&&sha256(rec.before)&&/^[A-F0-9]{18}$/.test(rec.server.code),'원장을 대조한 최초 명부의 발급 이력에서 확인하세요.')
 validate(p)
 const i=p.rows.findIndex(r=>keyOf(r.id)===keyOf(id))
 ensure(i>=0,'접수번호가 없습니다. 신청 증빙을 확인하세요. 누락으로 단정할 수 없습니다.')
 const row=p.rows[i]
 ensure(!row.x,'추첨 대상에 포함되지 않았습니다. 처리 근거는 접수기관의 본인 확인 절차에 따라 별도로 안내하세요.')
 const nonce=await DrawRules.digest(['00DRAW/ticket',p.salt,i])
 return {schema:'00DRAW/inclusion/1',code:rec.server.code,seal:rec.before,ticket:row.code,nonce}
}
return Object.freeze({readLedger,compare,validate,summary,summaryData,makePreference,assign,receipt})
})()
