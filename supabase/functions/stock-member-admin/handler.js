// Server-only member management; no caller-supplied role or credential.
const out=(x,status=200)=>Response.json(x,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const isId=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const pass=x=>typeof x==='string'&&x.length>=12&&new TextEncoder().encode(x).length<=72;
class ServiceError extends Error{constructor(code){super(code);this.code=code}}
export function createHandler(env,callFetch=fetch){
 return async req=>{
  try{
   if(req.method!=='POST')return out({error:'不支援的操作'},405);
   const auth=req.headers.get('authorization')||'';
   if(!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(auth))return out({error:'請登入'},401);
   const parseKey=(name)=>{try{return JSON.parse(env(name)||'{}').default||''}catch{return ''}};
   const url=env('SUPABASE_URL'),pub=parseKey('SUPABASE_PUBLISHABLE_KEYS')||env('SUPABASE_ANON_KEY'),sec=parseKey('SUPABASE_SECRET_KEYS')||env('SUPABASE_SERVICE_ROLE_KEY');
   if(!url||!pub||!sec)throw new ServiceError('CONFIG');
   const upstream=async(path,method='GET',data,prefer,privileged=false)=>{
    const key=privileged?sec:pub;
    const headers={apikey:key,accept:'application/json','user-agent':'AI-Stock-Member-Service/1.9.4'};
    if(!privileged)headers.authorization=auth;else if(!key.startsWith('sb_secret_'))headers.authorization='Bearer '+key;
    if(data!==undefined)headers['content-type']='application/json';if(prefer)headers.prefer=prefer;
    let r;try{r=await callFetch(new URL(path,url).toString(),{method,headers,body:data===undefined?undefined:JSON.stringify(data),redirect:'manual'})}catch{throw new ServiceError('UPSTREAM-NETWORK')}
    let x=null;try{x=await r.json()}catch{}return {ok:r.ok,status:r.status,x};
   };
   const u=await upstream('/auth/v1/user');
   if(!u.ok||!isId(u.x?.id)||!(u.x?.email_confirmed_at||u.x?.confirmed_at))return out({error:'請重新登入'},401);
   const uid=u.x.id;
   const mine=await upstream('/rest/v1/stock_members?select=role,active&user_id=eq.'+uid);
   if(!mine.ok)throw new ServiceError('ROLE-'+mine.status);
   if(mine.x?.[0]?.role!=='admin'||mine.x[0].active!==true)return out({error:'僅最高管理員可操作'},403);
   const raw=await req.text();if(raw.length>16384)return out({error:'資料過長'},400);
   let x;try{x=JSON.parse(raw)}catch{return out({error:'格式錯誤'},400)}
   if(!x||typeof x!=='object'||Array.isArray(x))return out({error:'格式錯誤'},400);
   const admin=(path,m='GET',data,prefer)=>upstream(path,m,data,prefer,true);
   const rows=async(path='/rest/v1/stock_members?select=user_id,role,active')=>{const r=await admin(path);if(!r.ok||!Array.isArray(r.x))throw new ServiceError('MEMBERS-'+r.status);return r.x};
   if(x.action==='members'){
    const [a,all]=await Promise.all([admin('/auth/v1/admin/users?page=1&per_page=100'),rows()]);
    if(!a.ok||!Array.isArray(a.x?.users))throw new ServiceError('LIST-'+a.status);
    return out({members:a.x.users.map(v=>{const m=all.find(k=>k.user_id===v.id);return {id:v.id,email:v.email||'',role:m?.role||'未開通',active:m?.active===true,last_sign_in_at:v.last_sign_in_at||null,confirmed:!!v.email_confirmed_at}}),limit:100});
   }
   if(x.action==='create'){
    if(typeof x.email!=='string'||x.email.length>254||!x.email.includes('@')||!pass(x.password))return out({error:'請輸入正確信箱及至少12字元、最多72位元組的初始密碼'},400);
    const a=await admin('/auth/v1/admin/users','POST',{email:x.email.trim().toLowerCase(),password:x.password,email_confirm:true});
    const id=a.x?.id??a.x?.user?.id;
    if(!a.ok||!isId(id))return out({error:'帳號建立失敗，請確認信箱是否重複或密碼符合規則（AUTH-'+a.status+'）'},a.status===429?429:400);
    const m=await admin('/rest/v1/stock_members','POST',{user_id:id,role:'member',active:true},'return=minimal');
    if(!m.ok)return out({error:'帳號已建立但尚未開通，請更新清單後啟用（MEMBER-'+m.status+'）'},503);
    return out({ok:true});
   }
   if(!['active','reset'].includes(x.action))return out({error:'不支援的操作'},400);
   if(!isId(x.id)||x.id===uid)return out({error:'不可修改自己的管理員帳號'},400);
   const target=(await rows('/rest/v1/stock_members?select=user_id,role,active&user_id=eq.'+x.id))[0];
   if(target?.role==='admin')return out({error:'不可修改其他管理員'},403);
   if(x.action==='active'){
    if(typeof x.active!=='boolean')return out({error:'狀態格式錯誤'},400);
    // Never upsert into an existing administrator row. Filter update by non-admin role.
    const a=target?await admin('/rest/v1/stock_members?user_id=eq.'+x.id+'&role=eq.member','PATCH',{active:x.active},'return=representation'):await admin('/rest/v1/stock_members','POST',{user_id:x.id,role:'member',active:x.active},'return=representation');
    return a.ok&&Array.isArray(a.x)&&a.x.length===1?out({ok:true}):out({error:'狀態修改失敗，請更新清單（MEMBER-'+a.status+'）'},503);
   }
   if(target?.role!=='member'||!pass(x.password))return out({error:'請選擇一般會員並輸入有效新密碼'},400);
   const a=await admin('/auth/v1/admin/users/'+x.id,'PUT',{password:x.password});
   return a.ok?out({ok:true}):out({error:'密碼重設失敗（AUTH-'+a.status+'）'},400);
  }catch(e){const code=e instanceof ServiceError?e.code:'INTERNAL';console.error('stock-member-admin',code);return out({error:'會員服務暫時異常（'+code+'）',code},503)}
 }
}
