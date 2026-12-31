'use strict';
(() => {
const $ = id => document.getElementById(id);
const set = (id,s) => { $(id).textContent = s; };
function append(parent, tag, value='') {
  const elem = document.createElement(tag);
  elem.textContent = value;
  parent.append(elem);
  return elem;
}
function notice(id, message, tone='') {
  $(id).className='notice '+tone;
  set(id,message);
}
function entry(dl,key,value,code=false) {
  append(dl,'dt',key);
  if (code) append(append(dl,'dd'),'code',value);
  else append(dl,'dd',value);
}
const betaRecord=d=>typeof d.org==='string'&&d.org.startsWith('[베타·소속 미확인] ');
const labels={pending:'승인 대기',approved:'승인 완료',waiting:'난수 대기',drawn:'추첨 확정',issued:'발급 완료',revoked:'취소됨',delayed:'난수 확인 지연',corrected:'정정 발급'};
const fmt=t=>new Date(t).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false})+' KST';
const num=n=>n.toLocaleString('ko-KR');
const admin=location.pathname.replace(/\/$/,'')==='/draw/admin';
const params=new URLSearchParams(location.search);
const initialCode=(admin?params.get('code'):location.pathname.split('/')[3])||'';
const initialNumber=admin?null:params.get('number');
const qr=Boolean(!admin&&initialCode);
const codePattern=/^[A-F0-9]{18}$/;
const badSig='전자서명을 확인하지 못했습니다. 주소를 확인한 뒤 최신 브라우저에서 다시 시도하세요.';
let current=null, config=null, records=[], limit=10, epoch=0, authEpoch=0, loaded=false, busy=false;
let activeNumber=null, page=0, matches=[];
const pageSize=12;
async function api(endpoint,data=null) {
  const restricted=endpoint.startsWith('history')||data!==null;
  const opt={cache:'no-store',headers:{},redirect:'error'};
  if(typeof globalThis.AbortSignal?.timeout==='function')opt.signal=AbortSignal.timeout(25000);
  if(restricted&&!admin)throw Error('지정된 승인자 계정으로 로그인하세요.');
  if(data!==null) {
    opt.method='POST';
    opt.headers['Content-Type']='application/json';
    opt.body=JSON.stringify(data);
  }
  let result,res;
  try{
    res=await drawRequest(endpoint,opt);
    result=await res.json();
  } catch(e){
    if(e.name==='Error')throw e;
    throw Error('서버에 연결하지 못했습니다. 네트워크를 확인하고 다시 시도하세요.');
  }
  if(!res.ok) throw Error(result?.error||'요청을 처리하지 못했습니다. 다시 시도하세요.');
  return result;
}
function clearRecord(){
  $('officeLink').replaceChildren();
  $('assurance').hidden=$('inclusion').hidden=true;
  for(const id of ['receiptFile','proofFile','videoFile'])$(id).onchange=null;
  $('receiptFile').value='';$('receiptFile').disabled=true;$('receiptClear').onclick=null;
  set('receiptState','');$('saveProof').onclick=null;
  $('proofFile').value='';$('videoFile').value='';set('videoState','');
  current=null; epoch++; matches=[]; activeNumber=null;
  document.body.removeAttribute('data-result');
  for(const id of ['card','controls','compare','results','latestLink','resultsLink','publicList']) $(id).hidden=true;
  for(const id of ['feedback','match','msg','summary']) set(id,'');
  for(const id of ['file','reason','findNumber']) $(id).value='';
  for(const id of ['info','evidence','events','ident','number','hashes','list','groups','counts','status','proof','title','issuer']) $(id).replaceChildren();
  for(const el of document.querySelectorAll('details')) el.open=false;
  $('entry').hidden=admin&&!loaded;
  $('intro').hidden=false;
}
function resetHistory(){
  authEpoch++;loaded=false;
  records=[];limit=10;
  $('search').value='';
  $('history').replaceChildren();
  $('historyCard').hidden=true;
  notice('authMsg','');
  clearRecord();
}
function renderHistory(){
  const q=$('search').value.trim().toLowerCase();
  const list=records.filter(r=>[r.org,r.title,r.project,r.round+'회',r.number||'',r.code].join(' ').toLowerCase().includes(q));
  const root=$('history'); root.replaceChildren();
  if(!list.length) append(root,'p',q?'검색 조건에 맞는 회차가 없습니다.':'아직 등록된 승인 요청이 없습니다.');
  for(const r of list.slice(0,limit)){
    const row=append(root,'div'); row.className='record';
    const body=append(row,'div');
    const btn=append(body,'button',r.title+' · 제'+r.round+'회');
    btn.onclick=async()=>{
      $('code').value=r.code;
      await lookup();
      (current?$('card'):$('entry')).scrollIntoView({block:'start'});
    };
    append(body,'p',r.org+' · '+r.project+' · '+fmt(r.created));
    append(body,'code',r.code);
    if(r.legacy)append(body,'p','계정 권한 전환 전 기록 · 조회 및 취소만 가능');
    append(row,'span',(r.mock?'모의 · ':'')+(labels[r.status]||'미확인')).className='pill '+(r.status==='revoked'?'bad':'');
  }
  $('more').hidden=limit>=list.length;
}
async function refresh(openCode=true){
  if(!admin)return;
  const version=++authEpoch;
  $('refresh').disabled=true;
  notice('authMsg','목록을 불러오는 중입니다.');
  try {
    const data=await api('history');
    if(version!==authEpoch)return;
    records=data.records;
    loaded=true;
    $('historyCard').hidden=$('entry').hidden=false;
    const pending=records.filter(r=>!r.legacy&&r.status==='pending').length;
    notice('authMsg','최근 이력 '+num(records.length)+'건 · 승인 대기 '+num(pending)+'건');
    renderHistory();
    if(openCode&&$('code').value.trim())await lookup();
  }catch(err){
    if(version!==authEpoch)return;
    resetHistory();
    notice('authMsg',err.message,'bad');
  }finally{$('refresh').disabled=false;}
}
async function validate(d,config,code){
  if(!d||d.code!==code||!await DrawTrust.status(d,config))throw Error(badSig);
  if(d.receipt&&!await DrawTrust.signed(d.receipt,config))throw Error(badSig);
  if(d.result&&!await DrawTrust.check(d,config))throw Error(badSig);
  if(d.status==='issued'&&(!d.result||!d.issues.length||d.number!==d.issues.at(-1)?.manifest?.number||!d.publicResult))
    throw Error('발급 기록과 공개 결과가 일치하지 않습니다.');
  for (const item of d.issues) {
    const m=item.manifest;
    if(!await DrawTrust.signed(item,config)||!d.result||m.id!==d.id||m.code!==code||m.seal!==d.seal||
       m.indicesHash!==d.result.data.indicesHash||m.mock!==d.mock)throw Error('인증서 서명이 추첨 내역과 일치하지 않습니다.');
  }
}
// Each result covers one question. Never infer file equality or eligibility from a valid signature.
function panel(key, state, help, tone='', target='', action='') {
  const link=$(key+'Action'),label=$(key+'State');
  label.className=tone;
  label.textContent=state;
  set(key+'Help',help);
  if(target)link.setAttribute('href',target);
  else link.removeAttribute('href');
  link.textContent=action;
}
function replay(state, help, tone='') {
  panel('replay',state,help,tone,$('assurance').hidden?'':'#assurance','재검증 자료 보기');
}
function original(state, help, tone='') {
  panel('original',state,help,tone,$('compare').hidden?'':'#compare','원본 파일 대조하기');
}
function personal(state, help, tone='') {
  panel('personal',state,help,tone,'#inclusion','개인 확인서 대조 안내');
}
function resetReceipt(message) {
  $('receiptFile').disabled=true;
  $('receiptFile').value='';
  $('receiptFile').onchange=null;
  $('receiptClear').onclick=null;
  $('receiptClear').hidden=true;
  notice('receiptState',message,'warn');
  personal('미확인',message);
}
function enableReceipt(d, layout) {
  const input=$('receiptFile'),clear=$('receiptClear');
  if(d.status!=='issued'||(activeNumber!==null&&activeNumber!==d.number)){
    resetReceipt('현재 유효한 최신 발급본을 확인하세요.');
    return;
  }
  if(layout.removed!==-1){
    resetReceipt('승계·대체 회차입니다. 처음 추첨한 회차에서 대조하세요.');
    return;
  }
  if(typeof layout.policy.register!=='string'||!/^[a-f0-9]{64}$/.test(layout.policy.register)){
    resetReceipt('이 회차에는 접수 원장 대조 기록이 없습니다. 접수처에 문의하세요.');
    return;
  }
  function reset() {
    input.value='';
    clear.hidden=true;
    notice('receiptState','개인 확인서를 선택하면 이 기기에서 명부를 대조합니다.');
    personal('확인서 필요','본인 확인 후 받은 개인 확인서를 선택하세요.');
  }
  input.disabled=false;
  clear.onclick=()=>{reset();input.focus();};
  input.onchange=async()=>{
    const f=input.files[0],fresh=()=>current===d&&input.files[0]===f&&!input.disabled;
    if(!f)return reset();
    clear.hidden=false;
    personal('대조 중','이 회차의 추첨 대상 명부를 확인하고 있습니다.');
    notice('receiptState','개인 확인서를 대조하고 있습니다.');
    try{
      if(f.size>4096||!f.name.toLowerCase().endsWith('.json'))throw Error();
      const r=JSON.parse(await f.text());
      if(r.schema!=='00DRAW/inclusion/1'||r.code!==d.code||r.seal!==d.seal||
        typeof r.ticket!=='string'||!/^[A-Za-z0-9가-힣][A-Za-z0-9가-힣_.-]{0,35}$/.test(r.ticket)||
        typeof r.nonce!=='string'||!/^[a-f0-9]{64}$/.test(r.nonce))throw Error();
      const entry=await DrawRules.digest(['00DRAW/code',r.nonce,r.ticket]);
      if(!layout.slots.some(group=>group.includes(entry)))throw Error();
      if(!fresh())return;
      personal('확인서 번호 포함','접수기관이 알려 준 본인 공개번호와 대조하세요.','ok');
      notice('receiptState','공개번호 '+r.ticket+' · 추첨 대상 명부에 포함되어 있습니다. 접수기관이 안내한 본인 번호와 대조하세요.','ok');
    }catch{
      if(!fresh())return;
      personal('대조 불가','누락이나 탈락으로 판단할 수 없습니다. 접수처에 문의하세요.','warn');
      notice('receiptState','이 회차의 명부와 대조할 수 없습니다. 회차와 개인 확인서 파일을 확인한 뒤 접수처에 문의하세요.','warn');
    }
  };
  reset();
}
async function getEvidence(code,part) {
  const path='/api/draw-login/secure/evidence?code='+code+(part===undefined?'':'&part='+part);
  const res=await fetch(path,{cache:'no-store',redirect:'error',credentials:'omit',signal:AbortSignal.timeout(25000)});
  if(!res.ok)throw Error('검증 자료를 불러올 수 없습니다.');
  return res.json();
}
async function joinProof(code, chunks, fresh) {
  const {count,bytes,digest}=chunks;
  const invalid=()=>Error('분할 자료 검증 오류');
  if(!Number.isSafeInteger(count)||count<1||count>256||!Number.isSafeInteger(bytes)||bytes<1||
     bytes>32*1024*1024||typeof digest!=='string'||!/^[a-f0-9]{64}$/.test(digest))throw invalid();
  const parts=[];
  let chars=0;
  for(let i=0;i<count;i+=4){
    if(!fresh())return;
    const group=await Promise.all(Array.from({length:Math.min(4,count-i)},(_,j)=>getEvidence(code,i+j)));
    if(!fresh())return;
    for(const p of group){
      if(p?.part!==parts.length||typeof p.text!=='string'||!p.text.length||(chars+=p.text.length)>bytes)throw invalid();
      parts.push(p.text);
    }
    notice('proofState','검증 자료를 불러오는 중입니다. '+parts.length+' / '+count);
  }
  const raw=parts.join(''),data=new TextEncoder().encode(raw);
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),x=>x.toString(16).padStart(2,'0')).join('');
  if(data.length!==bytes||hash!==digest)throw invalid();
  return JSON.parse(raw);
}
async function showAssurance(d,cfg){
 const box=$('assurance'),links=$('lineage'),fresh=()=>current===d;
 let generation=0;
 box.hidden=false;links.replaceChildren();$('proofTools').hidden=true;
 function pending(){
  $('saveProof').hidden=true;$('saveProof').onclick=null;
  replay('확인 중','추첨 당시 조건으로 순서를 다시 계산합니다.');
  notice('proofState','봉인값과 추첨 순번을 재계산하고 있습니다.');
  resetReceipt('추첨 재현이 끝나면 대조할 수 있습니다.');
 }
 function incomplete(message,tone='warn'){
  notice('proofState',message,tone);
  replay('재현 미완료',message,tone);
  resetReceipt('검증 자료를 대조한 뒤 다시 확인하세요.');
 }
 pending();
 try{
  const data=await getEvidence(d.code);
  if(!fresh())return;
  if(data.legacy){
    replay('이전 발급분','서명과 발급번호를 확인하고 원본 파일을 대조하세요.','warn');
    resetReceipt('이전 발급분은 접수기관에 문의하세요.');
    return notice('proofState','이전 발급분입니다. 발급 서명과 원본 대조를 이용하세요.','warn');
  }
  for(const row of data.rounds){
   if(!codePattern.test(row.code))throw Error('회차 연결 정보를 확인하세요.');
   const link=append(links,'a',row.round+'회 · '+(labels[row.status]||row.status)+' · '+row.reason);
   link.href='/draw/verify/'+row.code;
  }
  if(!d.publicResult){
    replay('결과 없음','발급 상태와 처리 이력을 확인하세요.');
    resetReceipt('유효한 인증서 발급 후 대조할 수 있습니다.');
    return notice('proofState','발급된 추첨 결과가 없습니다. '+(data.dual?'별도 승인 필요':'직접 승인 가능'),'warn');
  }
  const previous=data.prior?await api('record/'+data.prior):null;
  if(previous)await validate(previous,cfg,data.prior);
  async function inspect(proof,version){
   const policy=proof.layout.policy;
   if(policy.prior!==data.prior||policy.dual!==data.dual||previous&&(previous.round+1!==d.round||previous.org!==d.org||previous.project!==d.project))throw Error('회차 연결 불일치');
   let previousProof;
   if(proof.layout.vacancy&&previous){
    const source=await getEvidence(previous.code);
    previousProof=source.chunks?await joinProof(previous.code,source.chunks,fresh):source.proof;
    if(!fresh()||generation!==version)return;
   }
   const result=await DrawRules.verifyResult(d,d.publicResult,proof,previous,previousProof);
   if(policy.key&&!await DrawRules.verifyKey(policy.key,data.signature,d))throw Error('등록된 기관 공개키의 승인 서명이 일치하지 않습니다.');
   if(!fresh()||generation!==version)return;
   const status=result==='summary'?(proof.layout.vacancy?'요약 발급 · 직전 비공개 대기 순번과 연결됨, 개인별 공개번호 대조 제외':'요약 발급 · 집계 및 난수 순번 일치, 개인별 공개번호 대조 제외'):result==='linked'?'직전 회차와 승계·대체 순서 일치':'난수 재계산 및 선정된 공개번호와 순위 일치';
   const historic=d.status==='revoked'||(activeNumber!==null&&activeNumber!==d.number);
   replay(result==='summary'?'집계만 확인':result==='linked'?'연결 순서 일치':'순위 일치',
     status+(historic?'. 이 문서는 현재 효력이 없습니다.':''),historic||result==='summary'?'warn':'ok');
   enableReceipt(d,proof.layout);
   $('officeLink').replaceChildren();
   if(betaRecord(d))set('officeLink','베타 테스트 · 본인이 입력한 소속이며 재직 확인을 거치지 않았습니다.');
   else if(policy.office?.version===5&&/^[0-9a-f]{64}$/.test(policy.office.published)){
    append($('officeLink'),'a','기관 사업 · 회차 기록과 이의신청 안내').href='/draw/verify?board='+policy.office.published;
   }else set('officeLink',policy.managed?'이전 등록 사업 · v5 기관 확인 대상 아님':'개인 업무 · 기관 소속 미확인');
   notice('proofState',(d.status==='revoked'?'취소된 회차 · ':'')+status+' · '+(betaRecord(d)?'베타 테스트 · 소속 미확인':policy.managed?'등록 사업':'개인 업무 · 기관 소속 미확인')+
    (policy.key?' · 등록키 승인 서명 일치':'')+
    (policy.register?' · 접수 원장 대조 기록 있음':' · 이번 회차는 접수 원장 대조 기록 없음')+
    (proof.layout.move?' · 본선정 '+proof.layout.move[4]+'명, 예비 '+proof.layout.move[5]+'명 이월':''),historic?'warn':'');
   $('saveProof').hidden=false;
   $('saveProof').onclick=()=>{
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([JSON.stringify({record:d,proof:{roster:proof.roster,config:proof.config,layout:proof.layout,reveals:proof.reveals},previous,previousProof,signature:data.signature,media:data.media})],{type:'application/json'}));
    a.download='00DRAW-'+d.code+'-proof.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
   };
  }
  if(!fresh())return;
  $('proofTools').hidden=false;
  $('proofFile').onchange=async e=>{
   const file=e.target.files[0];if(!file)return;
   const version=++generation;
   pending();
   try{
    if(file.size>65000000)throw Error();
    const obj=JSON.parse(await file.text());
    if(obj.record?.id!==d.id)throw Error();
    await inspect(obj.proof,version);
   }catch{if(fresh()&&generation===version)incomplete('검증 자료가 일치하지 않거나 읽을 수 없습니다. 회차를 확인하고 다시 대조하세요.','bad');}
  };
  $('videoFile').disabled=!data.media;set('videoState',data.media?'발급 시 등록된 영상 검증값과 비교합니다.':'등록된 영상 검증값이 없습니다.');
  $('videoFile').onchange=async e=>{
   const f=e.target.files[0];if(!f)return;
   if(f.size>200000000)return set('videoState','200 MB 이하의 파일을 선택하세요.');
   set('videoState','영상 파일을 확인하고 있습니다.');
   const active=()=>fresh()&&$('videoFile').files[0]===f;
   try{
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await f.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');
    if(active())set('videoState',hash===data.media?'발급 시 등록한 영상 파일과 일치합니다.':'영상 파일 불일치');
   }catch{if(active())set('videoState','파일을 읽을 수 없습니다. 다시 선택하세요.');}
  };
  const proof=data.chunks?await joinProof(d.code,data.chunks,()=>fresh()&&!generation):data.proof;
  if(!fresh()||generation)return;
  if(proof)await inspect(proof,0);
  else incomplete('자동 대조 자료가 없습니다. 발급기관이 제공한 감사 자료의 proof.json을 선택하세요.');
 }catch{
  if(fresh()&&!generation){
    const hint=$('proofTools').hidden?'통신 상태와 회차 연결을 확인하고 다시 조회하세요.':'기관에서 받은 검증 자료를 선택하거나 다시 조회하세요.';
    incomplete('추첨 재현을 마치지 못했습니다. '+hint,'bad');
  }
 }
}
function state(tone,title,message){
  $('verdict').className='state '+tone;
  $('glyph').setAttribute('d',tone==='ok'?'M11 17l5 5 9-10':tone==='bad'?'M13 12l10 10m0-10L13 22':'M18 11v7m0 5v.3');
  set('status',title);
  set('proof',message);
}
function displayRecord(d,number,assignment){
  const latest=d.issues.at(-1)?.manifest;
  const idx=number===null?d.issues.length-1:d.issues.findIndex(item=>item.manifest.number===number);
  const selected=d.issues[idx]?.manifest;
  if(number!==null&&idx<0)throw Error('이 회차에 등록된 발급번호가 아닙니다. 문서와 QR 코드를 확인하세요.');
  const superseded=Boolean(selected&&selected.number!==d.number);
  const revoked=d.status==='revoked';
  const valid=d.status==='issued'&&!superseded&&selected;
  const beta=betaRecord(d);
  const demo=d.mock?'모의 추첨 · ':beta?'베타 테스트 · ':'';
  const scope='종이 문서는 공개 결과와 비교하고 PDF·엑셀은 파일 원본을 대조하세요.';
  if(revoked)state('bad',demo+'취소됨 · 무효','이 회차는 취소되었습니다. 발급된 모든 문서는 효력이 없습니다.');
  else if(superseded)state('warn',demo+'정정 전 문서','이 발급번호는 정정되어 효력이 없습니다. 최신 발급본을 확인하세요.');
  else if(valid&&d.mock) state('warn','모의 추첨 · 발급 기록 확인','실제 선발 효력이 없는 예시입니다. '+scope);
  else if(valid&&beta)state('warn','베타 테스트 · 발급 서명 확인','소속은 본인이 입력했습니다. 재직 여부와 기관 승인은 확인되지 않았으며 실제 선정에 사용할 수 없습니다.');
  else if(valid)state('ok','유효한 발급 기록 · 서명 확인','발급번호와 최신 등록 이력이 일치합니다. '+scope);
  else state('',demo+(labels[d.status]||'발급 상태 미확인'),'아직 유효한 인증서가 발급되지 않았습니다.');
  set('checkedAt','발급 상태 확인 · '+fmt(d.statusProof.data.time));
  $('inclusion').hidden=false;
  if(revoked)panel('document','취소됨','이 회차의 문서는 사용할 수 없습니다. 발급기관에 문의하세요.','bad');
  else if(superseded)panel('document','정정 전 문서','최신 발급본에서 상태를 다시 확인하세요.','warn','/draw/verify/'+d.code+'?number='+encodeURIComponent(latest.number),'최신 발급본 확인');
  else if(d.mock)panel('document','예시 문서','실제 선발 효력이 없습니다.','warn');
  else if(beta&&valid)panel('document','베타 발급본','테스트로 발급한 문서입니다. 기관 공식 선정 효력이 없습니다.','warn','#results','테스트 결과 보기');
  else if(valid)panel('document','현재 유효','문서와 화면의 발급번호를 비교하세요.','ok','#results','추첨 결과 보기');
  else panel('document','미발급','발급을 마친 뒤 다시 조회하세요.');
  if(d.mock){
    replay('예시 문서','이 예시에서는 발급 서명과 공개 결과만 확인합니다.','warn');
    resetReceipt('예시 문서에는 개인 확인서를 사용할 수 없습니다.');
  }
  if(!selected)original('미발급','발급된 파일이 없습니다.');
  set('title',d.title); set('issuer',d.org+' · '+d.project+' · 제'+d.round+'회');
  if(selected){
    const box=$('ident');
    append(box,'span','발급번호  ').className='sub';
    append(box,'code',selected.number);
  }
  const info=$('info');
  if(beta)entry(info,'발급 구분','베타 테스트 · 소속 직접 입력 · 공식 선정용 사용 불가');
  if(d.time)entry(info,'추첨 시각',fmt(d.time));
  if(selected)entry(info,'발급 등록',fmt(selected.registered));
  if(!selected)entry(info,'등록 요청',fmt(d.created));
  if(d.action)entry(info,'처리 유형',d.action);
  if(!selected) {
    const total=k=>d.groups.reduce((n,g)=>n+g[k],0);
    entry(info,'추첨 인원',total(1)?'대상 '+num(total(0))+'건 · 추첨 '+num(total(1))+'건':'순위 승계 · 난수 미사용');
  }
  if(superseded&&latest&&!revoked){
    entry(info,'최신 번호',latest.number,true);
    $('latestLink').href='/draw/verify/'+d.code+'?number='+encodeURIComponent(latest.number);
    $('latestLink').hidden=false;
  }
  entry(info,'확인코드',d.code,true);
  if(admin&&d.disclosure){
    const p=d.disclosure;
    entry(info,'추첨 방법',p.method);
    entry(info,'공개 범위',(p.summary?'명단 비공개 · 요약만':'공개번호와 결과')+' · '+(p.groupsPublic?'실제 유형명 표시':'실제 유형명 비공개'));
    entry(info,'입력 봉인값',d.seal,true);
  }
  showEvidence(d);
  if(valid){
    showResults(d.publicResult);
    $('resultsLink').hidden=false;
  }
  $('compareLink').hidden=!selected;
  if(selected) {
    const list=$('number');
    d.issues.forEach((item,i)=>{append(list,'option',item.manifest.number).value=String(i);});
    list.selectedIndex=idx;
    $('compare').hidden=false;
    changeFileTarget();
  }
  $('controls').hidden=!admin||!loaded||!assignment||revoked||d.mock;
  $('approve').parentElement.hidden=d.status!=='pending'||!!assignment?.legacy;
  if(admin)set('actionHint',assignment?.legacy?'계정 권한 전환 전 회차입니다. 실행자 계정이 등록되지 않아 조회와 취소만 가능합니다.':'기관과 사업, 회차, 인원, 입력 봉인값을 확인하세요. 승인 후 요청한 계정으로 추첨할 수 있습니다.');
  $('entry').hidden=!admin;
  $('intro').hidden=!admin;
  document.body.setAttribute('data-result','');
  $('card').hidden=false;
}
function showEvidence(d){
  const ev=$('evidence'), dl=append(ev,'dl');
  if(!admin)entry(dl,'입력 봉인값',d.seal,true);
  entry(dl,'그룹별 정원',d.groups.map(([n,k],i)=>'그룹 '+(i+1)+' · '+num(n)+'건 중 '+num(k)+'건').join(' / ')||'해당 없음');
  entry(dl,'서명 키 ID',d.statusProof.keyId,true);
  if(d.receipt){
    const a=d.receipt.data, external=!d.mock&&/^[a-f0-9]{64}$/.test(a.chainHash);
    entry(dl,'사전 등록',fmt(a.registered));
    entry(dl,'난수 출처',a.chainHash==='ordered'?'순위 승계 · 난수 미사용':d.mock?'모의 난수':external?'drand quicknet · '+a.beaconRound:'서버 난수');
    if(external&&d.beacon){
      const link=append(ev,'a','공개 난수 원문 보기');
      link.href='https://drand.cloudflare.com/'+a.chainHash+'/public/'+a.beaconRound;
      link.rel='noopener noreferrer';link.target='_blank';
      const area=append(ev,'aside'),btn=append(area,'button','외부 난수 재검증'),msg=append(area,'p');
      msg.setAttribute('role','status');
      btn.onclick=async()=>{
        btn.disabled=true;msg.textContent='지정된 라운드를 대조하는 중입니다.';
        try{
          const checked=await api('beacon/'+d.code);
          msg.textContent=checked.verified&&checked.round===d.beacon.round&&checked.randomness===d.beacon.randomness?
            '발급 서버가 확인한 외부 난수와 일치합니다.':checked.reason||'외부 난수와 일치하지 않습니다.';
        }catch{msg.textContent='외부 난수 출처를 확인하지 못했습니다.';}
        finally{btn.disabled=false;}
      };
    }
  }
  if(d.result&&d.beacon?.chainHash!=='ordered'){
    entry(dl,'난수',d.beacon.randomness,true);entry(dl,'시드',d.seed,true);entry(dl,'순번 검증값',d.result.data.indicesHash,true);
  }
  d.timeline.forEach(item=>{
    let label=labels[item.kind]||item.kind;
    if(item.kind==='approved'){
      if(item.approvalMode==='self')label='본인 승인';
      if(item.approvalMode==='designated')label='지정 승인자 승인';
    }
    append($('events'),'li',label+' · '+fmt(item.at));
  });
}
function table(root,heads,rows,caption){
  const grid=append(root,'table');
  grid.setAttribute('aria-label',caption);
  const header=append(append(grid,'thead'),'tr');
  heads.forEach(head=>{append(header,'th',head).scope='col';});
  const body=append(grid,'tbody');
  rows.forEach(row=>{
    const tr=append(body,'tr');
    row.forEach(v=>append(tr,'td',typeof v==='number'?num(v):v));
  });
  return grid;
}
function showResults(p){
  $('results').hidden=false;
  set('method',p.method);
  const [total,excluded,valid,main,reserve,unassigned]=p.counts;
  const assigned=p.orderOnly?'배정':p.heads[0]==='팀'?'편성':p.heads[0]==='등급'?'배정':'본선정';
  const metrics=[['추첨 대상',valid],[assigned,main]];
  if(!p.orderOnly)metrics.push(['예비',reserve]);
  metrics.push([p.orderOnly?'미배정':'미선정',unassigned]);
  const counts=$('counts');
  counts.className='metrics'+(metrics.length===3?' three':'');
  metrics.forEach(([label,n],i)=>{
    const box=append(counts,'div');
    if(i===1)box.className='accent';
    append(box,'span',label);append(box,'strong',num(n));
  });
  if(excluded) set('method',p.method+' · 전체 '+num(total)+'건 중 '+num(excluded)+'건 제외');
  if(p.groups.length>1){
    const heads=['모집유형','대상',assigned];
    if(!p.orderOnly)heads.push('예비');
    table($('groups'),heads,p.groups.map(row=>row.slice(0,heads.length)),'유형별 집계');
  }
  if(p.summary)notice('summary','이 회차는 요약만 공개합니다. 개인별 결과는 발급기관에 문의하세요.');
  else if(p.rows.length){
    $('publicList').hidden=false;
    filterNumbers();
  }else notice('summary','공개된 개별 결과가 없습니다.');
}
function filterNumbers(){
  if(!current?.publicResult)return;
  const q=$('findNumber').value.trim().toUpperCase();
  const rows=current.publicResult.rows;
  matches=q?rows.filter(row=>String(row.at(-1)).toUpperCase().includes(q)):rows;
  page=0;
  renderNumbers();
}
function renderNumbers(){
  const root=$('list'); root.replaceChildren();
  const {heads}=current.publicResult;
  const start=page*pageSize, stop=Math.min(start+pageSize,matches.length);
  $('pages').hidden=matches.length<=pageSize;
  if(!matches.length){set('listSize','공개 결과에서 번호를 찾지 못했습니다. 신청의 누락이나 탈락 여부는 접수처에 확인하세요.');return;}
  set('listSize','총 '+num(matches.length)+'건 중 '+num(start+1)+'–'+num(stop)+'번째');
  const list=table(root,heads,matches.slice(start,stop),'공개번호별 추첨 결과');
  list.className='results'+(heads.length===4?' four':'');
  set('pagination',(page+1)+' / '+Math.ceil(matches.length/pageSize));
  $('prevPage').disabled=page===0;
  $('nextPage').disabled=stop>=matches.length;
}
function selectedManifest(){
  return current?.issues[Number($('number').value)]?.manifest;
}
function changeFileTarget(){
  const m=selectedManifest();
  if(!m)return;
  const valid=current.status==='issued'&&current.number===m.number;
  const text=current.status==='revoked'?'취소된 회차입니다.':valid?'최신 발급본입니다.':'정정 전 문서입니다. 현재 효력이 없습니다.';
  notice('validity',(current.mock?'모의 추첨 · ':'')+text,current.status==='revoked'?'bad':valid&&!current.mock?'':'warn');
  const hashes=$('hashes');hashes.replaceChildren();
  entry(hashes,'PDF',m.pdf,true);entry(hashes,'XLSX',m.xlsx,true);
  $('file').value='';notice('match','');
  original('미확인','발급번호 '+m.number+'의 PDF나 공개 엑셀 파일을 선택하세요.');
}
async function checkFile(){
  const f=$('file').files[0],m=selectedManifest(),d=current;
  if(!d||!m)return;
  if(!f)return changeFileTarget();
  if(!/\.(pdf|xlsx)$/i.test(f.name)||f.size>200*1024*1024){
    original('대조 불가','200 MB 이하의 PDF 또는 XLSX 파일을 선택하세요.','warn');
    return notice('match','200 MB 이하의 PDF 또는 XLSX 파일을 선택하세요.','bad');
  }
  original('대조 중','선택한 파일과 발급 상태를 확인하고 있습니다.');
  notice('match','파일과 최신 등록 상태를 확인하고 있습니다.');
  const same=()=>current===d&&selectedManifest()===m&&$('file').files[0]===f;
  try{
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await f.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');
    const latest=await api('record/'+d.code);
    await validate(latest,config,d.code);
    if(!same())return;
    const ref=latest.issues.find(item=>item.manifest.number===m.number)?.manifest;
    if(!ref||ref.pdf!==m.pdf||ref.xlsx!==m.xlsx||latest.status!==d.status||latest.number!==d.number){
      await lookup(activeNumber);
      if(current?.code===d.code)notice('match','발급 상태가 변경되어 갱신했습니다. 발급번호를 확인하고 다시 대조하세요.','warn');
      return;
    }
    const valid=d.status==='issued'&&m.number===d.number;
    const matched=digest===(/\.pdf$/i.test(f.name)?m.pdf:m.xlsx);
    const result=!matched?'파일 불일치 · 발급번호와 원본 파일을 확인하세요.':!valid?'파일 일치 · 현재 유효한 문서가 아닙니다.':
      d.mock?'파일 일치 · 모의 발급 원본과 같습니다.':betaRecord(d)?'파일 일치 · 베타 테스트 원본입니다. 공식 선정용으로 사용할 수 없습니다.':'파일 일치 · 이 발급번호의 원본과 같습니다.';
    const tone=valid&&matched?(d.mock||betaRecord(d)?'warn':'ok'):'bad';
    original(matched?'파일 일치':'파일 불일치',m.number+' · '+result,tone);
    notice('match',result,tone);
  } catch {
    if(same()){
      original('대조 불가','최신 발급 상태를 다시 조회하고 파일을 확인하세요.','warn');
      notice('match','파일 또는 최신 발급 상태를 확인할 수 없습니다. 다시 조회하세요.','bad');
    }
  }
}
async function lookup(number=null,manual=false){
  clearRecord();
  const v=epoch;
  const code=$('code').value.replace(/\s/g,'').toUpperCase();
  if(admin&&!loaded)return notice('authMsg','승인 요청을 불러오려면 새로고침을 누르세요.','warn');
  if(!codePattern.test(code))return notice('msg','인증서에 적힌 확인코드 18자리를 입력하세요.','bad');
  if(number!==null&&(params.getAll('number').length>1||!number||number.length>100))return notice('msg','발급번호가 올바르지 않습니다. QR 코드를 다시 확인하세요.','bad');
  $('code').value=code;
  notice('msg','발급 이력과 전자서명을 확인하고 있습니다.');
  try{
    let assignment;
    if(admin){
      assignment=records.find(r=>r.code===code);
      if(!assignment)assignment=(await api('history?code='+code)).records.find(r=>r.code===code);
      if(v!==epoch)return;
      if(!assignment)throw Error('승인 관리에서 확인할 수 없는 회차입니다. 확인코드를 다시 확인하세요.');
    }
    const [cfg,data]=await Promise.all([api('config'),api('record/'+code)]);
    if(admin&&assignment.id!==data.id)throw Error('승인 요청과 조회한 회차가 일치하지 않습니다.');
    if(v!==epoch)return;
    await validate(data,cfg,code);
    if(v!==epoch)return;
    config=cfg;current=data;activeNumber=number;
    if(!admin&&number===null)window.history?.replaceState(null,'','/draw/verify/'+code);
    displayRecord(data,number,assignment);
    if(!data.mock)showAssurance(data,cfg);
    if(!admin&&manual)$('title').focus({preventScroll:true});
    notice('msg','');
  }catch(e){
    if(v!==epoch)return;
    clearRecord();
    notice('msg',e.message||'발급 이력을 확인하지 못했습니다.','bad');
  }
}
for(const action of ['approve','revoke'])$(action).onclick=async()=>{
  if(!admin||!loaded||!current||busy||$('controls').hidden)return;
  if(action==='approve'&&$('approve').parentElement.hidden)return;
  const d=current, reason=$('reason').value.trim();
  const cancel=action==='revoke';
  if(cancel&&!reason)return notice('feedback','취소 사유를 입력하세요.','bad');
  if(!confirm(d.title+' 제'+d.round+'회를 '+(cancel?'취소':'승인')+'하시겠습니까?'+(cancel?' 이 작업은 되돌릴 수 없습니다.':'')))return;
  busy=true;$('approve').disabled=$('revoke').disabled=true;
  try{
    await api(action,{id:d.id,reason:cancel?reason:''});
    if(current!==d)return;
    await lookup();
    if(current?.code===d.code)notice('feedback',cancel?'회차를 취소했습니다.':'회차를 승인했습니다. 실행자가 추첨을 시작할 수 있습니다.');
    if(loaded)await refresh(false);
  }catch(e){if(current===d)notice('feedback',e.message,'bad');}
  finally{busy=false;$('approve').disabled=$('revoke').disabled=false;}
};
$('file').onchange=checkFile;
$('number').onchange=changeFileTarget;
$('lookup').onclick=()=>lookup(null,true);
$('code').onkeydown=e=>{if(e.key==='Enter') lookup(null,true);};
$('code').oninput=clearRecord;
$('reload').onclick=()=>lookup(activeNumber);
$('findNumber').oninput=filterNumbers;
$('prevPage').onclick=()=>{if(page>0){page--;renderNumbers();$('publicList').scrollIntoView();}};
$('nextPage').onclick=()=>{if((page+1)*pageSize<matches.length){page++;renderNumbers();$('publicList').scrollIntoView();}};
if(admin){
  document.body.setAttribute('data-page','admin');
  $('sessionBar').hidden=false;
  set('kicker','APPROVAL');
  set('heading','추첨 승인 관리');
  set('intro','등록된 추첨 조건과 공개 범위를 검토한 뒤 승인하거나 취소하세요.');
  document.title='추첨 승인 관리 · 공공 선정 시스템 00 DRAW';
  $('verifyLink').removeAttribute('aria-current');
  $('adminLink').setAttribute('aria-current','page');
  $('signin').hidden=false;
  $('refresh').onclick=()=>refresh();
  $('search').oninput=()=>{limit=10;renderHistory();};
  $('more').onclick=()=>{limit+=10;renderHistory();};
  window.addEventListener('pagehide',resetHistory);
  resetHistory();
  if(initialCode)$('code').value=initialCode;
  $('code').placeholder='승인 요청의 확인코드 입력';
  refresh();
}else{
  window.addEventListener('pageshow',e=>{if(e.persisted&&current)lookup(activeNumber);});
  if(qr){
    $('code').value=initialCode;
    lookup(initialNumber);
  }
}
})();

