import assert from 'node:assert/strict';
import {handle} from '../worker/auth-preview.mjs';
import fs from 'node:fs';
const source=fs.readFileSync(new URL('../supabase/functions/stock-member-admin/handler.js',import.meta.url),'utf8');
const {createHandler}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const base='https://test.example',uid='11111111-1111-1111-1111-111111111111',token='fake.test.012345678901234567890',env={SUPABASE_URL:'https://fixture.supabase.co',SUPABASE_PUBLISHABLE_KEY:'fake',ASSETS:{fetch:async req=>new Response(new URL(req.url).pathname==='/'?'<html><head></head><body><script defer src="profiles.js?v=1.7"></script>StockWorkspace</body></html>':'asset')}};
let active=true,preference,role='member',adminWrites=0,edgeCalls=0,refreshCalls=0,logoutCalls=0,refreshRejected=false,refreshUnavailable=false;const refreshToken='fixture-refresh-token-123',rotatedRefresh='fixture-refresh-token-456';const target='22222222-2222-2222-2222-222222222222';
const edgeEnv={SUPABASE_URL:'https://fixture.supabase.co',SUPABASE_PUBLISHABLE_KEYS:JSON.stringify({default:'fake'}),SUPABASE_SECRET_KEYS:JSON.stringify({default:'sb_secret_fixture'})};
const mockFetch=async(url,options)=>{
 if(url.includes('/functions/v1/stock-member-admin')){edgeCalls++;assert.equal(options.headers.apikey,'fake');assert.equal(options.headers.authorization,'Bearer '+token);return edgeHandler(new Request(url,options))}
 if(options.headers.apikey==='sb_secret_fixture'){
  if(url.includes('/auth/v1/admin/users?page='))return Response.json({users:[{id:uid,email:'test@example.com',email_confirmed_at:'2026-12-08'},{id:target,email:'member@example.com'}]});
  if(url.includes('/auth/v1/admin/users')&&options.method==='POST'){adminWrites++;return Response.json({id:target})}
  if(url.includes('/auth/v1/admin/users/')&&options.method==='PUT'){adminWrites++;return Response.json({id:target})}
  if(url.includes('/stock_members')&&options.method==='POST'){adminWrites++;return new Response(null,{status:201})}
  if(url.includes('/stock_members')&&options.method==='PATCH'){adminWrites++;return Response.json([{user_id:target,role:'member',active:false}])}
  if(url.includes('/stock_members?')&&url.includes('user_id=eq.'))return Response.json([{user_id:target,role:'member',active:true}]);
  if(url.includes('/stock_members'))return Response.json([{user_id:uid,role:'admin',active:true},{user_id:target,role:'member',active:true}]);
 }
 if(url.includes('/auth/v1/health'))return Response.json({status:'ok'});
 if(url.includes('grant_type=refresh_token')){refreshCalls++;assert.equal(JSON.parse(options.body).refresh_token,refreshToken);if(refreshUnavailable)return Response.json({error:'temporary'},{status:503});if(refreshRejected)return Response.json({error:'invalid_grant'},{status:400});return Response.json({access_token:token,refresh_token:rotatedRefresh,expires_in:3600,user:{id:uid}})}
 if(url.includes('/token'))return Response.json({access_token:token,refresh_token:refreshToken,expires_in:3600,user:{id:uid}});
 if(url.includes('/auth/v1/user'))return Response.json({id:uid,email:'test@example.com',email_confirmed_at:'2026-12-08'});
 if(url.includes('/stock_members'))return Response.json([{role,active}]);
 if(url.includes('/stock_preferences')){if(options.method==='POST'){preference=JSON.parse(options.body);return new Response(null,{status:201})}return Response.json([{watchlist:['2330'],min_lots:1000}])}
 if(url.includes('/logout')){logoutCalls++;return new Response(null,{status:204})}return new Response(null,{status:404});
};
const edgeHandler=createHandler(k=>edgeEnv[k],mockFetch);globalThis.fetch=mockFetch;
const req=(p,method='GET',data,auth=false,origin=base)=>new Request(base+p,{method,headers:{...(auth?{cookie:'__Secure-stock_v19='+token}:{}),...(method!=='GET'?{origin,'content-type':'application/json'}:{})},body:data?JSON.stringify(data):undefined});
const root=await handle(req('/'),env);assert.equal(root.status,303);assert.equal(root.headers.get('location'),'/v19/platform/');
assert.equal((await handle(req('/index.html'),env)).status,303);
for(const path of ['/data.json','/research.json','/credit.json','/risk.json','/recommendations.json','/ai_portfolio.json','/sync.json','/selection.js','/profiles.js','/v19/cloud-workspace.js','/v19/admin-center.js','/v19/platform/%2e%2e/data.json','/v19/platform/data.json?direct=1','/v19/index.html','/v19/api/admin/members']){
 const res=await handle(req(path),env);assert.equal(res.status,401,path);assert(!((await res.text()).includes('StockWorkspace')),path);
}
for(const path of ['/data.json','/index.html','/selection.js','/v19/cloud-workspace.js','/v19/platform/unknown.js']){
 const res=await handle(req(path,'GET',null,true),env);assert([303,401,404].includes(res.status),path);
}
assert.equal((await handle(req('/v19/'),env)).status,200);
for(const p of ['/share','/share-card.png']){for(const method of ['GET','HEAD']){const res=await handle(req(p,method),env);assert.equal(res.status,200);if(method==='HEAD')assert.equal(await res.text(),'');assert(!res.headers.has('set-cookie'))}}
for(const [p,expected] of [['/?utm_source=chatgpt.com','/v19/platform/'],['/share?utm_source=chatgpt.com&utm_medium=test','/share'],['/v19/?error=workspace&utm_source=chatgpt.com','/v19/?error=workspace'],['/v19/platform/?utm_source=chatgpt.com','/v19/platform/']]){const res=await handle(req(p),env);assert.equal(res.status,303);assert.equal(res.headers.get('location'),expected)}
const shareMeta=fs.readFileSync(new URL('../site/v19/index.html',import.meta.url),'utf8'),platformMeta=fs.readFileSync(new URL('../site/index.html',import.meta.url),'utf8');
for(const html of [shareMeta,platformMeta]){assert(html.includes('property="og:title" content="AI STOCK INTELLIGENCE"'));assert(html.includes('property="og:description" content="智慧選股｜法人籌碼｜技術分析｜量化研究"'));assert(html.includes('property="og:image" content="https://ai-stock-intelligence.ai-future.workers.dev/share-card.png"'));assert(!/property="og:[^"]+" content="[^"]*(chatgpt|V1\\.8\\.1)/i.test(html))}
const png=fs.readFileSync(new URL('../site/v19/share-card.png',import.meta.url));assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(png.readUInt32BE(16),600);assert.equal(png.readUInt32BE(20),315);
assert(shareMeta.includes('id="shareLogin"'));assert(platformMeta.includes('id="shareDesktop"')&&platformMeta.includes('id="shareMobile"'));
assert.equal((await handle(req('/v19/share-card.png'),env)).status,401);
console.log('Clean share URL, public branding, preview metadata, image, HEAD and private-data isolation passed');
assert.equal((await handle(req('/v19/portal.js'),env)).status,200);
const health=await handle(req('/v19/api/health'),env);assert.equal(health.status,200);assert.equal((await health.json()).upstream,'OK');
assert.equal((await handle(req('/v19/platform/'),env)).status,303);
assert.equal((await handle(req('/v19/platform/data.json'),env)).status,401);
assert.equal((await handle(req('/v19/api/prefs','PUT',{watchlist:['2330'],min_lots:1000},true,'https://evil.example'),env)).status,403);
const login=await handle(req('/v19/api/login','POST',{email:'test@example.com',password:'example'}),env);assert.equal(login.status,200);assert(login.headers.get('set-cookie').includes('HttpOnly'));assert(!(await login.text()).includes(token));
const page=await handle(req('/v19/platform/','GET',null,true),env);assert.equal(page.status,200);assert((await page.text()).includes('/v19/platform/cloud.js'));
for(const path of ['/v19/platform/data.json','/v19/platform/research.json','/v19/platform/selection.js']){const res=await handle(req(path,'GET',null,true),env);assert.equal(res.status,200);assert(res.headers.get('cache-control').includes('no-store'));}
assert.equal((await handle(req('/v19/api/prefs','PUT',{watchlist:['2330'],min_lots:5000,user_id:'another'},true),env)).status,200);assert.equal(preference.user_id,uid);
assert.equal((await handle(req('/v19/api/prefs','PUT',{watchlist:['bad'],min_lots:5},true),env)).status,400);
assert.equal((await handle(req('/v19/api/admin/members','GET',null,true),env)).status,403);
assert.equal(edgeCalls,0);
assert.equal((await edgeHandler(new Request(base,{method:'POST',body:'{}'}))).status,401);
const direct=action=>new Request(base,{method:'POST',headers:{authorization:'Bearer '+token},body:JSON.stringify(action)});
assert.equal((await edgeHandler(direct({action:'members'}))).status,403);
role='admin';assert.equal((await handle(req('/v19/api/session','GET',null,true),env)).status,200);
assert.equal((await handle(req('/v19/api/admin/create','POST',{email:'new@example.com',password:'short'},true),env)).status,400);
assert.equal(adminWrites,0);
const list=await handle(req('/v19/api/admin/members','GET',null,true),env);assert.equal(list.status,200);assert.equal((await list.json()).members.length,2);
assert.equal((await handle(req('/v19/api/admin/active','POST',{id:uid,active:false},true),env)).status,400);
assert.equal((await handle(req('/v19/api/admin/create','POST',{email:'new@example.com',password:'fixture-strong-password',role:'admin'},true),env)).status,200);assert.equal(adminWrites,2);
assert.equal((await handle(req('/v19/api/admin/active','POST',{id:target,active:false},true),env)).status,200);
assert.equal((await handle(req('/v19/api/admin/reset','POST',{id:target,password:'fixture-new-password'},true),env)).status,200);
assert.equal((await handle(req('/v19/platform/admin.js','GET',null,true),env)).status,200);
role='member';assert.equal((await handle(req('/v19/platform/admin.js','GET',null,true),env)).status,403);assert.equal((await handle(req('/v19/api/admin/active','POST',{id:target,active:true},true),env)).status,403);assert.equal(adminWrites,4);assert.equal((await edgeHandler(direct({action:'active',id:target,active:true}))).status,403);assert.equal(adminWrites,4);
role='member';assert.equal((await handle(req('/v19/api/prefs','PUT',{watchlist:['00937B'],min_lots:1000},true),env)).status,200);
active=false;assert.equal((await handle(req('/v19/api/session','GET',null,true),env)).status,401);assert.equal((await handle(req('/v19/platform/data.json','GET',null,true),env)).status,401);
assert.equal((await handle(req('/v19/api/login','POST',{email:'test@example.com',password:'example'}),env)).status,403);
// Persistent/session cookies, refresh rotation, member revalidation and logout.
active=true;
const remembered=await handle(req('/v19/api/login','POST',{email:'test@example.com',password:'example',remember:true}),env);
const rememberedCookies=remembered.headers.getSetCookie();
assert.equal(remembered.status,200);assert.equal(rememberedCookies.length,3);
assert(rememberedCookies.some(c=>c.startsWith('__Secure-stock_refresh='+refreshToken+';')&&c.includes('Max-Age=2592000')));
assert(rememberedCookies.every(c=>c.includes('HttpOnly')&&c.includes('Secure')&&c.includes('SameSite=Strict')));
assert(!(await remembered.text()).includes(refreshToken));
const temporary=await handle(req('/v19/api/login','POST',{email:'test@example.com',password:'example',remember:false}),env);
assert(temporary.headers.getSetCookie().some(c=>c.startsWith('__Secure-stock_session='+refreshToken+';')&&!c.includes('Max-Age')));
assert(temporary.headers.getSetCookie().some(c=>c.startsWith('__Secure-stock_refresh=;')&&c.includes('Max-Age=0')));
const refreshReq=(path,method='GET',persistent=true)=>new Request(base+path,{method,headers:{cookie:(persistent?'__Secure-stock_refresh=':'__Secure-stock_session=')+refreshToken,...(method==='POST'?{origin:base}:{})}});
const restored=await handle(refreshReq('/v19/platform/'),env);assert.equal(restored.status,200);assert(restored.headers.getSetCookie().some(c=>c.startsWith('__Secure-stock_refresh='+rotatedRefresh+';')));
assert.equal(refreshCalls,1);
const sessionRestored=await handle(refreshReq('/v19/api/session','GET',false),env);assert.equal(sessionRestored.status,200);assert(sessionRestored.headers.getSetCookie().some(c=>c.startsWith('__Secure-stock_session='+rotatedRefresh+';')&&!c.includes('Max-Age')));
const out=await handle(refreshReq('/v19/api/logout','POST'),env);assert.equal(out.status,200);assert.equal(out.headers.getSetCookie().length,3);assert(out.headers.getSetCookie().every(c=>c.includes('Max-Age=0')));assert(logoutCalls>0);
refreshRejected=true;const expired=await handle(refreshReq('/v19/platform/'),env);assert.equal(expired.status,303);assert(expired.headers.getSetCookie().every(c=>c.includes('Max-Age=0')));refreshRejected=false;
active=false;const blocked=await handle(refreshReq('/v19/platform/data.json'),env);assert.equal(blocked.status,401);assert(blocked.headers.getSetCookie().every(c=>c.includes('Max-Age=0')));active=true;
refreshUnavailable=true;await assert.rejects(()=>handle(refreshReq('/v19/api/session'),env),/HTTP-503/);refreshUnavailable=false;
globalThis.fetch=async()=>{throw Error('connection failed')};
const failed=await handle(req('/v19/api/health'),env);assert.equal((await failed.json()).upstream,'NETWORK');
console.log('V2.0 Worker + independent Edge Function tests, member CRUD, no Cloudflare secret, protected assets and permissions passed');
