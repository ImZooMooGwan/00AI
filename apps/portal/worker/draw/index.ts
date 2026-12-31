/// <reference types="vite/client" />
import {accountApi, session} from "./account.mjs";
import {templates} from "./templates.mjs";
import login from "./login.html?raw";
import frame from "./frame.html?raw";
import base from "./base.css?raw";
import extra from "./ui.css?raw";
import home from "./home.html?raw";
import publicPage from "./public.html?raw";

const issuer = "https://draw-verify.hayahoyeho.chatgpt.site";
const privatePage = templates({frame,publicPage,css:base+extra,issuer});
const headers = {
  "Content-Type": "text/html; charset=utf-8",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "Cache-Control": "no-store",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Content-Security-Policy": "default-src 'none'; connect-src 'self' " + issuer + "; frame-ancestors 'none'; img-src 'self' data:; script-src 'self'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'",
};

export async function handleDraw(request: Request, url: URL, env: { ASSETS: Fetcher; ACCOUNT_AUTH: Fetcher; DRAW_LOGIN: D1Database }) {
  if (url.pathname.startsWith("/api/draw-login/")) return accountApi(request,env);
  const path = url.pathname.replace(/\/$/, "");
  if (!["GET","HEAD"].includes(request.method)) return new Response(null, {status:405});
  const page = (html:string, status=200) => new Response(request.method === "HEAD" ? null : html,{headers,status});
  if (path === "/draw") return page(home);
  if (path === "/draw/work" || path === "/draw/admin") {
    if (url.origin !== "https://00ai.kr") {
      return new Response(null,{status:303,headers:{Location:"https://00ai.kr"+path,"Cache-Control":"no-store"}});
    }
    const user=await session(request,env);
    if (!user) return page(login);
    const csp=headers["Content-Security-Policy"];
    return new Response(request.method==="HEAD"?null:privatePage(path,user.label),{headers:{
      ...headers, "Cache-Control":"private, no-store", "Vary":"Cookie",
      "Content-Security-Policy":path==="/draw/admin"?csp:
        csp.replace("script-src 'self'","script-src 'self' 'unsafe-inline'").replace("img-src 'self' data:", "img-src 'self' data: blob:; media-src blob:; font-src data:"),
    }});
  }
  if (path === "/draw/lookup") {
    const code = (url.searchParams.get("code") || "").trim().toUpperCase();
    const dest = "/draw/verify" + (/^[A-F0-9]{18}$/.test(code)?"/"+code:"");
    return new Response(null,{status:303,headers:{"Location":dest,"Cache-Control":"no-store"}});
  }
  if (/^\/draw\/verify(?:\/[a-zA-Z0-9_-]+)?$/.test(path)) return page(publicPage);
  if (path.startsWith("/draw/assets/") || /^\/draw\/(?:sample\.(?:xlsx|pdf)|(?:login|session|registry-client|verify-client|public)\.js|favicon\.svg)$/.test(path)) {
    return env.ASSETS.fetch(request);
  }
  return page('<!doctype html><html lang="ko"><meta charset="utf-8"><title>공공 선정 시스템 00 DRAW</title><p>요청한 주소를 확인하세요.</p><a href="/draw/verify">인증서 조회</a></html>',404);
}
