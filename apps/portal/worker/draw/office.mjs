// An official project requires independent institution-controlled services.
// No browser assertions, environment region hints or handwritten review IDs confer approval.
import {connections,readiness,purposes} from './connection.mjs';
import {drawRules} from './rules.mjs';
const {digest}=drawRules();
const ensure=(yes,message='기관 승인 또는 재직·추가 인증 확인이 필요합니다.',status=403)=>{
 if(!yes)throw Object.assign(Error(message),{status});
};
const text=new TextEncoder();
const tag=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const b64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const FAIL='기관의 독립 증빙을 확인할 수 없습니다. 같은 회차를 유지하고 담당자에게 문의하세요.';
const dict=(obj,keys)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).every(k=>keys.includes(k));
// A test harness injects a callable. A Worker string variable cannot enable legacy test mode.
export const legacyFixture=env=>typeof env.DRAW_LEGACY_FIXTURES==='function'&&env.DRAW_LEGACY_FIXTURES()===true;
export const officeFor=async(one,ref)=>{
 const v=await one('SELECT * FROM draw_v5_policy WHERE ref=?',ref);
 return v?{vacancy:JSON.parse(v.rules),office:v.office?JSON.parse(v.office):null,published:v.published}:null;
};
export async function stamp(env,service,input){
 const channel=env['DRAW_'+service],key=env['DRAW_'+service+'_PUBLIC_KEY'];
 ensure(env.DRAW_TIER==='agency'&&typeof channel?.fetch==='function'&&key,FAIL,503);
 const challenge=crypto.randomUUID(),hash=await digest(input);
 const request={service,challenge,hash,input};
 const res=await channel.fetch(new Request('https://draw.internal/v5/'+service.toLowerCase(),{
  method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(request),
  redirect:'error',signal:AbortSignal.timeout(7000)
 }));
 ensure(res.ok,FAIL,res.status===403?403:503);
 const doc=await res.json(),x=doc?.body;
 ensure(dict(doc,['body','signature'])&&x?.ok===true&&x.hash===hash&&x.service===service&&x.challenge===challenge,FAIL);
 const signed=await digest(['00DRAW/authority/v5',x]);
 const pk=await crypto.subtle.importKey('spki',b64(key),'Ed25519',false,['verify']);
 ensure(await crypto.subtle.verify('Ed25519',pk,b64(doc.signature),text.encode(signed)),FAIL);
 const now=Date.now();
 ensure(Number.isSafeInteger(x.at)&&Math.abs(now-x.at)<=60000&&Number.isSafeInteger(x.expires)&&x.expires>now&&x.expires>x.at&&x.expires-x.at<=120000,FAIL);
 return doc;
}
export async function staffCheck(env,user,member,role){
 const input={purpose:'staff-check',actor:user.actor,role,sessionBinding:await digest(['00DRAW/session/v5',user.key]),
  org:role==='manager'?'':member.org,dept:role==='manager'?'':member.dept};
 const {body:a}=await stamp(env,'AUTHORITY',input);
 ensure(a.staffCheck===true&&a.active===true&&a.mfa===true&&a.actor===user.actor&&a.role===role&&
  a.environment===env.DRAW_ENVIRONMENT_ID&&Number.isSafeInteger(a.until)&&a.until>Date.now()&&
  (role==='manager'||a.org===input.org&&a.dept===input.dept));
 return a.until;
}
export async function authenticate(env,user,target,operation,role){
 const key=target.ref;
 const context={ref:key,org:target.org,dept:target.dept,project:target.project,review:target.review,actor:user.actor,
  sessionBinding:await digest(['00DRAW/session/v5',user.key]),operation,role};
 const doc=await stamp(env,'AUTHORITY',context),a=doc.body;
 ensure(a.active===true&&a.mfa===true&&a.role===role&&a.actor===user.actor&&
  a.ref===key&&a.dept===target.dept&&a.org===target.org&&a.approval===target.review&&
  tag(a.officer)&&a.officer!==user.actor&&a.approved===true&&a.environment===env.DRAW_ENVIRONMENT_ID&&
  tag(a.environment)&&Number.isSafeInteger(a.until)&&a.until>Date.now());
 return {...doc,context};
}
export async function validatePermit(env,user,permit,operation){
 env=connections(env);
 const db=env.DRAW_LOGIN;
 const project=await db.prepare('SELECT * FROM draw_projects WHERE ref=?').bind(permit.ref).first();
 ensure(project&&permit.operation===operation);
 const member=await db.prepare('SELECT * FROM draw_members WHERE actor=?').bind(user.actor).first();
 ensure(permit.role==='manager'?user.isApprover:member?.role===permit.role&&member.org===project.org&&member.dept===project.dept);
 if(['approve','run','issue'].includes(operation)){
  ensure(typeof permit.target==='string');
  const round=await db.prepare('SELECT id,owner FROM draw_rounds WHERE ref=? AND id=?').bind(permit.ref,permit.target).first();
  ensure(round);
  const change=await db.prepare("SELECT status,successor,previous,reviewer FROM draw_transfers WHERE round_id=? AND status IN ('pending','accepted') ORDER BY seq DESC LIMIT 1").bind(round.id).first();
  ensure(change?.status!=='pending');
  if(operation==='approve')ensure(![round.owner,change?.successor,change?.previous,change?.reviewer].includes(user.actor));
  else ensure(user.actor===(change?.successor||round.owner));
 }
 const saved=await db.prepare('SELECT office FROM draw_v5_policy WHERE ref=?').bind(permit.ref).first();
 ensure(saved?.office);
 await checkScope({env,user,project,op:operation,role:permit.role,office:JSON.parse(saved.office)});
}
export async function probeServices(env){
 const services={};
 await Promise.all(purposes.map(async s=>{
  try{
   const doc=await stamp(env,s,{purpose:'probe',environment:env.DRAW_ENVIRONMENT_ID});
   services[s]=doc.body.probe===true&&doc.body.environment===env.DRAW_ENVIRONMENT_ID;
  }catch{services[s]=false}
 }));
 return {services};
}
export async function enroll({env,user,member,role,email}){
 ensure(readiness(env).services.AUTHORITY,'기관 확인 서비스 연결이 필요합니다.',503);
 const nonce=crypto.randomUUID();
 const input={purpose:'enroll',environment:env.DRAW_ENVIRONMENT_ID,actor:user.actor,role,
  org:role==='manager'?'':member.org,dept:role==='manager'?'':member.dept,
  sessionBinding:await digest(['00DRAW/session/v5',user.key]),
  mailTag:await digest(['00DRAW/mail/v1',nonce,email]),nonce};
 const receipt=await stamp(env,'AUTHORITY',input);
 ensure(receipt.body.enrollment===true&&receipt.body.environment===env.DRAW_ENVIRONMENT_ID&&!receipt.body.approved);
 return {schema:'00draw-enrollment/1',input,receipt};
}
export async function officePolicy({env,project,rule,b}){
 ensure(readiness(env).configured&&(!b.witness||readiness(env).services.WITNESS),'기관 확인·보관 서비스와 검증키 설정을 확인하세요.',503);
 const {ref}=project;
 const keys=['AUTHORITY','CLOSE','ANCHOR',...(b.witness?['WITNESS']:[])].map(k=>env['DRAW_'+k+'_PUBLIC_KEY']);
 ensure(keys.every(Boolean)&&new Set(keys).size===keys.length,'기관·접수·보관·입회 검증키를 분리해 설정하세요.',503);
 ensure(rule&&b.dual===true&&b.notice?.requireLedger===true,'기관 사업은 분리 승인, 원장 대조, 결원 규칙이 필수입니다.',400);

 const published=await digest(['00DRAW/public/v5',ref,b.notice.notice,b.notice.revision]);
 const min=b.minimum??5;
 ensure(Number.isSafeInteger(min)&&min>=2&&min<=1000&&typeof b.witness==='boolean','공개 기준과 입회 여부를 확인하세요.',400);
 if(b.appealUntil)ensure(Date.parse(b.appealUntil)>Date.parse(b.notice.deadline)&&new Date(b.appealUntil).toISOString()===b.appealUntil,'이의신청 기한은 마감 뒤로 지정하세요.',400);
 const office={...(b.appealUntil?{appealUntil:b.appealUntil}:{}),version:5,published,minimum:min,witness:b.witness,environment:env.DRAW_ENVIRONMENT_ID,
  keys:await digest(keys),unit:b.unit==='family'?'family':'person'};
 const scope={ref,notice:b.notice,review:project.review,office,vacancy:rule,org:project.org,project:project.project,dept:project.dept,approvalKey:b.key||''};
 return {schema:'00draw-policy/1',scope,hash:await digest(scope)};
}
export async function registerOffice({env,user,project,rule,b,stmt}){
 const {scope}=await officePolicy({env,project,rule,b});
 const {ref,office}=scope,{published}=office;
 const doc=await authenticate(env,user,project,'register','manager');
 ensure(doc.body.policy===await digest(scope),'기관 승인 정책과 공고·승계·입회 설정이 다릅니다.');
 return {published,query:stmt('INSERT INTO draw_v5_policy VALUES(?,?,?,?,?)',ref,JSON.stringify(rule),JSON.stringify(office),JSON.stringify({...doc,scope}),published)};
}
export async function checkScope({env,user,project,op,role,office}){
 const keys=['AUTHORITY','CLOSE','ANCHOR',...(office.witness?['WITNESS']:[])].map(k=>env['DRAW_'+k+'_PUBLIC_KEY']);
 ensure(await digest(keys)===office.keys&&office.environment===env.DRAW_ENVIRONMENT_ID,'승인된 운영 환경 또는 검증키와 다릅니다.');
 const grant=await authenticate(env,user,project,op,role);
 const original=await env.DRAW_LOGIN.prepare('SELECT p.rules,p.signed_registration,n.notice,n.url,n.revision,n.deadline,n.require_ledger FROM draw_v5_policy p JOIN draw_notices n ON n.ref=p.ref WHERE p.ref=?').bind(project.ref).first();
 ensure(original&&project.dual&&original.require_ledger);
 const {notice,url,revision,deadline}=original;
 const live={ref:project.ref,org:project.org,project:project.project,review:project.review,dept:project.dept,approvalKey:project.key||'',
  office,vacancy:JSON.parse(original.rules),notice:{notice,url,revision,deadline,requireLedger:true}};
 const stored=JSON.parse(original.signed_registration);
 ensure(grant.body.policy===stored.body.policy&&grant.body.policy===await digest(live)&&grant.body.policy===await digest(stored.scope),'기관 공고의 승인 정책이 달라졌습니다.');
 return {ref:project.ref,operation:op,role};
}
export async function saveEvidence(stmt,row,kind,input,doc){
 const fingerprint=await digest(input);
 await stmt('INSERT OR IGNORE INTO draw_v5_evidence VALUES(?,?,?,?,?)',row.ref,row.round,kind,fingerprint,JSON.stringify({input,doc})).run();
}
export function safeDisclosure(office,d,layout){
 ensure(d.groupsPublic===false&&!d.orderOnly&&['일반 · 본선정 및 예비선정','그룹별 선정'].includes(d.method),
 '기관 시범 사업은 유형명을 숨긴 일반·그룹별 선정만 가능합니다.',409);
 const k=office.minimum;
 // Even masked group counts leak tiny cohorts. Do not upload such results.
 ensure(layout.groups.every(g=>g.slice(1).every(n=>n===0||n>=k)&&
  (g[1]===g[2]+g[3]||g[1]-g[2]-g[3]>=k)),'소수 집단을 추정할 수 있어 공개를 보류했습니다. 사전에 모집 단위와 공개 기준을 검토하세요.',409);
 ensure(typeof d.summary==='boolean','공개 방식을 확인하세요.',409);
}
export async function closeCheck({env,stmt,row,b,policy,prev,actor}){
 const proof=b.proof,layout=proof.layout;
 safeDisclosure(policy.office,b.disclosure,layout);
 const first=row.round===1;
 ensure(first?b.action==='신규 추첨':b.action==='예비순위 승계'&&prev?.status==='issued'&&b.parentCode===prev.code,'새 접수와 재추첨은 별도 공고 승인 및 마감본이 필요합니다.',409);
 const extra=b.register;
 if(first)ensure(dict(extra,['commitment','total','eligible','duplicate','excluded','withdrawn'])&&tag(policy.register),'원장 확인이 필요합니다.',409);
 const input={ref:row.ref,round:row.round,seal:row.seal,notice:policy.noticeHash,unit:policy.office.unit,
   adjudication:policy.register||null,previous:prev?.seal||null,roster:proof.roster,
   layout:await digest(layout),counts:layout.counts,actor};
 const doc=await stamp(env,'CLOSE',input),a=doc.body;
 ensure(a.differences===0&&a.verifiedRoster===true&&tag(a.officer)&&a.officer!==actor&&
  a.previous===input.previous&&a.sourceApproved===true&&a.eligibilityMatched===true,
 '접수 기관의 마감본·유효 명단·승계 근거를 다시 대조하세요.',409);
 await saveEvidence(stmt,row,'close',input,doc);
}
export async function witnessCheck({env,stmt,row,record,b,actor}){
 const input={ref:row.ref,round:row.round,seal:row.seal,code:row.code,result:await digest(b.publicResult),
  number:b.manifest.number,files:await digest(b.manifest),draw:await digest(record.result)};
 const doc=await stamp(env,'WITNESS',input),a=doc.body;
 ensure(tag(a.officer)&&![actor,row.owner,row.reviewer].includes(a.officer)&&a.attended===true&&a.agreed===true&&a.custody===true,
 '입회 서명과 보관 확인을 기다리고 있습니다.',409);
 await saveEvidence(stmt,row,'witness',input,doc);
}
export async function journal({env,stmt,one,row,kind,info={},before=null}){
 const {ref,round,request:attempt}=row;
 const body={ref,round,attempt,kind,seal:row.seal,...info};
 const fingerprint=await digest(body);
 await stmt('INSERT OR IGNORE INTO draw_v5_events(ref,round,attempt,kind,at,fingerprint,body) VALUES(?,?,?,?,?,?,?)',
  ref,round,attempt,kind,Date.now(),fingerprint,JSON.stringify(body)).run();
 const event=await one('SELECT seq,receipt FROM draw_v5_events WHERE ref=? AND round=? AND attempt=? AND kind=? AND fingerprint=?',ref,round,attempt,kind,fingerprint);
 if(event.receipt)return JSON.parse(event.receipt);
 const input={...body,sequence:event.seq};
 const receipt=await stamp(env,'ANCHOR',input);
 ensure(receipt.body.immutable===true&&tag(receipt.body.reference),'외부 기록 확인이 필요합니다.',503);
 if(before!==null)ensure(receipt.body.at<before&&Date.now()<before,'난수 시각 전 기록이 확인되지 않아 보류합니다. 다시 뽑지 마세요.',409);
 await stmt('UPDATE draw_v5_events SET receipt=? WHERE seq=? AND receipt IS NULL',JSON.stringify(receipt),event.seq).run();
 return receipt;
}
export async function board({one,list,guard,reply,u}){
 const id=u.searchParams.get('id');
 guard(tag(id),'공고별 조회 주소를 확인하세요.',400);
 const p=await one('SELECT v.ref,v.office,n.url FROM draw_v5_policy v JOIN draw_notices n ON n.ref=v.ref WHERE v.published=?',id);
 guard(p,'등록 공고를 찾을 수 없습니다.',404);
 const after=Number(u.searchParams.get('after')||0);
 guard(Number.isSafeInteger(after)&&after>=0,'조회 위치가 올바르지 않습니다.',400);
 const items=await list('SELECT seq,round,kind,at,body,receipt FROM draw_v5_events WHERE ref=? AND seq>? ORDER BY seq LIMIT 101',p.ref,after);
 return reply({id,url:p.url,appealUntil:JSON.parse(p.office).appealUntil||null,more:items.length>100,items:items.slice(0,100).map(e=>{
  const b=JSON.parse(e.body),r=e.receipt&&JSON.parse(e.receipt);
  return {seq:e.seq,round:e.round,kind:e.kind,at:e.at,seal:b.seal,attempt:b.attempt.slice(0,8),
    beaconRound:b.beaconRound,release:b.release,code:b.code,number:b.number,reference:r?.body.reference||null};
 })});
}
