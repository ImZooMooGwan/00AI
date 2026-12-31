import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {BASE} from '../registry/core.mjs';
import {makeRegistryHost} from '../registry/host.mjs';
const read = path=>readFileSync(new URL('../../portal/worker/draw/'+path,import.meta.url),'utf8');
const host=makeRegistryHost({frame:read('frame.html'),publicPage:read('public.html'),css:read('base.css')+read('ui.css')});
const request=(path,headers={})=>host.fetch(new Request(BASE+path,{headers}),{});
const id='oai-authenticated-user-id', email='oai-authenticated-user-email';
for(const path of ['/draw/work','/draw/admin']){
  for(const headers of [{},{[email]:'staff@korea.kr'},{'X-Email':'staff@korea.kr'},{[id]:'one'}]){
    const res=await request(path+'?email=staff@korea.kr&return_to=https://example.org',headers);
    assert.equal(res.status,303);
    assert.equal(res.headers.get('location'),'/signin-with-chatgpt?return_to='+encodeURIComponent(path));
    assert.equal(await res.text(),'');
  }
  for(const address of ['user@korea.kr.net','user@notkorea.kr','user@agency.korea.kr','a@b@korea.kr']){
    const r=await request(path,{[id]:'user',[email]:address});
    assert.equal(r.status,403);assert.doesNotMatch(await r.text(),/id="token"|id="auth"|id="draw"/);
  }
  const r=await request(path,{[id]:'user',[email]:'staff@KOREA.KR'});
  assert.equal(r.status,200);
  const page=await r.text();
  assert.match(page,/s•••@korea.kr/);assert.doesNotMatch(page,/staff@|__SCRIPTS__|__CSS__|id="sampleBtn"|id="scope"/);
  assert.match(page,/공공 선정 시스템 00 DRAW/);
  assert.match(page,path.endsWith('admin')?/id="auth"/:/id="token"/);
  assert.match(r.headers.get('cache-control'),/private, no-store/);
  assert.match(page,/session.js/);
}
assert.equal((await request('/verify/149362ED7B23FC6F1A?number=issued&other=x')).headers.get('location'),'https://00ai.kr/draw/verify/149362ED7B23FC6F1A?number=issued');
console.log('Protected pages, invalid accounts, scoped redirects and legacy QR links OK');
