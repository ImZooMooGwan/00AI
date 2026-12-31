import {betaSession,betaPrefix,betaRound,readBeta} from './beta.mjs';
import {connections,readiness} from './connection.mjs';
import {staffCheck,enroll,probeServices,officePolicy,board,registerOffice,officeFor,legacyFixture,checkScope,closeCheck,witnessCheck,journal,authenticate,safeDisclosure} from './office.mjs';
import {session,mint,principalId} from './account.mjs';
import {managementActions,manage,currentTransfer,noticeEntry,noticePolicy} from './management.mjs';
import {restoreProof,prepareEvidence,publicEvidence,bindRegister} from './evidence.mjs';
import {drawRules} from './rules.mjs';
const rules=drawRules(),portal='https://00ai.kr',issuer='https://draw-verify.hayahoyeho.chatgpt.site/api/';
const validCode=s=>typeof s==='string'&&/^[A-F0-9]{18}$/.test(s);
const safe=s=>typeof s==='string'&&s.trim()===s&&s.length>0&&s.length<=64&&!/[@<>\x00-\x1f\x7f]|(?:0\d{1,2}[- .]?\d{3,4}[- .]?\d{4})|\d{6}[- ]?\d{7}|^[=+\-]/.test(s);
const clean=x=>x.normalize('NFKC').toLowerCase().replace(/[\s\u200b-\u200f\ufeff]/gu,'');
const ref=(o,p)=>rules.digest([clean(o),clean(p).replace(/[-_.·]/g,'')]);
const guard=(ok,message='해당 작업 권한이 없습니다.',status=403)=>{if(!ok)throw Object.assign(Error(message),{status})};
const reply=(v,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}});
const reasonCodes=['최초','추가 모집','선정 포기','자격 변동','오류 정정','공고 변경','기타 사유 기록'];
const allActions=['beta-save','beta-profile','agency-id','agency-check','agency-enroll','agency-policy','agency-probe','readiness','office-export',...managementActions,'recover','policy','dashboard','member','register','plan','approve','issue','run','revoke','history'];
const summaryCols='org,project,round,dept,dual,rate,prior,reason,id,code,status,created,issued,seal,media';
async function forward(db,user,op,payload,delegate=false,transfer=null,permit=null){
 const read=op.startsWith('record/');
 const headers={'Origin':portal};
 const get=read||op.startsWith('history');
 if(!get)headers['Content-Type']='application/json';
 if(!read)headers['X-Draw-Grant']=await mint(db,user,op.split('?')[0],delegate,transfer,permit?{...permit,target:payload.id||null,binding:await rules.digest([op,payload])}:null);
 const res=await fetch(issuer+op,{headers,method:get?'GET':'POST',body:get?undefined:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(32000)});
 const data=await res.json();
 guard(res.ok,data.error||'발급 서버에서 처리할 수 없습니다.',res.status);
 return data;
}
async function secure(request,env){
 env=connections(env);
 const u=new URL(request.url),op=u.pathname.slice('/api/draw-login/secure/'.length),db=env.DRAW_LOGIN;
 guard(u.origin===portal);
 const stmt=(sql,...args)=>args.length?db.prepare(sql).bind(...args):db.prepare(sql);
 const one=(...a)=>stmt(...a).first(),list=async(...a)=>(await stmt(...a).all()).results;
 if(op==='agency-status'&&request.method==='GET')return reply(readiness(env));
 if(op==='board'&&request.method==='GET')return board({one,list,guard,reply,u});
 if(op==='evidence'&&request.method==='GET'){
  const code=u.searchParams.get('code');guard(validCode(code),'확인코드 오류',400);
  return publicEvidence({one,list,guard,reply,u,code});
 }
 guard(allActions.includes(op)&&request.method==='POST'&&request.headers.get('Origin')===portal&&
  ['same-origin',null].includes(request.headers.get('Sec-Fetch-Site'))&&/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')||''));
 const user=await session(request,env);
 guard(user,'로그인 시간이 지났습니다. 새 탭에서 로그인하세요.',401);
 const {actor,isApprover:admin}=user;
 const member=await one('SELECT * FROM draw_members WHERE actor=?',actor);
 guard(admin||member?.role!=='blocked','사용 권한이 회수되었습니다.');
 const role=admin?'manager':member?.role||'personal';
 const canWork=['operator','personal','manager'].includes(role);
 const scope=r=>admin||!!(r&&member&&r.org===member.org&&r.dept===member.dept);
 const assigned=r=>admin||(r.dept?scope(r):r.owner===actor&&(!member||betaRound(r)));
 const now=Date.now(),audit=(event,item)=>stmt('INSERT INTO draw_audit(at,actor,event,detail) VALUES(?,?,?,?)',now,actor,event,JSON.stringify(item));
 const max=['issue','plan'].includes(op)?32*1024*1024:8192;
 guard(Number(request.headers.get('Content-Length')||0)<=max,'요청 크기 초과',413);
 const buf=await request.arrayBuffer();guard(buf.byteLength<=max,'요청 크기 초과',413);
 const raw=new TextDecoder().decode(buf);
 let b;try{b=JSON.parse(raw)}catch{guard(false,'요청 형식 오류',400)}
 guard(b&&typeof b==='object'&&!Array.isArray(b),'요청 형식 오류',400);
 if(op==='beta-profile'||op==='beta-save')return betaSession({op,b,db,user,guard,reply});
 const context={env,user,stmt,one,op,role};
 const history=(row,kind,info,before)=>journal({...context,row,kind,info,before});
 if((admin||member)&&['archive','transfers','dashboard','history'].includes(op)){
  const official=await one('SELECT 1 FROM draw_v5_policy v JOIN draw_projects p ON p.ref=v.ref WHERE v.office IS NOT NULL'+
   (admin?'':' AND p.org=? AND p.dept=?')+' LIMIT 1',...(admin?[]:[member.org,member.dept]));
  if(official){
   try{await staffCheck(env,user,member,role)}
   catch{
    if(op==='dashboard')return reply({role,org:member?.org,dept:member?.dept,rows:[],projects:[],events:[],totals:[],limited:false,staffPending:true});
    guard(false,'기관 재직과 추가 인증을 확인한 후 다시 조회하세요.');
   }
  }
 }
 if(op==='agency-id'){
  // Enrollment bootstrap for an independently appointed officer. Never accepted as evidence or a grant.
  return reply({schema:'00draw-account-reference/1',actor,at:Date.now()});
 }
 if(op==='agency-check'){
  guard(admin||['operator','reviewer','auditor'].includes(role));
  return reply({until:await staffCheck(env,user,member,role)});
 }
 if(op==='agency-probe'){
  guard(admin);return reply(await probeServices(env));
 }
 if(op==='agency-enroll'){
  guard(admin||['reviewer','operator','auditor'].includes(role),'기관 담당자로 배정된 계정만 신청할 수 있습니다.');
  const email=typeof b.email==='string'?b.email.trim().toLowerCase():'';
  guard((await principalId(db,email))===user.actor,'로그인한 공직자 메일 주소를 다시 확인하세요.');
  return reply(await enroll({env,user,member,role,email}));
 }
 if(op==='readiness'){
  const registered=await one('SELECT * FROM draw_projects WHERE ref=?',b.ref);
  guard(registered&&scope(registered)&&role==='operator');
  const stored=await officeFor(one,b.ref);
  guard(stored?.office);
  await checkScope({...context,project:registered,office:stored.office});
  return reply({org:registered.org,project:registered.project,published:stored.published});
 }
 if(op==='office-export'){
  const project=await one('SELECT * FROM draw_projects WHERE ref=?',b.ref);
  guard(scope(project)&&project&&['manager','auditor'].includes(role));
  const stored=await officeFor(one,b.ref);
  guard(stored?.office);
  await checkScope({...context,office:stored.office,project});
  const after=Number(b.after||0);
  guard(Number.isSafeInteger(after)&&after>=0&&['events','evidence'].includes(b.part));
  const data=await list('SELECT rowid AS cursor,* FROM draw_v5_'+b.part+' WHERE ref=? AND rowid>? ORDER BY rowid LIMIT 51',b.ref,after);
  const registration=await one('SELECT * FROM draw_v5_policy WHERE ref=?',b.ref);
  const {scope:scopeDoc,context:requestContext,...signed}=JSON.parse(registration.signed_registration);
  return reply({data:data.slice(0,50),more:data.length>50,registration:{...registration,signed_registration:JSON.stringify(signed),scope:scopeDoc,context:requestContext}});
 }
 if(['handover','cancel-transfer','review-transfer'].includes(op)){
  const refRow=await one('SELECT ref FROM draw_rounds WHERE id=? OR id=(SELECT round_id FROM draw_transfers WHERE transferId=?)',op==='handover'?b.id||'':'',op!=='handover'?b.transferId||'':'');
  const official=refRow&&await officeFor(one,refRow.ref);
  if(official?.office)await checkScope({...context,project:await one('SELECT * FROM draw_projects WHERE ref=?',refRow.ref),office:official.office});
 }
 if(managementActions.includes(op))return manage({op,b,db,user,actor,admin,role,member,now,stmt,one,list,audit,guard,reply,scope,safe});
 if(op==='dashboard'){
  const view=admin?['']:member?[' WHERE org=? AND dept=?',member.org,member.dept]:[' WHERE owner=? AND dept=?',actor,''];
  const [where,...args]=view;
  const betaLike=betaPrefix+'%';
  const rowsWhere=member&&!admin?" WHERE (org=? AND dept=?) OR (owner=? AND dept='' AND org LIKE ?)":where;
  const rowsArgs=member&&!admin?[...args,actor,betaLike]:args;
  const rows=await list('SELECT '+summaryCols+",COALESCE((SELECT CASE WHEN status='pending' THEN '' ELSE successor END FROM draw_transfers WHERE round_id=draw_rounds.id AND status IN ('pending','accepted') ORDER BY seq DESC LIMIT 1),owner)=? AS mine FROM draw_rounds"+rowsWhere+' ORDER BY created DESC LIMIT 1001',actor,...rowsArgs);
  const totals=await list("SELECT org,dept,strftime('%Y',issued/1000,'unixepoch','+9 hours') AS year,count(*) AS n,sum(rate) AS estimate FROM draw_rounds"+where+(where?' AND':' WHERE')+" status='issued' AND issued IS NOT NULL AND NOT (dept='' AND org LIKE ?) GROUP BY org,dept,year",...args,betaLike);
  const projects=member||admin?await list('SELECT ref,org,dept,project,dual,review,rate,key,(SELECT published FROM draw_v5_policy WHERE ref=draw_projects.ref) AS published FROM draw_projects'+where+' ORDER BY created DESC LIMIT 1000',...args):[];
  return reply({role,org:member?.org,dept:member?.dept,rows:rows.slice(0,1000),limited:rows.length>1000,totals,projects,events:admin?await list('SELECT seq,at,event,detail FROM draw_audit ORDER BY seq DESC LIMIT 500'):[]});
 }
 if(op==='history'){
  guard(admin);const code=u.searchParams.get('code');
  guard(code===null||validCode(code));
  return reply(await forward(db,user,'history'+(code?'?code='+code:'')));
 }
 if(op==='member'){
  guard(admin&&safe(b.org)&&safe(b.dept)&&['operator','reviewer','auditor','blocked'].includes(b.role));
  const id=await principalId(db,String(b.email).toLowerCase().trim());
  guard(id&&id!==user.approver,'대상 공직자 메일을 확인하세요.',400);
  await db.batch([
   stmt('INSERT OR REPLACE INTO draw_members(actor,org,dept,role,updated) VALUES(?,?,?,?,?)',id,b.org,b.dept,b.role,now),
   stmt('DELETE FROM draw_logins WHERE digest IN (SELECT session_id FROM draw_session_actors WHERE actor=?)',id),
   audit(op,{subject:id.slice(0,12),org:b.org,dept:b.dept,role:b.role})
  ]);
  return reply({ok:true});
 }
 if(['agency-policy','register','plan','policy'].includes(op)){
  guard(safe(b.org)&&safe(b.project)&&clean(b.project).replace(/[-_.·]/g,''),'기관과 공고 ID를 확인하세요.',400);
  const beta=b.org.startsWith(betaPrefix);
  if(op==='register'||op==='agency-policy')guard(!clean(b.org).startsWith(clean(betaPrefix)),'베타 소속으로 공식 사업을 등록할 수 없습니다.',400);
  const key=await ref(b.org,b.project);
  const project=await one('SELECT * FROM draw_projects WHERE ref=?',key);
  if(op==='register'||op==='agency-policy'){
   guard(admin);
   guard(!project&&!(await one('SELECT 1 FROM draw_rounds WHERE ref=?',key)),'이미 등록된 공고입니다.',409);
   guard(safe(b.dept)&&safe(b.review)&&b.preflight===true&&Number.isSafeInteger(b.rate)&&b.rate>=0&&b.rate<=100000000&&typeof b.dual==='boolean','부서, 검토문서 번호, 사전점검, 비용을 확인하세요.',400);
   if(b.key){
    try{await crypto.subtle.importKey('spki',Uint8Array.from(atob(b.key),c=>c.charCodeAt(0)),'Ed25519',false,['verify'])}catch{guard(false,'기관 Ed25519 공개키 오류',400)}
    guard(/^[a-zA-Z0-9+/]{59}=$/.test(b.key),'공개키 형식 오류',400);
   }
   let registration;
   if(b.vacancy!==undefined)guard(rules.validVacancy(b.vacancy),'결원 처리 기준을 확인하세요.',400);
   const notices=await noticeEntry({b,stmt,key,guard,safe,now,one});
   const {notice,revision,deadline,url,requireLedger}=b.notice;
   b.notice={notice,revision,deadline,url:new URL(url).href,requireLedger};
   if(op==='agency-policy')return reply(await officePolicy({env,project:{...b,ref:key},rule:b.vacancy,b}));
   if(!legacyFixture(env)){
    registration=await registerOffice({env,user,stmt,b,project:{...b,ref:key},rule:b.vacancy});
   }else if(b.vacancy)registration={query:stmt('INSERT INTO draw_v5_policy(ref,rules) VALUES(?,?)',key,JSON.stringify(b.vacancy))};
   await db.batch([
    stmt('INSERT INTO draw_projects(ref,org,project,dept,dual,rate,review,key,created) VALUES(?,?,?,?,?,?,?,?,?)',key,b.org,b.project,b.dept,Number(b.dual||!!b.key),b.rate,b.review,b.key||'',now),
    ...notices,...(registration?[registration.query]:[]),
    audit(op,{ref:key,review:b.review,rate:b.rate})
   ]);
   return reply({ok:true,published:registration?.published});
  }
  if(beta){
   // This check also runs on plan, so a stale tab cannot seal a modified declaration.
   const declared=await readBeta(db,user);
   guard(!project&&declared?.org===b.org,'현재 로그인한 계정의 베타 소속을 확인하고 화면을 새로고침하세요.');
  }else{
   guard(canWork);
   if(project)guard(scope(project)&&b.org===project.org&&b.project===project.project,'등록 기관과 공고 ID, 담당 부서 권한을 확인하세요.');
   else guard(legacyFixture(env)&&!member&&!(await one('SELECT 1 FROM draw_projects WHERE org=?',b.org)),'베타는 소속 입력 후 시작하세요. 공식 사업은 사업 관리에서 시작하세요.');
  }
  const round=b.round;
  guard(Number.isSafeInteger(round)&&round>0&&round<=1000000000,'회차를 확인하세요.',400);
  const prev=round===1?null:await one('SELECT * FROM draw_rounds WHERE ref=? AND round=?',key,round-1);
  guard(round===1||prev&&['issued','revoked'].includes(prev.status)&&prev.code&&assigned(prev)&&(!beta||prev.owner===actor),'이전 회차 발급 또는 취소 후 연속된 회차만 등록할 수 있습니다.',409);
  const reason=round===1?'최초':b.reasonCode;
  guard(reasonCodes.includes(reason)&&(round===1||reason!=='최초'),'후속 회차 사유를 선택하세요.',400);
  const policy={dual:!!project?.dual||round>1||b.dual===true,managed:!!project,prior:prev?.code||'',key:project?.key||'',reason};
  if(beta)policy.beta=true;
  const notice=project?await noticePolicy(one,key):null;
  if(notice){
   guard(now>=Date.parse(notice.deadline),'공고의 접수 마감 이후에만 등록할 수 있습니다.',409);
   policy.noticeHash=await rules.digest(notice);
   policy.requireLedger=!!notice.requireLedger;
  }
  const active=project&&await officeFor(one,key);
  if(active?.vacancy)policy.vacancy=active.vacancy;
  let permit;
  if(active?.office){
   guard(role==='operator'&&policy.dual&&policy.requireLedger,'기관 소속 실행자와 분리 승인이 필요합니다.');
   policy.office=active.office;
   permit=await checkScope({...context,office:active.office,project});
  }else if(project&&!legacyFixture(env))guard(false,'이전 사업은 기존 기록을 보존합니다. 새 공식 공고를 등록하세요.',409);
  if(op==='policy')return reply(policy);
  await bindRegister({policy,proof:b.proof,action:b.action,report:b.register,guard,rules});
  const {org,title,action,disclosure,seal,groups,requestId}=b;
  guard(b.preflight===true&&typeof title==='string'&&title.length<=200&&Array.isArray(groups)&&groups.length<=500&&disclosure&&/^[a-f0-9-]{36}$/i.test(requestId)&&(round===1?action==='신규 추첨':action!=='신규 추첨'),'점검표와 공고 정보, 회차 조건을 확인하세요.',400);
  if(['예비순위 승계','무작위 대체'].includes(action))guard(prev?.status==='issued'&&b.parentCode===prev.code,'직전 발급 회차와 연결하세요.',409);
  const payload={org,title,action,disclosure,seal,groups,requestId,project:b.project,round};
  await rules.verifyPlan(payload,b.proof,policy);
  if(policy.vacancy&&b.action==='예비순위 승계'){
   rules.vacancyTime(b.proof.layout,now);
   const previous=await forward(db,user,'record/'+prev.code);
   await rules.verifyVacancy(b.proof.layout,previous,await restoreProof(prev,one,guard));
  }
  const attempt={ref:key,round,request:requestId,seal};
  if(permit){
   await history(attempt,'started');
   try{await closeCheck({env,stmt,row:attempt,b,policy,prev,actor})}
   catch(e){await history(attempt,'held',{reason:'register'});throw e}
  }
  if(prev)guard(prev.org===org&&prev.project===b.project,'이전 공고의 기관명과 사업 ID를 그대로 입력하세요.',409);
  const row=await one('SELECT * FROM draw_rounds WHERE ref=? AND round=?',key,round);
  if(row?.id)guard(!(await currentTransfer(one,row.id)),'인계된 회차는 백업에서 복구하세요.',409);
  if(row)guard(row.owner===actor&&row.seal===seal&&row.request===requestId,'이미 봉인된 회차입니다. 기존 이력에서 계속하세요.',409);
  else{
   const result=await stmt('INSERT OR IGNORE INTO draw_rounds(ref,round,org,project,dept,owner,dual,rate,request,seal,prior,reason,status,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',key,round,org,b.project,project?.dept||'',actor,+policy.dual,project?.rate||0,requestId,seal,policy.prior,reason,'locking',now).run();
   guard(result.meta.changes===1,'동시에 등록된 회차입니다. 이력을 확인하세요.',409);
  }
  let data;
  if(row?.id)return reply(await forward(db,user,'record/'+row.code));
  try{
   if(permit)await history(attempt,'sealed',{layout:await rules.digest(b.proof.layout)});
   data=await forward(db,user,op,payload,false,null,permit)
  }
  catch(e){
   if(permit)await history(attempt,'held',{reason:'plan'});
   if(!permit&&[400,409,413].includes(e.status))await stmt("DELETE FROM draw_rounds WHERE request=? AND status='locking' AND id IS NULL",requestId).run();
   throw e;
  }
  guard(data.seal===seal&&validCode(data.code)&&data.id,'등록 응답 확인 실패',502);
  if(permit)await history(attempt,'pending',{code:data.code});
  await db.batch([stmt('UPDATE draw_rounds SET id=?,code=?,status=? WHERE request=? AND id IS NULL',data.id,data.code,data.status,requestId),audit('plan',{code:data.code,seal,register:b.register?{commitment:b.register.commitment,total:b.register.total,eligible:b.register.eligible,duplicate:b.register.duplicate,excluded:b.register.excluded,withdrawn:b.register.withdrawn}:null})]);
  return reply(data);
 }
 if(op==='recover'){
  const recoveryId=b.archive===true?b.id:b.requestId;
  guard(typeof recoveryId==='string'&&/^[a-f0-9-]{36}$/i.test(recoveryId)&&typeof b.seal==='string','원본 백업의 등록 정보가 필요합니다.',400);
  const saved=await one('SELECT * FROM draw_rounds WHERE '+(b.archive===true?'id':'request')+'=?',recoveryId);
  if(b.archive===true)guard(saved&&saved.id&&(saved.issued||saved.status==='drawn'),'보관 회차를 확인하세요.',409);
  if(!saved)return reply({status:'unregistered'});
  guard((canWork||betaRound(saved))&&assigned(saved)&&saved.seal===b.seal,'계정 또는 백업의 입력 봉인값을 확인하세요.');
  const move=saved.id?await currentTransfer(one,saved.id):null;
  guard(move?.status!=='pending','인계 승인 전에는 중단된 작업을 재개할 수 없습니다.',409);
  guard((move?.successor||saved.owner)===actor);
  const archive=saved.dept&&await officeFor(one,saved.ref);
  if(archive?.office){
   guard(role==='operator');
   await checkScope({...context,project:await one('SELECT * FROM draw_projects WHERE ref=?',saved.ref),office:archive.office});
  }
  if(!saved.id)return reply({status:'locking'});
  const state=await forward(db,user,'record/'+saved.code);
  guard(state.id===saved.id&&state.seal===saved.seal&&state.code===saved.code,'발급 서버 대조가 필요합니다.',409);
  // A read is never allowed to mark an issuance successful without the
  // matching proof. A missing acknowledgement is repaired by idempotent issue.
  if(!b.archive&&!archive?.office&&saved.status!==state.status&&['waiting','drawn','revoked'].includes(state.status)){
   await db.batch([stmt("UPDATE draw_rounds SET status=? WHERE id=? AND status=?",state.status,saved.id,saved.status),
    audit('recover',{code:saved.code,status:state.status})]);
  }
  return reply({state,transferred:!!move});
 }
 guard(typeof b.id==='string'&&b.id.length===36,'회차 번호를 확인하세요.',400);
 const row=await one('SELECT * FROM draw_rounds WHERE id=?',b.id);
 if(op==='revoke')guard(admin);
 else guard(row&&assigned(row),'소속과 회차를 확인하세요. 구버전 기록은 조회만 지원합니다.');
 const active=row?.dept&&await officeFor(one,row.ref);
 let permit;
 if(active?.office){
  guard((op==='revoke'&&admin)||(op==='approve'&&role==='reviewer')||(['issue','run'].includes(op)&&role==='operator'));
  permit=await checkScope({...context,office:active.office,project:await one('SELECT * FROM draw_projects WHERE ref=?',row.ref)});
 }
 const handover=row?.dept&&op!=='revoke'?await currentTransfer(one,row.id):null;
 guard(handover?.status!=='pending','인계 처리 중에는 해당 회차의 승인과 실행을 보류합니다.',409);
 const own=(handover?.successor||row?.owner)===actor;
 const transfer=handover&&['run','issue'].includes(op)?{id:row.id,transferId:handover.transferId}:null;
 let delegate=false,signature=null,proof=null,media=null,confirmed=null;
 const payload={id:b.id};
 if(op==='approve'){
  if(handover)guard(!own&&actor!==row.owner&&actor!==handover.reviewer&&actor!==handover.previous,'인계 당사자와 인계 검토자는 회차를 승인할 수 없습니다.');
  if(own)guard((canWork||betaRound(row))&&!row.dual&&b.self===true,'이 회차는 다른 승인자의 승인이 필요합니다.');
  else guard(admin||role==='reviewer');
  delegate=!own&&!admin;
  payload.self=own;
  const project=await one('SELECT key FROM draw_projects WHERE ref=?',row.ref);
  if(project?.key){
   guard(typeof b.signature==='string'&&await rules.verifyKey(project.key,b.signature,row),'기관 서명 파일을 확인하세요.');
   signature=b.signature;
  }
 }else if(op==='revoke')payload.reason=b.reason;
 else{
  guard(own&&(canWork||betaRound(row)));
  if(row.dual&&!row.reviewer)guard(false,'승인 기록이 저장되지 않았습니다. 기존 승인자가 승인 요청을 다시 확인하세요.',409);
  if(op==='issue'){
   const d=await forward(db,user,'record/'+row.code);
   guard(d.seal===row.seal&&d.id===row.id&&['drawn','issued'].includes(d.status),'추첨 기록 불일치',409);
   const prior=b.proof?.layout?.removed>=0&&row.prior?await forward(db,user,'record/'+row.prior):null;
   if(b.reconcileOnly===true){
    guard(d.status==='issued'&&d.issues?.length&&d.publicResult,'정식 발급 이력을 확인하세요.',409);
    confirmed={...d,...d.issues.at(-1)};
   }
   const priorProof=active?.vacancy&&prior?await restoreProof(await one('SELECT proof FROM draw_rounds WHERE code=?',row.prior),one,guard):null;
   await rules.verifyResult(d,confirmed?d.publicResult:b.publicResult,b.proof,prior,priorProof);
   if(permit){
    safeDisclosure(active.office,d.disclosure,b.proof.layout);
    const entry=confirmed||b;
    guard(entry.publicResult.summary||entry.publicResult.rows.every(r=>/^P-[A-F0-9]{12}$/.test(r.at(-1))),'공식 사업은 자동 생성한 공개번호만 사용할 수 있습니다.',409);
    const base='RS-'+d.time.slice(0,10).replaceAll('-','')+'-'+d.id.replaceAll('-','').slice(0,12).toUpperCase()+'-V';
    guard(entry.manifest?.number===base+((d.version||0)+1)||(d.number&&entry.manifest?.number===d.number),'발급번호와 회차를 확인하세요.',409);
    if(active.office.witness){
     try{await witnessCheck({env,stmt,row,record:d,b:entry,actor})}
     catch(e){await history(row,'held',{code:row.code,reason:'witness'});throw e}
    }
    await history(row,'publication',{code:row.code,number:entry.manifest.number,hash:await rules.digest(entry.publicResult)});
   }
   const {roster,config,layout,reveals}=b.proof;
   if(!row.proof)proof=await prepareEvidence(stmt,row.code,{roster,config,layout,reveals});
   media=/^[a-f0-9]{64}$/.test(b.media||'')?b.media:null;
   Object.assign(payload,{reason:b.reason,manifest:b.manifest,publicResult:b.publicResult});
  }
 }
 if(permit){
  await history(row,'request-'+op,{code:row.code});
  if(op==='run'||op==='issue'){
   const state=await forward(db,user,'record/'+row.code);
   guard(state.id===row.id&&state.seal===row.seal&&state.approvalMode==='designated','승인과 봉인값을 확인하세요.',409);
   if(state.receipt)await reservation(state);
  }
 }
 async function reservation(d){
  const {beaconRound,release,chainHash}=d.receipt.data;
  await history(row,'waiting',{code:d.code,beaconRound,release,chainHash,receipt:await rules.digest(d.receipt)},
   beaconRound?Date.parse(release):null);
 }
 let data;
 try{
  data=confirmed||await forward(db,user,op,payload,delegate,transfer,permit);
  if(permit){
   if(data.status==='waiting')await reservation(data);
   await history(row,op==='issue'&&data.version>1?'corrected':data.status==='waiting'?'reserved':data.status,
    {code:row.code,...(data.number?{number:data.number}:{}),...(data.result?{result:await rules.digest(data.result)}:{})});
  }
 }catch(e){
  if(permit)try{await history(row,'held',{code:row.code,reason:op})}catch{}
  throw e;
 }
 if(row){
  guard(data.id===row.id&&data.seal===row.seal,'발급 응답 불일치',502);
  const tasks=[stmt("UPDATE draw_rounds SET status=? WHERE id=? AND status!='revoked' AND (status!='issued' OR ?='revoked') AND (status!='drawn' OR ?!='waiting')",data.status,b.id,data.status,data.status)];
  if(op==='approve')tasks.push(stmt('UPDATE draw_rounds SET reviewer=?,signature=? WHERE id=? AND reviewer IS NULL',actor,signature,b.id));
  if(op==='issue'){
   const stamp=Date.parse(data.manifest.issued);
   tasks.push(...(proof?.tasks||[]),
    stmt('UPDATE draw_rounds SET issued=COALESCE(issued,?),proof=COALESCE(proof,?),media=COALESCE(media,?) WHERE id=?',now,proof?.index||null,media,b.id),
    stmt('INSERT OR IGNORE INTO draw_receipts(code,number,issued) VALUES(?,?,?)',row.code,data.number,Number.isFinite(stamp)?stamp:now));
  }
  if((op==='issue'?!await one('SELECT 1 FROM draw_receipts WHERE code=? AND number=?',row.code,data.number):row.status!==data.status))tasks.push(audit(confirmed?'reconcile':op,{code:row.code,transfer:transfer?.transferId||'',status:data.status,number:data.number||'',mode:data.approvalMode||'',media}));
  await db.batch(tasks);
 }
 return reply(data);
}
export async function gate(request,env){
 try{return await secure(request,env)}
 catch(e){return reply({error:e.status?e.message:'검증 자료 또는 서버 연결을 확인하세요. 동일 회차로 다시 시도하세요.'},e.status||503)}
}
