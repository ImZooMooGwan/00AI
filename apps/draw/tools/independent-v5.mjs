// Standalone public proof reader. No DRAW application, production verifier or issuer imports.
import {createCipheriv,createHash,createPublicKey,verify} from 'node:crypto';
import {readFileSync,statSync} from 'node:fs';
import {parseArgs} from 'node:util';
import {pathToFileURL} from 'node:url';
import {verifyQuicknetSignature} from './noble-bls12-381.mjs';

const REGISTRY='https://draw-verify.hayahoyeho.chatgpt.site';
const QUICKNET='52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971';
const QUICKNET_KEY='83cf0f2896adee7eb8b5f01fcad3912212c437e0073e911fb90022d3e760183c8c4b450b6a0a6c3ac6a5776a2d1064510d1fec758c921cc22b0e17e63aaf4bcb5ed66304de9cf809bd274ca73bab4af5a6e9c76a4bc09e76eae8991ef5ece45a';
const GENESIS=1692803367000,PERIOD=3000;
const methodList=['일반 · 본선정 및 예비선정','그룹별 선정','순서 배정','팀 편성','등급별 추첨','그룹별 순번 배정','전체 잔여 대상 추가 선정'];
const actions=['신규 추첨','후속 추첨','전체 재추첨','추가 추첨','무작위 대체','예비순위 승계'];
const succession=actions[5],replace=actions[4];
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const wire=value=>JSON.stringify(value,(_key,v)=>
  v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a===b?0:(a<b?-1:1))):v);
export const digest=x=>hash(wire(x));
const isHash=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const count=x=>Number.isSafeInteger(x)&&x>=0&&x<=100000;
const iso=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
function requireThat(valid,reason){if(!valid)throw new Error(reason)}
function compare(a,b,reason){requireThat(wire(a)===wire(b),reason)}
export function base64(s){
  requireThat(typeof s==='string'&&s.length<=128&&Buffer.from(s,'base64').toString('base64')===s,'서명 또는 공개키 인코딩 오류');
  return Buffer.from(s,'base64');
}
export function key(encoded){
  const der=base64(encoded),pub=createPublicKey({key:der,type:'spki',format:'der'});
  requireThat(pub.asymmetricKeyType==='ed25519'&&pub.export({type:'spki',format:'der'}).equals(der),'발급 공개키 형식 오류');
  return {id:hash(der).slice(0,24),pub};
}
function trusted(config){
  requireThat(Array.isArray(config?.issuerKeys)&&config.issuerKeys.length,'기관에서 따로 받은 발급 공개키가 필요합니다.');
  const map=new Map();
  for(const encoded of config.issuerKeys){const {id,pub}=key(encoded);map.set(id,pub)}
  return map;
}
function signed(box,pins,kind='data'){
  const pub=pins.get(box?.keyId);
  requireThat(pub&&box[kind]&&verify(null,Buffer.from(wire(box[kind])),pub,base64(box.signature)),'등록되지 않은 공개키 또는 잘못된 서명');
  return box[kind];
}

// BLS short signatures for drand quicknet. The message is SHA256(uint64be(round)).
function verifyBeacon(d,receipt){
  const b=d.beacon;
  requireThat(b?.round===receipt.beaconRound&&b.chainHash===receipt.chainHash&&iso(receipt.registered)&&iso(receipt.release),'예약 난수 회차 불일치');
  if(d.action===succession){
    compare(b,{chainHash:'ordered',round:0,randomness:''},'순번 승계에는 난수를 사용할 수 없습니다.');
    requireThat(receipt.registered===receipt.release,'승계 시각 불일치');
    return;
  }
  requireThat(b.chainHash===QUICKNET&&Number.isSafeInteger(b.round)&&b.round>0&&
    typeof b.signature==='string'&&/^[a-f0-9]{96}$/.test(b.signature),'quicknet 증거 형식 오류');
  const published=GENESIS+(b.round-1)*PERIOD;
  const registered=Date.parse(receipt.registered);
  requireThat(registered<published&&Date.parse(receipt.release)===published&&
    b.round===Math.floor((registered-GENESIS)/PERIOD)+5,'예약 시각 오류');
  const round=Buffer.alloc(8);round.writeBigUInt64BE(BigInt(b.round));
  const message=createHash('sha256').update(round).digest();
  requireThat(hash(Buffer.from(b.signature,'hex'))===b.randomness&&
    verifyQuicknetSignature(b.signature,message,QUICKNET_KEY,{DST:'BLS_SIG_BLS12381G1_XMD:SHA-256_SSWU_RO_NUL_'}),'공개 난수 서명 불일치');
}

