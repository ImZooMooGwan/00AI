import assert from 'node:assert/strict';
import {makeRegistryHost} from '../registry/host.mjs';
import {identity} from '../registry/access.mjs';
import {BASE} from '../registry/core.mjs';
const portal='https://00ai.kr',host=makeRegistryHost();
for (const [path,dest] of [['/',''],['/draw/work?x=1','work'],['/admin','admin'],['/draw/admin','admin'],['/verify/AB228?number=X&redirect=1','verify/AB228?number=X'],['/draw/verify','verify']]){
 const res=await host.fetch(new Request(BASE+path),{});
 assert.equal(res.status,303);
 assert.equal(res.headers.get('location'),portal+'/draw/'+dest);
}
assert.equal((await host.fetch(new Request(BASE+'/unknown'),{})).status,404);
const get=(path='history',headers={})=>identity(new Request(BASE+'/api/'+path,{headers:{Origin:portal,'X-Draw-Grant':'f'.repeat(64),...headers}}));
assert.equal(await get('plan'),403);
assert.equal(await get('history',{Origin:'https://example.com'}),403);
assert.equal(await get('history',{'X-Draw-Grant':''}),401);
const real=globalThis.fetch;
try {
 for (const [data,status,expected] of [[{ok:true,operation:'history'},200,200],[{ok:true,operation:'issue'},200,403],[{probe:true},200,403],[{},401,401],[{},502,503]]){
  globalThis.fetch=async(url,opts)=>{
   assert.equal(url,portal+'/api/draw-login/consume');
   assert.equal(opts.redirect,'manual');
   assert.deepEqual(Object.keys(opts.headers),['Content-Type','X-Draw-Exchange']);
   assert.deepEqual(JSON.parse(opts.body),{operation:'history',grant:'f'.repeat(64)});
   return Response.json(data,{status});
  };
  assert.equal(await get('history',{'X-Draw-Token':'private',Cookie:'private'}),expected);
 }
 globalThis.fetch=async()=>{throw Error('offline')};
 assert.equal(await get(),503);
}finally{globalThis.fetch=real}
console.log('Issuer redirects and private grant exchange OK');
