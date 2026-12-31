// node apps/draw/tests/ledger.mjs — synthetic applications only
import assert from 'node:assert/strict';
import {drawRules} from '../../portal/worker/draw/rules.mjs';
import '../../portal/public/draw/assets/engine.js';
import '../../portal/public/draw/assets/ledger.js';
import '../../portal/public/draw/assets/qr.js';
globalThis.DrawRules=drawRules();
const L=DrawLedger;
const register=[['접수번호','상태','사유']];
const rows=Array.from({length:1000},(_,i)=>{
 const id='비공개-'+String(i+1).padStart(4,'0');
 const status=i<950?'유효':i<970?'중복':i<995?'자격 제외':'철회';
 const reason=status==='유효'?'':'내부 근거 '+i;
 register.push([id,status,reason]);
 return {id,code:'PUB-'+(i+1),x:reason,g:'',name:'동명이인',data:[id,'비공개','010-5555-0000']};
});
const ledger=L.readLedger(register,await Draw.digest(register));
const {counts,differences}=L.compare(ledger.entries,rows);
assert.deepEqual(counts,{total:1000,eligible:950,duplicate:20,excluded:25,withdrawn:5});
assert.deepEqual(differences,[]);
ledger.counts=counts;
const corrupted=structuredClone(rows);
corrupted[3]=corrupted[4];corrupted[10].id='extra';corrupted[930].x='잘못 제외';corrupted[980].x='';
assert.deepEqual(L.compare(ledger.entries,corrupted).differences.map(([id])=>id).sort(),
 [rows[3].id,rows[4].id,rows[10].id,'extra',rows[930].id,rows[980].id].sort());
assert.throws(()=>L.readLedger([['상태','사유'],['유효','']],ledger.digest));
const invalid=structuredClone(ledger.entries);
invalid[1][0]=invalid[0][0];invalid[2][1]='검토 중';invalid[970][2]='';
assert.equal(L.compare(invalid,rows).differences.length,5);
assert.equal(L.compare([['01','유효','']],[{id:'1',x:''}]).differences.length,2);
assert.equal(L.compare([['①','유효','']],[{id:'1',x:''}]).differences.length,2);
assert.equal(L.compare([['①','유효',''],['1','유효','']],[{id:'1',x:''},{id:'①',x:''}]).differences.length,1);
const p={ledger,rows,columns:[0],sourceDigest:'1'.repeat(64),org:'검증용',project:'ledger',no:1,round:1,
 title:'검증',scope:'online',guard:{requireLedger:true,prior:'',dual:false,reason:'최초'},m:0,a:160,b:40,q:[],unit:'명',
 method:'일반 · 본선정 및 예비선정',rules:'3.0',action:'신규 추첨',policy:'generated',salt:Draw.hex(Draw.random(16))};
L.validate(p);
for(const alt of [{ledger:null},{columns:[-1]},{sourceDigest:ledger.digest},{skipDup:1},{rows:corrupted},{rows:[{...rows[0],code:rows[1].id},...rows.slice(1)]}]){
 assert.throws(()=>L.validate({...p,...alt}));
}
assert.deepEqual(L.summaryData(p),{...counts,digest:ledger.digest});
assert.equal(L.summaryData({...p,action:'추가 추첨'}),null);
p.layoutHash=await Draw.digest(await DrawRules.create(Draw,p));
const initialSeal=(await Draw.seal(p)).before;
const mod=structuredClone(p);
mod.ledger.entries[981][2]='변경';
assert.notEqual((await Draw.seal(mod)).before,initialSeal);
const server={id:crypto.randomUUID(),seal:initialSeal,code:'F'.repeat(18),seed:'1'.repeat(64),indices:await DrawRules.indicesFor([[950,200]],'1'.repeat(64))};
const rec=await Draw.run(p,null,server);
assert.equal(await Draw.replay(rec),200);
const proof=await DrawRules.packageProof(Draw,p,null,rec);
assert(!/비공개|내부 근거|동명이인|010-5555/.test(JSON.stringify(proof)));
const selected=new Set(rec.out.map(o=>o.i));
const i=rows.findIndex((r,i)=>!r.x&&!selected.has(i));
const receipt=await L.receipt(rec,rows[i].id);
assert.deepEqual(Object.keys(receipt),['schema','code','seal','ticket','nonce']);
assert.equal(receipt.schema,'00DRAW/inclusion/1');
assert(!/비공개|내부 근거|동명이인|010-5555/.test(JSON.stringify(receipt)));
const check=async r=>proof.layout.slots.flat().includes(await DrawRules.digest(['00DRAW/code',r.nonce,r.ticket]));
assert(await check(receipt));assert(!await check({...receipt,ticket:'other'}));
await assert.rejects(()=>L.receipt(rec,rows.at(-1).id),/포함되지/);
await assert.rejects(()=>L.receipt(rec,'no-match'),/접수번호가 없습니다/);
const order={...p,m:2,a:3,b:0,method:'순서 배정',headers:['접수번호','1지망','2지망'],ledger:null,guard:{},rows:['가','나','다'].map((id,i)=>({id,x:'',data:[id,...(i===2?['오후','오전']:['오전','오후'])]}))};
const out=[0,1,2].map(i=>({i,order:i+1}));
const caps='오전, 1\n오후, 1';
for(const mode of ['rank','choice']){
 order.preference=L.makePreference(order,mode,caps);
 L.validate(order);
 assert.deepEqual(L.assign(order,out).map(x=>x[2]),mode==='rank'?['오전','오후','미배정']:['오전','미배정','오후']);
 assert.throws(()=>L.assign(order,[out[1],out[0],out[2]]));
 assert.throws(()=>L.makePreference(order,mode,'오전,1\n오전,2'));
 assert.throws(()=>L.makePreference(order,mode,'오전,1'));
 assert.throws(()=>L.makePreference({...order,headers:['접수번호','1지망','3지망']},mode,caps));
 const edited=structuredClone(order);edited.rows[0].data=['가','오후','오전'];
 assert.throws(()=>L.validate(edited));
}
console.log('Ledger reconciliation 1,000 / 950 / 160 + 40, private inclusion and both preference rules passed.');
