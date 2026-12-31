// Run only on a private review terminal. Read the dedicated passphrase from stdin.
// No network requests or writes. Do not place the reference JSON in the archive.
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {webcrypto} from 'node:crypto';
import {digest} from './independent-v5.mjs';

const requireMatch=(ok,label)=>{if(!ok)throw Error(label)};
const same=(a,b)=>digest(a)===digest(b);
const prefix=Buffer.from('RS-AUDIT-2\n');
const normalize=x=>x.normalize('NFKC').toLowerCase().replace(/[\s\u200b-\u200f\ufeff]/gu,'');
export async function unpackClose(bytes,password){
 const data=Buffer.from(bytes);
 requireMatch(data.length<=256*1024*1024&&data.length>64&&data.subarray(0,prefix.length).equals(prefix)&&password.length>=10,'파일·암호 확인');
 const {subtle}=webcrypto,q=prefix.length;
 const base=await subtle.importKey('raw',Buffer.from(password),'PBKDF2',false,['deriveKey']);
 const key=await subtle.deriveKey({name:'PBKDF2',salt:data.subarray(q,q+16),iterations:600000,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['decrypt']);
 const packed=await subtle.decrypt({name:'AES-GCM',iv:data.subarray(q+16,q+28),additionalData:prefix},key,data.subarray(q+28));
 return JSON.parse(gunzipSync(Buffer.from(packed),{maxOutputLength:512*1024*1024}));
}
export function compareClose(bundle,source){
 const {p,layout,seal}=bundle;
 requireMatch(bundle.schema==='00draw-close/1'&&source.schema==='00draw-source/1'&&p.round===1&&p.action==='신규 추첨'&&
   [0,1].includes(p.m)&&!p.change&&p.guard?.office?.version===5&&p.guard.dual&&p.guard.requireLedger,'검토 범위 오류');
 const ref=digest([normalize(p.org),normalize(p.project).replace(/[-_.·]/g,'')]);
 const {notice,unit,quotas,rows:original,ledgerDigest}=source;
 const {rows,...settings}=p;
 requireMatch(source.org===p.org&&source.project===p.project&&digest(notice)===p.guard.noticeHash&&
   p.guard.office.published===digest(['00DRAW/public/v5',ref,notice.notice,notice.revision])&&
   p.guard.office.unit===unit&&same(p.guard,layout.policy)&&ledgerDigest===p.ledger.digest&&/^[0-9a-f]{64}$/.test(ledgerDigest),'공고·신청 단위·원장 불일치');
 requireMatch(rows.length===original.length&&rows.length===p.ledger.entries.length&&rows.length>0&&rows.length<=100000,'원장 건수 불일치');
 const ids=new Set(),codes=new Set(),byId=new Map(),ledger=new Map();
 const kinds=new Map([['유효','eligible'],['자격 제외','excluded'],['제외','excluded'],['중복','duplicate'],['철회','withdrawn']]);
 const totals={total:original.length,eligible:0,duplicate:0,excluded:0,withdrawn:0};
 for(const [id,state,reason,group] of original){
   const category=kinds.get(state);
   requireMatch(id&&id.trim()===id&&!ids.has(id.normalize('NFKC'))&&category&&typeof reason==='string'&&
    (category==='eligible'||reason.trim())&&typeof group==='string','원장 식별자 중복·상태 누락');
   ids.add(id.normalize('NFKC'));byId.set(id,{state,reason,group});totals[category]++;
 }
 for(const [id,state,reason] of p.ledger.entries){
   const expected=byId.get(id);
   requireMatch(expected&&!ledger.has(id)&&expected.state===state&&expected.reason===reason,'마감 상태·사유 불일치');
   ledger.set(id,true);
 }
 const actualQuotas=p.m===1?p.q:[['',p.a,p.b]];
 requireMatch(same(actualQuotas,quotas)&&new Set(quotas.map(a=>a[0])).size===quotas.length,'유형·정원 불일치');
 const bins=new Map(quotas.map(([group])=>[group,[]]));
 for(const [i,row] of rows.entries()){
   const expected=byId.get(row.id),group=p.m===1?row.g:'';
   requireMatch(expected&&expected.group===group&&(expected.state==='유효')===!row.x&&
     !codes.has(row.code)&&/^P-[0-9A-F]{12}$/.test(row.code),'대상·유형·공개번호 불일치');
   byId.delete(row.id);codes.add(row.code);
   if(!row.x){
     requireMatch(bins.has(group),'미등록 유형');
     bins.get(group).push(digest(['00DRAW/code',digest(['00DRAW/ticket',p.salt,i]),row.code]));
   }
 }
 const commitment=digest(['00DRAW/local-close/v1',p.salt,ledgerDigest]);
 const adjudication=digest(['00DRAW/close/v1',commitment,totals.total,totals.eligible,totals.duplicate,totals.excluded,totals.withdrawn]);
 requireMatch(!byId.size&&same(totals,p.ledger.counts)&&adjudication===p.guard.register&&same([...bins.values()],layout.slots),'대상 순서·원장 집계 불일치');
 requireMatch(layout.groups.length===quotas.length&&quotas.every(([g,a,b],i)=>same(layout.groups[i].slice(1),[bins.get(g).length,a,b])),'유형별 인원 불일치');
 const roster=digest(['roster-v2',p.salt,rows]),configuration=digest(['plan-v2',settings]);
 const counts=[rows.length,rows.length-totals.eligible,totals.eligible,p.a,p.b,totals.eligible-p.a-p.b];
 requireMatch(same(counts,layout.counts)&&p.layoutHash===digest(layout)&&digest(['00DRAW/v3',roster,configuration,p.layoutHash])===seal,'추첨 명부·봉인값 불일치');
 return {ref,round:1,seal,notice:p.guard.noticeHash,unit,adjudication,previous:null,roster,layout:p.layoutHash,counts};
}
if(import.meta.main){
 try{
  const [file,reference]=process.argv.slice(2);
  if(!file||!reference||process.stdin.isTTY)throw Error();
  const bundle=await unpackClose(readFileSync(file),readFileSync(0,'utf8').replace(/\r?\n$/,''));
  console.log(JSON.stringify(compareClose(bundle,JSON.parse(readFileSync(reference,'utf8')))));
 }catch{
  console.error('마감 대조를 완료하지 못했습니다. 암호·입력 형식·공고·신청 단위·명부·유형·정원을 기관 내부에서 확인하세요.');
  process.exitCode=1;
 }
}
