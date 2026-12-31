import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {prepareEvidence,publicEvidence} from '../../portal/worker/draw/evidence.mjs';
const code='A'.repeat(18),guard=(ok,msg,status)=>{if(!ok)throw Object.assign(Error(msg),{status})};
for(const n of [1449999,1450000,1450001,3400000]){
 const proof={roster:'0'.repeat(64),config:'1'.repeat(64),layout:{slots:[],group:'기관'},reveals:[]};
 const prefix=Buffer.byteLength(JSON.stringify(proof));
 proof.layout.slots=['a'.repeat(n-prefix-2)];
 const raw=JSON.stringify(proof);
 assert.equal(Buffer.byteLength(raw),n);
 const {index,tasks}=await prepareEvidence((sql,code,digest,part,text)=>({code,digest,part,text}),code,{...proof,entries:'내부 정보'});
 const fetch=(part)=>publicEvidence({one:async(sql,c,h,i)=>{
  assert.equal(c,code);
  if(h===undefined)return {proof:index};
  assert.equal(h,JSON.parse(index).chunks.digest);return tasks[i]?{content:tasks[i].text}:null;
 },list:async()=>[],reply:r=>r,guard,code,u:new URL('https://00ai.kr/?code='+code+(part===undefined?'':'&part='+part))});
 const head=await fetch();
 if(n<1450000){assert.deepEqual(head.proof,proof);assert.equal(tasks.length,0);continue}
 assert.equal(head.proof,null);
 assert.equal(head.chunks.bytes,n);
 const recovered=(await Promise.all(tasks.map((_,i)=>fetch(i)))).map(p=>p.text).join('');
 assert.equal(recovered,raw);assert.equal(createHash('sha256').update(raw).digest('hex'),head.chunks.digest);
 tasks[1]=null;await assert.rejects(fetch(1),{status:503});await assert.rejects(fetch(999),{status:404});
}
console.log('Proof boundaries 1,449,999 / 1,450,000 / 1,450,001 and 3.4 MB, missing parts, private-field exclusion passed');
