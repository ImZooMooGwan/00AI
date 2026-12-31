/// <reference types="vite/client" />
import home from "./home.html?raw";
import publicPage from "./public.html?raw";

const issuer = "https://draw-verify.hayahoyeho.chatgpt.site";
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

export async function handleDraw(request: Request, url: URL, assets: Fetcher) {
  const path = url.pathname.replace(/\/$/, "");
  if (!["GET","HEAD"].includes(request.method)) return new Response(null, {status:405});
  const page = (html:string, status=200) => new Response(request.method === "HEAD" ? null : html,{headers,status});
  if (path === "/draw") return page(home);
  if (path === "/draw/work" || path === "/draw/admin") {
    // The portal must never trust identity headers supplied by the browser.
    // The issuer authenticates the visitor, then serves an isolated workspace.
    return new Response(null,{status:303, headers:{"Location":issuer+path,"Cache-Control":"no-store","Referrer-Policy":"no-referrer"}});
  }
  if (path === "/draw/lookup") {
    const code = (url.searchParams.get("code") || "").trim().toUpperCase();
    const dest = "/draw/verify" + (/^[A-F0-9]{18}$/.test(code)?"/"+code:"");
    return new Response(null,{status:303,headers:{"Location":dest,"Cache-Control":"no-store"}});
  }
  if (/^\/draw\/verify(?:\/[a-zA-Z0-9_-]+)?$/.test(path)) return page(publicPage);
  if (path.startsWith("/draw/assets/") || /^\/draw\/(?:sample\.(?:xlsx|pdf)|(?:registry-client|verify-client|public)\.js|favicon\.svg)$/.test(path)) {
    return assets.fetch(request);
  }
  return page('<!doctype html><html lang="ko"><meta charset="utf-8"><title>공공 선정 시스템 00 DRAW</title><p>요청한 주소를 확인하세요.</p><a href="/draw/verify">인증서 조회</a></html>',404);
}
