import {principalId} from './account.mjs';

export const managementActions=['archive','handover','review-transfer','cancel-transfer','transfers'];
const normalize=s=>s.normalize('NFKC').toLowerCase().replace(/[\s\u200b-\u200f\ufeff_·.\-]/gu,'');
const whole=n=>Number.isSafeInteger(n)&&n>=0;
const reasons=['인사이동','직무 변경','장기 부재','권한 회수'];
const transferable="('pending','approved','waiting','drawn')";

// Keep the original announcement key immutable across amendment numbers.
export async function noticeEntry({b,stmt,key,guard,safe,one}){
 const n=b.notice;
 guard(n&&typeof n==='object'&&!Array.isArray(n),'신규 기관 사업은 원공고와 접수 마감 정보가 필요합니다.',400);
 guard(n&&safe(n.notice)&&normalize(n.notice)&&whole(n.revision)&&n.revision<=9999&&typeof n.requireLedger==='boolean','원공고 번호와 변경 차수를 확인하세요.',400);
 const deadline=Date.parse(n.deadline);
 guard(typeof n.deadline==='string'&&Number.isFinite(deadline)&&new Date(deadline).toISOString()===n.deadline&&deadline>0,'접수 마감 일시를 확인하세요.',400);
 let u;
 try{u=new URL(n.url)}catch{}
 guard(typeof n.url==='string'&&n.url.length<=512&&u&&u.protocol==='https:'&&!u.username&&!u.password&&!u.hash&&!/[\s<>@\\]/.test(n.url)&&!/(?:token|password|session|signature|secret|auth|key|email|phone)/i.test([...u.searchParams.keys()].join(',')),'로그인 정보와 개인정보가 없는 공개 공고의 HTTPS 주소를 입력하세요.',400);
 const org=normalize(b.org),norm=normalize(n.notice);
 guard(org,'기관명을 확인하세요.',400);
 if(one){
  const prior=await one('SELECT project FROM draw_notices n JOIN draw_projects p ON p.ref=n.ref WHERE n.org=? AND n.norm=?',org,norm);
  guard(!prior,'이미 등록된 원공고입니다. 기존 사업 ID '+(prior?.project||'')+'에서 회차를 확인하세요.',409);
 }
 return [stmt('INSERT INTO draw_notices(ref,org,norm,notice,revision,deadline,url,require_ledger) VALUES(?,?,?,?,?,?,?,?)',key,org,norm,n.notice,n.revision,n.deadline,u.href,Number(n.requireLedger))];
}
export async function noticePolicy(one,key){
 const n=await one('SELECT notice,revision,deadline,url,require_ledger AS requireLedger FROM draw_notices WHERE ref=?',key);
 return n?{...n,requireLedger:!!n.requireLedger}:null;
}
export async function currentTransfer(one,id){
 if(!id)return null;
 return (await one("SELECT successor,original,previous,transferId,status,reviewer,updated FROM draw_transfers WHERE round_id=? AND status IN ('pending','accepted') ORDER BY seq DESC LIMIT 1",id))||null;
}