// Inverse lookup on only the selected prefix. A single stream spans all groups.
function replay(seed,groups){
  const stream=createCipheriv('aes-256-ctr',Buffer.from(seed,'hex'),Buffer.alloc(16));
  let block=Buffer.alloc(0),offset=0;
  function bounded(n){
    const end=Math.trunc(0x100000000/n)*n;
    for(;;){
      if(offset===block.length){block=stream.update(Buffer.alloc(1024));offset=0}
      const x=block.readUInt32BE(offset);offset+=4;
      if(x<end)return x%n;
    }
  }
  return groups.map(([size,k])=>{
    const result=[],pending=new Map();
    for(let slot=0;slot<k;slot++){
      const index=slot+bounded(size-slot);
      result.push(pending.get(index)??index);
      if(slot!==index)pending.set(index,pending.get(slot)??slot);
      pending.delete(slot);
    }
    return result;
  });
}

function signedSnapshot(d,pins){
  const {id,code,status,number,seal,action,groups,org,project,round,title,disclosure,issues,timeline}=d;
  requireThat(d.mock===false&&['issued','revoked'].includes(status)&&/^[A-F0-9]{18}$/.test(code)&&
    /^[a-f0-9-]{36}$/.test(id)&&d.url===REGISTRY+'/verify/'+code&&isHash(seal)&&
    Number.isSafeInteger(round)&&round>0&&methodList.includes(disclosure.method)&&actions.includes(action),'정식 발급 또는 취소된 증거가 아닙니다.');
  requireThat(Array.isArray(groups)&&groups.length>0&&groups.length<=500&&
    groups.every(g=>Array.isArray(g)&&g.length===2&&g.every(count)&&g[0]>=g[1])&&
    groups.reduce((total,g)=>total+g[0],0)<=100000,'모집 단위 수 오류');
  const plan={action,groups,org,project,round,seal,title,disclosure};
  const snapshot=signed(d.statusProof,pins);
  requireThat(iso(snapshot.time)&&Array.isArray(timeline)&&Array.isArray(issues),'발급 상태 누락');
  compare(snapshot,{id,code,status,number:number||'',time:snapshot.time,timeline,planHash:digest(plan),
    versions:issues.map(x=>digest(x.manifest))},'상태·계획·발급 이력 불일치');
  requireThat(timeline.every(e=>iso(e.at))&&timeline.at(-1)?.kind===(status==='revoked'?'revoked':issues.length===1?'issued':'corrected'),'회차 상태 이력 불일치');
  if(!issues.length){
    requireThat(status==='revoked'&&!number&&!d.publicResult,'발급 증명 누락');
    return snapshot;
  }
  const approval=timeline.filter(e=>e.kind==='approved');
  requireThat(approval.length===1&&approval[0].approvalMode===d.approvalMode&&['self','designated'].includes(d.approvalMode),'승인 방식 불일치');
  const receipt=signed(d.receipt,pins),result=signed(d.result,pins);
  for(const [k,v] of Object.entries({...plan,id,code,url:d.url,mock:false,algorithm:'selection-v2'})){
    compare(receipt[k],v,'회차 승인 정보 불일치');
  }
  verifyBeacon(d,receipt);
  const seed=digest(['draw-v2',id,seal,groups,d.beacon.chainHash,d.beacon.round,d.beacon.randomness]);
  requireThat(d.seed===seed&&iso(d.time),'결과 시드 또는 시각 오류');
  const selected=replay(seed,groups);
  compare(selected,d.indices,'독립 계산한 추첨 위치 불일치');
  compare(result,{id,receiptHash:digest(receipt),indicesHash:digest(selected),beaconHash:digest(d.beacon),time:d.time,seed},'서명된 선정 기록 불일치');
  requireThat(d.publicResult&&d.publicHash===digest(d.publicResult)&&d.version===issues.length,'공개 결과 또는 발급 차수 오류');
  let prior=null;
  for(const [idx,issued] of issues.entries()){
    const m=signed(issued,pins,'manifest');
    const expected='RS-'+d.time.slice(0,10).replaceAll('-','')+'-'+id.replaceAll('-','').slice(0,12).toUpperCase()+'-V'+(idx+1);
    requireThat(m.id===id&&m.code===code&&m.number===expected&&m.previous===prior&&m.mock===false&&
      m.version===idx+1&&m.seal===seal&&m.publicHash===d.publicHash&&m.indicesHash===result.indicesHash&&
      iso(m.issued)&&iso(m.registered),'발급 차수 또는 파일 명세 연결 오류');
    for(const ext of ['pdf','xlsx']){
      requireThat(m[ext+'Name']===expected+'.'+ext&&isHash(m[ext])&&Number.isSafeInteger(m[ext+'Bytes'])&&m[ext+'Bytes']>0,'발급 파일 정보 오류');
    }
    prior=m.number;
  }
  requireThat(number===prior,'최신 기록과 발급번호 불일치');
  return snapshot;
}

