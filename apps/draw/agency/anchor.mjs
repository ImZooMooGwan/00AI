// The agency operates this component outside the portal's account. Signing is
// performed by the authenticated ANCHOR handler only after this check succeeds.
import {createHash} from 'node:crypto';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const day=86400000;
const isHash=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const isPositive=x=>Number.isSafeInteger(x)&&x>0;
const version=x=>typeof x==='string'&&x.length>0&&x.length<=1024&&x!=='null';
const assert=(ok,message='독립 보관소의 수신 증거를 확인할 수 없습니다.')=>{
 if(!ok)throw Error(message);
};
const stages=new Set(['started','held','sealed','pending','approved','waiting','reserved','drawn','issued',
 'corrected','revoked','publication','request-approve','request-run','request-issue','request-revoke']);
const checks={
 ref:isHash,round:isPositive,sequence:isPositive,seal:isHash,kind:x=>stages.has(x),
 attempt:x=>typeof x==='string'&&/^[a-f0-9-]{36}$/i.test(x),
 code:x=>typeof x==='string'&&/^[A-F0-9]{18}$/.test(x),
 number:x=>typeof x==='string'&&/^RS-\d{8}-[A-F0-9]{12}-V[1-9]\d{0,9}$/.test(x),
 layout:isHash,hash:isHash,receipt:isHash,result:isHash,
 reason:x=>['plan','register','approve','run','issue','revoke','witness'].includes(x),
 chainHash:x=>isHash(x)||x==='ordered',
 beaconRound:x=>isPositive(x)||x===0,
 release:x=>typeof x==='string'&&isPositive(Date.parse(x))&&new Date(x).toISOString()===x
};
function validate(input){
 assert(input&&typeof input==='object'&&!Array.isArray(input)&&
  ['ref','round','sequence','seal','kind','attempt'].every(k=>Object.hasOwn(input,k))&&
  Object.entries(input).every(([k,v])=>Object.hasOwn(checks,k)&&checks[k](v)),'보관할 회차 정보가 올바르지 않습니다.');
 if(input.kind!=='waiting'){
  assert(!['release','beaconRound','chainHash','receipt'].some(k=>Object.hasOwn(input,k)));
  return Infinity;
 }
 assert(input.receipt&&input.release&&input.code&&input.beaconRound!==undefined);
 if(input.beaconRound===0){
  assert(input.chainHash==='ordered');
  return Infinity;
 }
 // v5 quicknet schedule. Never trust a client-provided extension to the release time.
 const release=1692803367000+3000*(input.beaconRound-1);
 assert(input.chainHash==='52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971'&&
  Date.parse(input.release)===release,'난수 회차와 공개 예정 시각이 다릅니다.');
 return release;
}
async function aws(region){
 const sdk=await import('@aws-sdk/client-s3');
 const s3=new sdk.S3Client({region,maxAttempts:1,ignoreConfiguredEndpointUrls:true});
 const commands=['GetBucketVersioning','GetObjectLockConfiguration','ListObjectVersions','PutObject','GetObject'];
 return Object.fromEntries(commands.map(name=>[name,(params,options)=>
  s3.send(new sdk[name+'Command'](params),options)]));
}

// deps is only injected by isolated tests. No service option selects a mock.
export async function createAnchor({bucket,region,prefix,retentionDays,owner},deps={}){
 assert(typeof bucket==='string'&&/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)&&
  typeof owner==='string'&&/^\d{12}$/.test(owner)&&typeof region==='string'&&/^[a-z]{2}(-[a-z]+){1,3}-\d+$/.test(region)&&
  typeof prefix==='string'&&prefix.length<=160&&/^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(prefix)&&
  isPositive(retentionDays)&&retentionDays<=36500,'독립 보관소 설정을 확인하세요.');
 const client=deps.client??await aws(region);
 const now=deps.now??Date.now;
 const target={Bucket:bucket,ExpectedBucketOwner:owner};
 return async input=>{
  const deadline=validate(input);
  const bytes=Buffer.from(JSON.stringify(input,Object.keys(input).sort()));
  const key=prefix+'/'+input.ref+'/'+input.sequence+'.json';
  const object={...target,Key:key};
  const timeLeft=Math.min(6000,deadline-now()-100);
  assert(timeLeft>0,'난수 사전 보관 기한이 지났습니다.');
  const abortSignal=AbortSignal.timeout(timeLeft);
  const fresh=()=>assert(!abortSignal.aborted&&now()<deadline,'독립 보관 확인 기한이 지났습니다.');
  const send=(name,params)=>{fresh();return client[name](params,{abortSignal})};
  async function lookup(){
   const list=await send('ListObjectVersions',{...target,Prefix:key,MaxKeys:2});
   assert(list.IsTruncated===false&&!list.DeleteMarkers?.length&&!list.CommonPrefixes?.length);
   const found=list.Versions??[];
   assert(found.length<=1);
   if(!found.length)return null;
   assert(found[0].IsLatest===true&&found[0].Key===key&&version(found[0].VersionId));
   return found[0];
  }
  const [versions,lock,existing]=await Promise.all([
   send('GetBucketVersioning',target),send('GetObjectLockConfiguration',target),lookup()
  ]);
  assert(versions.Status==='Enabled'&&lock.ObjectLockConfiguration?.ObjectLockEnabled==='Enabled');
  let listed=existing;
  const checksum=createHash('sha256').update(bytes).digest('base64');
  if(!listed){
   // No automatic SDK retries. Retry by re-entering this function with the original input.
   assert(now()+500<deadline,'난수 사전 보관 시간이 부족합니다.');
   let created;
   try{
    const put=await send('PutObject',{...object,Body:bytes,ChecksumAlgorithm:'SHA256',ChecksumSHA256:checksum,
     ContentType:'application/json',IfNoneMatch:'*',ObjectLockMode:'COMPLIANCE',
     ObjectLockRetainUntilDate:new Date(now()+retentionDays*day+10000)});
    assert(version(put.VersionId)&&put.ChecksumSHA256===checksum);
    created=put.VersionId;
   }catch(error){
    if(error?.$metadata?.httpStatusCode!==412)throw error;
   }
   listed=await lookup();
   assert(listed&&(!created||listed.VersionId===created));
  }
  const retained=await send('GetObject',{...object,VersionId:listed.VersionId,ChecksumMode:'ENABLED'});
  try{
   const storedAt=retained.LastModified?.getTime(),retainUntil=retained.ObjectLockRetainUntilDate?.getTime();
   assert(retained.VersionId===listed.VersionId&&retained.ObjectLockMode==='COMPLIANCE'&&
    isPositive(storedAt)&&listed.LastModified?.getTime()===storedAt&&storedAt<=now()&&storedAt<deadline&&
    isPositive(retainUntil)&&retainUntil>=storedAt+retentionDays*day&&retainUntil>now()&&
    retained.ContentLength===bytes.length&&retained.ChecksumSHA256===checksum);
   const data=await retained.Body.transformToByteArray();
   assert(Buffer.from(data).equals(bytes));
   fresh();
   const versionHash=sha(retained.VersionId);
   const reference=sha(JSON.stringify(['00DRAW/anchor/s3/v1',owner,region,bucket,key,versionHash,sha(bytes),storedAt,retainUntil]));
   return {reference,immutable:true,storedAt,retainUntil,versionHash};
  }finally{retained.Body?.destroy?.()}
 };
}
