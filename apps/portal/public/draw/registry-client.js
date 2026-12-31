// Keep a single issuance registry for both generations of QR codes.
// Restricted actions go through the portal. Grants never reach this page.
globalThis.drawRequest = async function drawRequest(path, options = {}) {
  const history = /^history(?:\?code=[A-F0-9]{18})?$/.test(path);
  const read = history || /^(?:config|status|drand-status|(?:record|beacon)\/[a-fA-F0-9]{18})$/.test(path);
  const write = /^(?:plan|approve|run|issue|revoke|recover)$/.test(path);
  if ((!read && !write) || (options.method || 'GET') !== (write ? 'POST' : 'GET')) {
    throw Error('확인코드 또는 요청 경로를 확인하세요.');
  }
  const restricted = write || history;
  const headers = new Headers();
  if (restricted) return fetch('/api/draw-login/secure/'+path,{
    method:'POST',headers:{'Content-Type':'application/json'},redirect:'error',
    cache:'no-store',credentials:'same-origin',mode:'same-origin',referrerPolicy:'same-origin',
    body:write?options.body:'{}',signal:options.signal||AbortSignal.timeout(55000)
  });
  return fetch('https://draw-verify.hayahoyeho.chatgpt.site/api/' + path, {
    method: write ? 'POST' : 'GET',
    headers, body: write ? options.body : undefined,
    credentials: 'omit', cache: 'no-store', redirect: 'error',
    mode: 'cors', referrerPolicy: 'no-referrer',
    signal: options.signal || (typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(25000) : undefined),
  });
};
