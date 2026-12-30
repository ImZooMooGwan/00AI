import {roundAt, emitted, QUICK, fetchVerified} from './beacon.mjs';
export const BASE='https://draw-verify.hayahoyeho.chatgpt.site';
const bytes=s=>new TextEncoder().encode(s),hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b))),un64=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
const fromHex=s=>Uint8Array.from(s.match(/../g),v=>parseInt(v,16));
const stringify=JSON.stringify;
export const canon=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
export const sha=async s=>hex(await crypto.subtle.digest('SHA-256',typeof s==='string'?bytes(s):s));
export const digest=x=>sha(canon(x));
export function requireOK(c,m='요청 내용을 확인하세요.',status=400){if(!c)throw Object.assign(Error(m),{status})}
const ok=requireOK, hash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const int=(n,limit=100000)=>Number.isSafeInteger(n)&&n>=0&&n<=limit;
const clean=(s,n,what)=>{
 ok(typeof s==='string'&&s.trim().length&&s.length<=n&&!/[@<>\x00-\x1f\x7f]|(?:0\d{1,2}[- .]?\d{3,4}[- .]?\d{4})|\d{6}[- ]?\d{7}|^[=+\-]/.test(s),what+'에 개인정보나 허용되지 않는 문자가 있습니다.');
 return s.trim();
};
export const clock=()=>new Date().toISOString();
export async function signatureService(env){
 const publicKey=env.DRAW_PUBLIC_KEY;
 ok(publicKey&&env.DRAW_SIGNING_KEY,'발급 키를 확인할 수 없습니다.',503);
 const keyId=(await sha(un64(publicKey))).slice(0,24);
 const key=await crypto.subtle.importKey('pkcs8',un64(env.DRAW_SIGNING_KEY),'Ed25519',false,['sign']);
 const pub=await crypto.subtle.importKey('spki',un64(publicKey),'Ed25519',false,['verify']);
 async function seal(v,field='data'){
  const wire=canon(v);
  const signature=b64(await crypto.subtle.sign('Ed25519',key,bytes(wire)));
  return {[field]:JSON.parse(wire),signature,keyId};
 }
 async function verify(o){
  return o?.keyId===keyId&&await crypto.subtle.verify('Ed25519',pub,un64(o.signature),bytes(canon(o.data??o.manifest)));
 }
 return {seal,verify,cfg:{baseUrl:BASE,keyId,publicKey,keys:{[keyId]:publicKey},mock:false,historyDays:0}};
}
export async function authorize(request,env,role){
 const token=request.headers.get('X-Draw-Token');
 ok(token&&/^[A-Za-z0-9_-]{43}$/.test(token),'역할에 맞는 토큰을 입력하세요.',401);
 const finger=await sha(token);
 const expected=role==='approver'?env.DRAW_APPROVER:env.DRAW_OPERATOR;
 let diff=0;
 ok(hash(expected)&&env.DRAW_OPERATOR!==env.DRAW_APPROVER,'역할별 토큰 설정을 확인하세요.',503);
 for(let i=0;i<64;i++)diff|=expected.charCodeAt(i)^finger.charCodeAt(i);
 ok(!diff,'이 작업에 필요한 권한이 없습니다. 토큰을 확인하세요.',403);
 return role;
}
export function planData(b){
 const org=clean(b.org,100,'기관명'),project=clean(b.project,100,'사업 코드'),title=clean(b.title,200,'추첨 제목');
 const {groups,round,seal,action,disclosure:x}=b;
 ok(['신규 추첨','후속 추첨','전체 재추첨','추가 추첨','무작위 대체','예비순위 승계'].includes(action));
 ok(hash(seal)&&int(round,1e9)&&round>0,'회차와 입력 봉인값을 확인하세요.');
 ok(Array.isArray(groups)&&groups.length>0&&groups.length<=500&&groups.every(g=>Array.isArray(g)&&g.length===2&&int(g[0])&&int(g[1])&&g[0]>=g[1])&&groups.reduce((n,g)=>n+g[0],0)<=100000,'모집 단위별 인원을 확인하세요.');
 ok(groups.some(g=>g[1]>0)?action!=='예비순위 승계':action==='예비순위 승계','승계 외에는 추첨 인원이 필요합니다.');
 ok(x&&['summary','orderOnly','groupsPublic'].every(k=>typeof x[k]==='boolean'),'공개 범위를 확인하세요.');
 const {summary,orderOnly,groupsPublic,method}=x;
 ok(['일반 · 본선정 및 예비선정','그룹별 선정','순서 배정','팀 편성','등급별 추첨','그룹별 순번 배정','전체 잔여 대상 추가 선정'].includes(method)&&orderOnly===['순서 배정','그룹별 순번 배정'].includes(method),'선정 방식을 확인하세요.');
 return {org,project,title,action,round,seal,groups,disclosure:{summary,orderOnly,groupsPublic,method}};
}
export function validateResult(r,d){
 const {summary,orderOnly,groupsPublic,method}=d.disclosure;
 const err='승인한 공개 범위 또는 추첨 인원과 결과가 일치하지 않습니다.';
 ok(r&&r.summary===summary&&r.method===method&&r.orderOnly===orderOnly&&Object.keys(r).length===7,err);
 const {counts,heads,rows,groups}=r;
 ok(Array.isArray(counts)&&counts.length===6&&counts.every(x=>int(x))&&Array.isArray(rows)&&Array.isArray(groups)&&groups.length>0&&groups.length<=500,err);
 const [total,excluded,valid,a,b,rest]=counts;
 ok(excluded+valid===total&&a>0&&valid===a+b+rest&&rows.length===(summary?0:a+b)&&(!orderOnly||!b),err);
 const team=method==='팀 편성',grade=method==='등급별 추첨',changed=['무작위 대체','예비순위 승계'].includes(d.action);
 const columns=orderOnly?['모집유형',method==='순서 배정'?'순번':'유형 내 순번','공개번호']:[team?'팀':grade?'등급':'모집유형','구분','순번 / 예비순위','공개번호'];
 ok(stringify(heads)===stringify(columns),err);
 function label(x){
  ok(clean(x,95,'공개 그룹명')===x,'공개 그룹명을 확인하세요.');
  ok(groupsPublic||/^(전체|(팀|등급|유형) [1-9]\d{0,4})$/.test(x),err);
 }
 const sums=[0,0,0], buckets=new Map();
 for(const g of groups){
  ok(Array.isArray(g)&&g.length===4&&g.slice(1).every(x=>int(x))&&g[2]+g[3]<=g[1],err);
  label(g[0]);ok(!buckets.has(g[0]),err);buckets.set(g[0],[g[2],g[3]]);
  for(let j=0;j<3;j++)sums[j]+=g[j+1];
 }
 ok(sums[0]===valid&&sums[1]===a&&sums[2]===b,err);
 if(!changed)ok(stringify(groups.map(g=>[g[1],g[2]+g[3]]))===stringify(d.groups),err);
 const used=new Set(),ranks=new Set();let reserves=0;
 for(const row of rows){
  ok(Array.isArray(row)&&row.length===heads.length,err);
  const code=row.at(-1),pos=row.at(-2),reserve=!orderOnly&&row[1]==='예비';
  label(row[0]);
  ok(int(pos)&&pos>0&&(orderOnly||reserve||row[1]===(team?'편성':grade?'배정':'본선정')),err);
  ok(typeof code==='string'&&/^[A-Za-z0-9가-힣][A-Za-z0-9가-힣_.-]{0,35}$/.test(code)&&(!/[가-힣]/.test(code)||/\d/.test(code))&&clean(code,36,'공개번호')===code&&!used.has(code),'공개번호 중복 또는 형식 오류입니다.');
  const rank=stringify([row[0],reserve,pos]);
  ok(!ranks.has(rank),err); ranks.add(rank);used.add(code);
  if(reserve)reserves++;
  if(!(team||grade)){const left=buckets.get(row[0]);ok(left&&--left[reserve?1:0]>=0,err)}
 }
 if(!summary)ok(reserves===b,err);
 ok(bytes(stringify(r)).length<=16*1024*1024,'공개 결과가 16 MB를 초과했습니다.');
 return r;
}
export async function indicesFor(groups,seed){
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
export async function finishDraw(d,beacon,keys){
 const {id,seal,groups}=d;
 const seed=await digest(['draw-v2',id,seal,groups,beacon.chainHash,beacon.round,beacon.randomness]);
 const indices=await indicesFor(groups,seed),time=clock();
 const result=await keys.seal({id,time,seed,receiptHash:await digest(d.receipt.data),indicesHash:await digest(indices),beaconHash:await digest(beacon)});
 return {...d,seed,indices,beacon,result,time,status:'drawn'};
}
export async function issueEntry(d,b,keys){
 const m=b.manifest, v=(d.version||0)+1;
 ok(m&&hash(m.pdf)&&hash(m.xlsx)&&typeof m.issued==='string'&&m.issued.length===24&&Number.isFinite(Date.parse(m.issued)),'파일 검증값 또는 작성 시각이 잘못되었습니다.');
 const number='RS-'+d.time.slice(0,10).replaceAll('-','')+'-'+d.id.replaceAll('-','').slice(0,12).toUpperCase()+'-V'+v;
 ok(m.number===number,'등록할 수 없는 발급번호입니다. 최신 발급 내역을 확인하세요.',409);
 const manifest={id:d.id,code:d.code,number,issued:m.issued,registered:clock(),previous:d.number||null,version:v,mock:d.mock,seal:d.seal,indicesHash:d.result.data.indicesHash};
 for(const f of ['pdf','xlsx']){
  ok(m[f+'Name']===(d.mock?'모의_':'')+number+'.'+f&&int(m[f+'Bytes'],512*1024*1024)&&m[f+'Bytes']>0,'발급 파일명이나 크기를 확인하세요.');
  for(const suffix of ['','Name','Bytes'])manifest[f+suffix]=m[f+suffix];
 }
 manifest.publicHash=await digest(validateResult(b.publicResult,d));
 ok(!d.publicHash||d.publicHash===manifest.publicHash,'정정 발급으로 추첨 결과를 바꿀 수 없습니다.',409);
 return keys.seal(manifest,'manifest');
}
export async function signedRecord(d,issues,timeline,publicResult,keys){
 const versions=await Promise.all(issues.map(i=>digest(i.manifest)));
 const statusProof=await keys.seal({id:d.id,code:d.code,status:d.status,number:d.number||'',time:clock(),timeline,planHash:await digest(planData(d)),versions});
 return {...d,issues,timeline,publicResult,statusProof};
}
export {roundAt,emitted,QUICK,fetchVerified};
