// Only the portal Worker receives a session. Static assets never contain a
// per-user identity, authorization header or credential.
export function templates({frame,publicPage,css,issuer}){
  const scripts=['sheetjs','fflate','qr','font','pdf','registry-client','verify-client','rules','engine','files','ledger','input','desk','records','assure','stage','session'];
  const tags=scripts.map(s=>'<script src="/draw/'+(s==='rules'||s.endsWith('-client')||s==='session'?'':'assets/')+s+'.js?v=52"></script>').join('');
  const desk=frame.replace('__CONNECT__',"'self' "+issuer).replace("script-src 'unsafe-inline'","script-src 'self' 'unsafe-inline'")
    .replace('__CSS__',()=>css)
    .replace('__LICENSE__',['SheetJS-LICENSE','fflate-LICENSE','qr-LICENSE','OFL-NotoSansKR.txt'].map(n=>'/draw/assets/'+n).join(' '))
    .replace('__SCRIPTS__',()=>'<script>const WITH_SERVER=true;</script>'+tags);
  const admin=publicPage.replaceAll('href="/draw/">추첨 업무','href="/draw/work">추첨 업무')
    .replace('</body>', '<script src="/draw/session.js?v=52"></script></body>');
  return (path,label,betaOrg='')=>{
    let html=path==='/draw/work'?desk:admin;
    if(path==='/draw/work'&&betaOrg){
      const encoded=encodeURIComponent(betaOrg);
      html=html.replace('id="officeMessage"',()=> 'id="officeMessage" data-beta-org="'+encoded+'"');
    }
    return html.replace('id="sessionUser"></span>',()=>'id="sessionUser">'+label+'</span>');
  };
}
