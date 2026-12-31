import assert from 'node:assert/strict';
import { BASE } from '../registry/core.mjs';
import '../../portal/public/draw/registry-client.js';

const code = '149362ED7B23FC6F1A';
const realFetch = globalThis.fetch;
const calls = [];
globalThis.fetch = async (url, init) => {
  calls.push({ url, ...init });
  return Response.json({ ok: true });
};
try {
  const headers = { 'X-Draw-Token': 'dummy', Cookie: 'x=1', Authorization: 'test' };
  const post = { method: 'POST', headers, body: '{}' };
  await assert.rejects(drawRequest('plan'));
  await assert.rejects(drawRequest('history'));
  await assert.rejects(drawRequest('approve', { ...post, headers: {} }));
  await assert.rejects(drawRequest('https://example.com', post));
  await assert.rejects(drawRequest('record/' + code + '/x'));
  await assert.rejects(drawRequest('config?secret=test'));
  assert.equal(calls.length, 0);
  for (const path of ['config', 'status', 'drand-status', 'record/' + code, 'beacon/' + code, 'history']) {
    assert.equal((await drawRequest(path, { headers })).status, 200);
    const c = calls.at(-1);
    assert.equal(c.url, BASE + '/api/' + path);
    assert.equal(c.headers.get('x-draw-token'), path === 'history' ? 'dummy' : null);
    assert.equal(c.headers.has('cookie'), false);
    assert.equal(c.credentials, path === 'history' ? 'same-origin' : 'omit');
    assert.equal(c.headers.has('authorization'), false);
  }
  for (const path of ['plan', 'approve', 'run', 'issue', 'revoke']) {
    assert.equal((await drawRequest(path, post)).status, 200);
    const c = calls.at(-1);
    assert.equal(c.url, BASE + '/api/' + path);
    assert.equal(c.headers.get('x-draw-token'), 'dummy');
    assert.equal(c.headers.get('content-type'), 'application/json');
    assert.equal(c.credentials, 'same-origin');
    assert.equal(c.mode, 'same-origin');
    assert.equal(c.redirect, 'error');
    assert.equal(c.body, '{}');
  }
  console.log('Portal endpoints, token isolation and request handling OK');
} finally { globalThis.fetch = realFetch; }
