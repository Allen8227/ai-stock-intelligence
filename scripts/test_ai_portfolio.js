'use strict';
const assert=require('node:assert/strict'),{fresh,advance}=require('./ai_portfolio');
const d1='2026-12-08',d2='2026-12-09',d3='2026-12-10',d4='2026-12-11';
const at=d=>d+'T12:00:00Z';
const quote=(date,close=100,open=100)=>({mode:'live',date,status:{},stocks:[{code:'0050',date,close:100,open:100,bars:[d1,d2,d3,d4].filter(d=>d<=date).map(d=>[d,100,100,100,100,1e7])},...Array.from({length:10},(_,i)=>({code:String(2001+i),name:'Test',date,open,close}))]});
const picks=date=>({latest:{date,ready:true},days:[{date,created:at(date),version:require('../site/selection.js').VERSION,min_lots:1000,entries:Array.from({length:10},(_,i)=>({code:String(2001+i),name:'Test',risk_verified:true,formal_quality_verified:true,volume_shares:1e6,category:i<2?'stable':'strict'}))}]});
let a=fresh();a=advance(a,quote(d1),picks(d1),at(d1));assert.equal(a.trades.length,0);assert.equal(a.pending.length,10);assert.equal(a.equity,1e6);assert(a.pending.reduce((s,x)=>s+x.budget,0)<=800000.01);assert.equal(a.pending.filter(x=>x.category==='stable').length,2);
a=advance(a,quote(d1),picks(d1),at(d1));assert.equal(a.pending.length,10);assert.equal(a.curve.length,1);
a=advance(a,quote(d2,90),{latest:{date:d2,ready:false}},at(d2));assert.equal(a.trades.length,10);assert(a.cash>=200000);assert.equal(a.pending.filter(x=>x.side==='sell').length,10);assert(a.trades.every(t=>t.signal_date===d1&&t.date===d2));assert(a.equity<1e6);
a=advance(a,quote(d3,90,89),{latest:{date:d3,ready:false}},at(d3));assert.equal(a.positions.length,0);assert.equal(a.closed,10);assert.equal(a.win,0);assert.equal(a.pending.length,0);assert(a.equity<1e6);
assert.deepEqual(advance(a,quote(d2),picks(d2),at(d3)),a);
let z=advance(fresh(),quote(d1),{latest:{date:d1,ready:false}},at(d1));assert.equal(z.pending.length,0);z=advance(z,quote(d1),picks(d1),at(d1));assert.equal(z.pending.length,10);z=advance(z,quote(d3),{latest:{date:d3,ready:false}},at(d3));assert.equal(z.trades.length,0);assert.equal(z.events.length,10);
const bad=picks(d1);bad.days[0].entries[0].risk_verified=false;bad.days[0].entries[1].volume_shares=999999;const f=advance(fresh(),quote(d1),bad,at(d1));assert(f.pending.every(x=>x.code!=='2001'&&x.code!=='2002'));assert(f.pending.reduce((n,x)=>n+x.budget,0)<=400000.01);
const later=picks(d1);later.days[0].created=d2+'T00:00:00Z';assert.equal(advance(fresh(),quote(d1),later,at(d1)).pending.length,0);
assert.equal(advance(fresh(),{...quote(d1),mode:'demo'},picks(d1),at(d1)).last_date,null);
console.log('V1.8 E tests: frozen signal, no same-day execution, allocation, fees, stop, retry, stale, missing day and no demo passed');

assert.equal(a.metrics.wins,0);assert.equal(a.metrics.losses,10);assert(a.metrics.realized<0);assert.equal(a.metrics.stale_marks,0);assert.equal(a.metrics.model,require('../site/selection.js').VERSION);assert.equal(a.metrics.sessions,3);
