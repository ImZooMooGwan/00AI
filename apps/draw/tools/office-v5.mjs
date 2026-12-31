// Restricted agency evidence, never part of a public audit ZIP. This command performs no I/O over the network.
import {verify} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {base64,digest,key,read,verifyArchive} from './independent-v5.mjs';
const parse=x=>typeof x==='string'?JSON.parse(x):x;
const tag=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const same=(a,b)=>digest(a)===digest(b);
function check(pass,msg){if(!pass)throw new Error(msg)}
function getManifest(m){
  const {number,issued,pdf,xlsx,pdfBytes,xlsxBytes,pdfName,xlsxName}=m;
  return {number,issued,pdf,xlsx,pdfBytes,xlsxBytes,pdfName,xlsxName};
}
export function verifyOffice(internal,trust,archives=[]){
  const {registration:reg,events,evidence}=internal;
  const {ref,published}=reg;
  const office=parse(reg.office),vacancy=parse(reg.rules);
  const services=['AUTHORITY','CLOSE','ANCHOR',...(office.witness?['WITNESS']:[])];
  const keys=services.map(name=>trust.services[name]);
  check(tag(ref)&&tag(published)&&office.published===published&&office.version===5&&
    keys.every(Boolean)&&new Set(keys).size===keys.length&&office.keys===digest(keys),'등록 정보와 지정 공개키 구성이 일치하지 않습니다.');
  const gaps=new Set(),seen=new Set();
  const gap=(round,msg)=>gaps.add(round+' '+msg);
  function stamp(record,service,input){
    const doc=parse(record),x=doc.body;
    check(services.includes(service)&&x.service===service&&x.ok===true&&tag(x.hash)&&
      Number.isSafeInteger(x.at)&&Number.isSafeInteger(x.expires)&&x.expires>x.at&&
      typeof x.challenge==='string'&&x.challenge&&!seen.has(x.challenge),'기관 검증 응답 종류·기한·중복 오류');
    if('environment' in x)check(x.environment===office.environment,'기관 확인 서비스 운영 환경 불일치');
    const pub=key(trust.services[service]).pub;
    check(verify(null,Buffer.from(digest(['00DRAW/authority/v5',x])),pub,base64(doc.signature)),'기관 증명 서명 불일치');
    seen.add(x.challenge);
    if(input)check(x.hash===digest(input),'기관 증명과 요청 원문 불일치');
    return x;
  }
  const scope=parse(reg.scope),context=parse(reg.context);
  const auth=stamp(reg.signed_registration,'AUTHORITY',context);
  check(auth.ref===ref&&auth.environment===office.environment&&auth.approved===true&&auth.active===true&&
    auth.mfa===true&&auth.role==='manager'&&tag(auth.officer)&&auth.officer!==auth.actor&&
    auth.until>auth.at&&tag(auth.policy),'기관 등록 승인 범위 오류');
  if(scope){
    check(scope.ref===ref&&scope.notice.requireLedger===true&&same(scope.office,office)&&same(scope.vacancy,vacancy)&&
      scope.dept===auth.dept&&scope.org===auth.org&&scope.review===auth.approval&&
      digest(scope)===auth.policy&&published===digest(['00DRAW/public/v5',ref,scope.notice.notice,scope.notice.revision]),
      '공고·승인 정책이 서명한 원문과 일치하지 않습니다.');
  }else gap(0,'승인 정책 원문 미제출');
  if(context)check(context.ref===ref&&context.actor===auth.actor&&context.operation==='register'&&
    context.role===auth.role&&context.org===auth.org&&context.dept===auth.dept&&context.review===auth.approval&&
    (!scope||context.project===scope.project)&&tag(context.sessionBinding),'기관 등록 요청 범위 오류');
  else gap(0,'기관 등록 요청 원문 미제출');
  const docs=[],attempts=new Map(),issued=new Map(),byRound=new Map(),eventsSeen=new Set();
  let prev=0;
  for(const row of events){
    const b=parse(row.body),r=row.round;
    check(row.ref===ref&&b.ref===ref&&Number.isSafeInteger(r)&&r>0&&b.round===r&&b.attempt===row.attempt&&
      b.kind===row.kind&&tag(b.seal)&&digest(b)===row.fingerprint&&!eventsSeen.has(row.fingerprint)&&
      Number.isSafeInteger(row.seq)&&row.seq>prev,'회차·순서·요청 지문 불일치');
    prev=row.seq;eventsSeen.add(row.fingerprint);
    // seq is shared across projects. It need not be contiguous inside a single project export.
    if(row.receipt){
      const anchor=stamp(row.receipt,'ANCHOR',{...b,sequence:row.seq});
      check(anchor.immutable===true&&tag(anchor.reference),'독립 보관 근거 누락');
      if(['storedAt','retainUntil','versionHash'].some(k=>k in anchor)){
        check(tag(anchor.versionHash)&&Number.isSafeInteger(anchor.storedAt)&&anchor.storedAt>0&&anchor.storedAt<=anchor.at&&
          Number.isSafeInteger(anchor.retainUntil)&&anchor.retainUntil>anchor.at,'독립 보관 시각 또는 보존 기한 오류');
      }
      if(b.kind==='waiting'&&b.beaconRound)check(anchor.at<Date.parse(b.release),'난수 공개 전 보관이 입증되지 않습니다.');
    }else gap(r,'독립 보관 응답 미수신');
    const attempt=r+'/'+b.attempt+'/'+b.seal;
    if(!attempts.has(attempt))attempts.set(attempt,[]);
    attempts.get(attempt).push(b);
  }
  for(const row of evidence){
    const {input,doc}=parse(row.document);
    check(row.ref===ref&&input.ref===ref&&row.round===input.round&&tag(input.seal)&&row.fingerprint===digest(input)&&
      ['close','witness'].includes(row.kind),'결재 문서와 입력값 불일치');
    const a=stamp(doc,row.kind==='close'?'CLOSE':'WITNESS',input);
    check(tag(a.officer),'확인자 증명 누락');
    if(row.kind==='close'){
      check(a.differences===0&&a.sourceApproved===true&&a.eligibilityMatched===true&&a.verifiedRoster===true&&
        a.officer!==input.actor&&a.previous===input.previous&&input.unit===office.unit&&
        tag(input.roster)&&tag(input.layout)&&(!scope||input.notice===digest(scope.notice)),
        '마감본·자격 대조 결과 오류');
    }else check(a.attended===true&&a.agreed===true&&a.custody===true&&tag(input.files)&&tag(input.draw)&&tag(input.result),'입회 확인 누락');
    docs.push({kind:row.kind,...input,officer:a.officer});
  }
  if(!attempts.size)gap(0,'추첨 시도 없음');
  for(const list of attempts.values()){
    const {round,seal}=list[0];
    const steps=list.map(x=>x.kind);
    check(steps[0]==='started','최초 시작 이력 누락');
    const pending=list.find(x=>x.kind==='pending');
    const locked=list.find(x=>x.kind==='sealed');
    const closing=docs.find(x=>x.kind==='close'&&x.round===round&&x.seal===seal);
    if(locked)check(closing&&locked.layout===closing.layout,'봉인과 마감본 대조 근거 불일치');
    if(!pending){
      gap(round,'등록 전 보류·중단 이력 검토 필요');
      continue;
    }
    check(locked&&list.every(x=>!x.code||x.code===pending.code),'공고에서 확인코드가 변경됐습니다.');
    check(!byRound.has(round),'한 회차에서 두 추첨이 등록됐습니다.');
    byRound.set(round,{list,closing});
    const end=list.at(-1).kind;
    if(!['issued','corrected','revoked'].includes(end))gap(round,'미완료·중단 이력 검토 필요');
    if(!steps.includes('issued')){
      if(end==='revoked')gap(round,'발급 전 취소 이력 확인 필요');
      continue;
    }
    let last=-1;
    for(const step of ['started','sealed','pending','request-approve','approved','request-run','waiting','drawn','publication','request-issue','issued']){
      const i=steps.indexOf(step);
      if(i<0)gap(round,'필수 단계 누락 '+step);
      else{check(i>last,'발급 절차 순서 불일치');last=i}
    }
    const done=list.filter(x=>x.kind==='issued'||x.kind==='corrected');
    for(const item of done){
      const announce=list.find(x=>x.kind==='publication'&&x.number===item.number);
      check(announce&&tag(item.result)&&tag(announce.hash),'결과 사전 기록 누락');
      if(office.witness){
        const proof=docs.find(x=>x.kind==='witness'&&x.round===round&&x.seal===seal&&x.code===item.code&&
          x.number===item.number&&x.result===announce.hash&&x.draw===item.result);
        check(proof&&proof.officer!==closing.actor,'입회 증명과 결과 불일치');
      }
    }
    issued.set(round,done);
  }
  for(const {list,closing} of byRound.values()){
    const r=list[0].round;
    if(r===1)check(closing.previous===null&&tag(closing.adjudication),'마감본 봉인 정보 오류');
    else{
      const prior=byRound.get(r-1);
      if(!prior)gap(r,'이전 회차 누락');
      else check(closing.previous===prior.list[0].seal,'이전 회차 봉인값 불일치');
    }
  }
  const checked=new Set();
  for(const bundle of archives){
    verifyArchive(bundle,trust);
    const d=bundle.record,{layout,roster}=bundle.proof,entry=byRound.get(d.round),done=issued.get(d.round);
    check(entry&&done&&!checked.has(d.round),'내부 증거와 대조할 단일 발급본 필요');
    const {list,closing}=entry;
    check(same(office,layout.policy.office)&&same(vacancy,layout.policy.vacancy)&&
      d.seal===closing.seal&&closing.layout===digest(layout)&&roster===closing.roster&&same(closing.counts,layout.counts)&&
      closing.notice===layout.policy.noticeHash&&closing.adjudication===(layout.policy.register||null)&&
      (!scope||(d.org===scope.org&&d.project===scope.project&&scope.approvalKey===(layout.policy.key||''))),
      '등록·마감본과 공개 기록 불일치');
    const waiting=list.find(x=>x.kind==='waiting');
    check(waiting&&waiting.beaconRound===d.beacon.round&&waiting.release===d.receipt.data.release&&
      waiting.chainHash===d.beacon.chainHash&&waiting.receipt===digest(d.receipt),'예약 난수 서명과 보관 기록 불일치');
    check(done.length===d.issues.length&&done.every((x,i)=>x.number===d.issues[i].manifest.number&&
      x.code===d.code&&x.result===digest(d.result)),'발급·정정 이력 불일치');
    for(const {manifest:m} of d.issues){
      check(list.some(x=>x.kind==='publication'&&x.number===m.number&&x.hash===m.publicHash),'공개 결과 지문 오류');
      if(office.witness)check(docs.some(x=>x.kind==='witness'&&x.seal===closing.seal&&x.number===m.number&&
        x.result===m.publicHash&&x.draw===digest(d.result)&&[digest(m),digest(getManifest(m))].includes(x.files)),
        '입회한 파일과 발급 기록 불일치');
    }
    if(list.some(x=>x.kind==='revoked')!==(d.status==='revoked'))gap(d.round,'발급본 보관 이후의 취소 상태 확인 필요');
    checked.add(d.round);
  }
  for(const r of issued.keys())if(!checked.has(r))gap(r,'공개 검증 자료 별도 대조 필요');
  return {signedReceipts:seen.size,attempts:attempts.size,issuedRounds:issued.size,
    publicProofsMatched:checked.size,gaps:[...gaps],scope:'제출된 기록에 한정 · 외부 대장 원본과 전체 건수는 별도 대조'};
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const [file,trust,...proofs]=process.argv.slice(2);
    check(file&&trust,'사용법 node office-v5.mjs internal.json trust.json [proof.json ...]');
    const result=verifyOffice(JSON.parse(read(file)),JSON.parse(read(trust,1)),proofs.map(p=>JSON.parse(read(p))));
    console.log(JSON.stringify(result,null,2));if(result.gaps.length)process.exitCode=2;
  }catch(e){console.error('기관 자료 판정 보류 ·',e instanceof SyntaxError?'입력 자료 형식 오류':e.message);process.exitCode=1}
}