function checkLayout(d,p){
  const r=d.publicResult,l=p?.layout;
  requireThat(l?.policy&&isHash(p.roster)&&isHash(p.config)&&digest(['00DRAW/v3',p.roster,p.config,digest(l)])===d.seal,'명부·조건·배치 봉인값 불일치');
  requireThat(!l.policy.dual||d.approvalMode==='designated','분리 승인 누락');
  const x=d.disclosure;
  compare([r.summary,r.orderOnly,r.method],[x.summary,x.orderOnly,x.method],'공개 범위 불일치');
  compare([r.counts,r.groups],[l.counts,l.groups],'공개 인원 불일치');
  requireThat(Array.isArray(l.counts)&&l.counts.length===6&&l.counts.every(count)&&Array.isArray(l.groups)&&l.groups.length&&
    l.groups.every(g=>Array.isArray(g)&&g.length===4&&typeof g[0]==='string'&&g.slice(1).every(count)&&g[1]>=g[2]+g[3]),'유형별 집계 오류');
  const [total,excluded,eligible,main,reserve,remainder]=l.counts;
  requireThat(total===excluded+eligible&&eligible===main+reserve+remainder&&
    [eligible,main,reserve].every((n,i)=>n===l.groups.reduce((a,g)=>a+g[i+1],0)),'합계 불일치');
  requireThat(l.slots.length===d.groups.length&&l.slots.every((a,i)=>a.length===d.groups[i][0]&&a.every(isHash))&&
    new Set(l.slots.flat()).size===l.slots.flat().length,'공개번호 봉인 목록 오류');
  requireThat(Array.isArray(p.reveals)&&p.reveals.every(isHash)&&r.rows.length===p.reveals.length&&
    r.rows.length===(r.summary?0:main+reserve),'공개번호 대조 자료 누락');
  requireThat(new Set(l.groups.map(g=>g[0])).size===l.groups.length,'모집유형 중복');
  const expectedOrder=r.method==='순서 배정'||r.method==='그룹별 순번 배정';
  const heading=r.method==='팀 편성'?'팀':r.method==='등급별 추첨'?'등급':'모집유형';
  requireThat(r.orderOnly===expectedOrder&&(!expectedOrder||reserve===0),'순번·선정 방식 불일치');
  compare(r.heads,expectedOrder?['모집유형',r.method==='순서 배정'?'순번':'유형 내 순번','공개번호']:
    [heading,'구분','순번 / 예비순위','공개번호'],'표 머리글 불일치');
  const codes=r.rows.map(row=>row.at(-1));
  requireThat(new Set(codes).size===codes.length&&codes.every(c=>typeof c==='string'&&c.length>0),'공개번호 중복');
  if(d.action!==succession&&d.action!==replace){
    requireThat(l.removed===-1,'일반 추첨에 승계 정보가 있습니다.');
    compare(d.groups,l.groups.map(([,n,a,b])=>[n,a+b]),'선발·예비 수 불일치');
  }else{
    requireThat(count(l.removed)&&d.groups.length===1&&d.groups[0][1]===(d.action===succession?0:1),'대체 추첨 인원 오류');
  }
  if(l.move){
    const [from,to,initialMain,initialReserve,movedMain,movedReserve]=l.move;
    requireThat(l.move.length===6&&l.move.every(count)&&from!==to&&l.groups[from]&&l.groups[to]&&
     d.action!==succession&&d.action!==replace,'정원 이월 형식 오류');
    const [,n,m,b]=l.groups[from];
    compare([m,b,movedMain,movedReserve],[Math.min(n,initialMain),Math.min(Math.max(0,n-initialMain),initialReserve),initialMain-m,initialReserve-b],'최초 정원 이월 오류');
    requireThat(l.groups[to][2]>=movedMain&&l.groups[to][3]>=movedReserve,'일반 정원 이월 오류');
  }
  return l;
}

