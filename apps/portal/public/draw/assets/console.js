'use strict';
// A single contract month is counted once, regardless of rounds or departments.
function drawBudget(rows,contract,monthly,months,{actual,build,cost,migration}){
 const paid=new Set(months),ok=n=>Number.isSafeInteger(n)&&n>=0;
 const count=rows.reduce((a,r)=>a+r.n,0);
 const estimate=contract==='monthly'
  ?(paid.size&&[...paid].every(m=>ok(m)&&m>=1&&m<=12)&&ok(monthly)?paid.size*monthly:null)
  :rows.reduce((a,r)=>a+r.estimate,0);
 const net=[actual,build,cost,migration].every(ok)?actual-build-cost-migration:null;
 return {count,estimate:ok(estimate)?estimate:null,net:Number.isSafeInteger(net)?net:null};
}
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
 function save(value,name){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}));
  a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
 }
 const fields=['actual','build','cost','migration'];
 const won=n=>n===null?'미산정':fmt(n)+'원';
 const amount=id=>{
  const e=$(id);
  return e.value!==''&&e.validity.valid&&Number.isSafeInteger(e.valueAsNumber)?e.valueAsNumber:null;
 };
 function sum(){
  if(!data)return;
  const rows=data.totals.filter(r=>r.year===$('year').value&&(!$('dept').value||dept(r)===$('dept').value));
  const contract=$('contract').value,monthly=contract==='monthly',months=Array.from($('months').querySelectorAll(':checked'),x=>Number(x.value));
  $('months').hidden=!monthly;$('monthlyFee').hidden=!monthly;
  const inputs=Object.fromEntries(fields.map(k=>[k,amount(k)]));
  const budget=drawBudget(rows,contract,amount('monthly'),months,inputs);
  $('totals').replaceChildren();
  for(const [label,value] of [['유효 발급 회차',fmt(budget.count)+'회'],['비교 계약 예상액',won(budget.estimate)],['지출 입력 기준 순절감액',won(budget.net)]]){
   const e=make('div',$('totals'));make('div',e,label);make('strong',e,value);
  }
  $('costNote').textContent='정정 발급은 한 회로 계산하고 취소 건은 제외합니다. '+(monthly?'하나의 월 계약에 대해 선택한 '+months.length+'개월에만 요금을 적용합니다. 부서나 회차 수를 곱하지 않습니다.':'회차별로 사업 등록 시 입력한 단가를 합산합니다. 단가 미등록 사업은 0원으로 집계됩니다.')+' 예상액과 순절감액은 별도 지표입니다.';
  table('departments',monthly?['기관 / 부서','발급 회차']:['기관 / 부서','발급 회차','비교 비용'],rows.map(r=>[dept(r),fmt(r.n),...monthly?[]:[won(r.estimate)]]));
  return {year:$('year').value,scope:$('dept').value||'조회 권한 전체',contract,monthlyRate:monthly?amount('monthly'):null,months:monthly?months:[],inputs,...budget,
   note:'원 단위. 실제 취소 가능한 기존 지출(actual)에서 신규 현금 개발비(build), 추가 운영비(cost), 전환비(migration)를 뺀 값입니다. 미산정 값은 null입니다.',
   rows:rows.map(r=>monthly?{org:r.org,dept:r.dept,n:r.n}:r)};
 }
 function resetBudget(){
  for(const k of [...fields,'monthly'])$(k).value='';
  for(const e of $('months').querySelectorAll('input'))e.checked=false;
  sum();
 }
 async function exportArchive(){
  const period={from:$('from').value,to:$('to').value},progress=$('exportStatus');
  progress.textContent='조회 시작 시점과 이관 범위를 확인합니다.';
  const {snapshot}=await request('archive',period);
  const out={version:4,snapshot};
  const entries={rounds:'회차',events:'사건',projects:'사업',transfers:'인계'};
  for(const [k,label] of Object.entries(entries)){
   out[k]=[];
   let after=0;
   const target=snapshot[k];
   while(after<target.last){
    const page=await request('archive',{...period,snapshot,section:k,after});
    for(const r of page.rows){
     if(!Number.isSafeInteger(r.cursor)||r.cursor<=after||r.cursor>target.last)throw Error('이력 순서 불일치');
     after=r.cursor;out[k].push(r);
    }
    if(!page.rows.length||after!==page.after)throw Error('이력 조회가 중단되었습니다.');
    progress.textContent=label+' '+fmt(out[k].length)+' / '+fmt(target.count)+'건 확인 중';
   }
   if(out[k].length!==target.count)throw Error('저장 건수가 일치하지 않습니다. 다시 조회하세요.');
  }
  const end=await request('archive',{...period,snapshot,section:'finish'});
  if(!end.complete)throw Error('이관이 완료되지 않았습니다.');
  save(out,'00DRAW-audit-'+snapshot.at+'.json');
  progress.textContent=Object.entries(entries).map(([k,label])=>label+' '+fmt(out[k].length)+'건').join(' · ')+' 대조 완료. 기기의 다운로드 목록을 확인하세요.';
 }
 function button(parent,label,act){
  const e=make('button',parent,label);e.className='small';
  e.onclick=async()=>{e.disabled=true;try{await act()}catch(ex){error(ex)}finally{e.disabled=false}};
 }
 async function transfer(r,action){
  const cancel=action==='cancel-transfer',create=action==='handover';
  const body={transferId:r.transferId,code:r.code,seal:r.seal,id:r.id};
  const context=[r.org+' · '+r.dept,r.project+' / '+r.round+'회',r.code,r.seal].join('\n');
  if(!cancel){
   const address=prompt(context+'\n같은 부서 인수자에게 배정된 공직자 이메일을 입력하세요.');
   if(!address?.trim())return;
   body.email=address.trim();
   if(create){
    const choice=prompt('인계 사유 번호를 선택하세요.\n1 인사이동\n2 직무 변경\n3 장기 부재\n4 권한 회수');
    if(!choice)return;
    if(!/^[1-4]$/.test(choice))throw Error('사유 번호를 확인하세요.');
    body.reason=['인사이동','직무 변경','장기 부재','권한 회수'][Number(choice)-1];
   }
  }
  const ask=cancel?'요청을 취소하고 이전 인계 상태로 되돌릴까요?':create?
   '인계 사유와 암호화 백업을 확인했습니다. 요청 후에는 승인 또는 취소까지 회차 처리가 보류됩니다. 인계를 요청할까요?':
   '암호화 백업 인수와 봉인값 대조, 인수자의 소속·권한을 확인했습니다. 인계 후 실행 권한은 새 담당자만 갖습니다. 인계를 승인할까요?';
  if(!confirm(context+'\n'+(body.email||'')+'\n'+ask))return;
  await request(action,{...body,checked:true});await refresh();
  error(cancel?'인계 요청을 취소했습니다.':create?'인계를 요청했습니다. 부서 승인자가 검토해야 합니다.':'인계를 승인했습니다. 회차와 백업을 대조한 후 진행하세요.');
 }
 async function loadTransfers(){
  data.pending=[];
  if(data.role!=='personal'&&(data.projects.length||data.rows.length)){
   let after=0;
   for(;;){
    const {rows,more,notices,active}=await request('transfers',{after});
    if(!after){
     const byCode=new Map(active.map(t=>[t.code,t]));
     for(const r of data.rows)r.transfer=byCode.get(r.code);
     const byProject=new Map(notices.map(n=>[JSON.stringify([n.org,n.project]),n]));
     for(const p of data.projects)Object.assign(p,byProject.get(JSON.stringify([p.org,p.project])));
    }
    data.pending.push(...rows);
    if(!more)break;
    if(!(rows.at(-1)?.seq>after))throw Error('대기 목록을 다시 확인하세요.');
    after=rows.at(-1).seq;
   }
  }
  $('pending').hidden=!data.pending.length;
  table('pendingList',['기관 / 부서','사업 · 회차','확인코드','사유','이전 담당 · 인수자 식별값','처리'],data.pending.map(r=>[
   dept(r),r.project+' · '+r.round+'회',r.code,r.reason,r.previous+' → '+r.successor,
   e=>data.role==='manager'?button(e,'요청 취소',()=>transfer(r,'cancel-transfer')):button(e,'대조 후 인계 승인',()=>transfer(r,'review-transfer'))
  ]));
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
  if(!data?.pending)return;
  const search=$('query').value.trim().toLowerCase();
  const rows=data.rows.filter(r=>(r.project+' '+r.code).toLowerCase().includes(search));
  table('rounds',['기관 / 부서','공고 · 회차','사유','상태','확인코드','승인 방식','검토'],rows.map(r=>[
   dept(r),r.project+' · '+r.round+'회',r.reason,states[r.status],e=>{if(r.code)make('a',e,r.code).href='/draw/verify/'+r.code},r.transfer?'인계 · 분리 승인':r.dual?'분리 승인':'직접 승인 허용',
   e=>{const node=make('details',e);make('summary',node,'봉인값');make('code',node,r.seal);
    if(r.transfer?.status==='pending'||data.pending.some(p=>p.code===r.code)){make('small',e,'인계 대기');return}
    if(r.dept&&['pending','approved','waiting','drawn'].includes(r.status)&&data.role==='manager')button(e,'인계 요청',()=>transfer(r,'handover'));
    if(r.transfer?.restricted&&r.status==='pending'&&['manager','reviewer'].includes(data.role)){
     make('small',e,'다른 승인자의 검토 필요');return;
    }
    if(!r.mine&&r.status==='pending'&&['manager','reviewer'].includes(data.role)){
     const key=data.projects.find(p=>p.org===r.org&&p.project===r.project)?.key;
     make('button',e,'검토 후 승인').onclick=()=>approve(r,key).catch(error);
    }}
  ]));
 }
 async function downloadOffice(ref){
  const bundle={evidence:[],events:[]};
  for(const part of ['events','evidence']){
   let after=0;
   for(;;){
    const page=await request('office-export',{ref,part,after});
    if(bundle.registration&&JSON.stringify(bundle.registration)!==JSON.stringify(page.registration))throw Error('등록 정보가 변경되었습니다.');
    bundle.registration=page.registration;
    for(const row of page.data){
     if(!Number.isSafeInteger(row.cursor)||row.cursor<=after)throw Error('기록 순서를 다시 확인하세요.');
     after=row.cursor;bundle[part].push(row);
    }
    if(!page.more)break;
   }
  }
  save(bundle,'00DRAW-기관증빙-'+ref.slice(0,10)+'.json');
 }
 async function refresh(){
  data=await request('dashboard');$('me').textContent=[roleNames[data.role],data.org,data.dept].filter(Boolean).join(' · ');
  $('management').hidden=data.role!=='manager';$('assignments').hidden=!data.projects.length;
  $('limit').textContent=data.limited?'최근 1,000건만 표시합니다. 연간 집계는 전체 발급 기준입니다.':'확인코드를 누르면 공개 결과와 연결된 회차를 확인할 수 있습니다.';
  for(const [id,values] of [['year',[year(),...data.totals.map(x=>x.year)]],['dept',['',...data.totals.map(dept)]]]){
   $(id).replaceChildren();for(const v of new Set(values))make('option',$(id),v||'전체').value=v;
  }
  await loadTransfers();
  table('projects',['기관 / 부서','공고 ID','원공고','마감 일시(한국)','원장 대조','승인','기관 키','회당 단가','검토 근거','공고 기록 및 업무'],data.projects.map(p=>[dept(p),p.project,
   e=>{if(!p.notice){e.textContent='미등록';return}
    const a=make('a',e,p.notice+' · '+p.revision+'차');if(p.url?.startsWith('https://')){a.href=p.url;a.target='_blank';a.rel='noopener noreferrer'}
   },p.deadline?new Date(p.deadline).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}):'미등록',p.requireLedger?'필수':'선택',p.dual?'분리':'직접 허용',p.key?'등록':'미사용',fmt(p.rate),p.review,e=>{
    if(!p.published){e.textContent='이전 등록';return}
    make('a',e,'회차 기록').href='/draw/verify?board='+p.published;
    if(data.role==='operator')make('a',e,' · 공식 업무 시작').href='/draw/work?office='+p.ref;
    if(['manager','auditor'].includes(data.role))button(e,'기관 증빙 저장',()=>downloadOffice(p.ref));
   }]));
  resetBudget();render();
 }
 for(const id of ['register','member'])$(id).onsubmit=async e=>{
  e.preventDefault();const form=e.currentTarget,body=Object.fromEntries([...new FormData(form)].map(([k,v])=>[k,v.trim()]));
  if(id==='register'){
   const {notice,revision,deadline,url,requireLedger}=body;
   body.vacancy={from:Number(body.fromGroup)-1,to:Number(body.toGroup)-1,mode:body.mode,hours:Number(body.hours)};
   for(const key of ['fromGroup','toGroup','mode','hours'])delete body[key];
   body.minimum=Number(body.minimum);body.witness=!!body.witness;
   if(body.appealUntil)body.appealUntil=new Date(body.appealUntil+':00+09:00').toISOString();
   if(!DrawRules.validVacancy(body.vacancy))return error('응답 기한과 서로 다른 모집유형 순서를 확인하세요.');
   const at=Date.parse(deadline+':00+09:00');
   if(!Number.isFinite(at))return error('한국 시간 기준으로 접수 마감일을 입력하세요.');
   for(const k of ['revision','deadline','url','requireLedger'])delete body[k];
   Object.assign(body,{dual:!!body.dual,preflight:!!body.preflight,rate:Number(body.rate),notice:{notice,revision:Number(revision),deadline:new Date(at).toISOString(),url,requireLedger:!!requireLedger}});
  }
  if(!confirm(id==='register'?'등록 후 이 공고의 정책을 변경할 수 없습니다. 등록하시겠습니까?':body.email+' 계정의 권한을 변경할까요?'))return;
  try{await request(id,body);form.reset();await refresh();error('저장했습니다.')}catch(e){error(e)}
 };
 $('query').oninput=render;
 for(let i=1;i<=12;i++){
  const label=make('label',$('months')),input=make('input',label);input.type='checkbox';input.value=String(i);label.append(' '+i+'월');
 }
 for(const id of ['year','dept'])$(id).oninput=resetBudget;
 for(const id of ['monthly','months','contract',...fields])$(id).oninput=sum;
 $('saveCost').onclick=()=>{
  const result=sum();if(!result)return;
  if(result.estimate===null||result.net===null)return error('비교 조건과 지출 증빙 금액을 모두 입력하세요. 비용이 없으면 0을 입력하세요.');
  save(result,'00DRAW-budget-'+result.year+'.json');
 };
 $('export').onclick=async()=>{
  if(!data)return;
  $('export').disabled=true;
  try{await exportArchive()}catch(e){$('exportStatus').textContent='저장 중단 · '+e.message}finally{$('export').disabled=false}
 };
 refresh().catch(error);
})();
