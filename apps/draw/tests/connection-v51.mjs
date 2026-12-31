// End-to-end with ephemeral keys, an in-process transport and no production data.
import assert from 'node:assert/strict';
import {randomBytes,generateKeyPairSync} from 'node:crypto';
import {mkdtempSync as temp,mkdirSync as mkdir,readFileSync as read,writeFileSync as write,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {connections,readiness} from '../../portal/worker/draw/connection.mjs';
import {stamp,enroll,staffCheck,authenticate,officePolicy,probeServices,closeCheck,witnessCheck,journal} from '../../portal/worker/draw/office.mjs';
import {createProvider} from '../agency/provider.mjs';
import {approve} from '../agency/review.mjs';
import {digest,ident,signDecision} from '../agency/reviews.mjs';
const path=temp(join(tmpdir(),'draw-check-'));
const tag=()=>randomBytes(32).toString('hex'),environment=tag(),services={},handlers={},reviewers={},roots={};
const pair=()=>{
 const {privateKey,publicKey}=generateKeyPairSync('ed25519');
 return {privateKey,publicKey:publicKey.export({format:'der',type:'spki'}).toString('base64')};
};
const put=(file,value)=>write(file,JSON.stringify(value));
try{
 const archive={bucket:'draw-test',owner:'123456789012',region:'ap-northeast-2',prefix:'qa',retentionDays:30};
 let item;
 const client={
  GetBucketVersioning:()=>({Status:'Enabled'}),
  GetObjectLockConfiguration:()=>({ObjectLockConfiguration:{ObjectLockEnabled:'Enabled'}}),
  ListObjectVersions:()=>({IsTruncated:false,Versions:item?[item]:[]}),
  PutObject:o=>(item={...o,VersionId:'1',IsLatest:true,LastModified:new Date()}),
  GetObject:()=>({...item,ContentLength:item.Body.length,Body:{transformToByteArray:()=>item.Body}})
 };
 for(const [service,kinds] of Object.entries({AUTHORITY:['staff','factor','policy'],CLOSE:['close'],WITNESS:['witness'],ANCHOR:[]})){
  const root=join(path,service),signingKey=join(root,'service.pem');
  mkdir(root);mkdir(join(root,'approved'));mkdir(join(root,'pending'));put(join(root,'revoked.json'),[]);
  const {privateKey,publicKey}=pair(),secret=tag();
  write(signingKey,privateKey.export({type:'pkcs8',format:'pem'}),{mode:0o600});
  services[service]={origin:'https://'+service.toLowerCase()+'.example.invalid',publicKey,secret};
  const list=kinds.map(kind=>{
   roots[kind]=root;
   const r=reviewers[kind]={kind,officer:tag(),environment,authorityKey:services.AUTHORITY.publicKey,...pair()};
   return {kind,officer:r.officer,publicKey:r.publicKey};
  });
  handlers[service]=await createProvider({root,service,environment,secret,signingKey,publicKey,reviewers:list,archive},{storage:{client}});
 }
 let replay,last;
 async function transport(request){
  const url=new URL(request.url),s=url.hostname.split('.')[0].toUpperCase();
  assert.equal(url.origin,services[s].origin);assert.equal(request.redirect,'error');
  assert.equal(request.credentials,'omit');assert(!request.headers.has('cookie'));
  last=(await request.clone().json()).input;replay=request.clone();
  return handlers[s](request);
 }
 const connect=(s,tx=transport)=>connections({DRAW_AGENCY_V1:JSON.stringify({schema:'00draw-connect/1',origin:'https://00ai.kr',environment,services:s})},tx);
 const env=connect(services),only=connect({AUTHORITY:services.AUTHORITY});
 assert(!readiness(only).configured&&readiness(only).services.AUTHORITY);
 assert(readiness(env).configured);
 assert(!readiness(connect({...services,ANCHOR:services.CLOSE})).configured);
 assert(!readiness(connect({...services,CLOSE:{...services.CLOSE,origin:'http://x.invalid'}})).configured);
 assert(Object.values((await probeServices(env)).services).every(Boolean));
 await assert.rejects(stamp(connect(services,async r=>{
  const doc=await (await transport(r)).json();doc.body.at++;return Response.json(doc);
 }),'AUTHORITY',{purpose:'probe',environment}));
 const role='manager',user={actor:tag(),key:tag()},member=null;
 const project={ref:tag(),org:'검증기관',dept:'사업부서',review:'검토공문',project:'검증공고'};
 const b={witness:true,notice:{requireLedger:true,notice:'검증',revision:0},dual:true};
 const rule={policy:'separate'},address='holder@korea.kr';
 await assert.rejects(officePolicy({env:only,project,rule,b}));
 const card=await enroll({env:only,user,member,role,email:address});
 assert(!JSON.stringify(card).includes(address));
 assert.equal((await handlers.AUTHORITY(replay)).status,403);
 const review=(kind,req,data,officer=reviewers[kind])=>approve(officer,{decision:'approve',kind,environment,until:Date.now()+90000,...data},req,tag());
 function install(kind,req,data){
  const body=review(kind,req,data),doc=signDecision(body,reviewers[kind].privateKey);
  const dest=join(roots[kind],'approved',kind+'-'+ident(kind,body.claim)+'.json');put(dest,doc);return {doc,dest};
 }
 const verify=()=>staffCheck(env,user,member,role);
 const grant=()=>authenticate(env,user,project,'register',role);
 await assert.rejects(verify);
 const staff={address,role,org:project.org,dept:project.dept,employed:true,assigned:true,basis:'personnel-register'};
 assert.throws(()=>review('staff',card,{...staff,address:'other@korea.kr'}));
 assert.throws(()=>review('staff',{...card,input:{...card.input,actor:tag()}},staff));
 assert.throws(()=>signDecision(review('staff',card,{...staff,assigned:false}),reviewers.staff.privateKey));
 assert.throws(()=>signDecision(review('staff',card,{...staff,until:Date.now()-1000}),reviewers.staff.privateKey));
 // Exercise the CLI used on the separate HR workstation as well as the library.
 const {privateKey:sk,...rc}=reviewers.staff;
 const args=['reviewer','request','decision','evidence','output'].map(name=>join(path,name));
 rc.signingKey=join(path,'staff.pem');
 write(rc.signingKey,sk.export({type:'pkcs8',format:'pem'}),{mode:0o600});
 put(args[0],rc);put(args[1],card);put(args[2],{...staff,kind:'staff',environment,decision:'approve',until:Date.now()+120000});
 write(args[3],'Synthetic personnel assignment fixture');mkdir(args[4]);
 const invoke=()=>spawnSync(process.execPath,[fileURLToPath(new URL('../agency/review.mjs',import.meta.url)),...args],{encoding:'utf8'});
 assert.equal(invoke().status,0);assert.equal(invoke().status,1);
 const name='staff-'+card.input.sessionBinding+'.json',out=read(join(args[4],name),'utf8');
 assert(!out.includes(address));const doc=JSON.parse(out),dest=join(roots.staff,'approved',name);
 put(dest,doc);await assert.rejects(verify);
 const factor={actor:user.actor,address,sessionBinding:card.input.sessionBinding,method:'institution-mfa',verified:true,verifiedAt:Date.now()};
 assert.throws(()=>signDecision(review('factor',card,{...factor,method:'email'}),reviewers.factor.privateKey));
 install('factor',card,factor);
 await verify();await assert.rejects(grant);
 put(dest,{...doc,body:{...doc.body,source:tag()}});await assert.rejects(verify);put(dest,doc);
 const req=await officePolicy({env,project,rule,b});
 const members=[{actor:user.actor,role},{actor:tag(),role:'operator'},{actor:tag(),role:'reviewer'}];
 install('policy',req,{approved:true,approvedPolicy:req.hash,members});
 assert.equal((await grant()).body.policy,req.hash);
 await assert.rejects(authenticate(env,{...user,key:tag()},project,'register',role));
 await assert.rejects(authenticate(env,user,{...project,dept:'이동'},'register',role));
 await assert.rejects(authenticate(env,user,project,'run',role));
 const file=join(roots.staff,'revoked.json');
 for(const x of [user.actor,card.input.sessionBinding,doc.body.source,doc.body.officer,req.hash,project.ref]){
  put(file,[x]);await assert.rejects(grant);
 }
 put(file,[]);await grant();
 const row={round:1,ref:project.ref,seal:tag(),code:'A'.repeat(18),request:crypto.randomUUID(),owner:members[1].actor,reviewer:members[2].actor};
 const stmt=()=>({run:async()=>{}}),ctx={env,row,stmt,actor:row.owner};
 const receipt=await journal({...ctx,one:async()=>({seq:1}),kind:'started'});
 assert(receipt.body.immutable&&receipt.body.versionHash&&receipt.body.retainUntil>receipt.body.at);
 const plan={action:'신규 추첨',disclosure:{groupsPublic:false,method:'일반 · 본선정 및 예비선정',summary:true},
  proof:{roster:tag(),layout:{counts:[15,0,15,5,5,5],groups:[['',15,5,5]]}},register:{commitment:tag()}};
 const policy={office:req.scope.office,noticeHash:tag(),register:tag()};
 const checkClose=()=>closeCheck({...ctx,b:plan,policy});
 const pending=k=>JSON.parse(read(join(roots[k],'pending',k+'-'+digest(last)+'.json'),'utf8'));
 await assert.rejects(checkClose);
 const close=pending('close'),{actor,...comparison}=close;
 const match={comparison,actor,differences:0,eligibilityMatched:true,sourceApproved:true};
 assert.throws(()=>review('close',close,{...match,differences:1}));
 install('close',close,match);await checkClose();plan.proof.roster=tag();await assert.rejects(checkClose);
 const files={manifest:{number:'RS-20260101-ABCDEF123456-V1'},publicResult:[1,2]};
 const witness=()=>witnessCheck({...ctx,b:files,record:{result:[3,4]}});
 await assert.rejects(witness);
 const record=pending('witness');
 install('witness',record,{attended:true,agreed:true,custody:true,observed:record});
 await witness();files.manifest.number+='2';await assert.rejects(witness);
 console.log('5.1 gateway, officer signatures, staff-only setup, second factor, approval, revocation, separated closure, custody and witness checks passed');
}finally{rmSync(path,{recursive:true,force:true})}
