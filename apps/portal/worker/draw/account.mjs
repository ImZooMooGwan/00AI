// Only the 00AI account Worker sends and verifies email codes.
// Its credentials, account session and user profile never go to the DRAW client.
const portal = 'https://00ai.kr';
const note = 'https://note.00ai.kr';
const loginPrefix = '/api/draw-login/';
const cookieName = '__Host-draw_session';
const sessionSeconds = 12*3600;
const validOperation = op => typeof op === 'string' && /^(plan|approve|run|issue|revoke|history)$/.test(op);
const opaque = x => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x);
const hex = a => Array.from(a,b=>b.toString(16).padStart(2,'0')).join('');
const nonce = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const digest = async x => hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(x))));
const cookie = (value, age) => cookieName+'='+value+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age='+age;
const reply = (data,status=200,extra={}) => Response.json(data,{status,headers:{
  'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow',...extra
}});
const fail = (status,error) => reply({error},status);
const unavailable = () => fail(503,'00AI 통합 인증 서비스에 연결할 수 없습니다. 잠시 후 다시 시도하세요.');
const change = (query,...params) => query.bind(...params).run();

function readCookie(request) {
  const parts = (request.headers.get('Cookie')||'').split(';').map(s=>s.trim()).filter(s=>s.startsWith(cookieName+'='));
  if(parts.length!==1)return '';
  const value=parts[0].slice(cookieName.length+1);
  return opaque(value)?value:'';
}
export async function session(request, env) {
  const token = readCookie(request);
  if(!token) return null;
  const key=await digest(token);
  const row=await env.DRAW_LOGIN.prepare('SELECT label FROM draw_logins WHERE digest=? AND expires>?').bind(key,Date.now()).first();
  if(!row || !/^[A-Za-z0-9_+-]•••@korea\.kr$/.test(row.label)) return null;
  return {label:row.label, key};
}

async function signIn(request, env, action, body) {
  const verify = action==='verify-code';
  const email = typeof body.email==='string'?body.email.trim().toLowerCase():'';
  if(!/^[a-z0-9_+-]+(?:\.[a-z0-9_+-]+)*@korea\.kr$/.test(email)||email.indexOf('@')>64)
    return fail(400,'@korea.kr 공직자 메일 주소를 입력하세요.');
  if(verify && (typeof body.code!=='string'||!/^\d{6}$/.test(body.code)))return fail(400,'인증번호 6자리를 입력하세요.');
  const headers=new Headers({'Content-Type':'application/json',Origin:note,Referer:note+'/'});
  // Preserve the existing account service's network rate limits. Never copy
  // client forwarding headers, auth headers or cookies into the service request.
  const ip=request.headers.get('CF-Connecting-IP');
  if(ip) headers.set('CF-Connecting-IP',ip);
  const res=await env.ACCOUNT_AUTH.fetch(new Request(note+'/api/auth/'+action,{
    method:'POST',headers,redirect:'manual',body:JSON.stringify(verify?{email,code:body.code}:{email}),
    signal:AbortSignal.timeout(18000)
  }));
  if(!res.headers.get('Content-Type')?.includes('application/json')) return unavailable();
  const result=await res.json();
  if(!res.ok){
    if(!verify && res.status===429 && /방금 코드를 요청했습니다/.test(result?.error||''))
      return reply({ok:true,message:'방금 받은 00AI 인증번호가 아직 유효합니다. 받은편지함과 스팸함을 확인하세요.'});
    if(res.status===429)return fail(429,'인증 요청 횟수를 초과했습니다. 잠시 후 다시 시도하세요.');
    if(verify && res.status===401)return fail(401,/만료|초과/.test(result?.error||'')?'인증번호가 만료됐거나 입력 횟수를 초과했습니다. 새 번호를 요청하세요.':'인증번호를 다시 확인하세요.');
    if(res.status===403)return fail(403,'00AI 계정의 이용 권한을 확인하세요.');
    return unavailable();
  }
  if(result?.ok!==true)return unavailable();
  if(!verify)return reply({ok:true,message:'공직자 메일로 보낸 인증번호 6자리를 10분 안에 입력하세요.'});
  if(typeof result.user?.email!=='string'||result.user.email.toLowerCase()!==email)
    return fail(403,'인증된 계정이 요청한 이메일과 일치하지 않습니다.');
  const now=Date.now(), db=env.DRAW_LOGIN, token=nonce(), old=readCookie(request);
  const tasks=[
    db.prepare('DELETE FROM draw_grants WHERE expires<=?').bind(now),
    db.prepare('DELETE FROM draw_logins WHERE expires<=?').bind(now)
  ];
  if(old)tasks.push(db.prepare('DELETE FROM draw_logins WHERE digest=?').bind(await digest(old)));
  tasks.push(db.prepare('INSERT INTO draw_logins(digest,label,expires) VALUES (?,?,?)')
    .bind(await digest(token),email[0]+'•••@korea.kr', now+sessionSeconds*1000));
  await db.batch(tasks);
  return reply({ok:true},200,{'Set-Cookie':cookie(token,sessionSeconds)});
}

