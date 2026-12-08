import assert from 'node:assert/strict';
import {handle} from '../worker/private.mjs';
import fs from 'node:fs';
const cfg=JSON.parse(fs.readFileSync(new URL('../wrangler.jsonc',import.meta.url),'utf8'));
assert.equal(cfg.assets.run_worker_first,true);assert.equal(cfg.main,'./worker/private.mjs');assert(!cfg.vars?.SUPABASE_PUBLISHABLE_KEY);
let calls=0;
const env={ASSETS:{async fetch(req){calls++;return new Response('fixture:'+new URL(req.url).pathname,{headers:{'cache-control':'public,max-age=3600',etag:'old'}})}}};
const base='https://fixture.example';
const routes=['/','/index.html','/data.json','/research.json','/credit.json','/risk.json','/recommendations.json','/ai_portfolio.json','/sync.json','/selection.js','/profiles.js','/v19/','/v19/api/login','/v19/platform/data.json','/not-found'];
for(const path of routes){const r=await handle(new Request(base+path),env,{});assert.equal(r.status,403);assert(!((await r.text()).includes('fixture:')))}
assert.equal(calls,0);
const auth={access:{aud:'fixture'}};
for(const path of routes.slice(0,11)){const r=await handle(new Request(base+path),env,auth);assert.equal(r.status,200);assert(r.headers.get('cache-control').includes('no-store'));assert.equal(r.headers.get('etag'),null)}
assert.equal((await handle(new Request(base+'/v19/'),env,auth)).status,303);
assert.equal((await handle(new Request(base+'/data.json',{method:'POST'}),env,auth)).status,405);
assert.equal((await handle(new Request(base+'/data.json',{method:'HEAD'}),env,auth)).body,null);
console.log('V1.9 Private access checks passed');
