(() => {
  const logout = document.getElementById('signOut');
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('00draw_logout') : null;
  if (channel) channel.onmessage = () => location.replace('/draw/');
  if (logout) logout.addEventListener('click', async () => {
    if (!confirm('로그아웃하면 열려 있는 00 DRAW 탭의 작업 내용이 사라집니다. 필요한 파일과 백업을 저장하셨나요?')) return;
    logout.disabled=true;
    try {
      const res=await fetch('/api/draw-login/logout',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',credentials:'same-origin',mode:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'same-origin',signal:AbortSignal.timeout(10000)});
      if(!res.ok||!(await res.json()).ok)throw Error();
      channel?.postMessage('logout');
      location.replace('/draw/');
    } catch {
      logout.disabled=false;
      alert('로그아웃되지 않았습니다. 연결을 확인하고 다시 시도하세요.');
    }
  });
  window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
})();