function instant(day,guard){
 guard(typeof day==='string'&&/^\d{4}-\d\d-\d\d$/.test(day)&&Number.isFinite(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day,'조회 날짜를 확인하세요.',400);
 return Date.parse(day+'T00:00:00+09:00');
}
// All selectors are server-defined. A cursor is a position only, never a grant.
// Counts and integer high-water marks share one SQLite read at export start.
// Re-read counts at the end. Concurrent changes to captured records abort a download.
async function archive({b,one,list,actor,member,admin,guard,reply,now,role}){
 const start=b.from?instant(b.from,guard):0,end=b.to?instant(b.to,guard)+86400000:Number.MAX_SAFE_INTEGER;
 guard(start<end,'시작일과 종료일을 확인하세요.',400);
 const org=member?.org,dept=member?.dept;
 const access=admin?'1':member?'r.org=? AND r.dept=?':"r.owner=? AND r.dept=''";
 const bind=admin?[]:member?[org,dept]:[actor];
 const principal=admin?'전체':member?org+' / '+dept:'본인 개인 업무';
 // Older events have only the round code or project key. Never associate
 // another department's event by actor, project display name, or timestamp.
 const detail=k=>"json_extract(a.detail,'$."+k+"')";
 let eventScope='1',eventBind=[];
 if(!admin){
  eventScope='EXISTS (SELECT 1 FROM draw_rounds r WHERE r.code='+detail('code')+' AND '+access+')';
  eventBind=[...bind];
  if(member){
   eventScope+=' OR ('+detail('code')+' IS NULL AND (EXISTS (SELECT 1 FROM draw_projects r WHERE r.ref='+detail('ref')+' AND '+access+') OR (a.event=\'member\' AND '+detail('org')+'=? AND '+detail('dept')+'=?)))';
   eventBind.push(...bind,...bind);
  }
 }
 const sections={
  rounds:['draw_rounds r','r.rowid','r.created',access,bind,
   'r.org,r.project,r.round,r.dept,r.dual,r.rate,r.prior,r.reason,r.id,r.code,r.status,r.created,r.issued,r.seal,r.media,substr(r.owner,1,12) AS original,substr(r.reviewer,1,12) AS reviewer'],
  events:['draw_audit a','a.seq','a.at',eventScope,eventBind,'a.seq,a.at,a.event,a.detail,substr(a.actor,1,12) AS actor'],
  projects:['draw_projects r LEFT JOIN draw_notices n ON n.ref=r.ref','r.rowid','r.created',admin||member?access:'0',admin||member?bind:[],
   'r.ref,r.org,r.dept,r.project,r.review,r.dual,r.rate,r.key,r.created,n.notice,n.revision,n.deadline,n.url,n.require_ledger AS requireLedger'],
  transfers:['draw_transfers t JOIN draw_rounds r ON r.id=t.round_id','t.seq','t.requested',admin||member?access:'0',admin||member?bind:[],
   't.transferId,r.code,t.requested,t.updated,t.reason,t.status,substr(t.original,1,12) AS original,substr(t.previous,1,12) AS previous,substr(t.successor,1,12) AS successor,substr(t.manager,1,12) AS manager,substr(t.reviewer,1,12) AS reviewer']
 };
 const shape={role,principal,from:b.from||'',to:b.to||''};
 const {snapshot:s,section,after=0}=b;
 const scope=(k,hi)=>{
  const [table,id,time,where,args]=sections[k];
  return [' FROM '+table+' WHERE ('+where+') AND '+time+'>=? AND '+time+'<?'+(hi===undefined?'':' AND '+id+'<=?'),[...args,start,end,...(hi===undefined?[]:[hi])]];
 };
 if(s)guard(Object.entries(shape).every(([k,v])=>s[k]===v)&&Object.keys(sections).every(k=>whole(s[k]?.last)&&whole(s[k]?.count))&&whole(s.at),'이관 범위가 변경되었습니다. 처음부터 다시 저장하세요.',409);
 if(!s||section==='finish'){
  const parts=[],params=[];
  for(const [k,[,id]] of Object.entries(sections)){
   const [sql,args]=scope(k,s?.[k].last);
   // The status distribution detects concurrent approvals, cancellations and issuances.
   const status=k==='rounds'?'r.status':k==='transfers'?'t.status':null;
   const dist=status?",'states',coalesce(sum(CASE "+status+" WHEN 'locking' THEN 1 WHEN 'pending' THEN 2 WHEN 'approved' THEN 3 WHEN 'waiting' THEN 4 WHEN 'drawn' THEN 5 WHEN 'issued' THEN 6 WHEN 'revoked' THEN 7 WHEN 'accepted' THEN 8 WHEN 'cancelled' THEN 9 ELSE 0 END),0)":'';
   parts.push("(SELECT json_object('count',count(*),'last',coalesce(max("+id+"),0)"+dist+")"+sql+') AS '+k);
   params.push(...args);
  }
  const metrics=await one('SELECT '+parts.join(','),...params);
  const snapshot={...shape,at:s?.at??now};
  for(const k of Object.keys(sections)){
   const a=snapshot[k]=JSON.parse(metrics[k]);
   if(s)guard(a.count===s[k].count&&a.last===s[k].last&&a.states===s[k].states,'자료가 변경되었습니다. 다시 저장하세요.',409);
  }
  return reply({snapshot,complete:!!s});
 }
 guard(typeof section==='string'&&Object.hasOwn(sections,section)&&whole(after)&&after<=s[section].last,'이관 위치를 확인하세요.',400);
 const [,id,,,,fields]=sections[section],[sql,params]=scope(section,s[section].last);
 const rows=await list('SELECT '+fields+','+id+' AS cursor'+sql+' AND '+id+'>? ORDER BY '+id+' LIMIT 150',...params,after);
 return reply({rows,after:rows.at(-1)?.cursor??after});
}

async function transfers(c){
 const {b,list,guard,admin,role,member,reply,actor}=c;
 guard(admin||!!member);
 const after=b.after??0;guard(whole(after),'이력 위치를 확인하세요.',400);
 const notices=after?[]:await list(`SELECT r.org,r.project,n.notice,n.revision,n.deadline,n.url,n.require_ledger AS requireLedger
  FROM draw_projects r LEFT JOIN draw_notices n ON n.ref=r.ref ${admin?'':'WHERE r.org=? AND r.dept=?'} ORDER BY r.created DESC LIMIT 1000`,...admin?[]:[member.org,member.dept]);
 const active=after?[]:await list(`SELECT r.code,t.status,(r.owner=? OR t.reviewer=? OR t.successor=? OR t.previous=?) AS restricted
   FROM draw_rounds r JOIN draw_transfers t ON t.round_id=r.id
   WHERE r.status IN ${transferable} AND t.seq=(SELECT max(seq) FROM draw_transfers WHERE round_id=r.id AND status IN ('pending','accepted'))
   ${admin?'':'AND r.org=? AND r.dept=?'} ORDER BY r.created DESC LIMIT 1000`,actor,actor,actor,actor,...admin?[]:[member.org,member.dept]);
 if(!admin&&role!=='reviewer')return reply({rows:[],more:false,notices,active});
 const rows=await list(`SELECT t.seq,t.transferId,r.org,r.project,r.round,r.code,r.seal,r.dept,t.requested,t.reason,
    substr(t.previous,1,12) AS previous,substr(t.successor,1,12) AS successor
    FROM draw_transfers t JOIN draw_rounds r ON r.id=t.round_id
    WHERE t.status='pending' AND t.seq>? ${admin?'':'AND r.org=? AND r.dept=?'} ORDER BY t.seq LIMIT 101`,after,...admin?[]:[member.org,member.dept]);
 return reply({rows:rows.slice(0,100),more:rows.length>100,notices,active});
}

async function handover(c){
 const {op,b,db,one,stmt,admin,scope,actor,role,now,guard,reply}=c;
 const create=op==='handover',cancel=op==='cancel-transfer';
 guard((create||cancel)?admin:role==='reviewer');
 const uuid=s=>typeof s==='string'&&/^[a-f0-9-]{36}$/i.test(s);
 guard(create?uuid(b.id):uuid(b.transferId),'인계 대상을 확인하세요.',400);
 const req=create?null:await one("SELECT * FROM draw_transfers WHERE transferId=? AND status='pending'",b.transferId);
 guard(create||req,'대기 중인 인계 요청을 확인하세요.',409);
 const row=await one('SELECT id,code,org,dept,owner,reviewer,status,seal FROM draw_rounds WHERE id=?',create?b.id:req.round_id);
 guard(row?.dept&&scope(row)&&row.code,'등록 부서와 회차를 확인하세요.');
 const current=await currentTransfer(one,row.id);
 const previous=create?(current?.successor||row.owner):req.previous;
 guard(create?current?.status!=='pending':current?.transferId===req.transferId,'현재 인계 상태를 확인하세요.',409);
 let successor=req?.successor;
 if(!cancel){
  guard(b.seal===row.seal&&b.code===row.code&&b.checked===true,'회차, 봉인값 및 인계 자료 확인이 필요합니다.',400);
  successor=await principalId(db,String(b.email||'').trim().toLowerCase());
  guard(successor&&![row.owner,previous,row.reviewer,actor].includes(successor)&&
   (create?reasons.includes(b.reason):successor===req.successor&&![row.owner,previous,req.manager].includes(actor)),'인수자·검토자를 분리하고 동일 부서 실행자 메일을 확인하세요.');
 }
 const transferId=create?crypto.randomUUID():req.transferId;
 const status=create?'pending':cancel?'cancelled':'accepted';
 const reason=create?b.reason:req.reason;
 const where=['r.id=?','r.dept=?','r.org=?','r.seal=?'],args=[row.id,row.dept,row.org,row.seal];
 if(!cancel){
  where.push('r.status IN '+transferable,'(r.reviewer IS NULL OR r.reviewer!=?)',"EXISTS (SELECT 1 FROM draw_members m WHERE m.actor=? AND m.org=r.org AND m.dept=r.dept AND m.role='operator')");
  args.push(successor,successor);
  if(create){
   where.push("NOT EXISTS (SELECT 1 FROM draw_transfers t WHERE t.round_id=r.id AND t.status='pending')",
    "coalesce((SELECT successor FROM draw_transfers t WHERE t.round_id=r.id AND t.status='accepted' ORDER BY seq DESC LIMIT 1),r.owner)=?");
   args.push(previous);
  }else{
   where.push("EXISTS (SELECT 1 FROM draw_members m WHERE m.actor=? AND m.org=r.org AND m.dept=r.dept AND m.role='reviewer')");
   args.push(actor);
  }
 }
 if(!create){
  where.push("EXISTS (SELECT 1 FROM draw_transfers t WHERE t.round_id=r.id AND t.transferId=? AND t.status='pending')");
  args.push(transferId);
 }
 // Repeat the exact condition inside one atomic D1 batch. No audit row if
 // the subject's membership, pending request, or round state changed.
 const predicate=' FROM draw_rounds r WHERE '+where.join(' AND ');
 const detail={code:row.code,transferId,previous:previous.slice(0,12),successor:successor.slice(0,12),status,reason};
 const log=stmt('INSERT INTO draw_audit(at,actor,event,detail) SELECT ?,?,?,?'+predicate,now,actor,op,JSON.stringify(detail),...args);
 const save=create?
  stmt('INSERT INTO draw_transfers(transferId,round_id,original,previous,successor,manager,status,reason,requested,updated) SELECT ?,r.id,r.owner,?,?,?,?,?,?,?'+predicate,transferId,previous,successor,actor,status,reason,now,now,...args):
  stmt("UPDATE draw_transfers SET status=?,reviewer=?,updated=? WHERE transferId=? AND status='pending' AND EXISTS (SELECT 1"+predicate+')',status,actor,now,transferId,...args);
 // A handover freezes unused grants atomically, including those minted just before it.
 const invalidate=stmt("DELETE FROM draw_grants WHERE digest IN (SELECT grant_id FROM draw_v5_permits WHERE json_extract(context,'$.target')=?) AND EXISTS (SELECT 1 FROM draw_transfers WHERE transferId=? AND status=? AND updated=?)",row.id,transferId,status,now);
 const [,result]=await db.batch([log,save,invalidate]);
 guard(result.meta?.changes===1,'대기 상태와 같은 부서의 인수자 권한을 확인하세요. 발급·취소된 회차는 인계할 수 없습니다.',409);
 return reply({ok:true,transferId,status});
}

export async function manage(c){
 if(c.op==='archive')return archive(c);
 if(c.op==='transfers')return transfers(c);
 return handover(c);
}
