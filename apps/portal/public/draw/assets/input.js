'use strict'
const $=id=>document.getElementById(id), v=id=>$(id).value.trim(), idx=id=>$(id).selectedIndex, ck=id=>$(id).checked, put=(id,x)=>$(id).textContent=x, show=(id,b)=>$(id).hidden=!b, html=(id,x)=>$(id).innerHTML=x, E=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;"), options=a=>a.map(x=>'<option>'+E(x)+'</option>').join(''), u=XLSX.utils, json=JSON.stringify
const table=(heads,rows)=>'<table><thead><tr>'+heads.map(x=>'<th>'+E(x)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(x=>'<td>'+E(x)+'</td>').join('')+'</tr>').join('')+'</tbody></table>'
const check=(ok,msg)=>{if(!ok)throw Error(msg)}, number=(s,min=0,max=100000)=>{check(/^\d+$/.test(s)&&+s>=min&&+s<=max,'수량과 번호는 '+min+'~'+max+' 사이의 정수로 입력하세요.');return +s}, n=(id,m=0,max)=>number(v(id),m,max)
let tab=0,rows=[],headers=[],raw=[],red=new Set(),manual=new Map(),extra=[],wb=null,log=[],cur=null,plan=null,page=0,wait=false,noticeTimer,seq=0,groups=[],qmap=new Map(),reviewPage=0,dirty=false,loading=false
function toast(s){put('notice',s);show('notice',1);clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>show('notice',0),3500)}
function dialog(t,h){put('dt',t);html('dc',h);$('dlg').showModal()}
function full(){(document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()).catch(()=>toast('브라우저 전체화면 권한을 확인하세요.'))}
function source(i){tab=i;['num','direct','file'].forEach((id,j)=>{show(id,i===j);$('tabs').children[j].classList.toggle('on',i===j);$('tabs').children[j].setAttribute('aria-pressed',String(i===j))});manual.clear();restores.clear();$('exclude').value=$('avoid').value='';extra=[];$('extra').value='';$('dedup').selectedIndex=0;qmap.clear();loadRaw()}
;[...$('tabs').children].forEach((b,i)=>b.onclick=()=>source(i))
function parseSheet(ws){
 check(ws&&ws['!ref'],'빈 시트입니다.');let {e}=u.decode_range(ws['!ref']);check(e.r<100020&&e.c<500&&(e.r+1)*(e.c+1)<=3000000,'시트가 너무 큽니다. 사용하지 않는 행·열을 삭제하세요.')
 return u.sheet_to_json(ws,{header:1,raw:false,range:0,defval:'',blankrows:true}).map(r=>r.map(x=>String(x).trim()))
}
async function read(f){
 check(f&&/\.(xlsx?|csv)$/i.test(f.name)&&f.size&&f.size<=41943040,'40MB 이하의 XLSX, XLS, CSV 파일을 선택하세요.')
 let b=new Uint8Array(await f.arrayBuffer()),csv=/\.csv$/i.test(f.name)
 if(!csv&&b[0]===80)checkZipLimits(b);if(!csv)check(b[0]===80&&b[1]===75||b[0]===208&&b[1]===207,'파일 형식 또는 손상 여부를 확인하세요.')
 try{let s;if(csv){try{s=new TextDecoder('utf-8',{fatal:true}).decode(b)}catch{s=new TextDecoder('euc-kr').decode(b)}}
 const w=XLSX.read(csv?s:b,{type:csv?'string':'array',cellStyles:true,raw:true,cellHTML:false});w.sourceDigest=await Draw.sha(b);return w}catch{throw Error('파일을 읽을 수 없습니다. 암호, 손상 또는 형식을 확인하세요.')}
}
function clearFile(){wb=null;html('sheet','');$('upload').value='';source(2)}
async function upload(f,isExtra=false){
 if(!f||loading||wait)return;loading=true;document.querySelector('main').inert=true
 try{if(!isExtra){wb=null;html('sheet','');source(2)}else{extra=[];update()}let w=await read(f)
 if(isExtra){let a=parseSheet(w.Sheets[w.SheetNames[0]]).map(r=>r[0]).filter(Boolean);if(/^(연번|접수번호|번호|고유번호|id)$/i.test(a[0]))a.shift();check(a.length,'제외 명단이 비어 있습니다.');extra=a;update()}
 else{wb=w;html('sheet',options(w.SheetNames));$('head').value=1;$('first').value=2;source(2);toast(f.name+' 불러옴')}}
 catch(e){alert(e.message)}finally{loading=false;document.querySelector('main').inert=false}
}
$('upload').onchange=e=>upload(e.target.files[0]);$('extra').onchange=e=>upload(e.target.files[0],true);$('drop').ondragover=e=>e.preventDefault();$('drop').ondrop=e=>{e.preventDefault();upload(e.dataTransfer.files[0])}
$('upload').onclick=e=>e.target.value='';$('extra').onclick=e=>e.target.value=''
const mapped=()=>tab===2||tab===1&&idx('paste')===1
function loadRaw(){
 raw=[];red.clear();show('mapping',mapped());manual.clear()
 try{if(tab===2&&wb){let ws=wb.Sheets[wb.SheetNames[idx('sheet')]];raw=parseSheet(ws)
 for(let key in ws){let c=ws[key]?.s?.fgColor?.rgb;if(c&&isRedColor({rgb:c}))red.add(u.decode_cell(key).r)}}
 if(tab===1&&mapped())raw=$('names').value.split(/\r?\n/).map(r=>r.split('\t').map(x=>x.trim()))
 mapCols()}catch(e){update();put('error',e.message);$('draw').disabled=true}
}
function mapCols(){
 let h=Number(v('head')),width=raw.reduce((a,r)=>Math.max(a,r.length),0)
 headers=Array.from({length:width},(_,i)=>raw[h-1]?.[i]||u.encode_col(i)+'열')
 let specs=[['번호','자동 부여',/^(연번|순번|사번|위원번호|번호|접수번호|고유번호|id|no\.?)$/i],['명칭','없음',/^(이름|성명|기업명|기관명|명칭|대상|회사명|name)$/i],['그룹','없음',/^(그룹|분야|지역|구분|소속|팀|모집유형)$/],['제외 여부','없음',/^제외(여부)?$/],['공개번호','없음',/^(공개번호|공개코드|공개용번호)$/]]
 html('cols',specs.map(([t,z],i)=>'<label>'+t+'<select id="col'+i+'">'+options([z,...headers])+'</select></label>').join(''))
 specs.forEach((a,i)=>$('col'+i).selectedIndex=headers.findIndex(x=>a[2].test(x.replace(/\s/g,'')))+1)
 const receiptColumn=headers.findIndex(label=>label.replace(/\s/g,'')==='접수번호')
 if(receiptColumn>=0)$('col0').selectedIndex=receiptColumn+1
 if(!idx('col0')&&!idx('col1')&&width)$('col1').selectedIndex=1
 update()
}
  function isRedColor(color){
    if (!color || !color.rgb) return false;
    var h = String(color.rgb).slice(-6);
    if (!/^[0-9A-Fa-f]{6}$/.test(h)) return false;
    var r = parseInt(h.substr(0,2),16),
        g = parseInt(h.substr(2,2),16),
        b = parseInt(h.substr(4,2),16);
    return r >= 170 && g <= 120 && b <= 120;
  }
