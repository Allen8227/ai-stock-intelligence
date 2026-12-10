// V1.9.3: mandatory server-side authentication for all research assets.
const C='__Secure-stock_v19', R='__Secure-stock_refresh', S='__Secure-stock_session', REMEMBER_AGE=30*24*60*60, H={'cache-control':'private, no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-frame-options':'DENY'};
const json=(x,status=200,extra={})=>new Response(JSON.stringify(x),{status,headers:{...H,'content-type':'application/json; charset=utf-8',...extra}});
const redir=location=>new Response(null,{status:303,headers:{...H,location}});
const cookie=(name,value='',age=0)=>name+'='+value+'; Path=/v19/'+(age===null?'':'; Max-Age='+age)+'; Secure; HttpOnly; SameSite=Strict';
const valid=t=>typeof t==='string'&&/^[A-Za-z0-9_.-]{20,3900}$/.test(t);
const validRefresh=t=>typeof t==='string'&&/^[A-Za-z0-9_.~-]{8,512}$/.test(t);
function readCookie(req,name){return (req.headers.get('cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='))?.slice(name.length+1)}
function token(req){const t=readCookie(req,C);return valid(t)?t:null}
function refreshState(req){const persistent=readCookie(req,R),temporary=readCookie(req,S);return validRefresh(persistent)?{value:persistent,remember:true}:validRefresh(temporary)?{value:temporary,remember:false}:null}
function cookies(response,values){const headers=new Headers(response.headers);for(const value of values)headers.append('Set-Cookie',value);return new Response(response.body,{status:response.status,statusText:response.statusText,headers})}
const clearCookies=response=>cookies(response,[cookie(C),cookie(R),cookie(S)]);
function issueCookies(response,a,remember){const lifetime=Math.min(3600,Math.max(1,(Number(a.expires_in)||3600)-30));return cookies(response,[cookie(C,a.access_token,remember?lifetime:null),cookie(R,remember?a.refresh_token:'',remember?REMEMBER_AGE:0),cookie(S,remember?'':a.refresh_token,remember?0:null)])}
function validPair(a){return valid(a?.access_token)&&validRefresh(a?.refresh_token)}
async function refresh(env,state){
 if(!state)return null;
 const a=await supa(env,'/auth/v1/token?grant_type=refresh_token',{method:'POST',data:{refresh_token:state.value}});
 if(!a.ok){if([400,401,403,422].includes(a.status)&&a.x?.message!=='Invalid API key')return null;throw new UpstreamError('AUTH-TOKEN','HTTP-'+a.status)}
 if(!validPair(a.x))throw new UpstreamError('AUTH-TOKEN','INVALID-RESPONSE');
 return a.x;
}
async function body(req){if(!req.headers.get('content-type')?.startsWith('application/json')||Number(req.headers.get('content-length')||0)>16384)throw Error('invalid');const raw=await req.text();if(raw.length>16384)throw Error('too large');const x=JSON.parse(raw);if(!x||typeof x!=='object'||Array.isArray(x))throw Error('invalid');return x}
class UpstreamError extends Error{constructor(stage,code){super(stage+' '+code);this.stage=stage;this.code=code}}
const upstreamStage=p=>p.startsWith('/auth/v1/token')?'AUTH-TOKEN':p.startsWith('/auth/v1/health')?'AUTH-HEALTH':p.startsWith('/auth/v1/user')?'AUTH-USER':p.startsWith('/functions/v1/stock-member-admin')?'ADMIN-SERVICE':p.startsWith('/rest/v1/stock_members')?'MEMBER':p.startsWith('/rest/v1/stock_preferences')?'PREFS':'AUTH-OTHER';
async function supa(env,path,{auth,method='GET',data,prefer,allowServerError=false}={}){
 const headers={apikey:env.SUPABASE_PUBLISHABLE_KEY,accept:'application/json'};
 if(auth)headers.authorization='Bearer '+auth;if(data!==undefined)headers['content-type']='application/json';if(prefer)headers.prefer=prefer;
 const stage=upstreamStage(path);let url;try{url=new URL(path,env.SUPABASE_URL);if(url.protocol!=='https:'||!url.hostname.endsWith('.supabase.co'))throw Error('invalid')}catch{throw new UpstreamError(stage,'CONFIG')}
 let r;try{r=await fetch(url.toString(),{method,headers,body:data===undefined?undefined:JSON.stringify(data),redirect:'manual'})}catch{throw new UpstreamError(stage,'NETWORK')}
 if(r.status>=300&&r.status<400)throw new UpstreamError(stage,'REDIRECT-'+r.status);
 if(r.status>=500&&!allowServerError)throw new UpstreamError(stage,'HTTP-'+r.status);
 let x=null;try{x=await r.json()}catch{}return {ok:r.ok,status:r.status,x};
}
async function member(env,t){
 if(!t)return null;const u=await supa(env,'/auth/v1/user',{auth:t});
 if([401,403].includes(u.status))return null;if(!u.ok)throw new UpstreamError('AUTH-USER','HTTP-'+u.status);
 const id=u.x?.id;if(!/^[0-9a-f-]{36}$/i.test(id||'')||!(u.x?.email_confirmed_at||u.x?.confirmed_at))return null;
 const r=await supa(env,'/rest/v1/stock_members?select=role,active&user_id=eq.'+id,{auth:t});if(!r.ok)throw new UpstreamError('MEMBER','HTTP-'+r.status);
 const m=r.x?.[0];return m?.active===true&&['admin','member'].includes(m.role)?{id,email:u.x.email||'',role:m.role}:null;
}
const assetNames=new Set(['data.json','research.json','credit.json','risk.json','recommendations.json','ai_portfolio.json','sync.json','selection.js']);
async function asset(env,url,path){const u=new URL(url);u.pathname=path;u.search='';const r=await env.ASSETS.fetch(new Request(u));const headers=new Headers(r.headers);for(const [k,v] of Object.entries(H))headers.set(k,v);headers.delete('etag');headers.delete('last-modified');return new Response(r.body,{status:r.status,headers})}
export async function handle(req,env){
 const u=new URL(req.url),p=u.pathname,m=req.method;
 // Only public branding assets and the existing login form are exposed.
 // Strip known campaign tracking without dropping functional parameters.
 if((m==='GET'||m==='HEAD')&&['/share','/v19/','/v19/platform/'].includes(p)){
  let changed=false;for(const k of [...u.searchParams.keys()])if(/^utm_/i.test(k)||['fbclid','gclid'].includes(k.toLowerCase())){u.searchParams.delete(k);changed=true}
  if(changed)return redir(p+u.search);
 }
 if((p==='/share'||p==='/share-card.png')&&(m==='GET'||m==='HEAD')){
  const r=await asset(env,u,p==='/share'?'/v19/':'/v19/share-card.png');
  const headers=new Headers(r.headers);if(p==='/share-card.png')headers.set('content-type','image/png');
  return new Response(m==='HEAD'?null:r.body,{status:r.status,headers});
 }
 if((p==='/'||p==='/index.html')&&(m==='GET'||m==='HEAD'))return redir('/v19/platform/');
 if(p==='/v19'&&(m==='GET'||m==='HEAD'))return redir('/v19/');
 if(!p.startsWith('/v19/'))return json({error:'請透過會員入口登入'},401);
 if(m!=='GET'&&req.headers.get('origin')!==u.origin)return json({error:'請從本網站操作'},403);
 if(p==='/v19/api/health'&&m==='GET'){
  const configured=!!(env.SUPABASE_URL&&env.SUPABASE_PUBLISHABLE_KEY);let upstream='NOT-CONFIGURED';
  if(configured)try{const r=await supa(env,'/auth/v1/health');upstream=r.ok?'OK':'HTTP-'+r.status}catch(e){upstream=e instanceof UpstreamError?e.code:'UNKNOWN'}
  return json({version:'1.9-preview',revision:'2.0.2-premium-gold',configured,upstream});
 }
 if(!env.SUPABASE_URL||!env.SUPABASE_PUBLISHABLE_KEY)return json({error:'雲端驗證尚未設定'},503);
 if(p==='/v19/'&&m==='GET')return asset(env,u,'/v19/');
 if(p==='/v19/portal.js'&&m==='GET')return asset(env,u,'/v19/portal.js');
 if(p==='/v19/api/login'&&m==='POST'){
  let x;try{x=await body(req)}catch{return json({error:'登入資料格式錯誤'},400)}
  if(typeof x.email!=='string'||!x.email.includes('@')||x.email.length>254||typeof x.password!=='string'||!x.password||x.password.length>128)return json({error:'請輸入電子郵件及密碼'},400);
  const a=await supa(env,'/auth/v1/token?grant_type=password',{method:'POST',data:{email:x.email.trim(),password:x.password}});
  if(a.status===429)return clearCookies(json({error:'登入嘗試過多，請稍後再試'},429));
  if(!a.ok){if(![400,401,403,422].includes(a.status)||a.x?.message==='Invalid API key')throw new UpstreamError('AUTH-TOKEN','HTTP-'+a.status);return clearCookies(json({error:'帳號、密碼或會員資格無效（AUTH-'+a.status+'）'},401))}
  if(!validPair(a.x))throw new UpstreamError('AUTH-TOKEN','INVALID-RESPONSE');
  const t=a.x.access_token,user=await member(env,t);if(!user){try{await supa(env,'/auth/v1/logout?scope=local',{auth:t,method:'POST'})}catch{}return clearCookies(json({error:'帳號、密碼或會員資格無效'},403))}
  return issueCookies(json({user}),a.x,x.remember===true);
 }
 let t=token(req);const state=refreshState(req);
 if(p==='/v19/api/logout'&&m==='POST'){
  try{let revoked=t?await supa(env,'/auth/v1/logout?scope=local',{auth:t,method:'POST'}):null;if(!revoked?.ok&&state){const a=await refresh(env,state);if(a)await supa(env,'/auth/v1/logout?scope=local',{auth:a.access_token,method:'POST'})}}catch{}
  return clearCookies(json({ok:true}));
 }
 let user=await member(env,t),rotated=null;
 if(!user&&state){rotated=await refresh(env,state);if(rotated){t=rotated.access_token;user=await member(env,t)}}
 if(!user){
  const response=p==='/v19/platform/'?redir('/v19/'):json({error:'請重新登入或聯繫管理員'},401);
  if(rotated)try{await supa(env,'/auth/v1/logout?scope=local',{auth:t,method:'POST'})}catch{}
  return t||state?clearCookies(response):response;
 }
 const response=await authorized(req,env,u,p,m,t,user);
 return rotated&&!response.headers.has('set-cookie')?issueCookies(response,rotated,state.remember):response;
}
async function authorized(req,env,u,p,m,t,user){
 if(p==='/v19/api/session'&&m==='GET')return json({user,admin_management:user.role==='admin'});
 if(p==='/v19/api/prefs'&&m==='GET'){const r=await supa(env,'/rest/v1/stock_preferences?select=watchlist,min_lots&user_id=eq.'+user.id,{auth:t});return r.ok?json({prefs:r.x?.[0]||{watchlist:[],min_lots:1000}}):json({error:'設定讀取失敗'},503)}
 if(p==='/v19/api/prefs'&&m==='PUT'){
  let x;try{x=await body(req)}catch{return json({error:'設定格式錯誤'},400)}
  if(!Array.isArray(x.watchlist)||x.watchlist.length>500||!x.watchlist.every(c=>typeof c==='string'&&/^(?:[1-9]\d{3}|00\d{2,4}[A-Z]?)$/.test(c))||![1000,5000,10000].includes(x.min_lots))return json({error:'設定格式錯誤'},400);
  const r=await supa(env,'/rest/v1/stock_preferences?on_conflict=user_id',{auth:t,method:'POST',data:{user_id:user.id,watchlist:[...new Set(x.watchlist)],min_lots:x.min_lots},prefer:'resolution=merge-duplicates,return=minimal'});return r.ok?json({ok:true}):json({error:'設定儲存失敗'},503);
 }
 if(p==='/v19/api/password'&&m==='POST'){
  let x;try{x=await body(req)}catch{return json({error:'密碼格式錯誤'},400)}
  if(typeof x.old!=='string'||x.old.length>128||typeof x.next!=='string'||x.next.length<12||x.next.length>128||x.old===x.next)return json({error:'新密碼至少12字元且不得相同'},400);
  const a=await supa(env,'/auth/v1/token?grant_type=password',{method:'POST',data:{email:user.email,password:x.old}});
  if(!a.ok||a.x?.user?.id!==user.id||!valid(a.x?.access_token))return json({error:'舊密碼驗證失敗'},403);
  const r=await supa(env,'/auth/v1/user',{auth:a.x.access_token,method:'PUT',data:{password:x.next}});if(!r.ok)return json({error:'密碼未修改，請聯繫管理員'},400);
  try{await supa(env,'/auth/v1/logout?scope=local',{auth:t,method:'POST'})}catch{}
  try{await supa(env,'/auth/v1/logout?scope=local',{auth:a.x.access_token,method:'POST'})}catch{}
  return clearCookies(json({ok:true}));
 }
 if(p.startsWith('/v19/api/admin/')){
  if(user.role!=='admin')return json({error:'僅管理員可操作'},403);
  const action=p.slice('/v19/api/admin/'.length);
  if(!['members','create','active','reset'].includes(action))return json({error:'找不到操作'},404);
  if(m!==(action==='members'?'GET':'POST'))return json({error:'不支援的操作'},405);
  let x={};if(m==='POST')try{x=await body(req)}catch{return json({error:'格式錯誤'},400)}
  // The user JWT, never the Cloudflare administrator secret, is sent to the Edge Function.
  // The function independently validates the caller and active administrator role.
  const data=action==='members'?{action}:action==='create'?{action,email:x.email,password:x.password}:action==='active'?{action,id:x.id,active:x.active}:{action,id:x.id,password:x.password};
  const a=await supa(env,'/functions/v1/stock-member-admin',{auth:t,method:'POST',data,allowServerError:true});
  if(a.ok&&a.x&&typeof a.x==='object'){
   if(action==='members'&&Array.isArray(a.x.members))return json({members:a.x.members,limit:a.x.limit});
   if(action!=='members'&&a.x.ok===true)return json({ok:true});
  }
  return json({error:typeof a.x?.error==='string'?a.x.error:'會員服務暫時異常（ADMIN-HTTP-'+a.status+'）'},[400,401,403,405,429,503].includes(a.status)?a.status:503);
 }
 if(p==='/v19/platform/'&&m==='GET'){
  const r=await asset(env,u,'/');if(!r.ok)return json({error:'平台讀取失敗'},503);
  let html=await r.text();if(!html.includes('src="profiles.js?v=1.7"')||!html.includes('StockWorkspace'))return json({error:'平台暫時無法使用'},503);
  html=html.replace(/<script defer src="profiles\.js[^"]*"><\/script>/,'<script defer src="/v19/platform/cloud.js"></script>').replace('<body>','<body style="visibility:hidden">').replace('本機自選清單','雲端會員自選清單').replace('帳號為瀏覽器本機工作區，不是伺服器登入或網站存取權限。','本正式網站採伺服器端會員登入驗證。').replace('自選股為本機保存；公開頁面只應包含公開行情及虛擬帳戶。','自選股與成交門檻依會員同步；模擬策略為共用研究帳戶，不執行真實交易。');
  if(user.role==='admin')html=html.replace('</head>','<script defer src="/v19/platform/admin.js"></script></head>');
  return new Response(html,{headers:{...H,'content-type':'text/html; charset=utf-8'}});
 }
 if(p==='/v19/platform/admin.js'&&m==='GET')return user.role==='admin'?asset(env,u,'/v19/admin-center.js'):json({error:'僅管理員可操作'},403);
 if(p==='/v19/platform/cloud.js'&&m==='GET')return asset(env,u,'/v19/cloud-workspace.js');
 if(p.startsWith('/v19/platform/')&&m==='GET'){const name=p.slice('/v19/platform/'.length);if(assetNames.has(name))return asset(env,u,'/'+name)}
 return json({error:'找不到頁面'},404);
}
export default {async fetch(req,env){try{return await handle(req,env)}catch(e){const code=e instanceof UpstreamError?e.stage+' / '+e.code:'WORKER-INTERNAL';console.error('V2.0.2 private failure',code);return json({error:'雲端驗證暫時無法使用（'+code+'）',code},503)}}};
