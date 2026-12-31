(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const management=location.pathname.replace(/\/$/,'')==='/draw/console';
  const admin = location.pathname.replace(/\/$/, '') === '/draw/admin';
  const office = new URLSearchParams(location.search).get('office');
  const email = $('email'), code = $('code');
  const addressPattern = /^[a-z0-9_+-]+(?:\.[a-z0-9_+-]+)*@korea\.kr$/i;
  const cooldown = 45_000, duration = 600_000;
  let address = '', busy = false, expires = 0, timer;
  // An address edit must not reset the previous address's resend countdown.
  const issued = new Map();
  $('task').textContent = management?'00 DRAW · 사업 관리':admin ? '00 DRAW · 승인 관리' : office!==null?'00 DRAW · 공식 추첨 업무':'00 DRAW · 베타 테스트';
  $('roleInfo').textContent = admin ? '승인 관리는 지정된 관리자 전용입니다. 부서 승인자는 사업 관리에서 검토하세요.' :
    management || office !== null ? '기관 공식 사업은 소속·재직 확인과 추가 인증이 필요합니다.' :
    '로그인 후 기관명과 부서명을 직접 입력하세요. 베타 테스트는 재직 확인 요청 없이 시작합니다. 테스트용 자료만 사용하세요.';

  function message(text = '', error = false) {
    $('notice').textContent = error ? '' : text;
    $('error').textContent = error ? text : '';
  }
  function invalid(field, text) {
    field.setAttribute('aria-invalid', 'true');
    message(text, true);
    field.focus();
  }
  function update() {
    const now = Date.now();
    const remaining = Math.max(0, Math.ceil((expires - now) / 1000));
    const wait = Math.max(0, Math.ceil(((issued.get(address) || 0) + cooldown - now) / 1000));
    $('send').disabled = busy;
    $('change').disabled = busy;
    $('verify').disabled = busy || !remaining;
    email.readOnly = busy;
    code.readOnly = busy || !remaining;
    $('resend').disabled = busy || wait > 0;
    $('resend').textContent = wait > 0 ? '인증번호 다시 받기 (' + wait + '초)' : '인증번호 다시 받기';
    const digits = n => String(n).padStart(2, '0');
    $('clock').textContent = remaining ? '남은 시간 ' + digits(Math.floor(remaining / 60)) + ':' + digits(remaining % 60) : '시간 만료';
    $('clock').classList.toggle('expired', !remaining);
    if (address && expires && !remaining && !busy) {
      clearInterval(timer);
      expires = 0;
      code.value = '';
      message('입력 시간이 지났습니다. 새 인증번호를 받아 주세요.', true);
    }
  }
  function showCode(mail, sentAt, note) {
    address = mail;
    issued.set(address, sentAt);
    expires = sentAt + duration;
    $('emailForm').hidden = true;
    $('codePanel').hidden = false;
    $('destination').textContent = address;
    $('intro').textContent = '메일로 받은 인증번호를 10분 안에 입력하세요.';
    code.value = '';
    code.removeAttribute('aria-invalid');
    clearInterval(timer);
    timer = setInterval(update, 1000);
    update();
    code.focus();
    message(note);
  }
  function changeAddress() {
    if (busy) return;
    clearInterval(timer);
    address = '';
    expires = 0;
    code.value = '';
    $('destination').textContent = '';
    $('codePanel').hidden = true;
    $('emailForm').hidden = false;
    $('intro').textContent = '공직자 메일로 받은 인증번호로 로그인하세요.';
    message();
    update();
    email.focus();
    email.select();
  }

  async function submit(verify) {
    if (busy) return;
    const current = verify || address ? address : email.value.trim().toLowerCase();
    if (!addressPattern.test(current) || current.indexOf('@') > 64) {
      return invalid(email, '이메일 주소를 이름@korea.kr 형식으로 입력하세요.');
    }
    const now = Date.now();
    if (verify) {
      if (!expires || expires <= now) return update();
      if (!/^[0-9]{6}$/.test(code.value.trim())) return invalid(code, '인증번호 6자리를 숫자로 입력하세요.');
    } else {
      const sentAt = issued.get(current);
      if (sentAt && now - sentAt < cooldown) return showCode(current, sentAt, '이전에 요청한 인증번호를 확인하세요.');
    }
    busy = true;
    update();
    message(verify ? '인증번호를 확인하고 있습니다.' : '인증번호를 요청하고 있습니다.');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);
    try {
      const action = verify ? 'verify-code' : 'request-code';
      const response = await fetch('/api/draw-login/' + action, {
        method: 'POST', credentials: 'same-origin', mode: 'same-origin',
        redirect: 'error', cache: 'no-store', referrerPolicy: 'same-origin',
        headers: {'Content-Type': 'application/json', Accept: 'application/json'},
        body: JSON.stringify(verify ? {email: current, code: code.value.trim()} : {email: current}),
        signal: controller.signal,
      });
      const data = await response.json();
      // Never render raw upstream failures, email-provider details or server HTML.
      if (!response.ok || data?.ok !== true) {
        if (response.status === 429) {
          message('요청 횟수가 많습니다. 잠시 후 다시 시도해 주세요.', true);
        } else if (verify && [400, 401, 403].includes(response.status)) {
          code.value = '';
          invalid(code, '인증번호가 일치하지 않거나 만료됐습니다. 최근 메일의 번호를 확인하거나 새 번호를 받으세요.');
        } else if (!verify && [400, 403].includes(response.status)) {
          message('공직자 메일 주소와 요청 경로를 확인한 후 다시 시도해 주세요.', true);
        } else {
          message(verify ? '로그인을 완료하지 못했습니다. 잠시 후 다시 시도해 주세요.' : '인증 메일을 보내지 못했습니다. 잠시 후 다시 시도해 주세요.', true);
        }
        return;
      }
      if (verify) {
        code.value = '';
        clearInterval(timer);
        message('인증을 마쳤습니다. 업무 화면을 엽니다.');
        const target = management ? '/draw/console' : admin ? '/draw/admin' :
          office === null ? '/draw/work' : /^[a-f0-9]{64}$/.test(office) ? '/draw/work?office='+office : '/draw/console';
        location.replace(target);
        return;
      }
      showCode(current, now, '인증번호를 요청했습니다. 가장 최근에 받은 00AI 메일을 확인하세요.');
    } catch {
      message(controller.signal.aborted ? '응답 시간이 초과됐습니다. 잠시 후 다시 시도해 주세요.' : '인증 서비스에 연결하지 못했습니다. 연결 상태를 확인하고 다시 시도해 주세요.', true);
    } finally {
      clearTimeout(timeout);
      busy = false;
      update();
    }
  }
  $('emailForm').addEventListener('submit', event => { event.preventDefault(); submit(false); });
  $('codeForm').addEventListener('submit', event => { event.preventDefault(); submit(true); });
  $('change').addEventListener('click', changeAddress);
  $('resend').addEventListener('click', () => submit(false));
  for (const field of [email, code]) field.addEventListener('input', () => {
    field.removeAttribute('aria-invalid');
    if (!busy) message();
  });
  window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
  document.addEventListener('visibilitychange', update);
  update();
})();
