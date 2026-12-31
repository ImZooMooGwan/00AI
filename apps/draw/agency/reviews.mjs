// Private agency network only. The web portal cannot sign or install reviews.
import {createHash,createPublicKey,sign,verify} from 'node:crypto';
export const check=(x,m='기관 검토 자료를 확인할 수 없습니다.')=>{if(!x)throw Error(m)};
export const tag=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export const text=x=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=100;
export const digest=x=>createHash('sha256').update(JSON.stringify(x,(_k,v)=>
 v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)).digest('hex');
export function publicKey(raw){
 const key=createPublicKey({key:Buffer.from(raw,'base64'),format:'der',type:'spki'});
 check(key.asymmetricKeyType==='ed25519'&&key.export({format:'der',type:'spki'}).toString('base64')===raw);
 return key;
}
const roles=['manager','operator','reviewer','auditor'];
export const limits={staff:8*3600_000,factor:3600_000,policy:90*86400_000,close:86400_000,witness:86400_000};
export const ident=(kind,claim)=>['staff','factor'].includes(kind)?claim.sessionBinding:kind==='policy'?claim.ref:digest(claim);
const data=body=>Buffer.from(digest(['00DRAW/review/1',body]));
export function validateBody(b,now){
 const {environment,officer,kind,claim:c,source,at,until}=b;
 check(b.schema==='00draw-review/1'&&tag(environment)&&tag(officer)&&tag(source)&&Object.hasOwn(limits,kind));
 check(Number.isSafeInteger(at)&&Number.isSafeInteger(until)&&at<=now&&now<until&&until-at<=limits[kind],'확인서 유효기간을 확인하세요.');
 check(tag(ident(kind,c)));
 switch(kind){
  case 'staff':
   check(tag(c.actor)&&c.actor!==officer&&roles.includes(c.role)&&text(c.org)&&text(c.dept)&&tag(c.enrollment)&&
    ['personnel-register','employment-certificate'].includes(c.basis)&&c.employed===true&&c.assigned===true);
   break;
  case 'factor':
   check(tag(c.actor)&&c.actor!==officer&&tag(c.enrollment)&&c.verified===true&&
    ['institution-mfa','mobile-official-id-mfa','user-verified-passkey'].includes(c.method)&&
    Number.isSafeInteger(c.verifiedAt)&&c.verifiedAt<=at&&at-c.verifiedAt<600000&&until<=c.verifiedAt+limits.factor);
   break;
  case 'policy':
   check(tag(c.policy)&&text(c.org)&&text(c.dept)&&text(c.review)&&text(c.project)&&c.approved===true);
   check(Array.isArray(c.members)&&c.members.length>=3&&c.members.length<=500&&
    c.members.every(m=>tag(m.actor)&&m.actor!==officer&&roles.includes(m.role))&&
    new Set(c.members.map(m=>m.actor)).size===c.members.length&&
    ['operator','manager','reviewer'].every(role=>c.members.some(m=>m.role===role)));
   break;
  case 'close':
   check(tag(c.actor)&&c.actor!==officer&&tag(c.ref)&&tag(c.seal)&&tag(c.notice)&&tag(c.roster)&&tag(c.layout)&&
    ['family','person'].includes(c.unit)&&Number.isSafeInteger(c.round)&&c.round>=1&&
    (c.round===1?c.previous===null&&tag(c.adjudication):tag(c.previous))&&
    Array.isArray(c.counts)&&c.counts.length===6&&c.counts.every(n=>Number.isSafeInteger(n)&&n>=0));
   break;
  case 'witness':
   check(tag(c.ref)&&tag(c.seal)&&tag(c.result)&&tag(c.draw)&&tag(c.files)&&Number.isSafeInteger(c.round)&&c.round>=1&&
    /^[A-F0-9]{18}$/.test(c.code)&&/^RS-\d{8}-[A-F0-9]{12}-V[1-9]\d*$/.test(c.number));
   break;
 }
}
export function signDecision(body,privateKey){
 check(privateKey.asymmetricKeyType==='ed25519');validateBody(body,Date.now());
 return {body,signature:sign(null,data(body),privateKey).toString('base64')};
}
export function verifyDecision(doc,env,kind,id,trust,denied,now=Date.now()){
 const {body:b,signature}=doc;
 check(b.environment===env&&b.kind===kind&&ident(kind,b.claim)===id);
 validateBody(b,now);
 const key=trust.find(x=>x.officer===b.officer&&x.kind===kind);
 check(key&&verify(null,data(b),publicKey(key.publicKey),Buffer.from(signature,'base64')));
 check(![b.source,b.officer,id,b.claim.actor,digest(b)].some(val=>val&&denied.has(val)),'회수된 검토 자료입니다.');
 return b;
}
export function verifyCard(bundle,authorityKey,environment,address,now=Date.now()){
 const {input,receipt:{body:b,signature}}=bundle;
 check(bundle.schema==='00draw-enrollment/1'&&input.purpose==='enroll'&&input.environment===environment&&tag(input.actor)&&tag(input.sessionBinding)&&roles.includes(input.role));
 check(b.enrollment===true&&b.environment===environment&&b.service==='AUTHORITY'&&b.ok===true&&b.hash===digest(input));
 check(verify(null,Buffer.from(digest(['00DRAW/authority/v5',b])),publicKey(authorityKey),Buffer.from(signature,'base64')));
 check(Number.isSafeInteger(b.at)&&b.at<=now&&now-b.at<=900000,'15분 안에 새 연계 요청서를 확인하세요.');
 const email=address.trim().toLowerCase();
 check(/^[a-z0-9_+-]+(?:\.[a-z0-9_+-]+)*@korea\.kr$/.test(email)&&digest(['00DRAW/mail/v1',input.nonce,email])===input.mailTag,'담당자가 별도 확인한 메일과 다릅니다.');
 return {actor:input.actor,sessionBinding:input.sessionBinding,enrollment:b.hash};
}
export function checkTrust(cfg,required){
 const keys=cfg.reviewers||[];
 check(Array.isArray(keys)&&required.every(k=>keys.some(x=>x.kind===k)));
 const unique=new Set(),officers=new Set();
 for(const entry of keys){
  check(required.includes(entry.kind)&&tag(entry.officer)&&entry.publicKey!==cfg.publicKey&&!unique.has(entry.publicKey)&&!officers.has(entry.officer));
  publicKey(entry.publicKey);unique.add(entry.publicKey);officers.add(entry.officer);
 }
}