export async function accountApi(request,env){
  const url=new URL(request.url);
  if(url.origin!==portal||!url.pathname.startsWith(loginPrefix))return fail(404,'요청 주소를 확인하세요.');
  const action=url.pathname.slice(loginPrefix.length);
  const db=env.DRAW_LOGIN;
  try {
    if(action==='health'&&request.method==='GET'){
      const [acct,store]=await Promise.allSettled([
        (async()=>{
          const r=await env.ACCOUNT_AUTH.fetch(new Request(note+'/api/health',{redirect:'manual',signal:AbortSignal.timeout(6000)}));
          return r.ok && (await r.json()).auth===true;
        })(),
        (async()=>{
          const r=await db.prepare('SELECT 1 AS ready, EXISTS(SELECT 1 FROM draw_logins) AS a, EXISTS(SELECT 1 FROM draw_grants) AS b').first();
          return r?.ready===1;
        })()
      ]);
      const account=acct.status==='fulfilled' && acct.value===true;
      const storage=store.status==='fulfilled' && store.value===true;
      return reply({ok:account&&storage,account,storage},account&&storage?200:503);
    }
    if(!['request-code','verify-code','logout','grant','consume'].includes(action))return fail(404,'등록되지 않은 경로입니다.');
    if(request.method!=='POST')return fail(405,'POST 요청이 필요합니다.');
    const origin=request.headers.get('Origin'),site=request.headers.get('Sec-Fetch-Site');
    if(action==='consume'){
      // Only the signing service redeems grants. A normal HTML form or a
      // browser with an automatically attached origin cannot consume them.
      if(origin||site||request.headers.get('X-Draw-Exchange')!=='1')return fail(403,'잘못된 확인 요청입니다.');
    } else if(origin!==portal||(site&&site!=='same-origin'))return fail(403,'00 DRAW 화면에서 요청하세요.');
    if(!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')||''))return fail(415,'잘못된 요청 형식입니다.');
    if(Number(request.headers.get('Content-Length')||0)>1024)return fail(413,'요청이 너무 큽니다.');
    const raw=await request.text();if(raw.length>1024)return fail(413,'요청이 너무 큽니다.');
    let body;
    try{body=JSON.parse(raw);}catch{return fail(400,'요청 형식을 확인하세요.');}
    if(!body||typeof body!=='object'||Array.isArray(body))return fail(400,'요청 형식을 확인하세요.');
    if(action==='request-code'||action==='verify-code')return await signIn(request,env,action,body);
    if(action==='logout'){
      const token=readCookie(request);
      if(token)await change(db.prepare('DELETE FROM draw_logins WHERE digest=?'),await digest(token));
      return reply({ok:true},200,{'Set-Cookie':cookie('',0)});
    }
    if(action==='consume'&&body.probe===true)return reply({probe:true});
    if(!validOperation(body.operation))return fail(400,'작업 종류를 확인하세요.');
    const now=Date.now();
    if(action==='consume'){
      if(!opaque(body.grant))return fail(401,'업무 로그인이 필요합니다.');
      const result=await change(db.prepare('DELETE FROM draw_grants WHERE digest=? AND operation=? AND expires>? AND session_id IN (SELECT digest FROM draw_logins WHERE expires>?)'),
        await digest(body.grant),body.operation,now,now);
      return result.meta?.changes===1 ? reply({ok:true,operation:body.operation}) : fail(401,'로그인 상태를 확인하세요.');
    }
    const user=await session(request,env);
    if(!user)return fail(401,'로그인 시간이 지났습니다. 새 탭에서 다시 로그인한 뒤 이 화면으로 돌아오세요.');
    const grant=nonce();
    await db.batch([
      db.prepare('DELETE FROM draw_grants WHERE expires<=?').bind(now),
      db.prepare('INSERT INTO draw_grants(digest,session_id,operation,expires) VALUES (?,?,?,?)').bind(await digest(grant),user.key,body.operation,now+60000)
    ]);
    return reply({grant});
  } catch {return unavailable();}
}
