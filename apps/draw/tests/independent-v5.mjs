// Only the fixture generator uses DRAW code. The standalone reader consumes plain exported JSON.
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {verifyArchive,verifyCurrent} from '../tools/independent-v5.mjs';
import {BASE,clock,emitted,finishDraw,issueEntry,sha,signatureService,signedRecord} from '../registry/core.mjs';
import {validateBeacon} from '../registry/beacon.mjs';
import {drawRules} from '../../portal/worker/draw/rules.mjs';
import '../../portal/public/draw/assets/engine.js';
import '../../portal/public/draw/assets/qr.js';
const source=readFileSync(new URL('../tools/independent-v5.mjs',import.meta.url),'utf8');
assert(!source.includes('../registry/')&&!source.includes('DrawRules')&&!source.includes('verify-client'));
const rules=globalThis.DrawRules=drawRules();
const quick=await validateBeacon(42,{round:42,signature:'95a9f9f5b231b7714de1553105d8ffdf3dcda24cfdb1e689319bccf79a9c8ce430a91b811fbfaf763900bc998b5d686a',randomness:'8ada64bae5c6c0f5540a6a13af56e663240edfbd2c76ac6a8f27671eb7259ce3'});
const makeKeys=async()=>{
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  const key=publicKey.export({type:'spki',format:'der'}).toString('base64');
  return {privateKey,key,signer:await signatureService({DRAW_PUBLIC_KEY:key,DRAW_SIGNING_KEY:privateKey.export({type:'pkcs8',format:'der'}).toString('base64')})};
};
const former=await makeKeys(),current=await makeKeys(),agency=await makeKeys();
const trust={issuerKeys:[former.key,current.key],currentIssuer:current.key,agencyKeys:[agency.key]};
const fixture=summary=>({
  org:'합성 기관',project:'독립 확인',title:'공개 확인 시험',round:1,action:'신규 추첨',method:'그룹별 선정',
  m:1,a:4,b:4,q:[['특별',2,1],['일반',2,3]],scope:'online',rules:'3.0',unit:'명',
  rows:Array.from({length:20},(_,i)=>({id:'O'+i,code:'T'+i,name:'비공개',x:'',g:i<10?'특별':'일반',data:[]})),
  salt:Draw.hex(Draw.random(16)),groupsPublic:false,policy:summary?'summary':'generated',
  guard:{managed:true,dual:true,prior:'',key:agency.key,vacancy:{from:0,to:1,mode:'transfer',hours:24}}
});
const event=kind=>({kind,at:clock(),...(kind==='approved'?{approvalMode:'designated'}:{})});
async function build(p,parent,invalidBeacon=false){
  const {org,title,action,project,round,method}=p;
  const code=Draw.hex(Draw.random(9)).toUpperCase(),id=crypto.randomUUID();
  const prior=parent?.rec;
  p.guard.prior=parent?.record.code||'';
  p.layoutHash=await rules.digest(await rules.create(Draw,p,prior));
  const plan={org,title,project,round,action,id,code,url:BASE+'/verify/'+code,mock:false,
    groups:Draw.binsFor(p,prior).map(g=>[g.bin.length,g.a+g.b]),seal:(await Draw.seal(p)).before,
    disclosure:{summary:p.policy==='summary',method,orderOnly:false,groupsPublic:false}};
  const beacon=parent?{chainHash:'ordered',round:0,randomness:''}:structuredClone(quick);
  if(invalidBeacon){beacon.round=43}
  const registered=parent?clock():new Date(emitted(beacon.round-4)).toISOString();
  const receipt=await former.signer.seal({...plan,beaconRound:beacon.round,chainHash:beacon.chainHash,
    algorithm:'selection-v2',registered,release:parent?registered:new Date(emitted(beacon.round)).toISOString()});
  const d=await finishDraw({...plan,approvalMode:'designated',receipt},beacon,former.signer);
  const rec=await Draw.run(p,prior,d);
  const proof=await rules.packageProof(Draw,p,prior,rec);
  const v=Draw.publicData(rec,{issued:clock(),version:1});
  const result={heads:v.heads,rows:v.rows,groups:v.groups,counts:v.counts,method,summary:plan.disclosure.summary,orderOnly:false};
  const issues=[],timeline=['pending','approved','waiting','drawn'].map(event);
  const signature=sign(null,Buffer.from(rules.authorization(id,code,plan.seal)),agency.privateKey).toString('base64');
  const bundle={proof,signature,previous:parent?.record,previousProof:parent?.proof};
  const snapshot=async(type,patch={})=>{
    timeline.push(event(type));
    return structuredClone({...bundle,record:await signedRecord({...d,...patch},issues,timeline,result,current.signer)});
  };
  const issue=async()=>{
    const version=1+issues.length,number='RS-'+d.time.slice(0,10).replaceAll('-','')+'-'+id.replaceAll('-','').slice(0,12).toUpperCase()+'-V'+version;
    const manifest={number,issued:clock(),pdf:await sha('PDF'+version),xlsx:await sha('XLS'+version),pdfBytes:4,xlsxBytes:4,pdfName:number+'.pdf',xlsxName:number+'.xlsx'};
    const entry=await issueEntry(d,{publicResult:result,manifest},version===1?former.signer:current.signer);
    issues.push(entry);
    Object.assign(d,{number,version,status:'issued',publicHash:entry.manifest.publicHash});
    return snapshot(version===1?'issued':'corrected');
  };
  const first=await issue();
  return {rec,...first,issue,revoke:()=>snapshot('revoked',{status:'revoked'})};
}
const full=await build(fixture(false));
const opts={files:{pdf:Buffer.from('PDF1'),xlsx:Buffer.from('XLS1')}};
const pass=verifyArchive(full,trust,opts);
assert.equal(pass.scope,'full');
assert.equal(pass.current,'not-checked');
assert.deepEqual(pass.matched,['pdf','xlsx']);
assert.throws(()=>verifyArchive(full,trust,{files:{pdf:Buffer.from('PDF2')}}),/원본 불일치/);
assert.throws(()=>verifyArchive(full,{...trust,issuerKeys:[current.key]}),/공개키/);
assert.throws(()=>verifyArchive(full,{...trust,agencyKeys:[]}),/승인기관/);
const invalid=await build(fixture(false),null,true);
assert.throws(()=>verifyArchive(invalid,trust),/난수 서명/);
const corrected=await full.issue();
const revoked=await full.revoke();
assert.equal(verifyArchive(corrected,trust,{...opts,number:full.record.number}).snapshot,'superseded');
assert.equal(verifyArchive(revoked,trust).snapshot,'revoked');
for(const alter of [
  x=>x.proof.reveals.pop(),x=>x.proof.reveals.reverse(),x=>x.proof.layout.slots[0].reverse(),
  x=>x.record.publicResult.rows.reverse(),x=>x.record.indices[0].reverse(),x=>x.record.status='revoked',
  x=>x.record.timeline.pop(),x=>x.signature='AAAA',x=>x.record.beacon.round++,x=>x.record.statusProof.keyId='x'
]){
  const x=structuredClone({proof:full.proof,record:full.record,signature:full.signature});alter(x);
  assert.throws(()=>verifyArchive(x,trust));
}
const v4=fixture(false);delete v4.guard.vacancy;delete v4.guard.key;
const legacy=await build(v4);
assert.equal(verifyArchive(legacy,trust).approvalKeyChecked,false);
assert.throws(()=>verifyArchive(legacy,{...trust,requireAgency:true}));
for(const summary of [false,true]){
  const first=summary?await build(fixture(true)):full;
  const next=(parent,skips=[])=>{
    const old=parent.rec.out.find(x=>x.g==='특별'&&!x.rank);
    return build(Draw.substitute(parent.rec,'succession',parent.rec.pre.rows[old.i].id,'취소 확인',{skips}),parent);
  };
  const same=await next(first);
  const cross=await next(same);
  const skipped=await next(first,[{id:first.rec.pre.rows[first.rec.out.find(x=>x.g==='특별'&&x.rank===1).i].id,note:'포기 확인'}]);
  assert.equal(verifyArchive(first,trust).scope,summary?'summary':'full');
  for(const b of [same,cross,skipped]){
    assert.equal(verifyArchive(b,trust).scope,summary?'sealed-order':'linked');
    assert.throws(()=>verifyArchive({...b,previous:null},trust));
    assert.throws(()=>verifyArchive({...b,previousProof:null},trust));
  }
}
const network=globalThis.fetch;
try{
  for(const [bundle,expected] of [[full,'issued'],[corrected,'superseded'],[revoked,'revoked']]){
    globalThis.fetch=async url=>{
      assert.equal(url,BASE+'/api/record/'+full.record.code);
      return Response.json(bundle.record);
    };
    assert.equal((await verifyCurrent(full,trust)).current,expected);
  }
  globalThis.fetch=async()=>Response.json({...full.record,number:'wrong'});
  await assert.rejects(()=>verifyCurrent(full,trust));
  globalThis.fetch=async()=>{throw Error('disconnected')};
  const offline=await verifyCurrent(full,trust);
  assert.equal(offline.current,'unavailable');assert.equal(offline.snapshot,'issued');
}finally{globalThis.fetch=network}
console.log('V5 independent archive: quicknet BLS, archived issuer keys, agency signature, ranks, private and public succession, correction, revocation and offline statuses passed');
