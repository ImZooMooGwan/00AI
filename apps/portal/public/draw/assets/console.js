'use strict';
(()=>{
 const $=id=>document.getElementById(id),error=e=>$('msg').textContent=e.message||String(e);
 const roleNames={manager:'총괄 관리자',operator:'실행자',reviewer:'승인자',auditor:'감사 조회',personal:'개인 업무 · 소속 미등록'};
 const states={locking:'등록 확인 중',pending:'승인 대기',approved:'승인 완료',waiting:'난수 대기',drawn:'결과 확정',issued:'발급 완료',revoked:'취소'};
 const fmt=n=>n.toLocaleString('ko-KR'),dept=r=>r.org+' / '+(r.dept||'개인 업무'),year=()=>new Intl.DateTimeFormat('en',{timeZone:'Asia/Seoul',year:'numeric'}).format(new Date());
 let data;
 const make=(tag,parent,txt)=>{const e=document.createElement(tag);if(txt!==undefined)e.textContent=txt;parent.append(e);return e};
 async function request(action,body={}){
  const res=await fetch('/api/draw-login/secure/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error'});
  const item=await res.json();if(!res.ok)throw Error(item.error);return item;
 }
 function table(id,heads,rows){
  const root=$(id);root.replaceChildren();
  if(!rows.length){make('p',root,'표시할 항목이 없습니다.');return}
  const t=make('table',root),tr=make('tr',make('thead',t));
  heads.forEach(h=>make('th',tr,h));const tb=make('tbody',t);
  for(const row of rows){const tr=make('tr',tb);for(const c of row){const td=make('td',tr);if(typeof c==='function')c(td);else td.textContent=c}}
 }
 function sum(){
  const rows=data.totals.filter(r=>r.year===$('year').value&&(!$('dept').value||dept(r)===$('dept').value));
  const n=rows.reduce((a,r)=>a+r.n,0),money=rows.reduce((a,r)=>a+r.estimate,0);
  $('totals').replaceChildren();
  for(const [label,value] of [['발급 회차',fmt(n)+'회'],['비교 서비스 예상 비용',fmt(money)+'원'],['운영비 차감 후 추정액',fmt(money-Math.max(0,+$('cost').value))+'원']]){
   const e=make('div',$('totals'));make('div',e,label);make('strong',e,value)
  }
  table('departments',['기관 / 부서','발급 회차','비교 비용'],rows.map(r=>[dept(r),fmt(r.n),fmt(r.estimate)+'원']));
 }
 async function approve(r,key){
  const [cfg,record]=await Promise.all(['config','record/'+r.code].map(async path=>(await drawRequest(path)).json()));
  if(!await DrawTrust.status(record,cfg)||record.seal!==r.seal||record.status!=='pending'||record.id!==r.id||record.code!==r.code)throw Error('서명 또는 현재 상태를 확인하세요.');
  const signature=key?prompt('기관 서명 도구로 다음 문구에 서명하고 Base64 서명값만 입력하세요.\n'+DrawRules.authorization(r.id,r.code,r.seal))?.trim():'';
  if(key&&!signature)return;
  if(!confirm([record.title,record.org+' · '+r.project+' · '+r.round+'회',record.action+' / '+record.disclosure.method,'대상 / 선정·예비 합계 '+record.groups.map(g=>g.join(' / ')).join(', '),'확인코드 '+r.code,r.seal,'제출받은 조건과 봉인값을 대조하고 승인합니까?'].join('\n')))return;
  await request('approve',{id:r.id,signature});await refresh();error('승인했습니다.');
 }
 function render(){
  const search=$('query').value.trim().toLowerCase();
  const rows=data.rows.filter(r=>(r.project+' '+r.code).toLowerCase().includes(search));
  table('rounds',['기관 / 부서','공고 · 회차','사유','상태','확인코드','승인 방식','검토'],rows.map(r=>[
   dept(r),r.project+' · '+r.round+'회',r.reason,states[r.status],e=>{if(r.code)make('a',e,r.code).href='/draw/verify/'+r.code},r.dual?'분리 승인':'직접 승인 허용',
   e=>{const node=make('details',e);make('summary',node,'봉인값');make('code',node,r.seal);
    if(!r.mine&&r.status==='pending'&&['manager','reviewer'].includes(data.role)){
     const key=data.projects.find(p=>p.org===r.org&&p.project===r.project)?.key;
     make('button',e,'검토 후 승인').onclick=()=>approve(r,key).catch(error);
    }}
  ]));
 }
 async function refresh(){
  data=await request('dashboard');$('me').textContent=[roleNames[data.role],data.org,data.dept].filter(Boolean).join(' · ');
  $('management').hidden=data.role!=='manager';$('assignments').hidden=!data.projects.length;
  $('limit').textContent=data.limited?'최근 1,000건만 표시합니다. 연간 집계는 전체 발급 기준입니다.':'확인코드를 누르면 공개 결과와 연결된 회차를 확인할 수 있습니다.';
  for(const [id,values] of [['year',[year(),...data.totals.map(x=>x.year)]],['dept',['',...data.totals.map(dept)]]]){
   $(id).replaceChildren();for(const v of new Set(values))make('option',$(id),v||'전체').value=v;
  }
  table('projects',['기관 / 부서','공고 ID','승인','기관 키','회당 단가','검토 근거'],data.projects.map(p=>[dept(p),p.project,p.dual?'분리':'직접 허용',p.key?'등록':'미사용',fmt(p.rate),p.review]));
  sum();render();
 }
 for(const id of ['register','member'])$(id).onsubmit=async e=>{
  e.preventDefault();const form=e.currentTarget,body=Object.fromEntries([...new FormData(form)].map(([k,v])=>[k,v.trim()]));
  if(id==='register')Object.assign(body,{dual:!!body.dual,preflight:!!body.preflight,rate:Number(body.rate)});
  if(!confirm(id==='register'?'등록 후 이 공고의 정책을 변경할 수 없습니다. 등록하시겠습니까?':body.email+' 계정의 권한을 변경할까요?'))return;
  try{await request(id,body);form.reset();await refresh();error('저장했습니다.')}catch(e){error(e)}
 };
 $('query').oninput=render;for(const id of ['year','cost','dept'])$(id).oninput=sum;
 $('export').onclick=()=>{
  if(!data)return;
  const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));link.download='00DRAW-audit.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000)
 };
 refresh().catch(error);
})();
