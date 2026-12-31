// Node 24. The verifier takes the trusted key as a separate input.
import {readFileSync} from 'node:fs';
import {createCipheriv,createHash} from 'node:crypto';
import {resolve,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {fetchVerified,QUICK,BASE} from '../registry/core.mjs';
import '../../portal/public/draw/verify-client.js';
import {drawRules} from '../../portal/worker/draw/rules.mjs';
const rules=drawRules();
function independentlySample(seed,groups){
 const cipher=createCipheriv('aes-256-ctr',Buffer.from(seed,'hex'),Buffer.alloc(16));
 let random=Buffer.alloc(0),offset=0;
 function sample(size){
  const max=2**32-2**32%size;
  while(true){
   if(offset===random.length){random=cipher.update(Buffer.alloc(4096));offset=0}
   const v=random.readUInt32BE(offset);offset+=4;
   if(v<max)return v%size;
  }
 }
 return groups.map(([size,count])=>{
  const swaps=new Map(),out=[];
  for(let i=0;i<count;i++){
   const j=i+sample(size-i);
   out.push(swaps.get(j)??j);swaps.set(j,swaps.get(i)??i);
  }
  return out;
 });
}
export async function audit(bundle,publicKey,orgKey='',relay=fetchVerified){
 const {record:d,proof:p,previous,signature}=bundle;
 const keyId=createHash('sha256').update(Buffer.from(publicKey,'base64')).digest('hex').slice(0,24);
 const cfg={baseUrl:BASE,publicKey,keyId,mock:false};
 assert(d.mock===false&&d.status==='issued'&&d.publicResult,'발급 및 상태 확인 실패');
 assert(await DrawTrust.status(d,cfg)&&await DrawTrust.check(d,cfg),'서명 대조 실패');
 const policy=p.layout.policy;
 if(d.round>1){
  assert(previous&&previous.code===policy.prior&&previous.org===d.org&&previous.project===d.project&&previous.round===d.round-1);
  assert(await DrawTrust.status(previous,cfg),'이전 회차 상태 서명 불일치');
 }
 if(policy.key||orgKey){
  assert(orgKey&&orgKey===policy.key,'기관 공개키 확인 필요');
  assert(await rules.verifyKey(orgKey,signature,d),'기관 서명 불일치');
 }
 if(d.action!=='예비순위 승계'){
  assert.equal(d.beacon.chainHash,QUICK.hash);
  const fresh=await relay(d.beacon.round);
  assert.equal(fresh.randomness,d.beacon.randomness);
  assert.equal(fresh.signature,d.beacon.signature);
 }else assert.equal(d.beacon.chainHash,'ordered');
 assert.deepEqual(independentlySample(d.seed,d.groups),d.indices,'선정 위치 불일치');
 return rules.verifyResult(d,d.publicResult,p,previous,bundle.previousProof);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [file,publicKey,orgKey]=process.argv.slice(2);
 if(!file||!publicKey)throw Error('usage: node audit.mjs proof.json ISSUER_SPKI_BASE64 [ORG_SPKI_BASE64]');
 const bundle=JSON.parse(readFileSync(file,'utf8'));
 const type=await audit(bundle,publicKey,orgKey);
 const d=bundle.record;
 const latest=await fetch(BASE+'/api/record/'+d.code,{redirect:'error'}).then(r=>r.json());
 await audit({...bundle,record:latest},publicKey,orgKey);
 assert.equal(latest.number,d.number,'최신 발급본이 아닙니다.');
 console.log('검증 완료',d.number,type==='summary'?'요약 · 개별 번호 제외':type==='linked'?'연결 회차와 공개번호':'선정 순서와 공개번호');
}
