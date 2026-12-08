import assert from 'node:assert/strict';
import {handle} from '../worker/auth-preview.mjs';
const base='https://test.example',uid='11111111-1111-1111-1111-111111111111',token='fake.test.token.012345678901234567890',env={SUPABASE_URL:'https://fixture.supabase.co',SUPABASE_PUBLISHABLE_KEY:'fake',ASSETS:{fetch:async req=>new Response(new URL(req.url).pathname==='/'?'<html><head></head><body><script defer src="profiles.js?v=1.7"></script>StockWorkspace</body></html>':'asset')}};
let active=true,preference;
globalThis.fetch=async(url,options)=>{
 if(url.includes('/auth/v1/health'))return Response.json({status:'ok'});
 if(url.includes('/token'))return Response.json({access_token:token,expires_in:3600,user:{id:uid}});
 if(url.includes('/auth/v1/user'))return Response.json({id:uid,email:'test@example.com'});
 if(url.includes('/stock_members'))return Response.json([{role:'member',active}]);
 if(url.includes('/stock_preferences')){if(options.method==='POST'){preference=JSON.parse(options.body);return new Response(null,{status:201})}return Response.json([{watchlist:['2330'],min_lots:1000}])}
 if(url.includes('/logout'))return new Response(null,{status:204});return new Response(null,{status:404});
};
const req=(p,method='GET',data,auth=false,origin=base)=>new Request(base+p,{method,headers:{...(auth?{cookie:'__Secure-stock_v19='+token}:{}),...(method!=='GET'?{origin,'content-type':'application/json'}:{})},body:data?JSON.stringify(data):undefined});
assert.equal((await handle(req('/'),env)).status,200);
const health=await handle(req('/v19/api/health'),env);assert.equal(health.status,200);assert.equal((await health.json()).upstream,'OK');
assert.equal((await handle(req('/v19/platform/'),env)).status,303);
assert.equal((await handle(req('/v19/platform/data.json'),env)).status,401);
assert.equal((await handle(req('/v19/api/prefs','PUT',{watchlist:['2330'],min_lots:1000},true,'https://evil.example'),env)).status,403);
const login=await handle(req('/v19/api/login','POST',{email:'test@example.com',password:'example'}),env);assert.equal(login.status,200);assert(login.headers.get('set-cookie').includes('HttpOnly'));assert(!(await login.text()).includes(token));
const page=await handle(req('/v19/platform/','GET',null,true),env);assert.equal(page.status,200);assert((await page.text()).includes('/v19/platform/cloud.js'));
assert.equal((await handle(req('/v19/api/prefs','PUT',{watchlist:['2330'],min_lots:5000,user_id:'another'},true),env)).status,200);assert.equal(preference.user_id,uid);
assert.equal((await handle(req('/v19/api/prefs','PUT',{watchlist:['bad'],min_lots:5},true),env)).status,400);
active=false;assert.equal((await handle(req('/v19/api/session','GET',null,true),env)).status,401);assert.equal((await handle(req('/v19/platform/data.json','GET',null,true),env)).status,401);
assert.equal((await handle(req('/v19/api/login','POST',{email:'test@example.com',password:'example'}),env)).status,403);
globalThis.fetch=async()=>{throw Error('connection failed')};
const failed=await handle(req('/v19/api/health'),env);assert.equal((await failed.json()).upstream,'NETWORK');
console.log('V1.9.1 preview access and health fixtures passed');
