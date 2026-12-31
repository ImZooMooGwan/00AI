// Keep a single issuance registry for both generations of QR codes.
// Only the exact API endpoints below can receive a role token.
globalThis.drawRequest = async function drawRequest(path, options = {}) {
  const read = /^(?:config|status|drand-status|history|(?:record|beacon)\/[a-fA-F0-9]{18})$/.test(path);
  const write = /^(?:plan|approve|run|issue|revoke)$/.test(path);
  if ((!read && !write) || (options.method || 'GET') !== (write ? 'POST' : 'GET')) {
    throw Error('확인코드 또는 요청 경로를 확인하세요.');
  }
  const restricted = write || path === 'history';
  const headers = new Headers();
  if (restricted) {
    const token = new Headers(options.headers).get('X-Draw-Token');
    if (!token) throw Error('실행자 또는 승인자 토큰을 입력하세요.');
    const access=await fetch('/api/draw-login/grant',{
      method:'POST',headers:{'Content-Type':'application/json'},redirect:'error',
      cache:'no-store',credentials:'same-origin',mode:'same-origin',referrerPolicy:'same-origin',
      body:JSON.stringify({operation:path}),signal:options.signal||AbortSignal.timeout(10000)
    });
    const data=await access.json();
    if(!access.ok||!(/^[0-9a-f]{64}$/).test(data.grant||''))throw Error(data.error||'업무 로그인 상태를 확인하세요.');
    headers.set('X-Draw-Grant',data.grant);
    headers.set('X-Draw-Token', token);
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
