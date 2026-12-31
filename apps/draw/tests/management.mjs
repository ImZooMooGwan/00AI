// Node 24. Synthetic D1-compatible SQLite and local browser code only.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {manage,currentTransfer,noticeEntry,noticePolicy} from '../../portal/worker/draw/management.mjs';
import {principalId} from '../../portal/worker/draw/account.mjs';
const sql=new DatabaseSync(':memory:');
const file=p=>readFileSync(new URL(p,import.meta.url),'utf8');
sql.exec(file('../login/schema.sql'));
sql.exec(file('../login/schema.sql'));
const stmt=(q,...args)=>{
 const s=sql.prepare(q);
 return {bind:(...a)=>stmt(q,...a),first:()=>s.get(...args),all:()=>({results:s.all(...args)}),run:()=>({meta:s.run(...args)})};
};
const db={prepare:stmt,batch:queries=>{
 sql.exec('BEGIN');
 try{const result=queries.map(q=>q.run());sql.exec('COMMIT');return result}
 catch(e){sql.exec('ROLLBACK');throw e}
}};
const one=(...x)=>stmt(...x).first(),list=(...x)=>stmt(...x).all().results;
const run=(...x)=>stmt(...x).run();
const guard=(valid,message='forbidden',status=403)=>{if(!valid)throw Object.assign(Error(message),{status})};
const safe=x=>typeof x==='string'&&!!x.trim();
const now=Date.parse('2026-12-30T15:05:00Z'),org='사례기관',dept='사례부서';
const accounts={};
for(const key of ['manager','reviewer','old','next','second','reader','other']){
 accounts[key]=await principalId(db,key+'@korea.kr');
 if(key!=='manager')run('INSERT INTO draw_members VALUES (?,?,?,?,?)',accounts[key],org,key==='other'?'타부서':dept,({reader:'auditor',reviewer:'reviewer',other:'reviewer'})[key]||'operator',now);
}
async function send(key,op,b={}){
 const actor=accounts[key],member=one('SELECT * FROM draw_members WHERE actor=?',actor),admin=key==='manager';
 return manage({actor,admin,member,role:member?.role||'manager',scope:r=>admin||r.org===member.org&&r.dept===member.dept,db,stmt,guard,one,list,reply:x=>x,now,b,op});
}
const notice={notice:'공고 2026-123',revision:0,deadline:new Date(now).toISOString(),url:'https://example.org/schedule/10',requireLedger:true};
const prepare=(ref,n)=>noticeEntry({b:{org,notice:n},key:ref,stmt,safe,guard,one});
const reg=(ref,name)=>stmt('INSERT INTO draw_projects VALUES(?,?,?,?,?,?,?,?,?)',ref,org,name,dept,0,99000,'검토문서-2','',now);
await assert.rejects(prepare('a'),{status:400});
const first=await prepare('a',notice);
const race=await prepare('b',{...notice,notice:'공고-2026 123',revision:1});
db.batch([reg('a','첫 사업'),...first]);
assert.throws(()=>db.batch([reg('b','다른 사업'),...race]));
assert.equal(one('SELECT count(*) AS n FROM draw_projects').n,1);
assert.deepEqual(await noticePolicy(one,'a'),notice);
await assert.rejects(prepare('c',{...notice,revision:7}),{status:409});
for(const url of ['http://example.org','https://example.org/?token=private','https://a:b@example.org/','javascript:alert(1)'])await assert.rejects(prepare('c',{...notice,url}),{status:400});
const round=(n,d=dept,at=now)=>{
 const code=String(n).padStart(18,'0'),id=crypto.randomUUID(),seal='a'.repeat(64);
 run('INSERT INTO draw_rounds(ref,round,org,project,dept,owner,dual,rate,request,seal,prior,reason,id,code,status,created,proof) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',d===dept?'a':'z',n,org,'사업',d,accounts.old,0,99000,crypto.randomUUID(),seal,'','최초',id,code,'pending',at,'NEVER_EXPORT');
 return {id,code,seal};
};
const event=(code,at=now)=>run('INSERT INTO draw_audit(at,actor,event,detail) VALUES (?,?,?,?)',at,accounts.old,'plan',JSON.stringify({code}));
let r=round(1);event(r.code);
for(let i=2;i<=1001;i++){const q=round(i);if(i<=501)event(q.code)}
const outsider=round(1002,'타부서');event(outsider.code);
event(round(1003,dept,now-86400000).code,now-86400000);
const scope={from:'2026-12-31',to:'2026-12-31'};
const {snapshot}=await send('reader','archive',scope);
assert.equal(snapshot.rounds.count,1001);assert.equal(snapshot.events.count,501);
event(round(1004).code);
for(const section of ['events','rounds','projects','transfers']){
 const rows=[];let after=0;
 while(after<snapshot[section].last){
  const page=await send('reader','archive',{...scope,section,after,snapshot});
  assert(page.after>after&&page.rows.length<=150);
  rows.push(...page.rows);after=page.after;
 }
 assert.equal(rows.length,snapshot[section].count);
 assert.equal(new Set(rows.map(v=>v.cursor)).size,rows.length);
 assert(!JSON.stringify(rows).includes(outsider.code));
 assert(!JSON.stringify(rows).includes('NEVER_EXPORT'));
}
assert((await send('reader','archive',{...scope,snapshot,section:'finish'})).complete);
await assert.rejects(send('other','archive',{...scope,section:'events',snapshot}),{status:409});
await assert.rejects(send('reader','archive',{...scope,section:'constructor',snapshot}),{status:400});
await assert.rejects(send('reader','archive',{from:'2026-02-30'}),{status:400});
const info={...r,email:'next@korea.kr',reason:'인사이동',checked:true};
await assert.rejects(send('reviewer','handover',info),{status:403});
await assert.rejects(send('manager','handover',{...info,email:'old@korea.kr'}),{status:403});
await assert.rejects(send('manager','handover',{...info,email:'other@korea.kr'}),{status:409});
const h=await send('manager','handover',info);
assert.equal((await currentTransfer(one,r.id)).status,'pending');
assert.equal((await send('reviewer','transfers')).rows.length,1);
assert.equal((await send('other','transfers')).rows.length,0);
await assert.rejects(send('manager','handover',info),{status:409});
const confirm={...info,transferId:h.transferId};
for(const who of ['other','next','manager','old','reader'])await assert.rejects(send(who,'review-transfer',confirm),{status:403});
await assert.rejects(send('reviewer','review-transfer',{...confirm,email:'second@korea.kr'}),{status:403});
await assert.rejects(send('reviewer','review-transfer',{...confirm,seal:'invalid'}),{status:400});
run("UPDATE draw_members SET role='blocked' WHERE actor=?",accounts.next);
await assert.rejects(send('reviewer','review-transfer',confirm),{status:409});
run("UPDATE draw_members SET role='operator' WHERE actor=?",accounts.next);
await send('reviewer','review-transfer',confirm);
await assert.rejects(send('reviewer','review-transfer',confirm),{status:409});
const moved=await currentTransfer(one,r.id);
assert.equal(moved.status,'accepted');assert.equal(moved.successor,accounts.next);
assert.equal(moved.original,accounts.old);assert.equal(moved.reviewer,accounts.reviewer);
const h2=await send('manager','handover',{...info,email:'second@korea.kr'});
await send('manager','cancel-transfer',{transferId:h2.transferId});
assert.equal((await currentTransfer(one,r.id)).successor,accounts.next);
assert.equal(one("SELECT count(*) n FROM draw_audit WHERE event!='plan'").n,4);
assert.equal(one('SELECT owner FROM draw_rounds WHERE id=?',r.id).owner,accounts.old);
run("UPDATE draw_rounds SET status='issued' WHERE id=?",r.id);
await assert.rejects(send('reader','archive',{...scope,snapshot,section:'finish'}),{status:409});
await assert.rejects(send('manager','handover',{...info,email:'second@korea.kr'}),{status:409});
const source=file('../../portal/public/draw/assets/console.js').split('(()=>{')[0];
const budget=runInNewContext(source+'\ndrawBudget');
const bill=[{n:4,estimate:396000},{n:3,estimate:297000}];
const prices={actual:300000,build:100000,cost:80000,migration:70000};
assert.equal(budget(bill,'monthly',60000,[1,1,3],prices).estimate,120000);
assert.equal(budget(bill,'each',null,[],prices).estimate,693000);
assert.equal(budget(bill,'each',null,[],prices).net,50000);
assert.equal(budget(bill,'monthly',60000,[],{}).estimate,null);
assert.equal(budget(bill,'monthly',60000,[1],{}).net,null);
console.log('Notices, separated transfer approvals, scoped archive (1001 rounds / 501 events), KST and monthly costs passed.');