function tickets(record,layout){
  return record.indices.flatMap((draw,g)=>draw.map(i=>layout.slots[g][i]));
}
function firstRound(d,p){
  const l=p.layout,r=d.publicResult;
  const selected=tickets(d,l);
  requireThat(selected.length===r.counts[3]+r.counts[4],'당첨 인원 오류');
  if(r.summary)return 'summary';
  const labels=[];
  if(['팀 편성','등급별 추첨'].includes(r.method)){
    for(const [name,n] of l.teams){
      requireThat(count(n)&&n>0&&n+labels.length<=selected.length,'팀 정원 오류');
      for(let k=1;k<=n;k++)labels.push([name,r.method==='팀 편성'?'편성':'배정',k]);
    }
  }else{
    for(const [name,,n,q] of l.groups){
      for(let k=1;k<=n;k++)labels.push(r.orderOnly?[name,k]:[name,'본선정',k]);
      for(let k=1;k<=q;k++)labels.push([name,'예비',k]);
    }
  }
  compare(r.rows.map(row=>row.slice(0,-1)),labels,'유형 또는 공개 순위가 다릅니다.');
  const opened=r.rows.map((row,i)=>digest(['00DRAW/code',p.reveals[i],row.at(-1)]));
  compare(selected,opened,'독립 재현한 당첨자와 공개번호가 일치하지 않습니다.');
  return 'full';
}

function checkQueuePolicy(l,d){
  const v=l.policy.vacancy;
  if(!v)return;
  requireThat(l.policy.managed&&l.policy.dual&&d.approvalMode==='designated'&&
    (d.action===succession||(d.round===1&&d.action===actions[0]))&&
    ['transfer','hold','unfilled','renotice'].includes(v.mode)&&count(v.from)&&count(v.to)&&
    v.from!==v.to&&count(v.hours)&&v.hours>0&&v.hours<=8760,'공고에 없는 승계 기준입니다.');
  if(v.mode==='transfer')requireThat(d.disclosure.method===methodList[1]&&l.groups[v.from]&&l.groups[v.to],'모집유형 전환 규칙 오류');
  if(d.action===succession)requireThat(l.vacancy,'사전 승인된 승계 이력을 확인할 수 없습니다.');
}

