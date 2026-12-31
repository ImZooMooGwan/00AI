// A declaration belongs to one authenticated session only. It is never a
// draw_members record, a grant of authority or an input to an official scope.
export const betaPrefix='[베타·소속 미확인] ';
export const betaRound=row=>!!row&&row.dept===''&&row.org?.startsWith(betaPrefix);
const clean=value=>typeof value==='string'?value.normalize('NFKC').trim().replace(/ +/g,' '):'';
const valid=x=>x.length>=1&&x.length<=24&&/^[\p{L}\p{N}][\p{L}\p{N} ()·._-]*$/u.test(x)&&
 !/(?:0\d{1,2}[- .]?\d{3,4}[- .]?\d{4})|\d{6}[- ]?\d{7}/.test(x);
function profile(data){
 const agency=clean(data?.agency),department=clean(data?.department);
 if(!valid(agency)||!valid(department))return null;
 const org=betaPrefix+agency+' / '+department;
 return org.length<=64?{agency,department,org}:null;
}
export async function readBeta(db,user){
 const row=await db.prepare('SELECT agency,department FROM draw_beta_sessions WHERE session_id=?').bind(user.key).first();
 return profile(row);
}
export async function betaSession({op,b,db,user,guard,reply}){
 if(op==='beta-profile')return reply({label:user.label,profile:await readBeta(db,user)});
 const result=profile(b);
 guard(result&&Object.keys(b).length===2,'기관명과 부서명을 각각 24자 이내로 입력하세요. 이름과 연락처는 넣지 마세요.',400);
 await db.prepare('INSERT INTO draw_beta_sessions(session_id,agency,department) VALUES(?,?,?) ON CONFLICT(session_id) DO UPDATE SET agency=excluded.agency,department=excluded.department')
  .bind(user.key,result.agency,result.department).run();
 return reply({ok:true,profile:result});
}
