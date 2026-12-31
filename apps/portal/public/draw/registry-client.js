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
    headers.set('X-Draw-Token', token);
  }
  if (write) headers.set('Content-Type', 'application/json');
  return fetch('https://draw-verify.hayahoyeho.chatgpt.site/api/' + path, {
    method: write ? 'POST' : 'GET',
    headers, body: write ? options.body : undefined,
    credentials: restricted ? 'same-origin' : 'omit', cache: 'no-store', redirect: 'error',
    mode: restricted ? 'same-origin' : 'cors', referrerPolicy: restricted ? 'same-origin' : 'no-referrer',
    signal: options.signal || (typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(25000) : undefined),
  });
};
