import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {accountApi,session} from '../../portal/worker/draw/account.mjs';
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
const email='test@korea.kr',code='123456';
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
const getGrant=async(operation='plan')=>(await (await post('grant',{operation})).json()).grant;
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
  if(url==='/api/draw-login/grant'){n++;assert.equal(opts.credentials,'same-origin');return post('grant',JSON.parse(opts.body));}
  assert.equal(new URL(url).origin,'https://draw-verify.hayahoyeho.chatgpt.site');
  assert.equal(opts.credentials,'omit');
  if(url.endsWith('/config')){
   assert(!opts.headers.has('X-Draw-Token')&&!opts.headers.has('X-Draw-Grant'));
   return Response.json({});
  }
  const req=new Request(url,opts);
  req.headers.set('Origin',portal);
  assert.equal(await identity(req),200);
  assert.equal(await identity(req),401);
  return Response.json({ok:true});
 };
 assert(await authReady());
 const headers={'X-Draw-Token':'fake-role'};
 await drawRequest('config',{headers});assert.equal(n,0);
 await drawRequest('history',{headers});
 for(const p of ['plan','approve','run','issue','revoke'])await drawRequest(p,{headers,method:'POST',body:'{}'});
 assert.equal(n,6);
}finally{globalThis.fetch=real;}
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
