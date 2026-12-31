// The Worker serves this same module to browsers. All fields are public or blinded.
export function drawRules(){
const bytes=s=>new TextEncoder().encode(s),hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b))),un64=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
const fromHex=s=>Uint8Array.from(s.match(/../g),v=>parseInt(v,16));
const stringify=JSON.stringify;
const canon=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const sha=async s=>hex(await crypto.subtle.digest('SHA-256',typeof s==='string'?bytes(s):s));
const digest=x=>sha(canon(x));
function requireOK(c,m='요청 내용을 확인하세요.',status=400){if(!c)throw Object.assign(Error(m),{status})}
const ok=requireOK, hash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
async function indicesFor(groups,seed){
 const n=groups.reduce((s,g)=>s+g[1],0);
 const key=await crypto.subtle.importKey('raw',fromHex(seed),'AES-CTR',false,['encrypt']);
 const data=new DataView(await crypto.subtle.encrypt({name:'AES-CTR',counter:new Uint8Array(16),length:128},key,new Uint8Array(4*(n+1024))));
 let p=0;
 return groups.map(([size,take])=>{
  const v=Array.from({length:size},(_,i)=>i);
  for(let i=0;i<take;i++){
   const m=size-i,limit=Math.floor(4294967296/m)*m;
   let x;do{x=data.getUint32(p);p+=4}while(x>=limit);
   const j=i+x%m;[v[i],v[j]]=[v[j],v[i]];
  }
  return v.slice(0,take);
 });
}


const same=(x,y)=>canon(x)===canon(y);
const equal=(a,b)=>ok(same(a,b),'봉인된 추첨 조건 또는 공개 결과가 일치하지 않습니다.',409);
const seal=(roster,config,layout)=>digest(['00DRAW/v3',roster,config,layout]);
const opening=(salt,i)=>digest(['00DRAW/ticket',salt,i]);
const ticket=(nonce,code)=>digest(['00DRAW/code',nonce,code]);
const integer=n=>Number.isSafeInteger(n)&&n>=0&&n<=100000;
function transfer(q,sizes,from,to){
 const a=q.findIndex(x=>x[0]===from),b=q.findIndex(x=>x[0]===to);
 ok(a>=0&&b>=0&&a!==b,'특별·일반 모집유형을 각각 정확히 지정하세요.');
 const [,main,reserve]=q[a];
 ok([main,reserve,q[b][1],q[b][2]].every(integer),'정원을 확인하세요.');
 const m=Math.max(0,main-sizes[a]),r=Math.max(0,reserve-Math.max(0,sizes[a]-main));
 ok(q[b][1]+q[b][2]+m+r<=sizes[b],'일반 모집유형의 잔여 인원이 부족합니다. 이월할 수 없습니다.');
 q[a][1]-=m;q[a][2]-=r;q[b][1]+=m;q[b][2]+=r;
 return [a,b,main,reserve,m,r];
}
async function batches(values,fn){
 const out=[];
 for(let i=0;i<values.length;i+=256)out.push(...await Promise.all(values.slice(i,i+256).map((v,j)=>fn(v,i+j))));
 return out;
}
// A vacancy decision is a deterministic change to a signed queue. Labels here
// are the sealed group aliases, never user-supplied lookup names. Row positions
// always refer to the immediate parent (even after multiple promotions).
const validVacancy=x=>!!x&&same(Object.keys(x).sort(),['from','hours','mode','to'])&&
 ['hold','transfer','unfilled','renotice'].includes(x.mode)&&[x.from,x.to].every(i=>integer(i)&&i<500)&&
 x.from!==x.to&&Number.isSafeInteger(x.hours)&&x.hours>0&&x.hours<=8760;
