/// <reference types="vite/client" />
import frame from "./frame.html?raw";
import publicPage from "./public.html?raw";
import base from "./base.css?raw";
import extra from "./ui.css?raw";

const scripts = [
  "sheetjs", "fflate", "qr", "font", "pdf", "registry-client", "verify-client", "engine",
  "files", "input", "desk", "records", "stage",
].map(name => "/draw/" + (name.endsWith("-client") ? "" : "assets/") + name + ".js?v=2");
const desk = frame
  .replace("__CONNECT__", "'self' https://draw-verify.hayahoyeho.chatgpt.site")
  .replace("script-src 'unsafe-inline'", "script-src 'self' 'unsafe-inline'")
  .replace("__CSS__", () => base + extra)
  .replace("__LICENSE__", ["SheetJS-LICENSE", "fflate-LICENSE", "qr-LICENSE", "OFL-NotoSansKR.txt"].map(name => "/draw/assets/" + name).join(" "))
  .replace("__SCRIPTS__", '<script>const WITH_SERVER=true;</script>' + scripts.map(src => '<script src="' + src + '"></script>').join(""));
const headers = {
  "Content-Type": "text/html; charset=utf-8",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "Cache-Control": "no-store",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};
const publicCsp = "default-src 'none'; connect-src 'self' https://draw-verify.hayahoyeho.chatgpt.site; frame-ancestors 'none'; script-src 'self'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'";

export async function handleDraw(request: Request, url: URL, assets: Fetcher) {
  const path = url.pathname;
  if (!["GET", "HEAD"].includes(request.method)) return new Response(null, { status: 405 });
  const head = request.method === "HEAD";
  if (path === "/draw" || path === "/draw/") return new Response(head ? null : desk, { headers });
  if (/^\/draw\/(?:admin|verify(?:\/[a-zA-Z0-9_-]+)?)\/?$/.test(path)) {
    return new Response(head ? null : publicPage, { headers: { ...headers, "Content-Security-Policy": publicCsp } });
  }
  if (path.startsWith("/draw/assets/") || /^\/draw\/(?:sample\.(?:xlsx|pdf)|(?:registry-client|verify-client|public)\.js|favicon\.svg)$/.test(path)) {
    return assets.fetch(request);
  }
  return new Response(head ? null : '<!doctype html><meta charset="utf-8"><title>주소 오류</title><p>요청한 주소를 확인하세요.</p><a href="/draw/verify">인증서 조회</a>', { status: 404, headers });
}
