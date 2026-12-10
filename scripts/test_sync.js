'use strict';
const assert=require('node:assert/strict'),s=require('./sync_status');
const t='2026-12-08T11:05:55Z',date='2026-12-08';
const d={mode:'live',date,status:{}},r={market_date:date,status:Object.fromEntries(['master_twse','master_tpex','revenue_twse','revenue_tpex'].map(k=>[k,{ok:true}]))},c={date,status:Object.fromEntries(['inst_twse','inst_tpex','margin_twse','margin_tpex'].map(k=>[k,{ok:true,date}]))},k={date,status:Object.fromEntries(['notice_twse','notice_tpex','disposal_twse','disposal_tpex'].map(k=>[k,{ok:true,date_confirmed:true}]))},a={version:require('../site/selection.js').VERSION,latest:{date,ready:true}};
assert.equal(s.day(t),date);assert.deepEqual(s.scheduledSlot('17 10 * * 1-5',t),{planned:'2026-12-08T10:17:00.000Z',start_delay_seconds:2935});
for(const key of ['revenue_twse','revenue_tpex'])Object.assign(r.status[key],{count:100,target_count:100});for(const key of ['search_funds_twse','search_funds_tpex'])r.status[key]={ok:true,date};assert(s.plan('schedule',d,r,c,k,a,t));assert(!s.plan('schedule',d,{...r,status:{...r.status,search_funds_tpex:{ok:false,date}}},c,k,a,t));assert(!s.plan('schedule',d,{...r,status:{...r.status,revenue_twse:{ok:true,count:100,target_count:70}}},c,k,a,t));assert(!s.plan('workflow_dispatch',d,r,c,k,a,t));
assert(!s.ready({...d,status:{simulation_pending:true}},r,c,k,a,t));
assert(!s.ready({...d,date:'2026-12-07'},r,c,k,a,t));
assert(!s.ready(d,r,{...c,status:{...c.status,margin_twse:{ok:false,date}}},k,a,t));
assert(!s.ready(d,r,c,{...k,status:{...k.status,notice_tpex:{ok:true,date_confirmed:false}}},a,t));
assert(!s.ready(d,r,c,k,{...a,latest:{date,ready:false}},t));
assert(s.ready(d,r,c,k,a,'2026-12-09T00:17:00Z'),'prior session valid before 08:45');
assert(!s.ready(d,r,c,k,a,'2026-12-09T00:45:00Z'),'prior session not current after 08:45');
assert(!s.ready(d,r,c,k,{...a,version:'1.8.2'},t),'legacy model cannot report complete');
assert(!s.plan('schedule',d,r,c,{...k,status:{...k.status,disposal_twse:{ok:true,date_confirmed:false}}},a,'2026-12-09T00:17:00Z'),'unverified prior session must retry');
console.log('V1.7.1 sync tests passed');

assert(!s.plan('schedule',d,r,{...c,history_status:{inst_twse:{sessions:19},inst_tpex:{sessions:20}}},k,a,t));

assert(!s.plan('schedule',d,r,c,k,a,t,{result:'failed'}),'failed previous run must be retried');
assert(s.plan('schedule',d,r,c,k,a,t,{result:'success'}),'successful complete date may skip');
console.log('Failed-sync retry and successful-skip checks passed');