function register(){
 rows=[];let dup=0,names=new Set(),ids=new Set()
 function add(id,name='',g='',auto='',data=[]){
 check((closeLedger&&mapped())||id&&!ids.has(id),'식별번호 누락 또는 중복 · '+id);ids.add(id)
 if(name&&names.has(name)){dup++;if(idx('dedup'))return}
 if(name)names.add(name);rows.push({id,name,g,auto,data,x:''})
 }
 if(!tab){let a=n('start',0,999999999),b=n('end',0,999999999),k=n('total',1),p=n('pad',1,20);check(b-a+1===k,'시작·종료 번호를 확인하세요.')
 let limitPrefix=v('prefix')+v('suffix');check(limitPrefix.length<=100,'접두어와 접미어를 줄이세요.');for(let i=a;i<=b;i++)add(v('prefix')+String(i).padStart(p,'0')+v('suffix'))}
 else if(!mapped())v('names').split(/[\n\r,\t]/).map(x=>x.trim()).filter(Boolean).forEach((x,i)=>add(String(i+1),x))
 else{
 let [a,b,c,d]=[0,1,2,3,4].map(i=>idx('col'+i)-1),h=n('head'),s=n('first',1,100020)
 check(raw.length,'명단을 먼저 불러오세요.');check(s>h&&s<=raw.length,'제목 행과 시작 행을 확인하세요.');check(a>=0||b>=0,'번호 또는 명칭 열을 지정하세요.')
 raw.slice(s-1).forEach((r,i)=>{if(!r.some(Boolean))return
 let reason=[/^(제외|y|true|1|o)$/i.test(r[d])?'제외 열':'',red.has(i+s-1)?'빨간색':''].filter(Boolean).join(' · ')
 check(a>=0||r[b],(i+s)+'행 명칭이 비어 있습니다.');add(a<0?String(i+1):r[a],r[b],r[c],reason,r)})
 }
 show('dups',dup);put('duplicate','같은 명칭 '+dup+'건 발견');check(rows.length&&rows.length<=100000,'대상을 1~100,000건 등록하세요.')
 put('rosterPreview',rows.length.toLocaleString()+'건　'+rows.slice(0,3).map(r=>r.id+' '+r.name).join(' · ')+(rows.length>3?' …':''))
 let extraSet=new Set(extra),excludes=new Set(extra),byID=new Set(rows.map(r=>r.id)),byNum=new Map(),bad=[]
 rows.forEach(r=>{if(/^\d+$/.test(r.id))byNum.set(+r.id,byNum.has(+r.id)?null:r.id)})
 function resolve(x){if(byID.has(x))return x;let id=!tab&&/^\d+$/.test(x)?v('prefix')+x.padStart(+v('pad'),'0')+v('suffix'):/^\d+$/.test(x)?byNum.get(+x):null
 if(!byID.has(id)){bad.push(x);return x}return id}
 for(let x of extra)check(byID.has(x),'제외 파일에 없는 대상 번호가 있습니다 · '+x)
 let budget=100000
 for(let t of v('exclude').replace(/(\d)\s*([-~])\s*(?=\d)/g,'$1$2').split(/[\s,]+/).filter(Boolean)){
 let m=t.match(/^(\d+)[~-](\d+)$/)
 if(byID.has(t)||!m)excludes.add(resolve(t))
 else{let a=+m[1],b=+m[2];check(Number.isSafeInteger(b)&&a<=b&&(budget-=b-a+1)>=0,'제외 범위를 확인하세요.');for(let j=a;j<=b;j++)excludes.add(resolve(String(j)))}
 }
 check(!bad.length,'존재하지 않거나 모호한 제외 번호 · '+bad.slice(0,5).join(', '))
 let avoid=v('avoid').split(',').map(x=>x.trim()).filter(Boolean),prior=new Set(ck('prior')?log.filter(l=>Draw.matchProject(l.pre,identity())).flatMap(l=>l.out.filter(o=>!o.rank).map(o=>l.pre.rows[o.i].id)):[])
 for(let g of avoid)check(rows.some(r=>r.g===g),'등록되지 않은 그룹 · '+g)
 rows.forEach(r=>r.x=manual.has(r.id)?manual.get(r.id):[r.auto,excludes.has(r.id)?(extraSet.has(r.id)?'제외 파일':v('reason')||'번호 지정'):'',avoid.includes(r.g)?'그룹 제외':'',prior.has(r.id)?'이전 선정':''].filter(Boolean).join(' / '))
 return dup
}
function special(){
 let m=idx('method');if(m===5)m=1;html('special',['','<label>배분 기준<select id="allocation"><option>개별 수량</option><option>동일 수량</option><option>모집 규모 비례</option></select></label><small>비례 배분은 최대잔여법으로 계산하며 동률은 명단 등장순입니다. 예비는 본선정 후 남은 수량에 비례합니다.</small>','<label><input type="checkbox" id="all" checked> 전체 순서 배정</label>','<label>편성 기준<select id="teams"><option>전체 팀 수</option><option>팀당 최대 인원</option></select></label>','<label>등급과 수량 (한 줄에 등급, 수량)<textarea id="prizes" rows="4">1등, 1\n2등, 3\n3등, 5</textarea></label>'][m]);update()
}
function splitQuota(total,sizes){
 let sum=sizes.reduce((a,b)=>a+b,0);check(total<=sum,'배분할 수량이 모집 규모보다 큽니다.')
 let a=sizes.map(x=>Math.floor(total*x/(sum||1))),rem=total-a.reduce((a,b)=>a+b,0)
 sizes.map((x,i)=>[total*x%(sum||1),i]).sort((a,b)=>b[0]-a[0]).slice(0,rem).forEach(x=>a[x[1]]++);return a
}
const rate=(x,y)=>y?(100*x/y).toFixed(2)+'%':'—',ratio=(x,y)=>y?(x/y).toFixed(2)+' : 1':'—'
new MutationObserver(()=>put('mirror',$('error').textContent)).observe($('error'),{subtree:true,childList:true,characterData:true})
function update(keep=false){
 if(wait)return
 ledgerReset()
 plan=null;cur=null;show('issuedCard',0);show('result',0);show('empty',1);put('rosterPreview','');put('error','');put('ready','조건 확인 필요');$('ready').dataset.ok='false';html('dash','');$('draw').disabled=true
 let m=idx('method'),orderOnly=m===5,al=(m===1||orderOnly)?idx('allocation'):-1
 show('pickBox',m!==4&&al!==0&&!(m===2&&ck('all')));show('backBox',m<2&&al!==0)
 put('pickLabel',m===3?v('teams'):m===5&&al===1?'그룹당 배정 수량':m===2||m===5?'배정 수량':al===1?'그룹당 본선정':'본선정 수량')
 show('carry',m===1);show('quotaUpload',m===1||m===5);if(!keep)html('quotas','')
 try{
 const dup=register(),ledger=reconcile();let pool=rows.filter(r=>!r.x),N=pool.length,unit=idx('unit')===6?v('custom'):v('unit'),a=$('pickBox').hidden?0:n('pick',1),b=$('backBox').hidden?0:n('back'),q=[],error='',move=null
 check(unit,'표시 단위를 입력하세요.');check(N,'추첨 가능한 대상이 없습니다.')
 if(m===2&&ck('all'))a=N
 if(m===3){check(idx('teams')||a<=N,'팀 수는 대상 수 이내로 입력하세요.');let t=idx('teams')?Math.ceil(N/a):a;q=Array.from({length:t},(_,i)=>[(i+1)+'팀',Math.floor(N/t)+(i<N%t?1:0),0]);a=N}
 if(m===4){q=v('prizes').split(/\n/).filter(x=>x.trim()).map(x=>{let p=x.split(',');check(p.length===2&&p[0].trim(),'등급, 수량 형식으로 입력하세요.');return [p[0].trim(),number(p[1].trim(),1),0]});check(new Set(q.map(x=>x[0])).size===q.length,'등급 이름이 중복됩니다.');a=q.reduce((s,x)=>s+x[1],0)}
 if(m===1||m===5){
 let counts=new Map();rows.forEach(r=>{if(r.g)counts.set(r.g,(counts.get(r.g)||0)+(!r.x?1:0))});check(pool.every(r=>r.g),'그룹 열과 빈 그룹 값을 확인하세요.');if(m===1&&ck('roll')&&v('specialName')&&!counts.has(v('specialName')))counts.set(v('specialName'),0);groups=[...counts.keys()];check(groups.length<=500,'그룹은 최대 500개까지 지원합니다.')
 let sizes=[...counts.values()],aa=al===2?splitQuota(a,sizes):[],bb=al===2?splitQuota(b,sizes.map((x,i)=>x-aa[i])):[]
 let body=groups.map((g,i)=>{let [x,y]=al===0?qmap.get(g)||[sizes[i]?1:0,0]:al===1?[a,b]:[aa[i],bb[i]]
 if(orderOnly)y=0;
 if(!Number.isInteger(x)||!Number.isInteger(y)||x<0||y<0)error='그룹별 정원을 0 이상의 정수로 지정하세요.';else if(x+y>sizes[i]&&!(m===1&&ck('roll')&&g===v('specialName')))error=g+'의 수량이 부족합니다. 배분을 수정하세요.'
 q.push([g,x,y]);let info=rate(x,sizes[i])+(orderOnly?'':' · 예비 포함 '+rate(x+y,sizes[i]))+' · '+ratio(sizes[i],x)
 if(keep)put('gi'+i,info)
 return '<div class="grid"><label>'+E(g)+' ('+sizes[i]+') · '+(orderOnly?'배정':'본')+'<input type="number" id="qa'+i+'" value="'+x+'" '+(al?'disabled':'')+'></label><label '+(orderOnly?'hidden':'')+'>예비<input type="number" id="qb'+i+'" value="'+y+'" '+(al?'disabled':'')+'></label></div><small id="gi'+i+'">'+info+'</small>'}).join('')
 if(!keep)html('quotas',body);
 put('carryInfo','공고가 허용하는 경우에만 이월을 선택하세요.')
 if(m===1&&ck('roll')){
  move=DrawRules.transfer(q,sizes,v('specialName'),v('generalName'))
  put('carryInfo','일반으로 이월 · 본선정 '+move[4]+' / 예비 '+move[5]+' · 최종 정원은 승인 요청 전 확인하세요.')
 }
 check(!Number.isNaN(q.reduce((z,x)=>z+x[1]+x[2],0)),'정원을 입력하세요.');a=q.reduce((s,x)=>s+x[1],0);b=q.reduce((s,x)=>s+x[2],0)
 }
 let vals=[rows.length,rows.length-N,N,a,b,Math.max(0,N-a-b)]
 const order=m===2||m===5,rateLabel=order?'배정률':m===3?'편성률':'선정률'
 const labels=['전체 등록','제외','추첨 가능',order?'순번 배정':m===3?'팀 편성':'본선정','예비선정',order?'미배정':'미선정']
 const share=Math.min(100,a/N*100),reserve=Math.min(100-share,b/N*100)
 const metric=(label,i)=>'<div'+(i===3?' class="accent"':'')+'><small>'+label+'</small><b'+(vals[i]>=10000?' class="wrap"':'')+'>'+vals[i].toLocaleString()+'<small>'+E(unit)+'</small></b></div>'
 const ratioText=order||m===3?'배정 인원':'경쟁률'
 const ratioValue=order||m===3?a.toLocaleString()+E(unit):ratio(N,a)
 const displayRate=Number((100*a/N).toFixed(2))
 html('dash','<div class="metrics">'+
  '<div class="ring"><svg viewBox="0 0 120 120" aria-hidden="true" fill="none" stroke-width="9">'+
  '<circle cx="60" cy="60" r="53" stroke="#ffffff26"/>'+
  '<circle cx="60" cy="60" r="53" stroke="#6c98ff" pathLength="100" stroke-dasharray="'+(share+reserve)+' 100"/>'+
  '<circle cx="60" cy="60" r="53" stroke="#9bf3d6" pathLength="100" stroke-dasharray="'+share+' 100"/></svg>'+
  '<div><strong>'+((a+b>N)?'–':displayRate+'<em>%</em>')+'</strong><small>'+rateLabel+'</small></div></div>'+
  '<div class="stats">'+labels.map(metric).join('')+'</div></div>'+
  '<div class="rate"><span>'+ratioText+' <b>'+ratioValue+'</b></span>'+
  '<span>'+(order||m===3?'배정 제외':'예비 포함')+' <b>'+(order||m===3?vals[5].toLocaleString()+E(unit):rate(a+b,N))+'</b></span>'+
  '<span>유효 비율 <b>'+rate(N,rows.length)+'</b></span></div>')
 check(!error,error);check(a>0&&a+b<=N,'본선정과 예비의 합계를 1~'+N+' 이내로 설정하세요.')
 const draft={m,a,b,q,move,unit,dupCount:dup,skipDup:idx('dedup'),sourceDigest:tab===2?wb?.sourceDigest||'':'',method:v('method'),title:v('title'),rows,headers:mapped()?headers:[],columns:mapped()?[0,1,2,3,4].map(i=>idx('col'+i)-1):[],allocation:al<0?'':v('allocation')}
 if(ledger)draft.ledger=ledger
 if(v('preferenceMode')){
  check(m===2&&ck('all')&&mapped(),'지망 배정은 열이 있는 명부와 전체 순서 배정이 필요합니다.')
  draft.preference=DrawLedger.makePreference(draft,v('preferenceMode'),v('capacities'))
  check(ck('preferenceConfirm'),'공고의 지망 배정 방식과 정원을 확인하세요.')
 }
 plan=draft
 syncSummary();put('ready','수량 확인 완료');$('ready').dataset.ok='true';$('draw').disabled=false
 }catch(e){put('error',e.message)}
 fields()
}
function review(){
 dialog('명단 확인 · 제외 관리','<input id="search" placeholder="번호, 명칭, 그룹 검색" oninput="reviewPage=0;reviewRows()"><div class="row"><label><input type="checkbox" id="only" onchange="reviewPage=0;reviewRows()"> 제외만 보기</label><button onclick="manual.clear();update();reviewRows()">개별 변경 취소</button></div><small>체크하면 제외됩니다. 체크 해제는 다른 제외 조건보다 우선하여 복원합니다.</small><div id="rr"></div>');reviewPage=0;reviewRows()
}
function reviewRows(){
 let q=v('search'),a=rows.map((r,i)=>i).filter(i=>(!ck('only')||rows[i].x)&&[rows[i].id,rows[i].name,rows[i].g].some(x=>x.includes(q)))
 reviewPage=Math.min(reviewPage,Math.max(0,Math.ceil(a.length/30)-1))
 html('rr','<div class="scroll"><table><tr><th>제외</th><th>번호</th><th>명칭</th><th>그룹</th><th>사유</th><th>원본 열</th></tr>'+a.slice(reviewPage*30,reviewPage*30+30).map(i=>{let r=rows[i];return '<tr><td><input type="checkbox" '+(r.x?'checked':'')+' onchange="manualToggle('+i+',this.checked)"></td>'+[r.id,r.name,r.g,r.x,r.data.join(' · ')].map(x=>'<td>'+E(x)+'</td>').join('')+'</tr>'}).join('')+'</table></div>'+pager(reviewPage,a.length,'reviewPage','reviewRows()'))
}
function pager(p,l,key,fn){return '<div class="spread"><small>'+l.toLocaleString()+'건 · '+(p+1)+' / '+Math.max(1,Math.ceil(l/30))+'</small><div class="row"><button '+(!p?'disabled':'')+' onclick="'+key+'--;'+fn+'">이전</button><button '+((p+1)*30>=l?'disabled':'')+' onclick="'+key+'++;'+fn+'">다음</button></div></div>'}
async function hash(x){let b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(json(x)));return Array.from(new Uint8Array(b),n=>n.toString(16).padStart(2,'0')).join('')}
function inputOf(p){let {parent,action,reason,no,...data}=p;return data}
function lock(b){wait=b;document.querySelectorAll('main,header').forEach(x=>x.inert=b)}
const stamp=t=>new Date(t).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false})
function fields(){
 let h=(cur?.pre.headers||plan?.headers||[]),key=json(h)
 if($('fields').dataset.key!==key){$('fields').dataset.key=key;html('fields','<div class="row">'+['번호','명칭','그룹',...h].map((x,i)=>'<label><input type="checkbox" class="column" '+(i===0?'checked':'')+'>'+E(x)+'</label>').join('')+'</div><small>선택한 열은 내부 화면에 원문으로 표시됩니다. 공개 발급물은 바뀌지 않습니다.</small>')}
 show('fields',idx('privacy')===3)
}
function mask(s){
 if(!s)return ''
 if(/^\d{2,3}-?\d{3,4}-?\d{4}$/.test(s))return s.replace(/^(\d{2,3})-?\d{3,4}-?(\d{4})$/,'$1-****-$2')
 if(s.includes('@')||s.length>12)return s.slice(0,1)+'***'
 if(s.startsWith('주식회사 '))return s.slice(0,6)+'***'
 return s.length<2?'*':s.length===2?s[0]+'*':s[0]+'*'.repeat(s.length-2)+s.at(-1)
}
function label(r){
 switch(idx('privacy')){case 0:return [r.id,mask(r.name)].filter(Boolean).join(' · ');case 1:return r.id;case 2:return [r.id,r.name].filter(Boolean).join(' · ');default:return [r.id,r.name,r.g,...r.data].filter((x,i)=>document.querySelectorAll('.column')[i]?.checked&&x).join(' · ')||'—'}
}
function status(o,r){if(o&&Draw.orderOnly(cur.pre))return '순번 '+(o.groupOrder||o.order);return r.x?'× 제외':!o?'– 미선정':o.rank?'◇ 예비 '+o.rank:'✓ 본선정'}
function group(o,r){return o?.g||((idx('privacy')===2)?r.g:'')}
function displayed(){
 let f=idx('filter'),a=cur.out.filter(o=>!f||(f===1?!o.rank:o.rank))
 if(f>=3){a=[];let s=new Set(cur.out.map(o=>o.i));cur.pre.rows.forEach((r,i)=>{if(!s.has(i)&&(f===4?!!r.x:!r.x))a.push({i})})}
 let k=idx('sort'),c=new Intl.Collator('ko',{numeric:true})
 if(k){let key=o=>{let r=cur.pre.rows[o.i];return k===1?r.id:k===2?r.name:o.g||r.g};a.sort((x,y)=>c.compare(key(x),key(y)))}
 return a
}
const pubHead=['순서','대상','구분','결과']
function pub(o){let r=cur.pre.rows[o.i];return [o.groupOrder||o.order||'',label(r),group(o,r),status(o.order?o:null,r)]}
function render(){
 if(!cur)return
 ledgerResult(cur)
 let {pre:p,time,id,hash,before}=cur,N=p.rows.filter(r=>!r.x).length
 html('meta','<h3 style="margin-top:18px">'+E(p.title)+'　<span class="tag">'+(p.round||p.no)+'회</span></h3><div class="hint">'+E([stamp(time)+' KST',p.method,p.action,'전체 '+p.rows.length,'제외 '+(p.rows.length-N),'유효 '+N,(Draw.orderOnly(p)?'배정 ':'본선정 ')+p.a,'예비 '+p.b].join('　'))+'</div><details><summary>회차 정보 · 검증값</summary>'+E([p.reason,id,'이전 관련 회차 '+p.parent,'추첨 전 '+before,'추첨 후 '+hash].join(' / '))+'</details>')
 let a=displayed(),s=a.slice(page*30,page*30+30).map(pub),k=idx('view')
 html('list',(k===0?'<div class="scroll">'+table(pubHead,s)+'</div>':k===1?'<div class="cards">'+s.map(r=>'<div><small>'+E(r[0]+' '+r[2])+'</small><strong>'+E(r[1])+'</strong>'+E(r[3])+'</div>').join('')+'</div>':'<p>'+E(a.slice(page*30,page*30+30).map(o=>cur.pre.rows[o.i].id).join(', '))+'</p>')+pager(page,a.length,'page','render()'))
}
function save(blob,name){let a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name.replace(/[\\/:*?"<>|]/g,'_');a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)}
function filename(t){return cur.pre.title+'_'+t+'_'+new Date(Date.parse(cur.time)+32400000).toISOString().slice(0,19).replace(/[-:]/g,'').replace('T','_')}
function workbook(sheets,name){
 try{let w=u.book_new()
 for(let [title,a] of sheets){let ws=u.aoa_to_sheet(a.map(r=>r.map(Papers.clean)));ws['!cols']=a[0].map((x,i)=>({wch:Math.min(58,Math.max(14,...a.slice(0,80).map(r=>String(r[i]??'').length*1.8+3)))}));u.book_append_sheet(w,ws,title)}
 save(new Blob([XLSX.write(w,{type:'array',bookType:'xlsx',compression:true})]),name+'.xlsx')
 }catch(e){alert('엑셀 생성 실패 · 데이터 크기와 메모리를 확인하세요. '+e.message)}
}
function template(){workbook([['대상 명단',[['접수번호','성명','그룹','소속','제외 여부','공개번호']]],['작성 안내',[['항목','작성 방법'],['공개번호','이름·연락처 대신 전달한 전용 번호'],['접수번호','중복되지 않는 문자 형식으로 입력'],['제외 여부','제외 또는 Y 입력'],['그룹','분야·지역 등 입력']]]],'추첨대상_입력양식')}
function book(internal){
 if(!internal)return downloadIssue('xlsx')
 if(!confirm('개인정보를 포함하는 내부용 사본을 저장할까요?'))return
 let {pre:p,out,time,id,hash,before}=cur,k=idx('kind'),map=new Map(out.map(o=>[o.i,o])),header=[...(p.headers.length?['추첨 식별번호',...p.headers]:['번호','명칭','그룹']),'발표용 코드','그룹 내 순번','선정 여부','추첨 순서','예비순위','제외 여부','제외 사유','추첨 일시','배정']
 let all=p.rows.map((r,i)=>{let o=map.get(i);return [...(p.headers.length?[r.id,...p.headers.map((_,j)=>r.data[j]||'')]:[r.id,r.name,r.g]),r.code||'',o?.groupOrder||'',status(o,r),o?.order||'',o?.rank||'',r.x?'Y':'N',r.x,stamp(time),o?.g||'']})
 let s=[['추첨 개요',[['항목','내용'],['발급',p.mock?'모의 추첨 · 실제 선발 효력 없음':'내부용'],['제목',p.title],['회차',p.round||p.no],['기관',p.org||''],['사업',p.project||''],['내부 정보',json(p.internal||{})],['방식',p.method],['추첨 일시',stamp(time)],['고유번호',id],['전체',all.length],['제외',p.rows.filter(r=>r.x).length],['본선정',p.a],['예비',p.b],['추첨 전',before],['추첨 후',hash]]],['본선정 명단',[header,...out.filter(o=>!o.rank).map(o=>all[o.i])]],['예비선정 명단',[header,...out.filter(o=>o.rank).map(o=>all[o.i])]],['전체 대상 명단',[header,...all]],['제외 대상 명단',[header,...all.filter((_,i)=>p.rows[i].x)]],['추첨 이력',[['회차','제목','일시','방식','처리','사유','고유번호','해시'],...log.filter(l=>Draw.matchProject(p,l.pre)).map(l=>[l.pre.no,l.pre.title,stamp(l.time),l.pre.method,l.pre.action,l.pre.reason,l.id,l.hash])]]]
 if(k===4){let bins=new Map();out.forEach(o=>{let g=o.g||p.rows[o.i].g||'전체';if(!bins.has(g))bins.set(g,[['그룹',...header]]);bins.get(g).push([g,...all[o.i]])});s=bins.size<=100?[...bins.values()].map((r,i)=>['그룹 '+(i+1),r]):[['그룹 명단',[['그룹',...header],...[...bins.values()].flatMap(a=>a.slice(1))]]]}
 if(Draw.orderOnly(p)&&k!==4){s[1][0]='순번 배정 명단';s[0][1].forEach(r=>{if(r[0]==='본선정')r[0]='배정'})}
 if(p.mock)s.forEach(pair=>{pair[1][0]=[...pair[1][0],'모의 추첨 · 실제 선발 효력 없음']})
 workbook(k&&k<4?[s[k]]:s,(p.mock?'모의_':'')+filename(k?v('kind'):'추첨결과'))
}
async function verify(a){
 check(Array.isArray(a)&&a.length,'기록 형식이 올바르지 않습니다.')
 for(let i=0;i<a.length;i++){let {hash:h,...r}=a[i],p=r.pre;check(p.no===i+1&&Number.isInteger(p.a)&&Number.isInteger(p.b)&&p.prev===(a[i-1]?.hash||'')&&await hash(inputOf(p))===r.before&&await hash(r)===h,'제'+(i+1)+'회 해시 불일치 · 불러오기를 중단했습니다.')
 check(Array.isArray(p.rows)&&p.rows.length<=100000&&r.out.length===p.a+p.b&&new Set(r.out.map(o=>o.i)).size===r.out.length&&r.out.every(o=>Number.isInteger(o.i)&&p.rows[o.i]&&!p.rows[o.i].x),'선정 기록이 올바르지 않습니다.')}
 return true
}
document.querySelector('main').addEventListener('input',e=>{
 let id=e.target.id
 if(wait||e.target.type==='file')return
 if(['capacities','preferenceMode','method'].includes(id))$('preferenceConfirm').checked=false
 if(['project','org','round'].includes(id))$('ledgerConfirm').checked=false
 if(['vaultPass','query','preflight','dataCheck','dual','reasonCode'].includes(id))return
 if(['privacy','view','sort','filter'].includes(id)||e.target.className==='column'){page=0;fields();render();return}
 if(['kind','duration','sound','auto','reveal'].includes(id))return
 if(['start','total'].includes(id))$('end').value=+v('start') + +v('total')-1
 if(id==='end')$('total').value=+v('end')-v('start')+1
 if(id==='method'){qmap.clear();return special();}if(['start','end','prefix','suffix','pad','dedup'].includes(id))manual.clear()
 if(['sheet','names','paste'].includes(id))return loadRaw()
 if(id==='head'){manual.clear(); $('first').value=+v('head')+1;return mapCols()}
 if(id==='first'||id.startsWith('col')){manual.clear();qmap.clear()}
 if(/^q[ab]\d+$/.test(id)){let i=id.slice(2);qmap.set(groups[i],[v('qa'+i)===''?NaN:+v('qa'+i),v('qb'+i)===''?NaN:+v('qb'+i)]);return update(true)}
 update()
})
window.onbeforeunload=e=>{if(dirty){e.preventDefault();e.returnValue=''}}

// The working roster and the independently closed register remain on this device.
let closeLedger=null,ledgerFailure='',differences=[]
function clearLedger(){
 closeLedger=null;ledgerFailure='';$('ledgerFile').value='';$('ledgerConfirm').checked=false;update()
}
$('ledgerFile').onchange=async e=>{
 const file=e.target.files[0]
 if(!file||wait||loading)return
 loading=true;document.querySelector('main').inert=true
 closeLedger=null;ledgerFailure='';$('ledgerConfirm').checked=false
 try{
  const w=await read(file)
  closeLedger=DrawLedger.readLedger(parseSheet(w.Sheets[w.SheetNames[0]]),w.sourceDigest)
 }catch(err){ledgerFailure=err.message}
 finally{loading=false;document.querySelector('main').inert=false;update()}
}
function ledgerTemplate(){
 workbook([['접수 마감본',[['접수번호','상태','사유']]],['안내',[['항목','작성 방법'],['접수번호','문자 형식으로 입력하고 같은 번호를 두 번 사용하지 않습니다.'],['상태','유효, 중복, 자격 제외, 철회 중 하나'],['사유','유효 외에는 반드시 240자 이내로 근거를 적으세요.']]]],'접수원장_양식')
}
function saveDifferences(){
 if(differences.length&&confirm('접수번호가 포함된 차이 목록을 내부용으로 저장할까요?'))workbook([['차이 목록',[['접수번호 또는 위치','확인 사항'],...differences]]],'내부_원장대조_차이목록')
}
function ledgerReset(){
 differences=[];show('ledgerDiff',false)
 put('ledgerBadge',closeLedger||ledgerFailure?'확인 필요':'미대조')
 put('ledgerStatus',ledgerFailure||(closeLedger?'작업 명부와 번호 열을 확인하세요.':''))
 show('preferenceFields',!!v('preferenceMode'))
}
function reconcile(){
 check(!ledgerFailure,ledgerFailure+' 원장을 다시 선택하거나 해제하세요.')
 if(!closeLedger)return null
 check(mapped()&&idx('col0')>0,'원장 대조에는 작업 명부의 접수번호 열이 필요합니다.')
 check(!idx('dedup'),'원장을 대조할 때는 동일 명칭을 모두 유지하세요.')
 check(tab!==2||closeLedger.digest!==wb?.sourceDigest,'작업 명부와 별도로 확정한 원장을 사용하세요.')
 const result=DrawLedger.compare(closeLedger.entries,rows)
 differences=result.differences
 const report={...closeLedger,counts:result.counts}
 show('ledgerDiff',differences.length>0)
 put('ledgerBadge',differences.length?'차이 '+differences.length+'건':'목록 일치')
 put('ledgerStatus',differences.length?'확인할 사항 '+differences.length+'건 · '+differences.slice(0,3).map(d=>d.join(' · ')).join(' / '):DrawLedger.summary({ledger:report})+' · 파일 검증값 '+report.digest)
 check(!differences.length,'접수 원장 대조에서 확인할 사항이 있습니다. 차이 목록을 내려받아 수정하세요.')
 check(ck('ledgerConfirm'),'별도로 확정한 접수 원장과 공고를 확인하세요.')
 return report
}
function ledgerResult(r){
 const p=r.pre
 show('ledgerOutput',!!(p.ledger||p.preference))
 put('ledgerNote',DrawLedger.summary(p))
 show('ledgerBook',!!p.ledger)
 show('recheckLedger',!!DrawLedger.summaryData(p))
 show('receiptIssue',!!(DrawLedger.summaryData(p)&&liveRecord(r)&&currentIssue(r)?.proof))
 show('preferenceBook',!!p.preference)
}
function saveLedgerBook(){
 try{
  const p=cur.pre
  check(p.ledger,'접수 원장 대조 이력이 없습니다.')
  if(!confirm('접수번호와 제외 사유가 포함된 내부 자료를 저장할까요?'))return
  const base=new Map(p.ledger.entries.map(([id,state,why])=>[id,[state,why]]))
  const restored=new Map(p.restores||[])
  const data=p.rows.map(r=>[r.id,...(base.get(r.id)||['원장에 없음','']),r.x?'제외':'포함',r.x,restored.get(r.id)||''])
  workbook([['대조 개요',[['항목','확인 내용'],['사업 ID',p.project],['회차',p.round],['원장 SHA-256',p.ledger.digest],['입력 봉인값',cur.before],['대조 범위',DrawLedger.summary(p)]]],
   ['원장과 명부',[['접수번호','원장 상태','원장 근거','현재 추첨 대상','제외 사유','복원 사유'],...data]]],filename('내부_원장대조'))
 }catch(e){errorBox(e)}
}
async function checkIssuedLedger(r){
 const a=currentIssue(r)
 check(liveRecord(r)&&a?.proof,'인증서가 발급된 회차에서 확인하세요.')
 await Draw.replay(r,findRec(r.pre.parent))
 DrawLedger.validate(r.pre)
 const register=await registerSummary(r.pre)
 if(register)check(r.pre.guard?.register===await DrawRules.digest(['00DRAW/close/v1',register.commitment,register.total,register.eligible,register.duplicate,register.excluded,register.withdrawn]),'마감 원장과 공개 대조 기록이 일치하지 않습니다.')
 const cfg=serverConfig||await bridge('config')
 check(a.manifest.seal===r.before&&a.manifest.code===r.server.code&&a.manifest.id===r.server.id&&
   await DrawTrust.check(r.server,cfg)&&await DrawTrust.signed({...a.proof,manifest:a.manifest},cfg)&&
   await checkStatus(a.manifest)==='현재 등록본','최신 발급본과 회차 정보를 확인하세요.')
}
function verifyLedgerFile(){
 const r=cur
 dialog('마감 원본 재확인','<p>접수기관에서 별도로 받은 원장 파일을 선택하세요. 현재 발급 상태와 명부의 봉인값을 확인하고 이 기기에서 원장을 대조합니다.</p>'+
  '<label>마감 원본 파일<input type="file" id="ledgerOriginal" accept=".xlsx,.xls,.csv"></label>'+
  '<p id="ledgerVerdict" role="status">선택 전 · 미확인</p><small>파일 일치 여부만 확인합니다. 원장의 발급 주체와 자격 심사 결과는 기관 기록으로 별도 확인하세요.</small>')
 const input=$('ledgerOriginal'),status=$('ledgerVerdict')
 input.onchange=async()=>{
  const file=input.files[0]
  if(!file)return
  input.disabled=true
  status.textContent='확인 중'
  try{
   const w=await read(file)
   await checkIssuedLedger(r)
   const fresh=DrawLedger.readLedger(parseSheet(w.Sheets[w.SheetNames[0]]),w.sourceDigest)
   const {differences}=DrawLedger.compare(fresh.entries,r.pre.rows)
   status.textContent=w.sourceDigest===r.pre.ledger.digest&&Draw.same(fresh.entries,r.pre.ledger.entries)&&!differences.length?
    '원본 파일과 항목 일치 · '+DrawLedger.summary(r.pre):
    '원본 파일 또는 항목 불일치 · 작업 명부의 접수번호·포함 여부 차이 '+differences.length+'건'
  }catch(e){status.textContent='확인 보류 · '+e.message}
  finally{input.disabled=false;input.value=''}
 }
}
async function saveAllocation(){
 const r=cur,p=r.pre
 try{
  if(!confirm('접수번호와 지망이 포함된 내부용 배정표를 저장할까요?'))return
  await checkIssuedLedger(r)
  const assigned=DrawLedger.assign(p,r.out),used=new Map()
  for(const [,,label,k] of assigned)if(k)used.set(label,(used.get(label)||0)+1)
  const totals=p.preference.capacities.map(([label,capacity])=>[label,capacity,used.get(label)||0,capacity-(used.get(label)||0)])
  check(r===cur,'회차가 바뀌었습니다. 다시 선택하세요.')
  workbook([['배정 기준',[['항목','내용'],['범위','내부 배정표 · 인증서는 전체 추첨 순서만 증명'],['사업 ID',p.project],['회차',p.round],['입력 봉인값',r.before],['공고 기준',p.preference.mode==='rank'?'순번 우선':'지망 우선'],['미배정',assigned.filter(row=>!row[3]).length]]],
   ['정원',[['모집명','정원','배정','공석'],...totals]],['지망 배정',[['전체 순번','접수번호','배정 결과','배정 지망 순위','신청 순서'],...assigned]]],filename('내부_지망배정'))
 }catch(e){errorBox(e)}
}
function singleReceipt(){
 const r=cur
 dialog('개인별 포함 확인서','<p>기관의 접수 채널에서 본인 확인을 마친 신청자에게 한 건씩 전달하세요. 파일에는 공개번호와 추첨 포함 증명이 들어갑니다.</p>'+
  '<label>본인 확인을 마친 접수번호<input id="privateKeyInput" autocomplete="off"></label>'+
  '<label><input type="checkbox" id="identityChecked"> 신청자 본인과 전달 경로를 확인했습니다.</label>'+
  '<p class="hint">제외 사유와 자격은 기관에서 별도 안내하세요. 이 확인서로 신청자 신원을 증명할 수 없습니다.</p><button id="createReceipt" class="primary">대상 확인 후 저장</button>')
 const button=$('createReceipt'),field=$('privateKeyInput'),checked=$('identityChecked')
 field.oninput=()=>{checked.checked=false;$('dialogError')?.remove()}
 button.onclick=async()=>{
  button.disabled=true
  try{
   const key=field.value.trim()
   check(key&&checked.checked,'접수번호를 입력하고 본인 확인을 마치세요.')
   await checkIssuedLedger(r)
   const data=await DrawLedger.receipt(r,key)
   check($('dlg').open&&button.isConnected&&checked.checked&&field.value.trim()===key&&r===cur,'입력값 또는 회차가 바뀌었습니다.')
   if(!confirm('접수번호 '+key+'의 공개번호 '+data.ticket+' 포함 확인서를 저장할까요?'))return
   save(new Blob([json(data)],{type:'application/json'}),'00DRAW-'+data.code+'-inclusion.json')
   $('dlg').close()
  }catch(e){if(button.isConnected)errorBox(e)}
  finally{button.disabled=false;checked.checked=false}
 }
}
