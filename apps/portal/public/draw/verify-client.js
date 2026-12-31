// Verify the record, current status, published rows, and every file manifest independently.
;(() => {
 const bytes=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
 const encode=x=>new TextEncoder().encode(JSON.stringify(x));
 const hash=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encode(x))),n=>n.toString(16).padStart(2,'0')).join('');
 const sorted=x=>Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]]));
 const seed=r=>hash(['draw-v2',r.id,r.seal,r.groups,r.beacon.chainHash,r.beacon.round,r.beacon.randomness]);
 async function verify(data,sig,pk){
  try{
   const key=await crypto.subtle.importKey('spki',bytes(pk),'Ed25519',false,['verify']);
   return await crypto.subtle.verify('Ed25519',key,bytes(sig),encode(data));
  }catch{return false}
 }
 async function signed(obj,cfg){
  if(!obj?.keyId)return false;
  if(obj.keyId===cfg.exampleKey){
   const v=obj.manifest??obj.data;
   if(!v||v.mock===false||v.code&&v.code!==cfg.exampleCode)return false;
  }
  const pk=cfg.keyId===obj.keyId?cfg.publicKey:cfg.keys?.[obj.keyId];
  return !!pk && await verify(obj.manifest??obj.data,obj.signature,pk);
 }
 async function status(r,cfg){
  try{
   if(r.statusProof.keyId!==cfg.keyId||!await signed(r.statusProof,cfg))return false;
   if(r.mock!==(r.code===cfg.exampleCode))return false;
   const d=r.statusProof.data;
   const {action,groups,org,project,round,seal,title,disclosure}=r;
   if(d.planHash!==await hash({action,disclosure:sorted(disclosure),groups,org,project,round,seal,title})||
     d.id!==r.id||d.code!==r.code||d.status!==r.status||d.number!==(r.number||'')||
     JSON.stringify(d.timeline)!==JSON.stringify(r.timeline)||d.versions.length!==r.issues.length||
     r.approvalMode!==d.timeline.find(e=>e.kind==='approved')?.approvalMode)return false;
   const pub=r.publicResult?await hash(sorted(r.publicResult)):null;
   if(!!pub!==!!r.issues.length)return false;
   for(const [i,issue] of r.issues.entries()){
    const m=issue.manifest;
    if(issue.keyId!==(r.mock?cfg.exampleKey:cfg.keyId)||d.versions[i]!==await hash(m)||!await signed(issue,cfg)||m.publicHash!==pub||m.version!==i+1||
       m.code!==r.code||m.id!==r.id||m.seal!==r.seal||m.mock!==r.mock||
       m.indicesHash!==r.result?.data.indicesHash||m.previous!==(r.issues[i-1]?.manifest?.number||null))return false;
   }
   return d.number===(r.issues.at(-1)?.manifest?.number||'');
  }catch{return false}
 }
 async function check(r,cfg){
  try{
   const required=r.mock?cfg.exampleKey:cfg.keyId;
   if(r.receipt.keyId!==required||r.result.keyId!==required||!await signed(r.receipt,cfg)||!await signed(r.result,cfg))return false;
   const a=r.receipt.data,b=r.result.data;
   if(a.id!==r.id||a.code!==r.code||a.seal!==r.seal||a.mock!==r.mock||
      (r.mock?r.code!==cfg.exampleCode:cfg.mock!==false)||r.url!==a.url||a.url!==cfg.baseUrl+'/verify/'+r.code||
      a.round!==r.round||r.org!==a.org||a.project!==r.project||a.title!==r.title||a.action!==r.action||
      JSON.stringify(a.disclosure)!==JSON.stringify(sorted(r.disclosure))||
      a.beaconRound!==r.beacon.round||a.chainHash!==r.beacon.chainHash||
      JSON.stringify(a.groups)!==JSON.stringify(r.groups))return false;
   return b.id===r.id&&b.receiptHash===await hash(a)&&b.time===r.time&&b.seed===r.seed&&
      b.seed===await seed(r)&&b.indicesHash===await hash(r.indices)&&b.beaconHash===await hash(sorted(r.beacon));
  }catch{return false}
 }
 globalThis.DrawTrust=Object.freeze({verify,seed,check,signed,status});
})();
