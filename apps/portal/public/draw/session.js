(() => {
  const logout = document.getElementById('signOut');
  if (logout) logout.addEventListener('click', () => {
    if (!confirm('로그아웃하면 이 탭의 작업 내용이 사라집니다. 필요한 파일과 백업을 저장하셨나요?')) return;
    location.replace('/signout-with-chatgpt?return_to=%2F');
  });
  window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
})();
