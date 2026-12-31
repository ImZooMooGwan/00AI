// The registry only consumes opaque, single-use grants from the canonical
// 00AI portal. It never sees the email, PIN, account cookie or mail key.
const portal='https://00ai.kr';
const endpoint=portal+'/api/draw-login/consume';
export async function identity(request){
  const grant=request.headers.get('X-Draw-Grant');
  if (!grant||!/^[0-9a-f]{64}$/.test(grant))return 401;
  if (request.headers.get('Origin')!==portal)return 403;
  const operation=new URL(request.url).pathname.slice(5);
  if(!/^(plan|run|issue|approve|revoke|history)$/.test(operation)||
      request.method!==(operation==='history'?'GET':'POST'))return 403;
  try{
    const res=await fetch(endpoint,{
      method:'POST',redirect:'manual',headers:{'Content-Type':'application/json','X-Draw-Exchange':'1'},
      body:JSON.stringify({operation,grant}),signal:AbortSignal.timeout(8000)
    });
    if(res.status===401)return 401;
    if(!res.ok||!res.headers.get('Content-Type')?.includes('application/json'))return 503;
    const data=await res.json();
    return data?.ok===true&&data.operation===operation?200:403;
  }catch{return 503;}
}
export async function authReady(){
  try{
    const [res,probe]=await Promise.all([
      fetch(portal+'/api/draw-login/health',{redirect:'manual',signal:AbortSignal.timeout(8000)}),
      fetch(endpoint,{method:'POST',redirect:'manual',headers:{'Content-Type':'application/json','X-Draw-Exchange':'1'},
        body:JSON.stringify({probe:true}),signal:AbortSignal.timeout(8000)})
    ]);
    return res.ok && (await res.json()).ok===true && probe.ok && (await probe.json()).probe===true;
  }catch{return false;}
}
