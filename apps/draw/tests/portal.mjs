import assert from "node:assert/strict";
import { drawApi } from "../../portal/worker/draw/relay.mjs";
import { BASE } from "../registry/core.mjs";

const host = "https://00ai.kr";
const code = "149362ED7B23FC6F1A";
const req = (path, opts = {}) => drawApi(new Request(host + "/api/draw/" + path, opts));
const realFetch = globalThis.fetch;
const calls = [];
globalThis.fetch = async (url, init) => {
  calls.push({ url, ...init });
  return Response.json({ ok: true }, { status: 200, headers: { "Set-Cookie": "x=1" } });
};
try {
  const headers = { "X-Draw-Token": "dummy", Cookie: "x=1", Origin: host, "Content-Type": "application/json", Authorization: "test" };
  const post = { method: "POST", headers, body: "{}" };
  assert.equal((await req("plan")).status, 405);
  assert.equal((await req("run", { ...post, headers: { ...headers, Origin: "https://example.com" } })).status, 403);
  assert.equal((await req("history")).status, 401);
  assert.equal((await req("approve", { ...post, headers: { Origin: host } })).status, 401);
  assert.equal((await req("revoke", { ...post, body: "x".repeat(65537) })).status, 413);
  assert.equal((await req("https://example.com")).status, 404);
  assert.equal((await req("record/" + code + "/x")).status, 404);
  assert.equal(calls.length, 0);
  for (const path of ["config", "status", "drand-status", "record/" + code, "beacon/" + code, "history"]) {
    const res = await req(path + "?secret=test", { headers });
    const c = calls.at(-1);
    assert.equal(res.status, 200);
    assert.equal(c.url, BASE + "/api/" + path);
    assert.equal(c.headers.get("x-draw-token"), path === "history" ? "dummy" : null);
    assert.equal(c.headers.has("cookie"), false);
    assert.equal(c.headers.has("authorization"), false);
    assert.equal(res.headers.has("set-cookie"), false);
    assert.match(res.headers.get("cache-control"), /no-store/);
  }
  for (const path of ["plan", "approve", "run", "issue", "revoke"]) {
    assert.equal((await req(path, post)).status, 200);
    const c = calls.at(-1);
    assert.equal(c.url, BASE + "/api/" + path);
    assert.equal(c.headers.get("origin"), BASE);
    assert.equal(c.headers.get("x-draw-token"), "dummy");
    assert.equal(c.redirect, "error");
    assert.equal(new TextDecoder().decode(c.body), "{}");
  }
  globalThis.fetch = async () => new Response("unavailable");
  assert.equal((await req("status")).status, 502);
  console.log("Portal paths, upstream isolation, access checks and error handling OK");
} finally { globalThis.fetch = realFetch; }
