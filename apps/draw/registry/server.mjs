import {identity,authReady,accountId,policy} from './access.mjs';
import {BASE,sha,digest,requireOK as ok,clock,signatureService,planData,finishDraw,issueEntry,signedRecord,roundAt,emitted,QUICK,fetchVerified} from './core.mjs';
import sample from './example.json' with {type:'json'};
const json=JSON.stringify, parse=JSON.parse;
const mask=d=>{const {receipt,result,indices,seed,beacon,...brief}=d;return brief};
const rand=()=>Array.from(crypto.getRandomValues(new Uint8Array(9)),v=>v.toString(16).padStart(2,'0')).join('').toUpperCase();
const chunk=(s,n=230000)=>{const parts=[];for(let i=0;i<s.length;i+=n)parts.push(s.slice(i,i+n));return parts};
function reason(s){ok(typeof s==='string'&&s.trim()&&s.length<=500,'사유를 입력하세요.');return s.trim()}
export function store(db,keys){
 const sql=(s,...a)=>db.prepare(s).bind(...a);
 const one=(s,...a)=>sql(s,...a).first();
 const all=async(s,...a)=>(await sql(s,...a).all()).results;
 async function load(id,byCode=false){
  const p=await one('SELECT r.*,a.event FROM registry r JOIN audit a ON r.id=a.id AND r.rev=a.rev WHERE r.'+(byCode?'code':'id')+'=?',id);
  ok(p,'등록된 추첨을 찾을 수 없습니다. 확인코드를 확인하세요.',404);
  const last=parse(p.event);
  ok(await keys.verify(last)&&last.data.id===p.id&&last.data.rev===p.rev&&last.data.state===await sha(p.doc)&&p.last===await digest(last),'저장된 이력의 서명이 일치하지 않습니다.',409);
  return {d:parse(p.doc),rev:p.rev,last:p.last};
 }
 // The first signed event is the immutable account binding. Neither a public
 // code, a local backup nor a request body's claimed email can transfer it.
 async function assignment(id){
  const row=await one('SELECT event FROM audit WHERE id=? AND rev=1',id);
  const first=row&&parse(row.event), data=first?.data;
  ok(data&&data.id===id&&data.rev===1&&data.kind==='pending'&&data.previous===''&&
     await keys.verify(first),'최초 등록 이력의 서명을 확인할 수 없습니다.',409);
  if(data.actor==='operator'&&data.policy===undefined&&data.approver===undefined)return null;
  ok(data.policy===policy&&accountId(data.actor)&&accountId(data.approver),'회차 권한을 확인할 수 없습니다.',403);
  return data;
 }
 async function history(user,code){
  ok(user.role==='approver','승인 관리 권한이 없습니다.',403);
  if(code!==null)ok(/^[0-9a-f]{18}$/i.test(code),'확인코드 18자리를 입력하세요.');
  // The portal limits this grant to the configured global approver. A legacy
  // label is informational only; writes always verify the signed event.
  const records=await all("SELECT r.brief,json_extract(a.event,'$.data.policy') AS policy FROM registry r JOIN audit a ON r.id=a.id AND a.rev=1 "+
    (code===null?'ORDER BY r.created DESC LIMIT 1000':'WHERE r.code=?'),...(code===null?[]:[code.toUpperCase()]));
  return records.map(row=>({...parse(row.brief),legacy:row.policy!==policy}));
 }
 // A duplicate (id, revision) in audit aborts and rolls back the whole batch.
 async function commit(prev,d,kind,actor,extra={}){
  const rev=(prev?.rev||0)+1,doc=json(d),brief=json(mask(d));
  const event=await keys.seal({id:d.id,rev,at:clock(),kind,actor,
    ...(extra.transfer?{transferId:extra.transfer.transferId}:{}),
    ...(kind==='pending'?{policy,approver:extra.approver,...(extra.office?{office:true}:{})}:{}),
    ...(kind==='approved'?{approvalMode:d.approvalMode}:{}),
    reason:extra.reason||'',state:await sha(doc),previous:prev?.last||'',issue:extra.entry?await digest(extra.entry):''});
  const last=await digest(event);
  const queries=[
    sql('INSERT INTO audit(id,rev,event) VALUES (?,?,?)',d.id,rev,json(event)),
    prev?sql('UPDATE registry SET rev=?,doc=?,last=?,brief=? WHERE id=? AND rev=?',rev,doc,last,brief,d.id,prev.rev):
         sql('INSERT INTO registry(id,code,ref,request_id,created,rev,doc,last,brief) VALUES(?,?,?,?,?,?,?,?,?)',d.id,d.code,extra.ref,extra.request,d.created,rev,doc,last,brief)
  ];
  if(extra.entry)queries.push(sql('INSERT INTO documents(number,id,version,doc) VALUES (?,?,?,?)',d.number,d.id,d.version,json(extra.entry)));
  if(extra.rows)chunk(json(extra.rows)).forEach((v,i)=>queries.push(sql('INSERT INTO results (id,part,data) VALUES(?,?,?)',d.id,i,v)));
  try{await db.batch(queries)}catch(e){
    if(/constraint|unique/i.test(e.message))throw Object.assign(Error('같은 회차에 먼저 반영된 요청이 있습니다. 상태를 다시 확인하세요.'),{status:409});
    throw e;
  }
  return d;
 }
 async function record(code){
  if(code===sample.record.code){
   const {statusProof, ...r}=sample.record;
   // Samples have a separate public key and can never be approved or reclassified.
   return {...r,statusProof:await keys.seal({...statusProof.data,time:clock()})};
  }
  const {d,rev,last}=await load(code,true);
  const [{results:events},{results:docs},{results:rows}]=await db.batch([
   sql('SELECT event FROM audit WHERE id=? AND rev<=? ORDER BY rev',d.id,rev),
   sql('SELECT doc FROM documents WHERE id=? AND version<=? ORDER BY version',d.id,d.version||0),
   sql('SELECT data FROM results WHERE id=? AND ?=1 ORDER BY part',d.id,d.number?1:0)
  ]);
  let chain='',pos=0;const timeline=[],issues=docs.map(x=>parse(x.doc));
  for(const {event} of events){
   const e=parse(event);
   ok(await keys.verify(e)&&e.data.id===d.id&&e.data.previous===chain,'이력 대조에 실패했습니다.',409);
   chain=await digest(e);
   if(e.data.issue)ok(issues[pos]&&await digest(issues[pos++])===e.data.issue,'발급 서명이 일치하지 않습니다.',409);
   // Only the approval method is public, never a private account identifier.
   const {kind,at,approvalMode}=e.data;
   timeline.push(kind==='approved'&&approvalMode?{approvalMode,at,kind}:{at,kind});
  }
  ok(chain===last&&pos===issues.length&&pos===(d.version||0),'발급 이력이 일치하지 않습니다.',409);
  const pub=rows.length?parse(rows.map(x=>x.data).join('')):null;
  ok(d.number?pub&&await digest(pub)===d.publicHash:!pub,'저장된 공개 결과가 일치하지 않습니다.',409);
  return await signedRecord(d,issues,timeline,pub,keys);
 }
 async function plan(b,{actor,approver,binding}){
  const data=planData(b);
  ok(typeof b.requestId==='string'&&/^[a-f0-9-]{36}$/i.test(b.requestId),'요청 키를 확인하세요.');
  const ref=await digest([data.org,data.project,data.round].map(x=>typeof x==='string'?x.normalize('NFKC').toLowerCase().replace(/\s/g,''):x));
  const old=await one('SELECT id,ref,request_id FROM registry WHERE ref=? OR request_id=?',ref,b.requestId);
  if(old){
   const {d}=await load(old.id);
   ok(old.ref===ref&&old.request_id===b.requestId&&json(planData(d))===json(data),'해당 사업과 회차는 이미 등록되었습니다. 기존 이력을 확인하세요.',409);
   const first=await assignment(old.id);
   ok(first&&first.actor===actor&&first.approver===approver,'최초 등록 계정과 승인 권한을 확인하세요.',403);
   return d;
  }
  const code=rand();
  ok(code!==sample.record.code,'확인코드를 다시 발급하세요.',409);
  const d={...data,id:crypto.randomUUID(),code,mock:false,url:BASE+'/verify/'+code,status:'pending',created:clock()};
  return await commit(null,d,'pending',actor,{ref,request:b.requestId,approver,office:!!binding});
 }
 async function change(type,b,user){
  const {actor,role}=user;
  if(user.binding)ok(user.binding===await digest([type,b]),'기관 요청 서명 대조 실패',403);
  if(type==='plan')return plan(b,user);
  ok(typeof b.id==='string'&&b.id.length===36,'회차 ID를 확인하세요.');
  const prev=await load(b.id);
  const binding=await assignment(b.id);
  let d={...prev.d};
  if(binding?.office)ok(user.binding&&!(type==='approve'&&(b.self||binding.actor===actor)),'기관 승인 확인이 필요합니다.',403);
  if(type==='revoke'){
   ok(role==='approver','지정 승인자만 회차를 취소할 수 있습니다.',403);
   if(d.status==='revoked')return d;
   return commit(prev,{...d,status:'revoked',revoked:clock()},'revoked',actor,{reason:reason(b.reason)});
  }
  ok(binding,'계정 권한 도입 전 회차는 조회와 취소만 가능합니다.',403);
  const own=actor===binding.actor,transfer=user.transfer;
  // Preserve the original signed binding. A fresh portal grant authorizes
  // only this action on this round, with the successor recorded as actor.
  if(transfer)ok(['run','issue'].includes(type)&&role==='operator'&&transfer.id===b.id&&
    transfer.original===binding.actor&&!own,'인계 기록과 최초 등록 이력이 일치하지 않습니다.',403);
  if(type==='approve'&&b.self!==true)ok(role==='approver','지정 승인자 권한이 필요합니다.',403);
  else ok(own||transfer,'해당 회차를 등록한 계정으로 로그인하세요.',403);
  ok(d.status!=='revoked','이미 취소된 회차입니다.',409);
  if(type==='approve'){
   if(d.status!=='pending')return d;
   return commit(prev,{...d,status:'approved',approved:clock(),approvalMode:own?'self':'designated'},'approved',actor);
  }
  ok(d.status!=='pending','승인 대기 중입니다. 직접 승인하거나 지정된 승인자의 승인을 받은 뒤 다시 시도하세요.',409);
  if(type==='run'){
   if(d.status==='approved'){
    const ordered=d.action==='예비순위 승계',at=Date.now();
    const beaconRound=ordered?0:roundAt(at)+4,chainHash=ordered?'ordered':QUICK.hash;
    const release=ordered?at:emitted(beaconRound);
    d.receipt=await keys.seal({...planData(d),id:d.id,code:d.code,url:d.url,mock:false,beaconRound,chainHash,algorithm:'selection-v2',registered:new Date(at).toISOString(),release:new Date(release).toISOString()});
    d.status='waiting';
    await commit(prev,d,'waiting',actor,{transfer});
    if(!ordered&&Date.now()>=release){
     const newest=await load(d.id);
     return commit(newest,{...d,status:'revoked',revoked:clock()},'revoked','system',{reason:'사전 등록 단계에서 지정 시각 경과'});
    }
    return d;
   }
   if(d.status!=='waiting')return d;
   const {beaconRound:round,chainHash,release}=d.receipt.data;
   if(Date.now()<Date.parse(release))return d;
   let beacon;
   if(chainHash==='ordered')beacon={round:0,chainHash,randomness:''};
   else{
    try{beacon=await fetchVerified(round)}catch{
     if(!d.beaconDelay){d.beaconDelay=true;await commit(prev,d,'delayed',actor,{transfer})}
     return {...d,message:'지정한 drand 난수의 서명을 확인할 수 없습니다. 같은 회차로 다시 시도하세요.'};
    }
   }
   delete d.beaconDelay;
   return commit(prev,await finishDraw(d,beacon,keys),'drawn',actor,{transfer});
  }
  ok(['drawn','issued'].includes(d.status),'추첨 결과 확정 후 발급하세요.',409);
  if(d.number&&b.manifest?.number===d.number){
   const old=parse((await one('SELECT doc FROM documents WHERE number=?',d.number)).doc);
   ok(await keys.verify(old)&&old.manifest.publicHash===await digest(b.publicResult)&&['pdf','xlsx','issued','pdfBytes','xlsxBytes','pdfName','xlsxName'].every(k=>old.manifest[k]===b.manifest[k]),'이미 발급한 원본과 다릅니다.',409);
   return {...d,...old};
  }
  const entry=await issueEntry(d,b,keys),first=!d.number;
  Object.assign(d,{status:'issued',number:entry.manifest.number,version:entry.manifest.version,publicHash:entry.manifest.publicHash});
  await commit(prev,d,first?'issued':'corrected',actor,{transfer,reason:first?'':reason(b.reason),entry,rows:first?b.publicResult:null});
  return {...d,...entry};
 }
 return {change,record,load,history};
}
const headers={'Cache-Control':'no-store, private','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'};
const reply=(item,status=200)=>Response.json(item,{status,headers});
let lastCheck=null;
async function recentBeacon(){
 const round=roundAt(Date.now())-4;
 if(lastCheck&&round>=lastCheck.round&&round-lastCheck.round<20)return lastCheck.value;
 try{
   const verified=await fetchVerified(round);
   const value={drand:verified.round===round,round};
   lastCheck={round,value};
   return value;
 }catch{return {drand:false,round}}
}
// The public portal calls this registry directly. Never grant credentials or
// reflect an arbitrary request origin. The portal authenticates each operation.
const PORTAL='https://00ai.kr';
// Public lookups never require an account. Operations use one authenticated grant per request.
function readonly(request){
 return /^\/api\/(?:config|status|drand-status|(?:record|beacon)\/[a-fA-F0-9]{18})$/.test(new URL(request.url).pathname);
}
function operation(request,method){
 const path=new URL(request.url).pathname;
 return method==='GET' && (readonly(request)||path==='/api/history') ||
   method==='POST' && /^\/api\/(?:plan|approve|run|issue|revoke)$/.test(path);
}
export async function api(request,env){
 const origin=request.headers.get('Origin');
 if(request.method==='OPTIONS'){
  if(origin!==PORTAL||!operation(request,request.headers.get('Access-Control-Request-Method')))return reply({error:'허용되지 않은 출처입니다.'},403);
  return new Response(null,{status:204,headers:{
   ...headers,'Access-Control-Allow-Origin':PORTAL,'Vary':'Origin',
   'Access-Control-Allow-Methods':'GET, POST, OPTIONS',
   'Access-Control-Allow-Headers':'Content-Type, X-Draw-Grant',
   'Access-Control-Max-Age':'600'
  }});
 }
 const response=await handleApi(request,env);
 response.headers.set('Vary','Origin');
 if(origin===PORTAL&&operation(request,request.method))response.headers.set('Access-Control-Allow-Origin',PORTAL);
 return response;
}
async function handleApi(request,env){
 try{
  const {pathname:path}=new URL(request.url);
  let user;
  if(request.method!=='GET'||path==='/api/history'){
   user=await identity(request);
   const {status}=user;
   ok(status===200,status===503?'00AI 통합 인증 연결을 확인하세요.':status===403?'이 계정에는 해당 작업 권한이 없습니다.':'00 DRAW에 다시 로그인하세요.',status);
  }
  const keys=await signatureService(env);
  const cfg={...keys.cfg,exampleCode:sample.record.code,exampleKey:sample.keyId,keys:{...keys.cfg.keys,[sample.keyId]:sample.publicKey}};
  const {history,load,record,change}=store(env.DB,keys);
  if(request.method==='GET'){
   if(path==='/api/config')return reply({...cfg,handover:'scoped-v4'});
   if(path==='/api/history'){
    return reply({records:await history(user,new URL(request.url).searchParams.get('code'))});
   }
   if(path==='/api/drand-status')return reply(await recentBeacon());
   if(path==='/api/status'){
    const signer=await keys.verify(await keys.seal({test:clock()}));
    const database=(await env.DB.prepare('SELECT 1 AS ready FROM registry LIMIT 1').all()).success;
    const ready=signer&&database;
    if(new URL(request.url).searchParams.get('account')==='1'){
      const account=await authReady();
      return reply({ready:ready&&account,database,signer,account},ready&&account?200:503);
    }
    return reply({ready,database,signer},ready?200:503);
   }
   const parts=/^\/api\/(record|beacon)\/([a-f0-9]{18})$/i.exec(path);
   ok(parts,'등록된 확인코드를 찾을 수 없습니다.',404);
   const code=parts[2].toUpperCase();
   if(parts[1]==='record')return reply(await record(code));
   if(code===sample.record.code)return reply({verified:false,reason:'모의 발급입니다.'});
   const {d}=await load(code,true);
   if(d.beacon?.chainHash!==QUICK.hash)return reply({verified:false,reason:'외부 난수 대조 대상이 아닙니다.'});
   try{
    const r=await fetchVerified(d.beacon.round);
    return reply({verified:r.signature===d.beacon.signature&&r.randomness===d.beacon.randomness,round:r.round,randomness:r.randomness});
   }catch{return reply({verified:false,reason:'외부 난수를 확인할 수 없습니다.'})}
  }
  const match=/^\/api\/(plan|approve|revoke|run|issue)$/.exec(path);
  ok(match&&request.method==='POST','요청 경로를 확인하세요.',405);
  ok(request.headers.get('Content-Type')?.startsWith('application/json'),'JSON 형식으로 입력하세요.',415);
  const limit=match[1]==='issue'?17*1024*1024:65536;
  ok(Number(request.headers.get('content-length')||0)<=limit,'요청 용량 초과',413);
  const raw=await request.arrayBuffer();
  ok(raw.byteLength<=limit,'요청 용량 초과',413);
  let b;try{b=parse(new TextDecoder().decode(raw))}catch{ok(false,'요청 형식 오류')}
  ok(b&&typeof b==='object'&&!Array.isArray(b));
  return reply(await change(match[1],b,user));
 }catch(e){return reply({error:e.status?e.message:'서비스 연결을 확인하고 기존 회차에서 다시 시도하세요.'},e.status||500)}
}
