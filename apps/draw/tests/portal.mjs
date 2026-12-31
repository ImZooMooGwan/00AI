import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {accountApi,session,mint} from '../../portal/worker/draw/account.mjs';
import {identity,authReady} from '../registry/access.mjs';
import '../../portal/public/draw/registry-client.js';
const db=new DatabaseSync(':memory:');
db.exec(readFileSync('login/schema.sql','utf8'));
const DRAW_LOGIN={
 prepare(sql,params=[]){
  const s=db.prepare(sql);
  return {bind:(...p)=>DRAW_LOGIN.prepare(sql,p),first:()=>s.get(...params),run:()=>({meta:s.run(...params)})};
 },
 batch(queries){return queries.map(s=>s.run())}
};
const portal='https://00ai.kr', root=portal+'/api/draw-login/';
let calls=0,mode='ok',cookie='';
let email='test@korea.kr'; const code='123456';
const env={DRAW_LOGIN,ACCOUNT_AUTH:{async fetch(req){
 calls++;
 assert.equal(new URL(req.url).origin,'https://note.00ai.kr');
 assert(!req.headers.has('Cookie')&&!req.headers.has('Authorization'));
 if(req.url.endsWith('/api/health'))return Response.json({auth:true});
 assert.equal(req.headers.get('Origin'),'https://note.00ai.kr');
 const data=await req.json();
 assert.equal(data.email,email);
 if(mode==='cooldown')return Response.json({error:'방금 코드를 요청했습니다.'},{status:429});
 if(mode==='offline')throw new Error();
 if(req.url.endsWith('/request-code'))return Response.json({ok:true});
 if(data.code!==code)return Response.json({error:'인증번호가 올바르지 않습니다.'},{status:401});
 return Response.json({ok:true,user:{email:mode==='wrong'?'other@korea.kr':email}},{headers:{'Set-Cookie':'account=private'}});
}}};
const post=(action,b={},headers={})=>accountApi(new Request(root+action,{method:'POST',headers:{'Content-Type':'application/json',Origin:portal,Cookie:cookie,...headers},body:JSON.stringify(b)}),env);
const consume=(grant,operation='plan')=>post('consume',{operation,grant},{Origin:'','X-Draw-Exchange':'1',Cookie:''});
const getGrant=async(operation='plan')=>mint(DRAW_LOGIN,await current(),operation);
for(const addr of ['test@go.kr','x@mail.korea.kr','x@@korea.kr','x@korea.kr.org','@korea.kr','x@testkorea.kr','test@korea.kr,admin@korea.kr']){
 assert.equal((await post('request-code',{email:addr})).status,400);
 assert.equal((await post('verify-code',{email:addr,code})).status,400);
}
assert.equal((await post('request-code',{email},{Origin:'https://example.org'})).status,403);
assert.equal((await post('verify-code',{email,code:'123'})).status,400);
assert.equal((await post('grant',{operation:'plan'})).status,401);
assert.equal(calls,0);
assert.equal((await post('request-code',{email:' Test@KOREA.KR '})).status,200);
mode='offline';assert.equal((await post('request-code',{email})).status,503);
mode='cooldown';assert.equal((await post('request-code',{email})).status,200);
mode='wrong';assert.equal((await post('verify-code',{email,code})).status,403);
mode='ok';assert.equal((await post('verify-code',{email,code:'000000'})).status,401);
const login=async()=>{
 const r=await post('verify-code',{email,code});
 assert.deepEqual(await r.json(),{ok:true});
 const sc=r.headers.get('set-cookie');
 assert.match(sc,/^__Host-draw_session=[a-f0-9]{64}; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=43200$/);
 cookie=sc.split(';')[0];
};
await login();
const current=()=>session(new Request(portal+'/draw/work',{headers:{Cookie:cookie}}),env);
assert.equal((await current()).label,'t•••@korea.kr');
const principal=await current();
assert.equal(principal.isApprover,false);
assert.equal(principal.actor.length,64);
assert.notEqual(principal.actor,principal.approver);
assert.equal((await post('grant',{operation:'history',role:'approver',actor:principal.approver})).status,403);
assert.equal((await post('grant',{operation:'revoke'})).status,403);
const checkIdentity=async(operation,role,account)=>{
 const g=await getGrant(operation);
 const res=await post('consume',{operation,grant:g,role:'approver',actor:'0'.repeat(64)},{Origin:'','X-Draw-Exchange':'1',Cookie:''});
 assert.equal(res.status,200);
 const data=await res.json();
 assert.deepEqual(data,{ok:true,policy:'assigned-v1',actor:account.actor,operation,role,...(operation==='plan'?{approver:account.approver}:{})});
};
await checkIdentity('approve','operator',principal);
await checkIdentity('plan','operator',principal);
db.exec(readFileSync('login/schema.sql','utf8'));
await login();
assert.equal((await current()).actor,principal.actor);
email='two@korea.kr';await login();
assert.equal((await current()).label,principal.label);
assert.notEqual((await current()).actor,principal.actor);
assert.equal((await current()).approver,principal.approver);
assert.equal(db.prepare('SELECT COUNT(*) AS n FROM draw_session_actors').get().n,1);
// Sessions from the previous schema are never upgraded using just a masked label.
db.exec('DELETE FROM draw_session_actors');
assert.equal(await current(),null);
assert.equal((await post('grant',{operation:'approve'})).status,401);
email='test@korea.kr';await login();
// Simulate the designated principal on a local fixture with no real addresses.
db.prepare('UPDATE draw_session_actors SET actor=? WHERE session_id=?').run(principal.approver,(await current()).key);
const manager=await current();
assert.equal(manager.isApprover,true);
for(const op of ['approve','revoke','history'])await checkIdentity(op,'approver',manager);
for(const op of ['plan','run','issue'])await checkIdentity(op,'operator',manager);
const g=await getGrant();
assert.equal((await post('consume',{grant:g,operation:'plan'},{'X-Draw-Exchange':'1'})).status,403);
assert.equal((await consume(g,'issue')).status,401);
assert.equal((await consume(g)).status,200);
assert.equal((await consume(g)).status,401);
const old=await getGrant();db.exec('UPDATE draw_grants SET expires=0');
assert.equal((await consume(old)).status,401);
const real=globalThis.fetch;
let n=0;
try{
 globalThis.fetch=async(url,opts)=>{
  if(url===root+'health'||url===root+'consume')return accountApi(new Request(url,opts),env);
  if(url.startsWith('/api/draw-login/secure/')){
    n++;assert.equal(opts.credentials,'same-origin');assert(!opts.headers['X-Draw-Grant']);
    const op=url.split('/').at(-1).split('?')[0];
    const grant=await getGrant(op);
    const req=new Request('https://draw-verify.hayahoyeho.chatgpt.site/api/'+op,{method:op==='history'?'GET':'POST',headers:{Origin:portal,'X-Draw-Grant':grant}});
    assert.equal((await identity(req)).status,200);assert.equal((await identity(req)).status,401);
    return Response.json({ok:true});
  }
  assert.equal(new URL(url).origin,'https://draw-verify.hayahoyeho.chatgpt.site');
  assert.equal(opts.credentials,'omit');
  if(url.endsWith('/config')){
   assert(!opts.headers.has('X-Draw-Token')&&!opts.headers.has('X-Draw-Grant'));
   return Response.json({});
  }
  const req=new Request(url,opts);
  req.headers.set('Origin',portal);
  assert(!opts.headers.has('X-Draw-Token'));
  const authorized=await identity(req);
  assert.equal(authorized.status,200);
  assert.equal(authorized.actor,principal.approver);
  assert.equal((await identity(req)).status,401);
  return Response.json({ok:true});
 };
 assert(await authReady());
 const headers={'X-Draw-Token':'fake-role'};
 await drawRequest('config',{headers});assert.equal(n,0);
 await drawRequest('history',{headers});
 for(const p of ['plan','approve','run','issue','revoke'])await drawRequest(p,{headers,method:'POST',body:'{}'});
 await drawRequest('history?code=1234567890ABCDEF12');
 assert.equal(n,7);
}finally{globalThis.fetch=real;}
await login();
assert.equal((await current()).isApprover,false);
assert.equal((await current()).actor,principal.actor);
const stale=await getGrant();
await login();
assert.equal((await consume(stale)).status,401);
const pending=await getGrant();
assert.equal((await post('logout')).status,200);
assert.equal(await current(),null);
assert.equal((await consume(pending)).status,401);
await login();db.exec('UPDATE draw_logins SET expires=0');
assert.equal(await current(),null);
assert.equal((await post('grant',{operation:'issue'})).status,401);
console.log('00AI account, domain, session, single-use grants, logout, issuer and public requests OK');