function changedRound(d,p,prior,priorProof){
  const l=p.layout,r=d.publicResult,old=prior.publicResult;
  requireThat(prior.status==='issued'&&!r.orderOnly,'승계할 회차가 유효하지 않습니다.');
  const rule=l.policy.vacancy,v=l.vacancy;
  let rows=old.rows;
  if(rule){
    const before=checkLayout(prior,priorProof);
    checkQueuePolicy(before,prior);
    compare(rule,before.policy.vacancy,'사전 승계 규칙 변경');
    compare(d.disclosure,prior.disclosure,'승계 공개 범위 변경');
    if(before.removed===-1)firstRound(prior,priorProof);
    const earliest=Date.parse(prior.issues[0].manifest.registered||prior.time)+rule.hours*3600000;
    const end=Date.parse(d.receipt.data.registered);
    requireThat(Array.isArray(v.skipped)&&v.skipped.every(count)&&count(v.promoted)&&isHash(v.reasonHash)&&
      v.deadlines.length===v.skipped.length+1&&v.deadlines.every(t=>t===0||(Number.isSafeInteger(t)&&t>=earliest&&t<=end)),'유효한 승계 사유와 응답 기한이 필요합니다.');
    if(r.summary){
      const order=before.vacancy?.order??tickets(prior,before);
      rows=[];
      for(const [name,,n,q] of old.groups){
        for(let k=0;k<n+q;k++)rows.push([name,k<n?'본선정':'예비',k<n?k+1:k-n+1,order[rows.length]]);
      }
      requireThat(order.length===rows.length&&order.every(isHash)&&new Set(order).size===order.length,'요약 순위 증거 불일치');
    }
  }else{
    requireThat(!v,'사전 승계 조건 누락');
    if(r.summary)return 'summary';
    requireThat(!old.summary,'이전 공개 순번이 없습니다.');
  }
  const removed=rows[l.removed];
  requireThat(removed&&removed[1]!=='예비','취소할 본선정자 누락');
  const expected=rows.map(row=>row.slice());
  if(d.action===replace){
    const code=r.rows[l.removed][3];
    requireThat(!rows.some(row=>row[3]===code),'기존 선정자의 중복 대체');
    compare(digest(['00DRAW/code',p.reveals[l.removed],code]),tickets(d,l)[0],'대체 번호 불일치');
    expected[l.removed][3]=code;
    compare(expected,r.rows,'대체 순위 불일치');
    return 'replacement';
  }
  const source=removed[0];
  const queues=[source];
  if(rule?.mode==='transfer'&&old.groups[rule.from][0]===source)queues.push(old.groups[rule.to][0]);
  const line=queues.flatMap(g=>rows.map((row,i)=>({row,i})).filter(e=>e.row[0]===g&&e.row[1]==='예비')
    .sort((a,b)=>a.row[2]-b.row[2]).map(e=>e.i));
  const skipped=v?.skipped||[],picked=line[skipped.length];
  requireThat(count(picked)&&(!v||picked===v.promoted),'승계 대상자 누락 또는 순번 오류');
  compare(skipped,line.slice(0,skipped.length),'차례대로 제외된 대기자가 아닙니다.');
  const omit=new Set(skipped),target=rows[picked][0];
  if(source===target){expected[l.removed][3]=rows[picked][3];omit.add(picked)}
  else{expected[picked][1]='본선정';omit.add(l.removed)}
  const after=expected.filter((_,i)=>!omit.has(i)),ranks=new Map();
  for(const row of after){
    const tag=wire(row.slice(0,2)),next=(ranks.get(tag)||0)+1;
    row[2]=next;ranks.set(tag,next);
  }
  if(rule){
    const updated=old.groups.map(([name,n])=>[
      name,n-[l.removed,...skipped].filter(i=>rows[i][0]===name).length,
      ranks.get(wire([name,'본선정']))||0,ranks.get(wire([name,'예비']))||0
    ]);
    compare(l.groups,updated,'유형별 승계 건수 불일치');
    const [total,x,n,a,b,left]=old.counts,k=skipped.length+1;
    compare(l.counts,[total,x+k,n-k,a,b-k,left],'승계 이후 인원 불일치');
    compare(v.order,r.summary?after.map(row=>row[3]):[],'비공개 순번 증거 불일치');
  }
  if(!r.summary)compare(after,r.rows,'이전 순번과 승계 결과 불일치');
  return r.summary?'sealed-order':'linked';
}

