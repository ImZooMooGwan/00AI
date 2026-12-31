// A single encrypted Worker secret holds the fixed deployment endpoints. Browser
// input never selects a host, an issuer key or a proof source.
export const purposes=['AUTHORITY','CLOSE','ANCHOR','WITNESS'];
const tag=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const key=x=>typeof x==='string'&&/^MCowBQYDK2VwAyEA[A-Za-z0-9+/]{43}=$/.test(x)&&btoa(atob(x))===x;
const bytes=s=>new TextEncoder().encode(s);
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
export function readiness(env){
 const valid=env.DRAW_TIER==='agency'&&tag(env.DRAW_ENVIRONMENT_ID);
 const keys=purposes.map(k=>env['DRAW_'+k+'_PUBLIC_KEY']);
 const services=Object.fromEntries(purposes.map((s,i)=>[s,!!(valid&&typeof env['DRAW_'+s]?.fetch==='function'&&
  key(keys[i])&&keys.filter(x=>x===keys[i]).length===1)]));
 return {version:'5.2',configured:services.AUTHORITY&&services.CLOSE&&services.ANCHOR,services};
}
export function connections(env,transport=fetch){
 const raw=env.DRAW_AGENCY_V1;
 if(raw===undefined)return env;
 const locked=Object.create(env);
 locked.DRAW_TIER='disabled';
 try{
  if(typeof raw!=='string'||raw.length>5000)return locked;
  const cfg=JSON.parse(raw),distinct=new Set(),out=Object.create(env);
  if(cfg.schema!=='00draw-connect/1'||!tag(cfg.environment)||cfg.origin!=='https://00ai.kr'||!cfg.services)return locked;
  out.DRAW_TIER='agency';out.DRAW_ENVIRONMENT_ID=cfg.environment;
  for(const s of purposes){
   const v=cfg.services[s],name='DRAW_'+s;
   if(v===undefined&&s!=='AUTHORITY'){out[name]=null;out[name+'_PUBLIC_KEY']=null;continue}
   if(!v||!key(v.publicKey)||!tag(v.secret)||v.secret===cfg.environment||distinct.has(v.publicKey)||distinct.has(v.secret))return locked;
   distinct.add(v.secret);distinct.add(v.publicKey);
   const url=new URL(v.origin);
   if(url.protocol!=='https:'||url.origin!==v.origin||!url.hostname.includes('.')||url.username||url.password||
    /^[\d.]+$/.test(url.hostname)||url.hostname.endsWith('.local')||url.hostname.endsWith('.localhost'))return locked;
   const path='/v5/'+s.toLowerCase();
   out[name+'_PUBLIC_KEY']=v.publicKey;
   out[name]={fetch:async req=>{
    const body=await req.text(),ts=String(Date.now());
    const signing=await crypto.subtle.importKey('raw',bytes(v.secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
    const mac=hex(await crypto.subtle.sign('HMAC',signing,bytes([cfg.environment,s,ts,body].join('\n'))));
    const res=await transport(new Request(url.origin+path,{method:'POST',body,headers:{
     'Content-Type':'application/json','X-Draw-Time':ts,'X-Draw-Auth':mac
    },credentials:'omit',cache:'no-store',redirect:'error',signal:req.signal}));
    if(!res.ok)return new Response(null,{status:res.status===403?403:503});
    if(!res.headers.get('content-type')?.includes('application/json')||Number(res.headers.get('content-length'))>16384)return new Response(null,{status:503});
    const reader=res.body.getReader(),decoder=new TextDecoder();let n=0,data='';
    for(;;){
     const part=await reader.read();if(part.done)break;
     if((n+=part.value.length)>16384){await reader.cancel();return new Response(null,{status:503})}
     data+=decoder.decode(part.value,{stream:true});
    }
    const doc=JSON.parse(data+decoder.decode());
    if(doc?.body?.environment!==cfg.environment)return new Response(null,{status:403});
    return Response.json(doc);
   }};
  }
  return out;
 }catch{return locked}
}