;(()=>{
 const id=new URLSearchParams(location.search).get('board')
 if(!id||!document.getElementById('boardBox'))return
 const el=k=>document.getElementById(k)
 el('boardBox').hidden=false
 const labels={started:'등록 시도',held:'확인 중단 · 검토 필요',sealed:'명단과 규칙 봉인',pending:'승인 대기',approved:'승인 완료',waiting:'난수 또는 순번 예약',reserved:'예약 확인',drawn:'선정 완료',publication:'발표 전 확인',issued:'발급 완료',corrected:'정정 발급',revoked:'취소',delayed:'예약 난수 대기','request-approve':'승인 요청','request-run':'실행 요청','request-issue':'발급 요청','request-revoke':'취소 요청'}
 const fmt=at=>new Date(at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false})
 const node=(p,t,text)=>{const e=document.createElement(t);e.textContent=text;p.append(e);return e}
 let after=0
 async function next(){
  el('boardMore').disabled=true
  try{
   if(!/^[0-9a-f]{64}$/.test(id))throw Error()
   const r=await fetch('/api/draw-login/secure/board?id='+id+'&after='+after,{credentials:'omit',cache:'no-store',redirect:'error'})
   const data=await r.json()
   if(!r.ok||data.id!==id)throw Error()
   if(!after){
    const p=el('appeal')
    p.replaceChildren()
    node(p,'strong','누락·자격·순번에 이의가 있나요? ')
    node(p,'span','공고의 접수처에서 본인 확인 후 접수번호와 이의 사유를 제출하세요. 여기서는 신청을 접수하지 않습니다. ')
    if(data.appealUntil)node(p,'span','신청 마감 '+fmt(data.appealUntil)+' (한국 시간) · ')
    else node(p,'span','신청 기한은 원공고에서 확인하세요. ')
    const url=new URL(data.url)
    if(url.protocol==='https:'&&!url.username&&!url.password){
     const a=node(p,'a','원공고와 접수처 확인');a.href=url.href;a.rel='noreferrer noopener'
    }
   }
   for(const item of data.items){
    if(!(item.seq>after))throw Error()
    after=item.seq
    const li=node(el('boardItems'),'li','')
    node(li,'strong',item.round+'회 · '+(labels[item.kind]||'처리 기록')+(item.reference?'':' · 기록 대기'))
    node(li,'div',fmt(item.at)+' · 시도 '+item.attempt)
    if(item.beaconRound)node(li,'div','예약 난수 '+item.beaconRound+' · '+fmt(item.release))
    if(['issued','corrected','revoked'].includes(item.kind)&&/^[A-F0-9]{18}$/.test(item.code)){
     node(li,'a','발급 상태 보기').href='/draw/verify/'+item.code+(item.number?'?number='+encodeURIComponent(item.number):'')
    }
    const detail=node(li,'details','');node(detail,'summary','봉인값과 기록 참조')
    node(detail,'p','입력 봉인값 '+item.seal);node(detail,'p','외부 기록 '+(item.reference||'확인 대기'))
   }
   el('boardMore').hidden=!data.more
   el('boardState').textContent=after?'한국 시간 기준 · '+el('boardItems').children.length+'건 표시':'아직 등록을 시작한 회차가 없습니다.'
  }catch{
   el('boardState').textContent='기록을 불러오지 못했습니다. 공고 주소를 확인하고 다시 시도하세요.'
   el('boardMore').hidden=false;el('boardMore').textContent='다시 확인'
  }finally{el('boardMore').disabled=false}
 }
 el('boardMore').onclick=next
 next()
})()
