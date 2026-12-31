// Keep a single issuance registry for both generations of QR codes.
// Each restricted operation receives a single-use grant for the signed-in account.
globalThis.drawRequest = async function drawRequest(path, options = {}) {
  const history = /^history(?:\?code=[A-F0-9]{18})?$/.test(path);
  const read = history || /^(?:config|status|drand-status|(?:record|beacon)\/[a-fA-F0-9]{18})$/.test(path);
  const write = /^(?:plan|approve|run|issue|revoke)$/.test(path);
  if ((!read && !write) || (options.method || 'GET') !== (write ? 'POST' : 'GET')) {
    throw Error('확인코드 또는 요청 경로를 확인하세요.');
  }
  const restricted = write || history;
  const headers = new Headers();
  if (restricted) {
    const access=await fetch('/api/draw-login/grant',{
      method:'POST',headers:{'Content-Type':'application/json'},redirect:'error',
      cache:'no-store',credentials:'same-origin',mode:'same-origin',referrerPolicy:'same-origin',
      body:JSON.stringify({operation:history ? 'history' : path}),signal:options.signal||AbortSignal.timeout(10000)
    });
    const data=await access.json();
    if(!access.ok||!(/^[0-9a-f]{64}$/).test(data.grant||''))throw Error(data.error||'업무 로그인 상태를 확인하세요.');
    headers.set('X-Draw-Grant',data.grant);
  }
  if (write) headers.set('Content-Type', 'application/json');
  return fetch('https://draw-verify.hayahoyeho.chatgpt.site/api/' + path, {
    method: write ? 'POST' : 'GET',
    headers, body: write ? options.body : undefined,
    credentials: 'omit', cache: 'no-store', redirect: 'error',
    mode: 'cors', referrerPolicy: 'no-referrer',
    signal: options.signal || (typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(25000) : undefined),
  });
};
