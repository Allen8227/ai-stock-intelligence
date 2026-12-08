// V1.9.3: mandatory server-side authentication for all research assets.
const C='__Secure-stock_v19', H={'cache-control':'private, no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-frame-options':'DENY'};
const json=(x,status=200,extra={})=>new Response(JSON.stringify(x),{status,headers:{...H,'content-type':'application/json; charset=utf-8',...extra}});
const redir=location=>new Response(null,{status:303,headers:{...H,location}});
const cookie=(token='',age=0)=>C+'='+token+'; Path=/v19/; Max-Age='+age+'; Secure; HttpOnly; SameSite=Strict';
const valid=t=>typeof t==='string'&&/^[A-Za-z0-9_.-]{20,3900}$/.test(t);
function token(req){const t=(req.headers.get('cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(C+'='))?.slice(C.length+1);return valid(t)?t:null}
async function body(req){if(!req.headers.get('content-type')?.startsWith('application/json')||Number(req.headers.get('content-length')||0)>16384)throw Error('invalid');const raw=await req.text();if(raw.length>16384)throw Error('too large');const x=JSON.parse(raw);if(!x||typeof x!=='object'||Array.isArray(x))throw Error('invalid');return x}
class UpstreamError extends Error{constructor(stage,code){super(stage+' '+code);this.stage=stage;this.code=code}}
const upstreamStage=p=>p.startsWith('/auth/v1/token')?'AUTH-TOKEN':p.startsWith('/auth/v1/health')?'AUTH-HEALTH':p.startsWith('/auth/v1/user')?'AUTH-USER':p.startsWith('/rest/v1/stock_members')?'MEMBER':p.startsWith('/rest/v1/stock_preferences')?'PREFS':'AUTH-OTHER';
async function supa(env,path,{auth,method='GET',data,prefer}={}){
 const headers={apikey:env.SUPABASE_PUBLISHABLE_KEY,accept:'application/json'};
 if(auth)headers.authorization='Bearer '+auth;if(data!==undefined)headers['content-type']='application/json';if(prefer)headers.prefer=prefer;
 const stage=upstreamStage(path);let url;try{url=new URL(path,env.SUPABASE_URL);if(url.protocol!=='https:'||!url.hostname.endsWith('.supabase.co'))throw Error('invalid')}catch{throw new UpstreamError(stage,'CONFIG')}
 let r;try{r=await fetch(url.toString(),{method,headers,body:data===undefined?undefined:JSON.stringify(data),redirect:'manual'})}catch{throw new UpstreamError(stage,'NETWORK')}
 if(r.status>=300&&r.status<400)throw new UpstreamError(stage,'REDIRECT-'+r.status);
 if(r.status>=500)throw new UpstreamError(stage,'HTTP-'+r.status);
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
 if((p==='/'||p==='/index.html')&&(m==='GET'||m==='HEAD'))return redir('/v19/platform/');
 if(p==='/v19'&&(m==='GET'||m==='HEAD'))return redir('/v19/');
 if(!p.startsWith('/v19/'))return json({error:'請透過會員入口登入'},401);
 if(m!=='GET'&&req.headers.get('origin')!==u.origin)return json({error:'請從本網站操作'},403);
 if(p==='/v19/api/health'&&m==='GET'){
  const configured=!!(env.SUPABASE_URL&&env.SUPABASE_PUBLISHABLE_KEY);let upstream='NOT-CONFIGURED';
  if(configured)try{const r=await supa(env,'/auth/v1/health');upstream=r.ok?'OK':'HTTP-'+r.status}catch(e){upstream=e instanceof UpstreamError?e.code:'UNKNOWN'}
  return json({version:'1.9-preview',revision:'1.9.3-private-required',configured,upstream});
 }
 if(!env.SUPABASE_URL||!env.SUPABASE_PUBLISHABLE_KEY)return json({error:'雲端驗證尚未設定'},503);
 if(p==='/v19/'&&m==='GET')return asset(env,u,'/v19/');
 if(p==='/v19/portal.js'&&m==='GET')return asset(env,u,'/v19/portal.js');
 if(p==='/v19/api/login'&&m==='POST'){
  let x;try{x=await body(req)}catch{return json({error:'登入資料格式錯誤'},400)}
  if(typeof x.email!=='string'||!x.email.includes('@')||x.email.length>254||typeof x.password!=='string'||!x.password||x.password.length>128)return json({error:'請輸入電子郵件及密碼'},400);
  const a=await supa(env,'/auth/v1/token?grant_type=password',{method:'POST',data:{email:x.email.trim(),password:x.password}});
  if(a.status===429)return json({error:'登入嘗試過多，請稍後再試'},429,{'set-cookie':cookie()});
  if(!a.ok){if(![400,401,403,422].includes(a.status)||a.x?.message==='Invalid API key')throw new UpstreamError('AUTH-TOKEN','HTTP-'+a.status);return json({error:'帳號、密碼或會員資格無效（AUTH-'+a.status+'）'},401,{'set-cookie':cookie()})}
  if(!valid(a.x?.access_token))throw new UpstreamError('AUTH-TOKEN','INVALID-RESPONSE');
  const t=a.x.access_token,user=await member(env,t);if(!user)return json({error:'帳號、密碼或會員資格無效'},403,{'set-cookie':cookie()});
  return json({user},200,{'set-cookie':cookie(t,Math.min(3600,Math.max(1,Number(a.x.expires_in)||3600)))});
 }
 const t=token(req);
 if(p==='/v19/api/logout'&&m==='POST'){if(t)try{await supa(env,'/auth/v1/logout?scope=local',{auth:t,method:'POST'})}catch{}return json({ok:true},200,{'set-cookie':cookie()})}
 const user=await member(env,t);
 if(!user)return p==='/v19/platform/'?redir('/v19/'):json({error:'請重新登入或聯繫管理員'},401,{'set-cookie':cookie()});
 if(p==='/v19/api/session'&&m==='GET')return json({user,admin_management:user.role==='admin'&&typeof env.SUPABASE_ADMIN_SECRET==='string'&&env.SUPABASE_ADMIN_SECRET.startsWith('sb_secret_')});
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
  return json({ok:true},200,{'set-cookie':cookie()});
 }
 if(p.startsWith('/v19/api/admin/')){
  if(user.role!=='admin')return json({error:'僅管理員可操作'},403);
  if(!env.SUPABASE_ADMIN_SECRET)return json({error:'管理功能尚未設定伺服器密鑰，請使用會員後台'},503);
  const adminCall=async(path,method='GET',data,prefer)=>{
   const secret=env.SUPABASE_ADMIN_SECRET;if(!secret.startsWith('sb_secret_'))throw new UpstreamError('ADMIN','CONFIG');
   const headers={apikey:secret,accept:'application/json','user-agent':'AI-Stock-Intelligence-Worker/1.9.2'};if(data!==undefined)headers['content-type']='application/json';if(prefer)headers.prefer=prefer;
   const u=new URL(path,env.SUPABASE_URL);if(u.protocol!=='https:'||!u.hostname.endsWith('.supabase.co'))throw new UpstreamError('ADMIN','CONFIG');
   const r=await fetch(u.toString(),{method,headers,body:data===undefined?undefined:JSON.stringify(data),redirect:'error'});let x=null;try{x=await r.json()}catch{}return {ok:r.ok,status:r.status,x};
  };
  const memberRows=async()=>{const v=await adminCall('/rest/v1/stock_members?select=user_id,role,active');if(!v.ok||!Array.isArray(v.x))throw new UpstreamError('ADMIN','MEMBERS');return v.x};
  if(p==='/v19/api/admin/members'&&m==='GET'){
   const [a,rows]=await Promise.all([adminCall('/auth/v1/admin/users?page=1&per_page=100'),memberRows()]);if(!a.ok||!Array.isArray(a.x?.users))return json({error:'會員清單無法取得'},503);
   return json({members:a.x.users.map(x=>{const row=rows.find(y=>y.user_id===x.id);return {id:x.id,email:x.email||'',role:row?.role||'未開通',active:row?.active===true,last_sign_in_at:x.last_sign_in_at||null,confirmed:!!x.email_confirmed_at}}),limit:100});
  }
  if(m!=='POST')return json({error:'不支援的操作'},405);
  let x;try{x=await body(req)}catch{return json({error:'格式錯誤'},400)}
  const pass=v=>typeof v==='string'&&v.length>=12&&v.length<=72&&new TextEncoder().encode(v).length<=72;
  if(p==='/v19/api/admin/create'){
   if(typeof x.email!=='string'||!x.email.includes('@')||x.email.length>254||!pass(x.password))return json({error:'請輸入電子郵件及至少12字元、最多72位元組密碼'},400);
   const a=await adminCall('/auth/v1/admin/users','POST',{email:x.email.trim(),password:x.password,email_confirm:true});
   const id=a.x?.id??a.x?.user?.id;if(!a.ok||!(/^[0-9a-f-]{36}$/i.test(id||'')))return json({error:'帳號建立失敗，請確認是否已存在'},400);
   const b=await adminCall('/rest/v1/stock_members','POST',{user_id:id,role:'member',active:true},'return=minimal');
   return b.ok?json({ok:true}):json({error:'帳號已建立但未開通，請重新整理清單並啟用'},503);
  }
  if(typeof x.id!=='string'||!(/^[0-9a-f-]{36}$/i.test(x.id))||x.id===user.id)return json({error:'不得操作自己的管理員帳號'},400);
  const rows=await memberRows(),target=rows.find(y=>y.user_id===x.id);
  if(target?.role==='admin')return json({error:'不得修改其他管理員'},403);
  if(p==='/v19/api/admin/active'){
   if(typeof x.active!=='boolean')return json({error:'狀態格式錯誤'},400);
   const a=await adminCall('/rest/v1/stock_members?on_conflict=user_id','POST',{user_id:x.id,role:'member',active:x.active},'resolution=merge-duplicates,return=minimal');
   return a.ok?json({ok:true}):json({error:'狀態修改失敗'},503);
  }
  if(p==='/v19/api/admin/reset'){
   if(!target||!pass(x.password))return json({error:'請選擇會員並輸入至少12字元、最多72位元組密碼'},400);
   const a=await adminCall('/auth/v1/admin/users/'+x.id,'PUT',{password:x.password});
   return a.ok?json({ok:true}):json({error:'密碼重設失敗'},400);
  }
  return json({error:'找不到操作'},404);
 }
 if(p==='/v19/platform/'&&m==='GET'){
  const r=await asset(env,u,'/');if(!r.ok)return json({error:'平台讀取失敗'},503);
  let html=await r.text();if(!html.includes('src="profiles.js?v=1.7"')||!html.includes('StockWorkspace'))return json({error:'平台版本不相容'},503);
  html=html.replace(/<script defer src="profiles\.js[^"]*"><\/script>/,'<script defer src="/v19/platform/cloud.js"></script>').replace('<body>','<body style="visibility:hidden">').replace('訪客｜帳號','雲端會員｜帳號').replace('智慧投資分析 V1.8.3','智慧投資分析 V1.9.1 Private').replace('台股研究平台 V1.8.3','台股研究平台 V1.9.1 Private').replace('V1.8.3 · 資料日期','V1.9.1 Private · 資料日期');
  if(user.role==='admin')html=html.replace('</head>','<script defer src="/v19/platform/admin.js"></script></head>');
  html=html.replaceAll('V1.9.1 Private','V1.9.3 Private');
  return new Response(html,{headers:{...H,'content-type':'text/html; charset=utf-8'}});
 }
 if(p==='/v19/platform/admin.js'&&m==='GET')return user.role==='admin'?asset(env,u,'/v19/admin-center.js'):json({error:'僅管理員可操作'},403);
 if(p==='/v19/platform/cloud.js'&&m==='GET')return asset(env,u,'/v19/cloud-workspace.js');
 if(p.startsWith('/v19/platform/')&&m==='GET'){const name=p.slice('/v19/platform/'.length);if(assetNames.has(name))return asset(env,u,'/'+name)}
 return json({error:'找不到頁面'},404);
}
export default {async fetch(req,env){try{return await handle(req,env)}catch(e){const code=e instanceof UpstreamError?e.stage+' / '+e.code:'WORKER-INTERNAL';console.error('V1.9.3 private failure',code);return json({error:'雲端驗證暫時無法使用（'+code+'）',code},503)}}};
