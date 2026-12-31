// Public fragments only. The server never accepts workbooks, receipt keys or
// private reasons. D1 publishes the index and all parts in the same batch.
const bytes=s=>new TextEncoder().encode(s);
async function sha(data){
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),x=>x.toString(16).padStart(2,'0')).join('');
}
export async function prepareEvidence(stmt,code,proof){
 const {roster,config,layout,reveals}=proof;
 const raw=JSON.stringify({roster,config,layout,reveals}),encoded=bytes(raw);
 if(encoded.length<1450000)return {index:raw,tasks:[]};
 const digest=await sha(encoded),tasks=[];
 for(let start=0;start<raw.length;){
  let end=Math.min(start+390000,raw.length);
  const last=raw.charCodeAt(end-1);
  if(last>=0xd800&&last<=0xdbff)end--;
  tasks.push(stmt('INSERT OR IGNORE INTO draw_proof_parts(code,digest,part,content) VALUES(?,?,?,?)',code,digest,tasks.length,raw.slice(start,end)));
  start=end;
 }
 return {index:JSON.stringify({chunks:{count:tasks.length,bytes:encoded.length,digest}}),tasks};
}
export async function publicEvidence({one,list,guard,reply,u,code}){
 const row=await one("SELECT ref,round,prior,reason,proof,signature,media,dual,status FROM draw_rounds WHERE code=? AND id IS NOT NULL",code);
 if(!row)return reply({legacy:true});
 const bundle=row.proof?JSON.parse(row.proof):null;
 const chunks=bundle?.chunks;
 if(u.searchParams.has('part')){
  const id=u.searchParams.get('part');
  guard(chunks&&/^(0|[1-9][0-9]{0,2})$/.test(id)&&Number(id)<chunks.count,'검증 자료 번호를 확인하세요.',404);
  const part=Number(id);
  const data=await one('SELECT content FROM draw_proof_parts WHERE code=? AND digest=? AND part=?',code,chunks.digest,part);
  guard(data,'검증 자료가 완전하지 않습니다.',503);
  return reply({part,text:data.content});
 }
 const rounds=await list("SELECT round,code,prior,reason,status FROM draw_rounds WHERE ref=? AND code IS NOT NULL ORDER BY round",row.ref);
 return reply({rounds,dual:!!row.dual,prior:row.prior,proof:chunks?null:bundle,...(chunks?{chunks}:{}),signature:row.signature,media:row.media});
}
// The receipt register itself remains in the agency. The public layout
// binds only a blinded commitment; individual exclusions are never public.
export async function bindRegister({policy,proof,action,report,guard,rules}){
 const inherited=['예비순위 승계','무작위 대체','추가 추첨'].includes(action);
 if(!report){
  guard(!policy.requireLedger||inherited,'기관 사업은 접수 마감본 대조가 필요합니다.',400);
  return;
 }
 const {commitment,total,eligible,duplicate,excluded,withdrawn}=report;
 guard(!inherited&&/^[a-f0-9]{64}$/.test(commitment)&&typeof commitment==='string'&&
  [total,eligible,duplicate,excluded,withdrawn].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=100000)&&
  total===eligible+duplicate+excluded+withdrawn&&eligible===proof?.layout?.counts?.[2]&&total===proof?.layout?.counts?.[0],
  '접수 마감본과 유효 인원, 제외 내역을 다시 대조하세요.',409);
 policy.register=await rules.digest(['00DRAW/close/v1',commitment,total,eligible,duplicate,excluded,withdrawn]);
}

export async function restoreProof(row,one,guard) {
 if(!row?.proof)return null;
 const info=JSON.parse(row.proof);
 if(!info.chunks)return info;
 const {count,digest,bytes:size}=info.chunks;
 guard(Number.isSafeInteger(count)&&count>0&&count<=100,'이전 자료 조각 수를 확인하세요.',409);
 let raw='';
 for(let i=0;i<count;i++){
  const item=await one('SELECT content FROM draw_proof_parts WHERE code=? AND digest=? AND part=?',row.code,digest,i);
  guard(item,'직전 회차 검증 자료 누락',409);raw+=item.content;
 }
 guard(bytes(raw).length===size&&await sha(bytes(raw))===digest,'직전 회차 검증 자료 불일치',409);
 return JSON.parse(raw);
}