function vacancyTime(layout,now){
 if(!layout.vacancy)return;
 ok(layout.vacancy.deadlines.every(t=>Number.isSafeInteger(t)&&t>=0&&t<=now),
  '아직 공고의 응답 기한이 지나지 않았습니다.',409);
}
function vacancyRows(groups,old,removed,skipped,policy){
 ok(validVacancy(policy)&&integer(removed)&&Array.isArray(skipped)&&skipped.every(integer),'승계 정책을 확인하세요.');
 const base=old[removed];
 ok(base?.[1]==='본선정','취소할 본선정자가 없습니다.',409);
 const source=groups.findIndex(g=>g[0]===base[0]);
 ok(source>=0,'원회차의 유형이 필요합니다.',409);
 const queue=g=>old.map((row,i)=>[row,i]).filter(([r])=>r[0]===g&&r[1]==='예비').sort(([a],[b])=>a[2]-b[2]).map(([,i])=>i);
 const candidates=queue(base[0]);
 if(policy.mode==='transfer'&&source===policy.from){
  ok(groups[policy.to],'전환할 모집유형을 확인하세요.');
  candidates.push(...queue(groups[policy.to][0]));
 }
 ok(skipped.every((k,i)=>k===candidates[i]),'앞 순번부터 제외 근거를 입력하세요.',409);
 const promoted=candidates[skipped.length];
 ok(integer(promoted),policy.mode==='unfilled'?'대기 소진 · 공고에 따라 미충원 결재가 필요합니다.':
  policy.mode==='renotice'?'대기 소진 · 신규 공고 절차를 진행하세요.':'같은 그룹의 유효 예비자가 없습니다. 후속 절차를 보류합니다.',409);
 const next=old[promoted],cross=next[0]!==base[0],rows=[],omit=new Set(skipped);
 const revised=groups.map(g=>g.slice());
 const index=new Map(revised.map(g=>[g[0],g]));
 for(const i of [removed,...skipped]){
  const row=old[i],g=index.get(row[0]);
  g[1]--;g[row[1]==='예비'?3:2]--;
 }
 const target=index.get(next[0]);
 target[2]++;target[3]--;
 const ordinal=new Map(groups.map(g=>[g[0],[0,0]]));
 for(let i=0;i<old.length;i++){
  if(omit.has(i)||i===(cross?removed:promoted))continue;
  const row=old[i],replace=i===(cross?promoted:removed);
  const reserve=!replace&&row[1]==='예비';
  const number=++ordinal.get(row[0])[reserve?1:0];
  rows.push([row[0],reserve?'예비':'본선정',number,replace?next[3]:row[3]]);
 }
 return {promoted,rows,groups:revised,cross};
}
async function verifyVacancy(l,previous,priorProof){
 const v=l.vacancy,policy=l.policy.vacancy,r=previous?.publicResult;
 ok(v&&r&&previous.status==='issued'&&previous.code===l.policy.prior&&priorProof?.layout,
    '직전 회차의 발급 상태와 봉인 자료를 확인하세요.',409);
 equal(await seal(priorProof.roster,priorProof.config,await digest(priorProof.layout)),previous.seal);
 equal(priorProof.layout.policy.vacancy,policy);
 equal(priorProof.layout.groups,r.groups);equal(priorProof.layout.counts,r.counts);
 const issued=Date.parse(previous.issues?.[0]?.manifest?.registered||previous.time);
 ok(v.deadlines.every(t=>t===0||t>=issued+policy.hours*3600000),'응답 시작 시각과 공고상 기한이 일치하지 않습니다.',409);
 let old=r.rows;
 if(r.summary){
  // Chain only one-way random ticket commitments; never send private IDs,
  // openings, plain codes or the private roster for a summary issuance.
  const prior=priorProof.layout;
  const blinded=prior.vacancy?prior.vacancy.order:
    previous.indices.flatMap((list,i)=>list.map(j=>prior.slots[i][j]));
  old=[];
  for(const [label,,a,b] of r.groups){
   for(let i=0;i<a+b;i++)old.push([label,i<a?'본선정':'예비',i<a?i+1:i-a+1,blinded[old.length]]);
  }
  ok(old.length===blinded.length&&blinded.every(hash)&&new Set(blinded).size===blinded.length,'이전 회차의 순번 증거가 필요합니다.',409);
 }
 const {promoted,rows,groups}=vacancyRows(r.groups,old,l.removed,v.skipped,policy);
 equal(promoted,v.promoted);equal(groups,l.groups);
 const [total,x,n,a,b,left]=r.counts,k=v.skipped.length+1;
 equal(l.counts,[total,x+k,n-k,a,b-k,left]);
 equal(v.order,r.summary?rows.map(row=>row[3]):[]);
 return rows;
}
async function create(D,p,parent){
 const pub=D.publicData({pre:p,out:[],time:'2026-01-01'},{issued:'2026-01-01',version:1});
 const bins=D.binsFor(p,parent);
 const slots=[];
 for(const t of bins)slots.push(await batches(t.bin,async i=>ticket(await opening(p.salt,i),p.rows[i].code)));
 const teams=[3,4].includes(p.m)?p.q.map(([g,n],i)=>[p.groupsPublic&&p.policy!=='summary'?g:(p.m===3?'팀 ':'등급 ')+(i+1),n]):[];
 const removed=p.change?parent.out.findIndex(o=>o.i===p.change.cancel):-1;
 const layout={slots,counts:pub.counts,groups:pub.groups,teams,removed,move:p.move||null,policy:p.guard};
 if(p.change&&p.guard?.vacancy){
  const v=p.change.decision;
  ok(v,'선정 취소·예비 제외 사유와 기한이 필요합니다.');
  const change=D.changeOrder(p,parent);
  const reasonHash=await digest(['00DRAW/vacancy/1',p.salt,v.entries]);
  const order=p.policy==='summary'?await batches(change.rows,async row=>{
   const i=row[3];
   return ticket(await opening(v.originSalt,i),p.rows[i].code);
  }):[];
  layout.vacancy={promoted:change.promoted,skipped:v.skipped,deadlines:v.entries.map(e=>e.deadline),reasonHash,order};
 }
 return layout;
}
async function packageProof(D,p,parent,rec){
 const layout=await create(D,p,parent),{roster,config}=await D.seal(p);
 const reveals=rec&&p.policy!=='summary'?await batches(rec.out,x=>opening(p.salt,x.i)):[];
 return {roster,config,layout,reveals};
}
async function verifyPlan(d,proof,policy){
 const {layout:l,roster,config}=proof||{};
 ok(l&&hash(roster)&&hash(config)&&Array.isArray(l.slots)&&l.slots.length===d.groups.length,'검증용 명단이 필요합니다.');
 equal(l.policy,policy);
 const succession=!!policy.vacancy&&d.action==='예비순위 승계';
 equal(Object.keys(l).sort(),['counts','groups','move','policy','removed','slots','teams',...(succession?['vacancy']:[])]);
 if(policy.vacancy){
  ok(validVacancy(policy.vacancy)&&policy.managed&&policy.dual,'등록된 분리 승인 사업에서 결원 규칙을 사용하세요.');
  ok(succession||d.action==='신규 추첨'&&d.round===1,'승계만 허용하는 공고입니다.',409);
  if(policy.vacancy.mode==='transfer'){
   ok(d.disclosure.method==='그룹별 선정'&&l.groups[policy.vacancy.from]&&l.groups[policy.vacancy.to],'전환 대상 모집유형을 확인하세요.');
  }
  if(succession){
   ok(!d.disclosure.orderOnly&&['그룹별 선정','일반 · 본선정 및 예비선정'].includes(d.disclosure.method),'이 추첨 방식은 예비순위 승계를 지원하지 않습니다.');
   const v=l.vacancy;
   equal(Object.keys(v||{}).sort(),['deadlines','order','promoted','reasonHash','skipped']);
   ok(integer(v.promoted)&&hash(v.reasonHash)&&Array.isArray(v.skipped)&&v.skipped.every(integer)&&
      Array.isArray(v.deadlines)&&v.deadlines.length===v.skipped.length+1&&v.deadlines.every(t=>Number.isSafeInteger(t)&&t>=0)&&
      Array.isArray(v.order)&&v.order.length===(d.disclosure.summary?l.counts[3]+l.counts[4]:0)&&v.order.every(hash),'승계 증거 형식 오류');
   equal(d.groups,[[1,0]]);
  }
 }
 equal(await seal(roster,config,await digest(l)),d.seal);
 const label=x=>typeof x==='string'&&x.length>0&&x.length<=95&&!/[@<>\x00-\x1f]|(?:0\d{1,2}[- .]?\d{3,4}[- .]?\d{4})|\d{6}[- ]?\d{7}|^[=+\-]/.test(x);
 ok(Array.isArray(l.groups)&&l.groups.every(g=>Array.isArray(g)&&label(g[0])&&(d.disclosure.groupsPublic||/^(전체|(팀|등급|유형) [1-9]\d{0,4})$/.test(g[0]))),'공개할 모집유형을 확인하세요.');
 ok(Array.isArray(l.teams)&&l.teams.every(t=>Array.isArray(t)&&label(t[0])),'배정 이름에 개인정보를 포함할 수 없습니다.');
 const all=l.slots.flat();
 ok(all.length<=100000&&new Set(all).size===all.length&&all.every(hash)&&l.slots.every((a,i)=>Array.isArray(a)&&a.length===d.groups[i][0]),'순서별 봉인값을 확인하세요.');
 ok(l.teams?.every(t=>Array.isArray(t)&&typeof t[0]==='string'&&t[0].length<=95&&!/[@<>\x00-\x1f]/.test(t[0])),'배정 명칭 오류');
 if(d.disclosure.summary)ok(l.teams.every((t,i)=>t[0]===(d.disclosure.method==='팀 편성'?'팀 ':'등급 ')+(i+1)),'요약용 배정 정보 오류');
 ok(l.counts.length===6&&l.counts.every(integer)&&l.groups.length<=500&&l.groups.every(g=>g.length===4&&g.slice(1).every(integer)&&g[1]>=g[2]+g[3]),'정원 또는 집계 오류');
 const [total,x,n,a,b,left]=l.counts;
 equal([total,n,n,a,b],[x+n,a+b+left,...[1,2,3].map(i=>l.groups.reduce((s,g)=>s+g[i],0))]);
 const change=['예비순위 승계','무작위 대체'].includes(d.action);
 if(change){
  ok(integer(l.removed)&&l.policy.prior&&d.groups.length===1&&d.groups[0][1]===(d.action==='예비순위 승계'?0:1),'승계 원회차가 필요합니다.');
 }else{
  equal(l.removed,-1);equal(l.groups.map(g=>[g[1],g[2]+g[3]]),d.groups);
 }
 if(l.move){
  ok(!change&&d.disclosure.method==='그룹별 선정'&&l.move.length===6&&l.move.every(integer),'이월 조건을 확인하세요.');
  const [i,j,m,r,ma,ra]=l.move,q=l.groups.map((g,k)=>[k,g[2],g[3]]);
  ok(q[i]&&q[j]&&i!==j);
  q[i][1]=m;q[i][2]=r;q[j][1]-=ma;q[j][2]-=ra;
  equal(transfer(q,l.groups.map(g=>g[1]),i,j),l.move);
  equal(q,l.groups.map((g,k)=>[k,g[2],g[3]]));
 }
 const team=['팀 편성','등급별 추첨'].includes(d.disclosure.method);
 ok(Array.isArray(l.teams)&&l.teams.length<=100000&&l.teams.every(t=>t.length===2&&typeof t[0]==='string'&&integer(t[1])&&t[1]>0)&&
  (team?l.teams.reduce((s,t)=>s+t[1],0)===a&&b===0:!l.teams.length),'배정 수를 확인하세요.');
 return true;
}
async function verifyResult(d,r,p,previous,previousProof){
 const l=p.layout;
 await verifyPlan(d,p,l.policy);
 equal(r.counts,l.counts);equal(r.groups,l.groups);
 equal([r.summary,r.orderOnly,r.method],[d.disclosure.summary,d.disclosure.orderOnly,d.disclosure.method]);
 const seed=await digest(['draw-v2',d.id,d.seal,d.groups,d.beacon.chainHash,d.beacon.round,d.beacon.randomness]);
 equal(seed,d.seed);
 const indices=await indicesFor(d.groups,seed);
 equal(indices,d.indices);
 if(l.policy.dual)equal(d.approvalMode,'designated');
 if(l.vacancy){
  equal(d.disclosure,previous?.disclosure);
  ok(previous.org===d.org&&previous.project===d.project&&previous.round+1===d.round,'이전 회차 정보가 다릅니다.',409);
  const rows=await verifyVacancy(l,previous,previousProof);
  if(r.summary){equal(r.rows,[]);equal(p.reveals,[]);return 'summary'}
  equal(rows,r.rows);
  ok(p.reveals.length===rows.length&&p.reveals.every(hash),'공개 검증 자료 누락');
  return 'linked';
 }
 if(r.summary){equal(r.rows,[]);equal(p.reveals,[]);return 'summary'}
 ok(r.rows.length===l.counts[3]+l.counts[4]&&p.reveals.length===r.rows.length&&p.reveals.every(hash),'공개번호 검증자료를 확인하세요.');
 const labels=[],expected=[];
 if(l.removed>=0){
  ok(previous&&previous.code===l.policy.prior&&previous.status==='issued'&&previous.publicResult&&!previous.publicResult.summary,'공개번호를 대조할 수 있는 원회차가 필요합니다.');
  const old=previous.publicResult.rows,base=old[l.removed],promote=d.action==='예비순위 승계';
  ok(base&&base[1]!=='예비'&&!r.orderOnly);
  const next=old.find(row=>row[0]===base[0]&&row[1]==='예비'&&row[2]===1);
  if(promote)ok(next,'예비순위 1번이 없습니다.');
  let k=0;
  for(const row of old){
   if(promote&&row===next)continue;
   const copy=row.slice();
   if(row===base){
    if(promote)copy[3]=next[3];
    else{
     copy[3]=r.rows[k].at(-1);ok(!old.some(x=>x[3]===copy[3]));
     equal(await ticket(p.reveals[k],copy[3]),l.slots[0][indices[0][0]]);
    }
   }else if(promote&&row[0]===base[0]&&row[1]==='예비')copy[2]--;
   equal(copy,r.rows[k++]);
  }
  equal(k,r.rows.length);return 'linked';
 }
 if(l.teams.length){
  for(const [name,count] of l.teams)for(let i=1;i<=count;i++)labels.push([name,r.method==='팀 편성'?'편성':'배정',i]);
 }
 for(const [i,list] of indices.entries()){
  const [g,,a]=l.groups[i];
  for(const [j,pos] of list.entries()){
   if(!l.teams.length)labels.push(r.orderOnly?[g,j+1]:[g,j<a?'본선정':'예비',j<a?j+1:j-a+1]);
   expected.push(l.slots[i][pos]);
  }
 }
 equal(labels,r.rows.map(x=>x.slice(0,-1)));
 await batches(r.rows,async(row,i)=>equal(await ticket(p.reveals[i],row.at(-1)),expected[i]));
 return 'full';
}
const authorization=(id,code,seal)=>'00DRAW/approve/v3|'+id+'|'+code+'|'+seal;
async function verifyKey(pub,sig,d){
 try{
 const key=await crypto.subtle.importKey('spki',un64(pub),'Ed25519',false,['verify']);
 return await crypto.subtle.verify('Ed25519',key,un64(sig),bytes(authorization(d.id,d.code,d.seal)));
 }catch{return false}
}
return Object.freeze({validVacancy,vacancyTime,vacancyRows,verifyVacancy,create,transfer,packageProof,verifyPlan,verifyResult,authorization,verifyKey,digest,seal,indicesFor});
}
