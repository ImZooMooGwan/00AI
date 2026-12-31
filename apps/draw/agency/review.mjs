// A designated reviewer runs this on a separate protected workstation.
// It cannot install credentials, activate the gateway or grant privileges in DRAW.
import {createHash,createPrivateKey,createPublicKey} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {check,digest,ident,signDecision,tag,verifyCard} from './reviews.mjs';
const load=p=>JSON.parse(readFileSync(p,'utf8'));
export function approve(reviewer,form,req,source,now=Date.now()){
 const {environment,kind,officer}=reviewer;
 check(tag(source)&&form.decision==='approve'&&form.environment===environment&&form.kind===kind);
 let claim;
 if(['staff','factor'].includes(kind)){
  const id=verifyCard(req,reviewer.authorityKey,environment,form.address,now);
  if(kind==='staff'){
   const {org,dept,role,employed,assigned,basis}=form;
   check(req.input.role===role&&(role==='manager'||(req.input.org===org&&req.input.dept===dept)));
   claim={...id,org,dept,role,employed,assigned,basis};
  }else{
   // Require the institution's own recent MFA event for this exact DRAW session.
   check(form.sessionBinding===id.sessionBinding&&form.actor===id.actor&&form.verifiedAt>=req.receipt.body.at);
   claim={...id,method:form.method,verifiedAt:form.verifiedAt,verified:form.verified};
  }
 }else if(kind==='policy'){
  check(req.schema==='00draw-policy/1'&&req.scope.office.environment===environment&&req.hash===digest(req.scope)&&
   form.approvedPolicy===req.hash&&form.approved===true);
  const {ref,org,dept,project,review}=req.scope;
  claim={ref,org,dept,project,review,approved:true,policy:req.hash,members:form.members};
 }else if(kind==='close'){
  // The first round requires the separate private terminal's comparison output.
  const {actor,...contents}=req;
  check(form.actor===actor&&form.differences===0&&form.sourceApproved===true&&form.eligibilityMatched===true);
  check(form.comparison&&digest(form.comparison)===digest(contents));
  if(req.round>1)check(form.previousVerified===req.previous&&form.changeApproved===true);
  claim=req;
 }else{
  check(kind==='witness'&&form.attended===true&&form.agreed===true&&form.custody===true&&
   form.observed&&digest(form.observed)===digest(req));
  claim=req;
 }
 return {schema:'00draw-review/1',environment,kind,officer,claim,source,at:now,until:form.until};
}
if(import.meta.main){
 try{
  const [config,request,decision,proof,output]=process.argv.slice(2);
  const c=load(config),raw=readFileSync(proof);
  check(raw.length>0&&digest(load(request))!==digest(load(decision)));
  const hash=createHash('sha256').update(raw).digest('hex');
  check(![config,request,decision,c.signingKey].some(f=>readFileSync(f).equals(raw)));
  const b=approve(c,load(decision),load(request),hash);
  const sk=createPrivateKey(readFileSync(c.signingKey));
  check(createPublicKey(sk).export({format:'der',type:'spki'}).toString('base64')===c.publicKey);
  const doc=signDecision(b,sk),name=b.kind+'-'+ident(b.kind,b.claim)+'.json';
  writeFileSync(join(output,name),JSON.stringify(doc),{flag:'wx',mode:0o600});
  console.log('기관 검토 서명 파일을 저장했습니다. 지정된 내부 경로에서 별도 등록하세요.');
 }catch{console.error('서명 중단. 담당 권한·독립 근거·세션·유효기간과 출력 파일을 확인하세요.');process.exitCode=1}
}
