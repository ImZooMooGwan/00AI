/// <reference types="vite/client" />
import {accountApi, session} from "./account.mjs";
import {gate} from "./gate.mjs";
import rules from "./rules.mjs?raw";
import consolePage from "./console.html?raw";
import betaForm from "./beta.html?raw";
import staffForm from "./staff.html?raw";
import manual from "./manual.html?raw";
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

const operatorNotice = `<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>추첨 업무 안내 · 00 DRAW</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f2f6ff;color:#132e57;font:16px/1.7 system-ui,sans-serif;word-break:keep-all}
main{width:min(92%,510px);margin:12vh auto;padding:clamp(22px,6vw,42px);background:white;border:1px solid #d8e4f5;border-radius:22px}
strong{color:#224dcc}h1{margin:18px 0 10px;line-height:1.4;font-size:25px}p{color:#435b7d}
a,button{font:inherit;font-weight:700;text-decoration:none;cursor:pointer;display:block;text-align:center;min-height:48px;width:100%;padding:10px;border:0;border-radius:10px}
a{background:#214ed6;color:white;margin-top:26px}button{color:#334e78;background:#eff4ff;margin-top:10px}
</style></head><body><main><strong>공공 선정 시스템 00 DRAW</strong>
<h1>업무별 승인 방법</h1>
<p>베타 첫 회차에 <b>직접 승인</b>이 표시된 경우에만 본인이 승인할 수 있습니다. 기관 공식 사업은 사업 관리에서 같은 부서의 별도 승인자가 검토합니다.</p>
<p>전체 회차 조회와 취소는 지정 승인자만 이용할 수 있습니다.</p>
<a href="/draw/console">사업 관리로 이동</a><a href="/draw/work">추첨 업무로 이동</a><button id="signOut">로그아웃</button>
</main><script src="/draw/session.js?v=5"></script></body></html>`;

export async function handleDraw(request: Request, url: URL, env: { ASSETS: Fetcher; ACCOUNT_AUTH: Fetcher; DRAW_LOGIN: D1Database }) {
  if (url.pathname.startsWith("/api/draw-login/secure/")) return gate(request,env);
  if (url.pathname.startsWith("/api/draw-login/")) return accountApi(request,env);
  const path = url.pathname.replace(/\/$/, "");
  if (!["GET","HEAD"].includes(request.method)) return new Response(null, {status:405});
  const page = (html:string, status=200) => new Response(request.method === "HEAD" ? null : html,{headers,status});
  if (path === "/draw") return page(home);
  if (path === "/draw/staff-review") return page(staffForm);
  if (path === "/draw/manual") return page(manual);
  if (path === "/draw/rules.js") return new Response(request.method==="HEAD"?null:rules.replace('export function drawRules','function drawRules')+'\nglobalThis.DrawRules=drawRules();',{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store'}});

  if (path === "/draw/console" || path === "/draw/work" || path === "/draw/admin") {
    if (url.origin !== "https://00ai.kr") {
      return new Response(null,{status:303,headers:{Location:"https://00ai.kr"+path,"Cache-Control":"no-store"}});
    }
    const user=await session(request,env);
    if (!user) return page(login);
    if (path==="/draw/console") return page(consolePage);
    if (path==="/draw/admin" && !user.isApprover) return page(operatorNotice,403);
    const office=url.searchParams.get("office");
    let betaOrg="";
    if(office===null&&path==="/draw/work"){
      const profile=await gate(new Request(url.origin+"/api/draw-login/secure/beta-profile",{
        method:"POST",headers:{"Content-Type":"application/json",Origin:url.origin,Cookie:request.headers.get("Cookie")||""},
        body:"{}"}),env);
      const privacy={...headers,"Cache-Control":"private, no-store","Vary":"Cookie"};
      if(!profile.ok)return new Response(request.method==="HEAD"?null:betaForm,{status:profile.status,headers:privacy});
      const state=await profile.json() as {profile:{org:string}|null};
      if(!state.profile||url.searchParams.get("affiliation")==="edit")
        return new Response(request.method==="HEAD"?null:betaForm,{headers:privacy});
      betaOrg=state.profile.org;
    }
    if(office!==null&&path==="/draw/work"){
      const check=await gate(new Request(url.origin+"/api/draw-login/secure/readiness",{
        method:"POST",headers:{"Content-Type":"application/json",Origin:url.origin,Cookie:request.headers.get("Cookie")||""},
        body:JSON.stringify({ref:office})}),env);
      if(!check.ok)return page('<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>공식 업무 보류</title><main style="max-width:32em;margin:12vh auto;padding:1em;font:17px/1.7 system-ui"><h1>명부 등록 보류</h1>기관 승인과 재직·부서·추가 인증을 확인할 수 없습니다. 베타에 공식 명부를 넣지 마세요.<p><a href="/draw/console">사업 관리로 돌아가기</a></p></main></html>',check.status);
    }
    const csp=headers["Content-Security-Policy"];
    return new Response(request.method==="HEAD"?null:privatePage(path,user.label,betaOrg),{headers:{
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
