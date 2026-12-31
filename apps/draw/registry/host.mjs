import {api} from './server.mjs';

const portal='https://00ai.kr/draw/';
const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex,nofollow'};
const route=location=>new Response(null,{status:303,headers:{...headers,Location:location}});
export function makeRegistryHost(){
  return {
    async fetch(request,env){
      const url=new URL(request.url),path=url.pathname.replace(/\/$/,'');
      if(url.pathname.startsWith('/api/'))return api(request,env);
      if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers});
      if(['','/index.html','/draw'].includes(path))return route(portal);
      if(path==='/draw/work')return route(portal+'work');
      if(path==='/admin'||path==='/draw/admin')return route(portal+'admin');
      const verify=/^\/(?:draw\/)?verify(?:\/([a-zA-Z0-9_-]+))?$/.exec(path);
      if(verify){
        const out=new URL('verify'+(verify[1]?'/'+verify[1]:''),portal);
        if(url.searchParams.has('number'))out.searchParams.set('number',url.searchParams.get('number'));
        return route(out.href);
      }
      return new Response(null,{status:404,headers});
    }
  };
}
