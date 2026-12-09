/* Regression audit: five independent suites; DOM harness and live-data checks. */
'use strict';
require('./test_selection_v16.js');
const fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const dir=path.join(__dirname,'../site'), read=n=>JSON.parse(fs.readFileSync(path.join(dir,n),'utf8'));
const engine=require('../site/selection.js'),data=read('data.json'),research=read('research.json'),credit=read('credit.json'),risk=read('risk.json'),archive=read('recommendations.json');
const html=fs.readFileSync(path.join(dir,'index.html'),'utf8'),script=html.slice(html.lastIndexOf('<script>')+8,html.lastIndexOf('</script>'));
let passed=0;function suite(name,fn){fn();passed++;console.log('PASS '+passed+'/5 '+name)}
suite('market dates, coverage, price and history',()=>{
 assert.equal(data.mode,'live');assert.equal(new Set(data.stocks.map(r=>r.code)).size,data.stocks.length);
 assert.equal(data.stocks.filter(r=>r.score!=null).length,data.coverage.scored);
 assert.equal(data.stocks.filter(r=>r.market==='TWSE').length,data.coverage.twse);
 assert.equal(data.stocks.filter(r=>r.market==='TPEX').length,data.coverage.tpex);
 for(const r of data.stocks){assert.equal(r.date,data.date);assert(r.high>=Math.max(r.open,r.close)&&r.low<=Math.min(r.open,r.close)&&r.low>0&&r.volume>0,r.code);const b=r.bars||[];if(b.length){assert.equal(b.at(-1)[0],data.date);assert.equal(b.at(-1)[4],r.close);assert.equal(b.at(-1)[5],r.volume);assert(b.every((x,i)=>!i||x[0]>b[i-1][0]))}}
});
suite('credit identities and same-date sources',()=>{
 for(const k of ['margin_twse','margin_tpex','inst_twse','inst_tpex']){
  const st=credit.status[k],rows=credit.records[k];assert.equal(Object.keys(rows).length,st.count);if(Object.keys(rows).length)assert.equal(st.date,credit.date);
  for(const r of Object.values(rows))if(k.startsWith('inst'))assert.equal(r.foreign+r.trust+r.dealer,r.total);else{assert.equal(r.margin-r.margin_prev,r.margin_change);assert.equal(r.short-r.short_prev,r.short_change)}
 }
});
suite('selection floor and risk exclusion',()=>{
 const sets=engine.VOLUME_TIERS.map(t=>engine.build(data,research,credit,risk,t));
 for(let i=0;i<sets.length;i++){const x=sets[i],t=engine.VOLUME_TIERS[i];assert.equal(x.minLots,t);assert.equal(x.funnel.reduce((n,z)=>n+z[1],0),x.diagnostics.universe);assert.equal(x.funnel.at(-1)[1],x.formal.length);assert(x.radar.every(y=>!y.formalEligible&&!y.guard.blocked&&y.r.volume>=t*1000));console.log('SELECTION-FUNNEL',t,JSON.stringify(x.funnel),'RADAR',x.radar.length,'FORMAL',x.picks.length,'MULTI',x.multiAll.length);assert(x.watch.every(y=>y.r.volume>=t*1000&&!y.guard.blocked&&y.guard.verified));assert(x.pending.every(y=>!y.guard.blocked&&!y.guard.verified&&y.r.volume>=t*1000));assert(x.picks.length<=10);assert(x.picks.every(y=>y.formalEligible));assert(x.picks.filter(y=>y.strategyFormal&&!y.legacyFormal).every(y=>y.guard.verified&&y.five?.total>0&&y.ratio>=1&&y.confirmations>=3));assert(x.displayPicks.length<=10);assert(x.displayPicks.every(y=>!y.guard.blocked&&y.r.volume>=t*1000));assert.equal(new Set(x.displayPicks.map(y=>y.r.code)).size,x.displayPicks.length);assert.equal(new Set(x.picks.map(y=>y.r.code)).size,x.picks.length);assert(x.strict.every(y=>y.guard.verified&&y.pass===6&&y.r.volume>=t*1000));if(i)assert(x.watch.every(y=>sets[i-1].watch.some(z=>z.r.code===y.r.code)))}
 assert.equal(engine.normalizeLots(999),1000);
 // Synthetic boundaries test strict minimum without depending on current market picks.
 const base=data.stocks.find(r=>r.code==='0050'),dates=base.bars.slice(-30).map(b=>b[0]);assert(dates.length>=25);
 const make=(code,volume)=>({code,market:'TWSE',name:'Fixture',date:data.date,score:100,open:100,close:100,high:101,low:99,pct:1,volume,rsi:60,vr:2,ma20:95,bars:dates.map((d,i)=>[d,95+i*.17,96+i*.17,94+i*.17,95+i*.17,volume])});
 const rows=[make('1111',999999),make('2222',1000000),make('3333',5000000),make('4444',10000000)];
 const d={mode:'live',date:data.date,stocks:[base,...rows]};
 for(const t of engine.VOLUME_TIERS){const m=engine.build(d,null,null,null,t);for(const r of rows)assert.equal(m.assess(r).checks[5][1],r.volume>=t*1000&&r.close*r.volume>=50000000)}
});
suite('dashboard syntax, IDs and interactions (DOM harness, not visual browser)',()=>{
 new Function(script);const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(x=>x[1]);assert.equal(new Set(ids).size,ids.length);for(const m of script.matchAll(/\$\('([^']+)'\)/g))assert(ids.includes(m[1]),'Missing id '+m[1]);
 const makeElement=id=>{
  const classes=new Set(),attrs=new Map(),listeners=new Map();
  return {id,value:'',innerHTML:'',textContent:'',style:{},hidden:false,open:false,disabled:false,dataset:{},
   classList:{toggle(k,force){const on=force===undefined?!classes.has(k):!!force;on?classes.add(k):classes.delete(k);return on},add(...keys){keys.forEach(k=>classes.add(k))},remove(...keys){keys.forEach(k=>classes.delete(k))},contains(k){return classes.has(k)}},
   setAttribute(k,v){attrs.set(k,String(v))},getAttribute(k){return attrs.get(k)??null},removeAttribute(k){attrs.delete(k)},
   addEventListener(k,fn){listeners.set(k,fn)},querySelector(k){assert.equal(k,'[data-chart-cursor]');return null},
   insertAdjacentHTML(where,html){assert.equal(where,'beforeend');this.innerHTML+=html},getBoundingClientRect(){return {left:0,top:0,width:800,height:300,right:800,bottom:300}},
   showModal(){this.open=true},close(){this.open=false},focus(){},scrollIntoView(){},click(){this.onclick?.()},clientWidth:800,clientHeight:300};
 };
 const elements=new Map(ids.map(id=>[id,makeElement(id)]));
 elements.get('demo-data').textContent=html.match(/<script id="demo-data" type="application\/json">([\s\S]*?)<\/script>/)[1];
 elements.get('sort').value='score';elements.get('chipSort').value='buy';elements.get('sectorSort').value='pct';elements.get('fundSort').value='yoy';elements.get('chipThreshold').value='0';
 const doc={getElementById:id=>elements.get(id),querySelectorAll:()=>[],querySelector(selector){assert.equal(selector,'script[src="/v19/platform/admin.js"]');return null},addEventListener(){},hidden:false,createElement:()=>makeElement('created')};
 const storage={getItem:()=>null,setItem(){}};const win={addEventListener(){},scrollTo(){}};
 const api=new Function('document','window','localStorage','location','StockSelection','setInterval','fetch',script+'\nreturn {setData(d,r,c,k,a){data=d;research=r;credit=c;riskData=k;archiveData=a;selectionCache=null;render()},setMinLots,setInstLots,go,detail,filter,recommendationRows,isDailyStrong,scanInstitution,chooseHomeStrategy,homeAccount,comparableReturns,realizedForCompare,clampChartWindow,zoomChartWindow,getChartWindow:()=>chartWindow,getMinLots:()=>minLots,getInstLots:()=>instLots,getInstTiers:()=>[...INST_LOT_TIERS]};')(doc,win,storage,{protocol:'file:'},engine,()=>{},()=>Promise.reject(Error('Offline fixture')));
 api.setData(data,research,credit,risk,archive);
 for(const t of engine.VOLUME_TIERS){
  api.setMinLots(t);assert.equal(api.getMinLots(),t);for(const id of ['minLots','scanMinLots','radarMinLots'])assert.equal(elements.get(id).value,String(t));
  assert(api.recommendationRows().every(x=>x.r.volume>=t*1000));assert(data.stocks.filter(api.isDailyStrong).every(x=>x.volume>=t*1000));
  api.go('scan');for(const sig of ['daily','daily-inst','強勢訊號','轉強觀察']){elements.get('signal').value=sig;assert(api.filter().every(x=>x.volume>=t*1000))}
 }
 const instTiers=[1000,2000,3000,5000,7500,10000,15000,20000,30000];assert.deepEqual(api.getInstTiers(),instTiers);
 // Verify all 27 threshold combinations against actual source rows, including empty results.
 api.go('scan');elements.get('signal').value='';elements.get('query').value='';elements.get('market').value='';
 for(const volume of engine.VOLUME_TIERS)for(const inst of instTiers){
  api.setMinLots(volume);api.setInstLots(inst);
  for(const id of ['scanInstLots','radarInstLots'])assert.equal(elements.get(id).value,String(inst));
  const expected=data.stocks.filter(r=>Number.isFinite(r.volume)&&r.volume>=volume*1000&&Number.isFinite(api.scanInstitution(r))&&api.scanInstitution(r)>=inst*1000).map(r=>r.code).sort();
  assert.deepEqual(api.filter().map(r=>r.code).sort(),expected);
 }
 api.setMinLots(1000);api.setInstLots(1000);
 // Unknown/negative institutional net-buy values and exact boundaries.
 const fixtures=[999999,1000000,5000000,10000000].flatMap((v,i)=>[null,-1000000,...instTiers.flatMap(n=>[n*1000-1,n*1000])].map((n,j)=>({...data.stocks[0],code:String(8000+i*100+j),market:'TWSE',volume:v,institution:n,pct:5,signal:'強勢訊號'})));
 const fixtureData={...data,mode:'demo',stocks:fixtures};
 api.setData(fixtureData,null,null,null,null);
 for(const volume of engine.VOLUME_TIERS)for(const inst of instTiers){
  api.setMinLots(volume);api.setInstLots(inst);
  assert.deepEqual(api.filter().map(r=>r.code).sort(),fixtures.filter(r=>r.volume>=volume*1000&&Number.isFinite(r.institution)&&r.institution>=inst*1000).map(r=>r.code).sort());
 }
 api.setData(data,research,credit,risk,archive);
 api.setInstLots(7500);win.StockWorkspace.applyCloudPrefs({watchlist:[],min_lots:5000});assert.equal(api.getInstLots(),7500,'member cloud preferences must not reset institutional filter');
 api.setInstLots(1234);assert.equal(api.getInstLots(),1000,'unsupported tier safely defaults');
 api.setMinLots(1000);api.setInstLots(1000);
 for(const view of ['home','scan','chips','industry','fundamentals','archive','portfolio','watch','status'])api.go(view);
 api.go('home');for(const k of 'ABCDE'){api.chooseHomeStrategy(k);assert.equal(api.homeAccount().id,k);assert(elements.get('homeStrategyTitle').textContent.startsWith(k+' 策略'))}
 assert.equal(api.realizedForCompare({equity:100,closed:2,trades:[{side:'賣出',pnl:5}]}),null);
 const curves=[...'ABCDE'].map((id,i)=>({id,curve:[{date:'2026-01-01',value:100},{date:'2026-01-02',value:100+i}]}));
 assert.equal(api.comparableReturns(curves).rows[0].id,'E');curves[4].curve.pop();assert.equal(api.comparableReturns(curves).rows.length,0);
 assert.deepEqual(api.clampChartWindow(120,1,-5),{count:8,start:0});
 const zoom=api.zoomChartWindow(120,{count:60,start:60},.5,.5);assert.equal(zoom.count,30);assert(zoom.start>=0&&zoom.start+zoom.count<=120);
 const stock=data.stocks.find(r=>r.bars?.length>=30);assert(stock);
 const noBars={...data,stocks:data.stocks.map(r=>r.code===stock.code?{...r,bars:[]}:r)};
 api.setData(noBars,research,credit,risk,archive);api.detail(stock.code);assert.equal(api.getChartWindow().count,0);
 api.setData(data,research,credit,risk,archive);api.detail(stock.code);
 assert(api.getChartWindow().count>=30,'Restored OHLC history must reset an empty chart window');
});
suite('archive immutability format, tier floors and schedule',()=>{
 const keys=new Set();for(const day of archive.days){const k=day.date+'|'+(day.min_lots??'legacy')+'|'+day.version;assert(!keys.has(k));keys.add(k);for(const e of day.entries){if(['1.6','1.6.1','1.7','1.8.2','1.9.0',engine.VERSION].includes(day.version))assert(e.risk_verified===true);if(day.min_lots){assert(engine.VOLUME_TIERS.includes(day.min_lots));assert.equal(e.min_lots,day.min_lots);assert(e.volume_shares>=day.min_lots*1000)}for(const [n,p] of Object.entries(e.performance||{}))if(p.state==='observed'){assert([1,3,5,20].includes(Number(n)));assert(p.start>day.date&&p.end>=p.start);assert(Math.abs((p.exit_close/p.entry_open-1)*100-p.return_pct)<.011)}}}
 const y=fs.readFileSync(path.join(__dirname,'../.github/workflows/daily.yml'),'utf8');for(const cron of ["37 6 * * 1-5","17 8 * * 1-5","37 9 * * 1-5","17 10 * * 1-5","47 10 * * 1-5","17 11 * * 1-5","17 12 * * 1-5","17 13 * * 1-5","17 0 * * 2-6"])assert(y.includes("cron: '"+cron+"'"));assert(y.includes('node scripts/test_sync.js'));assert(y.includes('node scripts/recommendations.js'));assert(y.includes('git pull --rebase origin main'));
});
console.log('Audit five suites passed; source gaps remain separately reported in risk/credit status.');
