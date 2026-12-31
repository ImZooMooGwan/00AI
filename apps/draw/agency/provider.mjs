// Run each purpose under its own service account and signing key. TLS terminates at
// the agency ingress. No network endpoint modifies an authorization decision.
import {createHmac,createPrivateKey,createPublicKey,sign,timingSafeEqual} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {isAbsolute,join} from 'node:path';
import {createServer} from 'node:http';
import {check,tag,text,digest,verifyDecision,checkTrust} from './reviews.mjs';
import {createAnchor} from './anchor.mjs';
const read=async path=>JSON.parse(await readFile(path,'utf8'));
const rights={
 manager:['register','revoke','office-export','handover','cancel-transfer'],
 operator:['readiness','policy','plan','run','issue','recover'],
 reviewer:['approve','review-transfer'],auditor:['office-export']
};
function reject(){throw new Error('담당 기관의 확인이 필요합니다.')}
const rules={AUTHORITY:['staff','factor','policy'],CLOSE:['close'],WITNESS:['witness'],ANCHOR:[]};
export async function createProvider(cfg,options={}){
 const {service,environment,secret,publicKey,root}=cfg;
 check(Object.hasOwn(rules,service)&&tag(environment)&&tag(secret)&&secret!==environment&&isAbsolute(root));
 checkTrust(cfg,rules[service]);
 const sk=createPrivateKey(await readFile(cfg.signingKey));
 check(sk.asymmetricKeyType==='ed25519'&&createPublicKey(sk).export({type:'spki',format:'der'}).toString('base64')===publicKey);
 const anchor=service==='ANCHOR'?await createAnchor(cfg.archive,options.storage):null;
 const seen=new Map();
 async function decide(input,hash){
  if(input.purpose==='probe'){
   check(input.environment===environment);
   return {probe:true};
  }
  if(service==='ANCHOR')return anchor(input);
  const denied=await read(join(root,'revoked.json'));
  check(Array.isArray(denied)&&denied.every(tag));
  const deny=new Set(denied);
  async function decision(kind,id){
   check(tag(id));
   const raw=await read(join(root,'approved',kind+'-'+id+'.json'));
   return verifyDecision(raw,environment,kind,id,cfg.reviewers,deny);
  }
  if(service==='AUTHORITY'){
   const {actor,role,org,dept,ref,sessionBinding}=input;
   check(tag(actor)&&tag(sessionBinding)&&Object.hasOwn(rights,role)&&!deny.has(actor)&&!deny.has(sessionBinding));
   if(input.purpose==='enroll'){
    check(input.environment===environment&&tag(input.mailTag)&&typeof input.nonce==='string'&&input.nonce.length===36);
    return {enrollment:true};
   }
   const [staff,factor]=await Promise.all([decision('staff',sessionBinding),decision('factor',sessionBinding)]);
   const s=staff.claim,f=factor.claim;
   check(s.actor===actor&&f.actor===actor&&s.role===role&&s.enrollment===f.enrollment&&staff.officer!==factor.officer&&
    staff.source!==factor.source&&!deny.has(s.enrollment));
   check((role==='manager'&&input.purpose==='staff-check')||(s.org===org&&s.dept===dept));
   const until=Math.min(staff.until,factor.until);
   const identity={actor,role,org:s.org,dept:s.dept,active:true,mfa:true,until,staffRecord:digest(staff),factorRecord:digest(factor)};
   if(input.purpose==='staff-check')return {...identity,staffCheck:true};
   check(!input.purpose&&rights[role].includes(input.operation)&&tag(ref)&&!deny.has(ref));
   const policy=await decision('policy',ref),p=policy.claim;
   check(![actor,staff.officer,factor.officer].includes(policy.officer)&&
    p.members.some(m=>m.actor===actor&&m.role===role)&&p.org===org&&p.dept===dept&&p.review===input.review&&
    p.project===input.project&&!deny.has(p.policy));
   return {...identity,ref,approval:p.review,policy:p.policy,approved:true,officer:policy.officer,
    until:Math.min(until,policy.until),policyRecord:digest(policy)};
  }
  const k=service.toLowerCase();
  check(tag(input.ref)&&tag(input.seal)&&!deny.has(input.ref)&&!deny.has(input.seal));
  let record;
  try{record=await decision(k,hash)}catch(e){
   // An authenticated request can only queue a digest for separate human review.
   if(e.code==='ENOENT'){
    const allowed=service==='CLOSE'?['ref','round','seal','notice','unit','adjudication','previous','roster','layout','counts','actor']:
     ['ref','round','seal','code','result','number','files','draw'];
    check(Object.keys(input).length===allowed.length&&allowed.every(key=>Object.hasOwn(input,key)));
    await writeFile(join(root,'pending',k+'-'+hash+'.json'),JSON.stringify(input),{flag:'wx',mode:0o600})
     .catch(err=>{if(err.code!=='EEXIST')throw err});
   }
   reject();
  }
  check(digest(record.claim)===hash);
  const base={officer:record.officer,approvalRecord:digest(record),until:record.until};
  if(service==='CLOSE')return {...base,differences:0,verifiedRoster:true,previous:input.previous,sourceApproved:true,eligibilityMatched:true};
  return {...base,attended:true,agreed:true,custody:true};
 }
 return async function handle(request){
  try{
   const time=request.headers.get('X-Draw-Time'),mac=request.headers.get('X-Draw-Auth');
   check(request.method==='POST'&&new URL(request.url).pathname==='/v5/'+service.toLowerCase()&&
    tag(mac)&&/^\d{13}$/.test(time)&&Math.abs(Date.now()-Number(time))<=30000);
   const raw=await request.text();
   check(Buffer.byteLength(raw)<=16384);
   const expected=createHmac('sha256',secret).update([environment,service,time,raw].join('\n')).digest();
   check(timingSafeEqual(expected,Buffer.from(mac,'hex')));
   const {input,hash,challenge,service:name}=JSON.parse(raw);
   check(service===name&&hash===digest(input)&&typeof challenge==='string'&&/^[a-f0-9-]{36}$/.test(challenge));
   for(const [key,t] of seen){if(t>Date.now())break;seen.delete(key)}
   check(!seen.has(challenge)&&seen.size<10000);
   seen.set(challenge,Date.now()+65000);
   const result=await decide(input,hash);
   const at=Date.now(),expires=Math.min(at+45000,result.until??Infinity);
   check(expires>at);
   if(service==='ANCHOR'&&input.beaconRound)check(at<Date.parse(input.release));
   const body={...result,at,expires,hash,service,challenge,environment,ok:true};
   const signature=sign(null,Buffer.from(digest(['00DRAW/authority/v5',body])),sk).toString('base64');
   return Response.json({body,signature},{headers:{'Cache-Control':'no-store'}});
  }catch{return new Response(null,{status:403})}
 };
}
export async function serve(cfg){
 const handle=await createProvider(cfg);
 const server=createServer({maxHeaderSize:4096,requestTimeout:8000,headersTimeout:5000},async(req,res)=>{
  try{
   check(req.method==='POST'&&req.url==='/v5/'+cfg.service.toLowerCase()&&/^application\/json(?:;|$)/.test(req.headers['content-type']));
   let size=0;const chunks=[];
   for await(const part of req){size+=part.length;check(size<=16384);chunks.push(part)}
   const reply=await handle(new Request('http://localhost'+req.url,{method:'POST',headers:req.headers,body:Buffer.concat(chunks)}));
   res.writeHead(reply.status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(await reply.text());
  }catch{res.writeHead(400);res.end()}
 });
 check(Number.isInteger(cfg.port)&&cfg.port>=1024&&cfg.port<=65535);
 return server.listen(cfg.port,'127.0.0.1');
}
if(import.meta.main){
 try{await serve(await read(process.argv[2]))}
 catch{console.error('기관 확인 서비스의 설정과 키, 독립 보관소 권한을 점검하세요.');process.exitCode=1}
}
