import assert from 'node:assert/strict';
import {makeRegistryHost} from '../registry/host.mjs';
import {identity,authReady} from '../registry/access.mjs';
import {BASE} from '../registry/core.mjs';
const portal='https://00ai.kr',host=makeRegistryHost();
for (const [path,dest] of [['/',''],['/draw/work?x=1','work'],['/admin','admin'],['/draw/admin','admin'],['/verify/AB228?number=X&redirect=1','verify/AB228?number=X'],['/draw/verify','verify']]){
 const res=await host.fetch(new Request(BASE+path),{});
 assert.equal(res.status,303);
 assert.equal(res.headers.get('location'),portal+'/draw/'+dest);
}
assert.equal((await host.fetch(new Request(BASE+'/unknown'),{})).status,404);
const get=(path='history',headers={})=>identity(new Request(BASE+'/api/'+path,{headers:{Origin:portal,'X-Draw-Grant':'f'.repeat(64),...headers}}));
assert.equal((await get('plan')).status,403);
assert.equal((await get('history',{Origin:'https://example.com'})).status,403);
assert.equal((await get('history',{'X-Draw-Grant':''})).status,401);
const real=globalThis.fetch;
const account={ok:true,operation:'history',policy:'assigned-v1',role:'approver',actor:'e'.repeat(64)};
try {
 for (const [data,status,expected] of [
   [account,200,200],[{...account,operation:'issue'},200,403],
   [{...account,actor:''},200,403],[{...account,actor:'F'.repeat(64)},200,403],
   [{...account,role:'operator'},200,403],[{...account,policy:'unknown'},200,403],
   [{ok:true,operation:'history'},200,403],[{probe:true},200,403],
   [{},401,401],[{},403,403],[{},502,503]
 ]){
  globalThis.fetch=async(url,opts)=>{
   assert.equal(url,portal+'/api/draw-login/consume');
   assert.equal(opts.redirect,'manual');
   assert.deepEqual(Object.keys(opts.headers),['Content-Type','X-Draw-Exchange']);
   assert.deepEqual(JSON.parse(opts.body),{operation:'history',grant:'f'.repeat(64)});
   return Response.json(data,{status});
  };
  const auth=await get('history',{'X-Draw-Token':'private',Cookie:'private'});
  assert.equal(auth.status,expected);
  if(expected===200)assert.deepEqual(auth,{status:200,actor:account.actor,role:'approver'});
  else assert.deepEqual(auth,{status:expected});
 }
 for(const policy of ['assigned-v1','v0',undefined]){
  globalThis.fetch=async url=>Response.json(url.endsWith('/health')?{ok:true}:{probe:true,policy});
  assert.equal(await authReady(),policy==='assigned-v1');
 }
 globalThis.fetch=async()=>{throw Error('offline')};
 assert.equal((await get()).status,503);
 assert.equal(await authReady(),false);
}finally{globalThis.fetch=real}
console.log('Issuer redirects and private grant exchange OK');
