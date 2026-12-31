import { api } from './server.mjs';
import { identity, loginPath } from './access.mjs';

const portal = 'https://00ai.kr/draw/';
const common = {
  'Cache-Control':'private, no-store, max-age=0',
  'X-Robots-Tag':'noindex,nofollow',
  'X-Frame-Options':'DENY',
  'Referrer-Policy':'no-referrer',
  'X-Content-Type-Options':'nosniff',
  'Permissions-Policy':'camera=(), microphone=(), geolocation=()',
  'Vary':'Cookie',
};
const redirect = location => new Response(null, {status:303,headers:{...common,Location:location}});
const wrongAccount = `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>계정 확인 · 공공 선정 시스템 00 DRAW</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100svh;background:#f4f7fc;display:grid;place-items:center;color:#102344;font:16px/1.65 system-ui,sans-serif;word-break:keep-all;letter-spacing:-.025em}
main{width:min(90vw,480px);padding:clamp(24px,6vw,44px);background:white;border:1px solid #dce4ef;border-radius:24px}strong{color:#2855ee}h1{font-size:26px;letter-spacing:-.05em}p{color:#51637a}a{display:block;padding:13px 8px;text-align:center;text-decoration:none;color:#2855ee;font-weight:bold}a:first-of-type{margin-top:28px;color:white;background:#2855ee;border-radius:12px}
</style><main><strong>공공 선정 시스템 00 DRAW</strong><h1>공직자 메일 계정이 필요합니다</h1><p>현재 로그인한 계정으로는 추첨과 승인 업무를 할 수 없습니다. 로그아웃 후 @korea.kr 주소로 등록한 ChatGPT 계정을 선택하세요.</p><a href="/signout-with-chatgpt?return_to=%2F">로그아웃 후 계정 변경</a><a href="${portal}verify">로그인 없이 인증서 조회</a></main></html>`;

// Only the hosted service receives the platform's authenticated user headers.
// Never serve the desk from a client-controlled URL parameter or email field.
export function makeRegistryHost({frame, publicPage, css}) {
  const scripts = ['sheetjs','fflate','qr','font','pdf','registry-client','verify-client','engine','files','input','desk','records','stage','session'];
  const tags = scripts.map(s=>'<script src="/draw/' + (s.endsWith('-client')||s==='session'?'':'assets/') + s + '.js?v=3"></script>').join('');
  const desk=frame.replace('__CONNECT__',"'self'").replace("script-src 'unsafe-inline'","script-src 'self' 'unsafe-inline'")
    .replace('__CSS__',()=>css)
    .replace('__LICENSE__',['SheetJS-LICENSE','fflate-LICENSE','qr-LICENSE','OFL-NotoSansKR.txt'].map(name=>'/draw/assets/'+name).join(' '))
    .replace('__SCRIPTS__',()=>'<script>const WITH_SERVER=true;</script>'+tags);
  const admin=publicPage.replaceAll('href="/draw/">추첨 업무','href="/draw/work">추첨 업무')
    .replace('</body>', '<script src="/draw/session.js?v=3"></script></body>');
  return {
    async fetch(request,env) {
      const url=new URL(request.url), path=url.pathname.replace(/\/$/,'');
      if (url.pathname.startsWith('/api/')) return api(request,env);
      if (!['GET','HEAD'].includes(request.method)) return new Response(null,{status:405,headers:common});
      if (['','/draw','/index.html'].includes(path)) return redirect(portal);
      if (path==='/admin') return redirect('/draw/admin');
      const verify=/^\/(?:draw\/)?verify(?:\/([a-zA-Z0-9_-]+))?$/.exec(path);
      if (verify) {
        const out=new URL('verify'+(verify[1]?'/'+verify[1]:''),portal);
        if(url.searchParams.has('number')) out.searchParams.set('number',url.searchParams.get('number'));
        return redirect(out.href);
      }
      if (path!=='/draw/work'&&path!=='/draw/admin') return new Response(null,{status:404,headers:common});
      const user=identity(request);
      if (user.status===401) return redirect(loginPath(path));
      const html=user.status===403?wrongAccount:(path==='/draw/work'?desk:admin);
      const content=html.replace('id="sessionUser"></span>',()=> 'id="sessionUser">'+(user.label||'')+'</span>');
      return new Response(request.method==='HEAD'?null:content,{status:user.status,headers:{
        ...common,'Content-Type':'text/html; charset=utf-8',
        'Content-Security-Policy':"default-src 'none'; connect-src 'self'; frame-ancestors 'none'; script-src 'self'"+(path==='/draw/work'?" 'unsafe-inline'":"")+"; style-src 'unsafe-inline'; font-src data:; img-src data: blob:; media-src blob:; form-action 'none'; base-uri 'none'",
      }});
    }
  };
}
