// V1.9 Private: verified Cloudflare Worker-level Access only.
const headers={'cache-control':'private, no-store, max-age=0','x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-frame-options':'DENY'};
const denied=()=>new Response('Access required. Enable Cloudflare Access for this Worker.',{status:403,headers:{...headers,'content-type':'text/plain; charset=utf-8'}});
export async function handle(request,env,ctx){
 if(!ctx?.access)return denied();
 const url=new URL(request.url);
 if(request.method!=='GET'&&request.method!=='HEAD')return new Response('Method not allowed',{status:405,headers:{...headers,allow:'GET, HEAD'}});
 if(url.pathname==='/v19'||url.pathname.startsWith('/v19/'))return new Response(null,{status:303,headers:{...headers,location:'/'}});
 const res=await env.ASSETS.fetch(request);
 const h=new Headers(res.headers);for(const [key,value] of Object.entries(headers))h.set(key,value);
 h.delete('etag');h.delete('last-modified');
 return new Response(request.method==='HEAD'?null:res.body,{status:res.status,headers:h});
}
export default {fetch:handle};