// Exported API is synchronous and network-free. Never sources keys or endpoint URLs from the bundle.
export function verifyArchive(bundle,trust,{files={},number}={}){
  const {record:d,proof:p,previous,previousProof,signature}=bundle;
  const pins=trusted(trust);
  const status=signedSnapshot(d,pins);
  if(trust.expectedCode)requireThat(d.code===trust.expectedCode,'지정한 회차의 확인코드가 아닙니다.');
  if(trust.expectedProject)requireThat(d.project===trust.expectedProject,'지정 사업 불일치');
  requireThat(d.issues.length>0,'발급 전 취소된 회차입니다.');
  const l=checkLayout(d,p);
  checkQueuePolicy(l,d);
  if(l.policy.office||trust.expectedPublished){
    const office=l.policy.office;
    requireThat(office&&office.version===5&&l.policy.vacancy&&l.policy.dual&&l.policy.managed&&
      l.policy.requireLedger&&isHash(l.policy.noticeHash)&&isHash(office.published)&&!d.disclosure.groupsPublic&&
      (d.round>1||isHash(l.policy.register)),'공식 공고 조건 누락');
    if(trust.expectedPublished)requireThat(office.published===trust.expectedPublished,'기관이 공고한 공개 ID와 일치하지 않습니다.');
  }
  if(l.policy.key||trust.requireAgency){
    requireThat(l.policy.key&&trust.agencyKeys?.includes(l.policy.key),'승인기관 키를 별도 확인하세요.');
    const message=Buffer.from(['00DRAW/approve/v3',d.id,d.code,d.seal].join('|'));
    requireThat(verify(null,message,key(l.policy.key).pub,base64(signature)),'기관 승인 서명 불일치');
  }
  if(d.round>1){
    requireThat(previous&&l.policy.prior===previous.code&&previous.round===d.round-1&&
      d.org===previous.org&&d.project===previous.project,'서명된 직전 회차가 필요합니다.');
    signedSnapshot(previous,pins);
  }else requireThat(!l.policy.prior,'최초 회차 연결 오류');
  const scope=l.removed===-1?firstRound(d,p):changedRound(d,p,previous,previousProof);
  const doc=d.issues.find(entry=>entry.manifest.number===(number??d.number))?.manifest;
  requireThat(doc,'제출한 문서 번호가 이 회차의 발급 이력에 없습니다.');
  const matched=[];
  for(const ext of ['pdf','xlsx']){
    if(files[ext]===undefined)continue;
    requireThat(files[ext].byteLength===doc[ext+'Bytes']&&hash(files[ext])===doc[ext],ext+' 원본 불일치');
    matched.push(ext);
  }
  return {code:d.code,project:d.project,officeEvidence:l.policy.office?'separate-audit-required':'not-attested',number:doc.number,asOf:status.time,snapshot:d.status==='revoked'?'revoked':doc.number===d.number?'issued':'superseded',
    snapshotNumber:d.number,scope,matched,previousChecked:d.round>1,
    approvalKeyChecked:!!l.policy.key,beacon:d.action===succession?'ordered':'quicknet-bls',
    current:'not-checked'};
}

