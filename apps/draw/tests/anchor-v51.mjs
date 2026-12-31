import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createAnchor} from '../agency/anchor.mjs';
import {QUICK,emitted} from '../registry/core.mjs';

const config={bucket:'draw-fixture',region:'ap-northeast-2',owner:'123456789012',retentionDays:30,prefix:'draw/staging'};
const base={ref:'a'.repeat(64),sequence:744,round:1,attempt:'ff166683-095a-48b1-a34c-ef46ede3c392',seal:'b'.repeat(64)};
const sample={...base,kind:'waiting',code:'A'.repeat(18),receipt:'c'.repeat(64),beaconRound:42,chainHash:QUICK.hash,release:new Date(emitted(42)).toISOString()};
const release=Date.parse(sample.release);
function model(){
 const store=new Map(),s={calls:0,writes:0,t:release-9500,store};
 const at=()=>new Date(Math.floor(s.t/1000)*1000);
 const client={
  async GetBucketVersioning(){return {Status:'Enabled'}},
  async GetObjectLockConfiguration(){return {ObjectLockConfiguration:{ObjectLockEnabled:'Enabled'}}},
  async ListObjectVersions({Prefix}){
   const r=store.get(Prefix);
   return {IsTruncated:false,Versions:r?[{IsLatest:true,Key:Prefix,VersionId:r.VersionId,LastModified:r.LastModified}]:[]};
  },
  async PutObject(o){
   assert.equal(o.IfNoneMatch,'*');
   assert.equal(o.ObjectLockMode,'COMPLIANCE');
   assert.equal(o.ChecksumAlgorithm,'SHA256');
   assert.equal(o.ChecksumSHA256,createHash('sha256').update(o.Body).digest('base64'));
   assert.equal(o.Key,'draw/staging/'+base.ref+'/'+JSON.parse(o.Body).sequence+'.json');
   if(store.has(o.Key))throw Object.assign(Error('duplicate'),{$metadata:{httpStatusCode:412}});
   s.writes++;
   store.set(o.Key,{...o,VersionId:'version-'+s.writes,LastModified:at()});
   if(s.lost)throw Error('lost');
   return {VersionId:'version-'+s.writes,ChecksumSHA256:o.ChecksumSHA256};
  },
  async GetObject({Key,VersionId,ChecksumMode}){
   const stored=store.get(Key);
   assert.equal(VersionId,stored.VersionId);
   assert.equal(ChecksumMode,'ENABLED');
   return {...stored,ContentLength:stored.Body.length,Body:{transformToByteArray:async()=>stored.Body}};
  }
 };
 for(const name of Object.keys(client)){
  const fn=client[name];
  client[name]=async(o,opts)=>{
   assert.equal(o.ExpectedBucketOwner,config.owner);assert.equal(o.Bucket,config.bucket);
   assert(opts.abortSignal instanceof AbortSignal);
   s.calls++;
   const result=await fn(o);
   s.hook?.(name,result);
   return result;
  };
 }
 return Object.assign(s,{make:()=>createAnchor(config,{now:()=>s.t,client})});
}
const fixture=model(),archive=await fixture.make();
const [first,again]=await Promise.all([archive(sample),archive(sample)]);
assert.equal(fixture.writes,1);assert.deepEqual(again,first);
assert.equal(first.immutable,true);
for(const name of ['reference','versionHash'])assert.match(first[name],/^[0-9a-f]{64}$/);
assert(first.storedAt<release&&first.retainUntil>=first.storedAt+30*86400000);
assert.deepEqual(first,await archive(Object.fromEntries(Object.entries(sample).reverse())));
await assert.rejects(archive({...sample,seal:'f'.repeat(64)}));
assert.equal(fixture.writes,1);
const lost=model(),retry=await lost.make();lost.lost=true;
await assert.rejects(retry(sample),/lost/);lost.lost=false;
assert.deepEqual(await retry(sample),first);assert.equal(lost.writes,1);
const expired=model(),late=await expired.make();
expired.t=release;
await assert.rejects(late(sample));
await assert.rejects(late({...sample,release:new Date(release+12000).toISOString()}));
await assert.rejects(late({...sample,receipt:undefined}));
await assert.rejects(late({...sample,applicant:'private'}));
assert.equal(expired.calls,0);
assert.equal((await late({...sample,beaconRound:0,chainHash:'ordered'})).immutable,true);
const ordered=await late({...base,sequence:747,kind:'started'});
assert.notEqual(ordered.reference,first.reference);
for(const rejected of [
 ['GetBucketVersioning',{Status:'Suspended'}],
 ['GetObjectLockConfiguration',{ObjectLockConfiguration:{}}],
 ['ListObjectVersions',{IsTruncated:true}],
 ['ListObjectVersions',{DeleteMarkers:[{}]}],
 ['ListObjectVersions',{Versions:[{},{}]}],
 ['PutObject',{VersionId:'null'}],
 ['PutObject',{VersionId:'changed'}],
 ['GetObject',{ObjectLockMode:'GOVERNANCE'}],
 ['GetObject',{ChecksumSHA256:'wrong'}],
 ['GetObject',{VersionId:'other-version'}],
 ['GetObject',{LastModified:new Date(release)}],
 ['GetObject',{ObjectLockRetainUntilDate:new Date(release+50000)}],
 ['GetObject',{Body:{transformToByteArray:async()=>Buffer.from('changed')}}]
]){
 const [command,edits]=rejected,s=model(),fn=await s.make();
 s.hook=(name,result)=>{if(name===command)Object.assign(result,edits)};
 await assert.rejects(fn(sample),command);
 if(command.startsWith('List')||command.startsWith('GetBucket')||command.startsWith('GetObjectLock'))assert.equal(s.writes,0);
}
for(const name of ['GetBucketVersioning','PutObject','GetObject']){
 const s=model(),fn=await s.make();
 s.hook=k=>{if(k===name)s.t=release};
 await assert.rejects(fn(sample),name);
 if(name==='GetBucketVersioning')assert.equal(s.writes,0);
}
for(const invalid of [{region:''},{prefix:'../abc'},{retentionDays:0},{owner:123456789012}]){
 await assert.rejects(createAnchor({...config,...invalid},{client:{}}));
}
console.log('ANCHOR adapter mock checks passed: retention, version, bytes, retries, deadline, concurrent receipts and ordered succession. No cloud calls.');
