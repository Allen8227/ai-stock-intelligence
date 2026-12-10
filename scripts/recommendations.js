/* Record actual daily V1.5 recommendations and subsequent price performance.
   Immutable first snapshot per trading day. Never retroactively generate picks. */
'use strict';
const fs=require('fs'),path=require('path'),assert=require('assert');
const site=path.join(__dirname,'../site'),engine=require('../site/selection.js');
const read=n=>JSON.parse(fs.readFileSync(path.join(site,n),'utf8'));
const horizons=[1,3,5,20];
function performance(entry,calendar,bars,benchmark,windows=horizons){
 const days=calendar.filter(d=>d>entry.date),lookup=new Map(bars.map(x=>[x[0],x])),baseMap=new Map(benchmark.map(x=>[x[0],x]));
 const start=days[0],first=lookup.get(start),base=baseMap.get(start);
 const result={...(entry.performance||{})};
 for(const n of windows){
  if(result[n]?.state==='observed')continue;
  if(days.length<n){if(!result[n])result[n]={state:'pending'};continue}
  const end=days[n-1],last=lookup.get(end),b=baseMap.get(end);
  if(!first||!last||first[1]<=0){result[n]={state:'missing',end};continue}
  const ret=(last[4]/first[1]-1)*100,bench=base&&b&&base[1]>0?(b[4]/base[1]-1)*100:null;
  result[n]={state:'observed',start,end,entry_open:first[1],exit_close:last[4],return_pct:Math.round(ret*100)/100,benchmark_pct:bench==null?null:Math.round(bench*100)/100,excess_pct:bench==null?null:Math.round((ret-bench)*100)/100};
 }
 return result
}
function sessionDateMatches(date,now){
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now);
 const p=Object.fromEntries(parts.map(x=>[x.type,x.value])),today=p.year+'-'+p.month+'-'+p.day;
 if(date===today)return true;
 const previous=new Date(Date.parse(today+'T00:00:00Z')-86400000).toISOString().slice(0,10);
 return date===previous&&(Number(p.hour)*60+Number(p.minute)<525);
}
function run(){
 const data=read('data.json'),research=read('research.json'),credit=read('credit.json'),risk=read('risk.json');
 const file=path.join(site,'recommendations.json'),store=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{version:engine.VERSION,days:[]};
 const now=new Date(),today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
 const b=data.stocks.find(r=>r.code==='0050')?.bars||[],calendar=b.map(x=>x[0]),byCode=new Map(data.stocks.map(r=>[r.code,r]));
 const models=engine.VOLUME_TIERS.map(minLots=>({minLots,selection:engine.build(data,research,credit,risk,minLots)}));
 const selection=models[0].selection;
 const ready=data.mode==='live'&&!data.status?.simulation_pending&&sessionDateMatches(data.date,now)&&credit.date===data.date&&risk.date===data.date&&research.market_date===data.date&&['inst_twse','inst_tpex','margin_twse','margin_tpex'].every(k=>credit.status?.[k]?.ok===true&&credit.status[k].date===data.date)&&['master_twse','master_tpex','revenue_twse','revenue_tpex'].every(k=>research.status?.[k]?.ok)&&['notice_twse','notice_tpex','disposal_twse','disposal_tpex'].every(k=>risk.status?.[k]?.ok===true&&risk.status?.[k]?.date_confirmed===true);
 if(ready)for(const {minLots,selection} of models){
  if(store.days.some(x=>x.date===data.date&&x.min_lots===minLots&&x.version===engine.VERSION))continue;
  const pick=(x,rank,tier)=>({date:data.date,code:x.r.code,name:x.r.name,market:x.r.market,rank,tier,category:x.category||tier,vol20:x.vol20??null,min_lots:minLots,volume_shares:x.r.volume,signal_close:x.r.close,score:x.total,quality:x.quality,sector:x.industry?.sector||null,sector_strong:x.sector?.strong??null,formal_quality_verified:x.formalEligible===true,risk_verified:x.guard.verified,reasons:x.reasons,strategies:(x.strategies||[]).map(s=>s.name),strategy_score:x.strategyScore??null,rs20:x.rs20??null,rs60:x.rs60??null,factor_score:x.factorScore??null,factor_coverage:x.factorCoverage??0,strategy_formal:x.strategyFormal===true,legacy_formal:x.legacyFormal===true,advanced_checks:(x.advancedChecks||[]).map(([name,passed])=>({name,passed})),checks:x.checks.map(([name,passed])=>({name,passed})),performance:{}});
  const entries=selection.picks.map((x,i)=>pick(x,i+1,x.strict?'strict':'watch'));
  store.days.push({date:data.date,created:now.toISOString(),version:engine.VERSION,min_lots:minLots,formal_count:selection.formal.length,strict_count:selection.strict.length,watch_count:selection.watch.filter(x=>!x.strict).length,entries});
 }
 store.strategy_days=Array.isArray(store.strategy_days)?store.strategy_days:[];
 if(ready)for(const {minLots,selection} of models){
  if(store.strategy_days.some(x=>x.date===data.date&&x.min_lots===minLots))continue;
  store.strategy_days.push({date:data.date,min_lots:minLots,version:engine.VERSION,created:now.toISOString(),entries:selection.multiPicks.map(x=>({date:data.date,code:x.r.code,name:x.r.name,strategy:x.strategies[0].name,strategies:x.strategies.map(s=>s.name),score:x.strategyScore,signal_close:x.r.close,performance:{}}))});
 }
 for(const d of store.strategy_days)for(const entry of d.entries)if(calendar.includes(entry.date))entry.performance=performance(entry,calendar,byCode.get(entry.code)?.bars||[],b,[1,3,5,10,20]);
 const strategyDates=new Set([...new Set(store.strategy_days.map(x=>x.date))].sort().slice(-120));store.strategy_days=store.strategy_days.filter(x=>strategyDates.has(x.date));
 for(const d of store.days)for(const entry of d.entries){if(!calendar.includes(entry.date))continue;entry.performance=performance(entry,calendar,byCode.get(entry.code)?.bars||[],b)}
 const keepDates=new Set([...new Set(store.days.map(x=>x.date))].sort().slice(-120));
 store.days=store.days.filter(x=>keepDates.has(x.date)).sort((a,b)=>a.date.localeCompare(b.date)||(a.min_lots??0)-(b.min_lots??0));store.version=engine.VERSION;
 store.latest={date:data.date,updated:now.toISOString(),ready,strict:selection.strict.length,watch:selection.watch.length,excluded:selection.excluded,pending:selection.pending.length,display:selection.displayPicks.length,tiers:models.map(({minLots,selection})=>({min_lots:minLots,strict:selection.strict.length,watch:selection.watch.length,picks:selection.picks.length,formal:selection.formal.length,quality_excluded:selection.diagnostics.qualityExcluded,strategy_formal:selection.diagnostics.strategyFormal,new_strategy_formal:selection.diagnostics.newStrategyFormal,radar:selection.radar.length,funnel:selection.funnel,display:selection.displayPicks.length,pending:selection.pending.length,display_stable:selection.diagnostics.displayStable,stable:selection.picks.filter(x=>x.category==='stable').length})),reason:ready?'Same-day core sources and both markets risk lists verified; immutable first daily record per volume tier and model version.':'Not recorded: required sources or risk dates incomplete, or not same local trading date.'};
 fs.writeFileSync(file+'.tmp',JSON.stringify(store));fs.renameSync(file+'.tmp',file);
 console.log('Recommendation archive',store.latest,'days',store.days.length);
}
function selftest(){
 assert(sessionDateMatches('2026-12-10',new Date('2026-12-10T16:54:00Z')));assert(!sessionDateMatches('2026-12-10',new Date('2026-12-11T00:45:00Z')));assert(!sessionDateMatches('2026-12-09',new Date('2026-12-10T16:54:00Z')));
 const c=['2026-12-07','2026-12-08','2026-12-09','2026-12-10'];
 const b=[[c[0],90,100,85,100,1],[c[1],110,120,105,115,1],[c[2],115,120,110,118,1],[c[3],119,125,115,121,1]];
 const x=performance({date:c[0]},c,b,b);assert.equal(x[1].return_pct,4.55);assert.equal(x[3].return_pct,10);assert.equal(x[5].state,'pending');assert.equal(x[3].excess_pct,0);
 assert.equal(performance({date:c[0]},c,b.filter(z=>z[0]!==c[1]),b)[1].state,'missing');
 const d={mode:'live',date:c[0],stocks:[]};assert.equal(engine.build(d,null,null,null).strict.length,0);
 assert.equal(engine.normalizeLots(999),1000);assert.equal(engine.normalizeLots('5000'),5000);assert.equal(engine.normalizeLots(10000),10000);
 console.log('Recommendation archive checks passed');
}
if(process.argv.includes('--self-test'))selftest();else run();