// Only send the already verified public code to the fixed issuer. No bundle, key, or filenames leave the device.
export async function verifyCurrent(bundle,trust,options={}){
  const report=verifyArchive(bundle,trust,options),d=bundle.record;
  requireThat(trust.issuerKeys.includes(trust.currentIssuer),'현재 상태를 서명하는 키가 필요합니다.');
  let latest;
  try{
    const response=await fetch(REGISTRY+'/api/record/'+d.code,{redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(8000)});
    requireThat(response.ok,'조회 실패');
    const bytes=await response.arrayBuffer();
    requireThat(bytes.byteLength<=32*1024*1024,'응답 크기 초과');
    latest=JSON.parse(Buffer.from(bytes).toString('utf8'));
  }catch{return {...report,current:'unavailable'}}
  const now=Date.now();
  const snapshot=signedSnapshot(latest,trusted(trust));
  requireThat(latest.statusProof.keyId===key(trust.currentIssuer).id,'현재 상태 서명키 불일치');
  requireThat(latest.id===d.id&&latest.code===d.code&&latest.seal===d.seal&&latest.publicHash===d.publicHash&&
    latest.version>=d.version&&Date.parse(snapshot.time)>=Date.parse(report.asOf)&&Math.abs(now-Date.parse(snapshot.time))<=300000&&
    (d.status!=='revoked'||latest.status==='revoked'),'조회 이력 또는 조회 시각 불일치');
  compare(snapshot.versions.slice(0,d.version),d.statusProof.data.versions,'기존 발급 이력이 바뀌었습니다.');
  compare(snapshot.timeline.slice(0,d.timeline.length),d.timeline,'기존 사건 이력이 바뀌었습니다.');
  return {...report,current:latest.status==='revoked'?'revoked':latest.number===report.number?'issued':'superseded',
    checkedAt:snapshot.time,currentNumber:latest.number};
}

export function read(file,limit=64){
  const stat=statSync(file);
  requireThat(stat.isFile()&&stat.size<=limit*1024*1024,'파일 크기 또는 종류 오류');
  return readFileSync(file);
}
async function main(){
  const {positionals,values}=parseArgs({allowPositionals:true,options:{
    live:{type:'boolean'},pdf:{type:'string'},xlsx:{type:'string'},number:{type:'string'},previous:{type:'string'}
  }});
  requireThat(positionals.length===2,'사용법 node independent-v5.mjs proof.json trust.json [--number 번호] [--pdf 파일] [--xlsx 파일] [--previous 직전proof.json] [--live]');
  const bundle=JSON.parse(read(positionals[0])),trust=JSON.parse(read(positionals[1],1));
  if(values.previous){
    const parent=JSON.parse(read(values.previous));
    if(bundle.previous)compare(parent.record.seal,bundle.previous.seal,'기존 회차와 추가 자료가 다릅니다.');
    bundle.previous??=parent.record;
    bundle.previousProof??=parent.proof;
  }
  const files={};
  for(const ext of ['pdf','xlsx'])if(values[ext])files[ext]=read(values[ext],512);
  const options={files,number:values.number};
  const report=values.live?await verifyCurrent(bundle,trust,options):verifyArchive(bundle,trust,options);
  const scopes={full:'위치·번호·순위 일치',summary:'요약 발급 · 개별 번호 미확인',linked:'직전 순위와 승계 일치',replacement:'대체 순번 일치','sealed-order':'비공개 순번 연결 일치 · 개인 신원 미확인'};
  const states={issued:'기록상 유효',superseded:'정정 전 문서',revoked:'취소됨',unavailable:'조회 불가','not-checked':'온라인 조회 안 함'};
  console.log(JSON.stringify({...report,재현:scopes[report.scope],기록시점:states[report.snapshot],현재효력:states[report.current],
    원본대조:report.matched.join(', ')||'원본 파일 미제출'},null,2));
  if(report.current==='unavailable')process.exitCode=2;
  if([report.snapshot,report.current].some(x=>['superseded','revoked'].includes(x)))process.exitCode=3;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  main().catch(e=>{console.error('판정 보류 ·',e instanceof SyntaxError?'입력 자료 형식 오류':e.message);process.exitCode=1});
}
