(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const fields = [$('agency'), $('department')];
  const start = $('betaStart'), notice = $('notice'), error = $('error');
  const value = field => field.value.normalize('NFKC').trim().replace(/ +/g, ' ');
  const valid = /^[\p{L}\p{N}][\p{L}\p{N} ()·._-]*$/u;
  function disable(state) {
    start.disabled = state;
    for (const field of fields) field.disabled = state;
  }
  function preview() {
    $('betaPreview').textContent = '[베타·소속 미확인] ' +
      (value(fields[0]) || '기관명') + ' / ' + (value(fields[1]) || '부서명');
  }
  async function request(action, body) {
    const res = await fetch('/api/draw-login/secure/beta-' + action, {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      mode: 'same-origin', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
      referrerPolicy: 'same-origin', body: JSON.stringify(body), signal: AbortSignal.timeout(15000)
    });
    if (res.status === 401) {
      location.replace('/draw/work');
      return null;
    }
    const data = await res.json();
    if (!res.ok) {
      error.textContent = data.error || '소속 정보를 확인할 수 없습니다. 다시 시도하세요.';
      return null;
    }
    return data;
  }
  for (const field of fields) field.addEventListener('input', () => {
    field.removeAttribute('aria-invalid');
    error.textContent = '';
    preview();
  });
  $('affiliation').addEventListener('submit', async event => {
    event.preventDefault();
    if (start.disabled) return;
    for (const field of fields) {
      const v = value(field);
      if (!valid.test(v) || v.length > 24) {
        field.setAttribute('aria-invalid', 'true');
        error.textContent = (field === fields[0] ? '기관명' : '부서명') +
          '을 확인하세요. 글자나 숫자로 시작하고 공백과 ( ) · . _ - 만 포함해 24자 이내로 입력하세요.';
        field.focus();
        return;
      }
    }
    disable(true);
    error.textContent = '';
    notice.textContent = '소속을 저장하고 있습니다.';
    try {
      const data = await request('save', {agency: value(fields[0]), department: value(fields[1])});
      if (data?.ok && data.profile?.org) {
        location.replace('/draw/work');
        return;
      }
      if (!error.textContent) error.textContent = '저장 결과를 확인할 수 없습니다. 다시 시도하세요.';
    } catch {
      error.textContent = '소속을 저장하지 못했습니다. 연결을 확인하고 다시 시도하세요.';
    }
    notice.textContent = '';
    disable(false);
  });
  async function init() {
    try {
      const data = await request('profile', {});
      if (!data) return;
      $('account').textContent = data.label;
      fields[0].value = data.profile?.agency || '';
      fields[1].value = data.profile?.department || '';
      preview();
      disable(false);
    } catch {
      error.textContent = '로그인 정보를 확인하지 못했습니다. 페이지를 새로고침하세요.';
    } finally {
      notice.textContent = '';
    }
  }
  init();
})();
