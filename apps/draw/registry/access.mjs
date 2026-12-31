// The registry only consumes opaque, single-use grants from the canonical
// 00AI portal. It never sees the email, PIN, account cookie or mail key.
const portal='https://00ai.kr';
const endpoint=portal+'/api/draw-login/consume';
export const policy='assigned-v1';
export const accountId=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
export async function identity(request){
  const grant=request.headers.get('X-Draw-Grant');
  if(!accountId(grant))return {status:401};
  if(request.headers.get('Origin')!==portal)return {status:403};
  const operation=new URL(request.url).pathname.slice(5);
  if(!/^(plan|run|issue|approve|revoke|history)$/.test(operation)||
      request.method!==(operation==='history'?'GET':'POST'))return {status:403};
  try{
    const res=await fetch(endpoint,{
      method:'POST',redirect:'manual',headers:{'Content-Type':'application/json','X-Draw-Exchange':'1'},
      body:JSON.stringify({operation,grant}),signal:AbortSignal.timeout(8000)
    });
    if(res.status===401||res.status===403)return {status:res.status};
    if(!res.ok||!res.headers.get('Content-Type')?.includes('application/json'))return {status:503};
    const data=await res.json();
    // Grant authorization comes exclusively from the portal's live session.
    // Older responses did not identify the account and cannot be accepted.
    if(data?.ok!==true||data.operation!==operation||data.policy!==policy||
       !accountId(data.actor))return {status:403};
    const {actor,approver,role}=data;
    if(data.binding!==undefined&&!accountId(data.binding))return {status:403};
    const office=data.binding?{binding:data.binding}:{};
    const allowed=role==='approver'?['approve','revoke','history']:
      role==='operator'?['plan','run','issue','approve']:[];
    if(!allowed.includes(operation))return {status:403};
    if(data.transfer!==undefined){
      const t=data.transfer;
      if(!['run','issue'].includes(operation)||role!=='operator'||!accountId(t?.original)||t.original===actor||
        ![t.id,t.transferId].every(v=>typeof v==='string'&&/^[0-9a-f-]{36}$/.test(v)))return {status:403};
      return {status:200,...office,actor,role,transfer:{id:t.id,transferId:t.transferId,original:t.original}};
    }
    if(operation==='plan'){
      if(!accountId(approver))return {status:403};
      return {status:200,...office,actor,role,approver};
    }
    return {status:200,...office,actor,role};
  }catch{return {status:503};}
}
export async function authReady(){
  try{
    const [res,probe]=await Promise.all([
      fetch(portal+'/api/draw-login/health',{redirect:'manual',signal:AbortSignal.timeout(8000)}),
      fetch(endpoint,{method:'POST',redirect:'manual',headers:{'Content-Type':'application/json','X-Draw-Exchange':'1'},
        body:JSON.stringify({probe:true}),signal:AbortSignal.timeout(8000)})
    ]);
    if(!res.ok||!probe.ok||(await res.json())?.ok!==true)return false;
    const check=await probe.json();
    return check?.probe===true&&check.policy===policy;
  }catch{return false;}
}
