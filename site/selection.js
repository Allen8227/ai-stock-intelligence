/* V1.7: shared selection engine for browser and immutable daily recorder. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.StockSelection=api})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const fmt=(v,d=0)=>v==null?'—':Number(v).toLocaleString('zh-TW',{minimumFractionDigits:d,maximumFractionDigits:d});
const pct=v=>v==null?'—':(v>0?'+':'')+fmt(v,2)+'%';
const VERSION='1.8.2';
const VOLUME_TIERS=[1000,5000,10000];
const normalizeLots=n=>VOLUME_TIERS.includes(Number(n))?Number(n):1000;
function build(data,research,credit,risk,minLots=1000){
minLots=normalizeLots(minLots);const minShares=minLots*1000;
const marketDates=(data.stocks.find(r=>r.code==='0050')?.bars||[]).map(b=>b[0]);
const meta=(r,p)=>research?.records?.[p+'_'+(r.market==='TWSE'?'twse':'tpex')]?.[r.code]||null;
function creditRow(r,p){const k=p+'_'+(r.market==='TWSE'?'twse':'tpex');return credit?.date===data.date&&credit.status?.[k]?.ok===true&&credit.status?.[k]?.date===data.date?credit.records?.[k]?.[r.code]||null:null}
function riskFor(r){const keys=['notice','disposal'].map(x=>x+'_'+(r.market==='TWSE'?'twse':'tpex'));const current=risk?.date===data.date;const labels=current?keys.map(k=>risk.records?.[k]?.[r.code]?.type).filter(Boolean):[];return {blocked:labels.length>0,labels,verified:!!current&&keys.every(k=>risk.status?.[k]?.ok===true&&risk.status?.[k]?.date_confirmed===true)}}
function ret5(r){const end=marketDates.at(-1),begin=marketDates.at(-6);if(!begin||end!==data.date)return null;const b=r.bars||[];const a=b.find(x=>x[0]===begin),z=b.find(x=>x[0]===end);return a&&z&&a[4]>0?(z[4]/a[4]-1)*100:null}
const benchmark=ret5(data.stocks.find(r=>r.code==='0050')||{});const sectorMap=new Map();
for(const r of data.stocks){const m=meta(r,'master'),ret=ret5(r);if(!m?.sector||!Number.isFinite(ret)||!Number.isFinite(r.ma20))continue;const g=sectorMap.get(m.sector)||{name:m.sector,count:0,return5:0,above:0,up:0};g.count++;g.return5+=ret;g.above+=Number(r.close>r.ma20);g.up+=Number(ret>0);sectorMap.set(m.sector,g)}
for(const g of sectorMap.values()){g.return5/=g.count;g.breadth=g.above/g.count*100;g.relative=benchmark===null?null:g.return5-benchmark;g.strong=g.count>=3&&g.return5>0&&g.breadth>=50&&g.relative!==null&&g.relative>0}
function trendData(r){
 const b=(r.bars||[]).filter(x=>Array.isArray(x)&&x.length>=6&&Number.isFinite(x[4]));const p=b.map(x=>x[4]);const avg=a=>a.reduce((v,x)=>v+x,0)/a.length;
 const m=n=>p.length>=n?avg(p.slice(-n)):null;
 const prior=p.length>=25?avg(p.slice(-25,-5)):null;
 return {ma5:m(5),ma10:m(10),ma20:m(20),ma60:m(60),prior,history:p.length,aligned:p.length>=25&&m(5)>m(10)&&m(10)>m(20)&&m(20)>prior&&r.close>=m(5),midAligned:p.length>=60?m(20)>m(60):null,extension:m(20)?(r.close/m(20)-1)*100:null};
}
function institutionWindow(r,n){
 const k='inst_'+(r.market==='TWSE'?'twse':'tpex')+':'+r.code;
 const days=marketDates.slice(-n),h=credit?.history?.[k]||[],map=new Map(h.map(x=>[x.date,x]));
 if(days.length!==n||!days.every(d=>map.has(d)))return null;
 const a=days.map(d=>map.get(d));return {total:a.reduce((v,x)=>v+x.total,0),foreign:a.reduce((v,x)=>v+x.foreign,0),trust:a.reduce((v,x)=>v+x.trust,0),positive:a.filter(x=>x.total>0).length,days:n}
}
let breadthCache=null,breadthWeak=false;
function marketIsWeak(){if(breadthCache!==data){const b=data.stocks.filter(x=>x.code!=='0050'&&Number.isFinite(x.pct));breadthWeak=b.length>0&&b.filter(x=>x.pct<0).length/b.length>=.65;breadthCache=data}return breadthWeak}
function assess(r){
 const tr=trendData(r),inst=creditRow(r,'inst'),m=creditRow(r,'margin'),rev=meta(r,'revenue'),industry=meta(r,'master'),v=meta(r,'valuation');
 const five=institutionWindow(r,5),ten=institutionWindow(r,10),twenty=institutionWindow(r,20),ratio=inst&&r.volume>0?inst.total/r.volume*100:null;
 const marketWeak=marketIsWeak();const sector=sectorMap.get(industry?.sector)||null;const guard=riskFor(r);
 const checks=[
  ['多頭趨勢',tr.history<25?null:tr.aligned&&tr.midAligned!==false&&r.score>=75,'收盤≥MA5；MA5＞MA10＞MA20；MA20較5日前上升；有60日則MA20＞MA60',25],
  ['法人籌碼',!inst?null:inst.total>0&&(inst.foreign>0||inst.trust>0)&&ratio>=1&&(five===null||five.total>0),'同日合計買超、外資或投信正買超、合計占量≥1%；已有完整5日則5日合計為正',25],
  ['融資融券',!m?null:(m.margin_prev===0?m.margin===0:m.margin_pct<=10)&&!(m.short_margin_pct!==null&&m.short_margin_pct>=60)&&!(m.margin===0&&m.short>0)&&!(m.margin_limit_pct!==null&&m.margin_limit_pct>=80)&&!/[!ABCDOX@%*]/i.test(m.note||''),'融資日增≤10%（前餘0不接受新增加）；券資比＜60%；已知限額使用率＜80%；無限制或異常註記',20],
  ['量價動能',!Number.isFinite(r.vr)||!Number.isFinite(r.rsi)||!Number.isFinite(r.pct)?null:r.vr>=1&&r.vr<=5&&r.rsi>=50&&r.rsi<=75&&r.pct>=-2&&r.pct<=6&&tr.extension!==null&&tr.extension<=15,'量比1–5、RSI 50–75、日漲跌−2%至+6%、距MA20不超過15%',15],
  ['基本面',!Number.isFinite(rev?.yoy)?null:rev.yoy>0&&!(Number.isFinite(v?.pe)&&v.pe>60),'最新公告月營收年增正值；已知本益比不高於60倍（缺估值列提示）',10],
  ['流動性',Number.isFinite(r.volume)&&Number.isFinite(r.close)?r.volume>=minShares&&r.close*r.volume>=50000000:null,'成交至少'+minLots.toLocaleString('zh-TW')+'張、估算成交值至少5,000萬元',5]
 ];
 const pass=checks.filter(x=>x[1]===true).length,unknown=checks.filter(x=>x[1]===null).length,failed=checks.filter(x=>x[1]===false).length;
 const total=checks.reduce((a,x)=>a+(x[1]===true?x[3]:0),0);
 const rawStrict=pass===checks.length&&(!marketWeak||r.score>=85)&&guard.verified&&!guard.blocked;
 const risks=[];if(guard.blocked)risks.push(guard.labels.join('、'));else if(!guard.verified)risks.push('注意／處置名單日期或完整性待確認，不列嚴選');if(sector&&!sector.strong)risks.push('產業未同步轉強');if(!sector)risks.push('產業動能資料不足');if(marketWeak)risks.push('大盤跌多漲少，嚴選技術≥85');if(five===null)risks.push('法人連續5日尚未累積');if(tr.midAligned===null)risks.push('MA60資料不足');if(!Number.isFinite(v?.pe))risks.push('估值缺值');if(Number.isFinite(rev?.mom)&&rev.mom<0)risks.push('營收月減 '+pct(rev.mom));if(m?.short_change>0)risks.push('融券增加 '+fmt(m.short_change)+'張（需結合價格解讀）');if(r.close<r.open)risks.push('收盤低於開盤');if(!risks.length)risks.push('留意次日量價與趨勢反轉');
 const prices=(r.bars||[]).slice(-21).map(b=>b[4]);const returns=prices.slice(1).map((p,i)=>(p/prices[i]-1)*100);const vol20=returns.length===20&&returns.every(Number.isFinite)?Math.sqrt(returns.reduce((a,v)=>a+v*v,0)/20):null;
 const baseEligible=r.date===data.date&&research?.market_date===data.date&&tr.history>=25&&r.bars?.at(-1)?.[0]===data.date&&r.bars?.at(-1)?.[4]===r.close&&!guard.blocked&&checks[2][1]===true&&checks[4][1]===true&&checks[5][1]===true&&inst?.total>0&&(inst.foreign>0||inst.trust>0)&&(five===null||five.total>0)&&tr.history>=25&&r.close>=tr.ma20&&tr.ma20>tr.prior&&tr.midAligned!==false&&tr.extension<=12&&r.pct>=-3&&r.pct<=5&&r.rsi>=45&&r.rsi<=75&&vol20!==null&&vol20<=6.5;
 const researchEligible=baseEligible&&guard.verified;
 const pendingEligible=baseEligible&&!guard.verified;
 const strict=rawStrict&&researchEligible;
 const stableShape=baseEligible&&tr.ma5>=tr.ma20&&r.close>=tr.ma10&&vol20<=2.8&&Math.abs(r.pct)<=3&&five?.total>0&&m.margin_pct!==null&&m.margin_pct<=5;
 const stable=researchEligible&&stableShape;
 const formalReasons=[];
 if(r.score<(marketWeak?85:75))formalReasons.push('技術評分不足');
 if(!Number.isFinite(ratio)||ratio<1)formalReasons.push('法人淨買超占量不足1%');
 if(!Number.isFinite(vol20)||vol20>5)formalReasons.push('20日波動超過5%');
 if(five&&five.positive<2)formalReasons.push('近5日法人買超天數不足2日');
 if(!five&&!strict)formalReasons.push('五日法人不完整且未達嚴選');
 const period=rev?.period,monthIndex=x=>Number(x.slice(0,4))*12+Number(x.slice(5,7))-1;
 const age=typeof period==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(period)?monthIndex(data.date)-monthIndex(period):null;
 if(age===null||age<1||age>2)formalReasons.push('營收月份過舊或無效');
 if(Number.isFinite(v?.pe)&&v.pe<=0)formalReasons.push('已知本益比非正');
 const formalEligible=researchEligible&&formalReasons.length===0;
 if(researchEligible&&!formalEligible)risks.push('未達正式品質門檻：'+formalReasons.join('、'));
 if(pendingEligible)risks.push('待查核觀察，不列正式推薦或績效封存');if(researchEligible&&!strict)risks.push('研究候選，未通過全部嚴選條件');if(vol20!==null&&vol20>4)risks.push('近20日價格波動偏高');
 const quality=(r.score??0)-Math.max(0,(vol20??6)-2)*2-Math.max(0,(tr.extension??15)-8)+Math.min(10,Math.max(0,ratio??0))+Math.min(10,Math.max(0,(rev?.yoy??0)/10))+(five?.positive??0)+(sector?.strong?8:0)+(ten?.total>0?3:0)+(twenty?.total>0?3:0);
 const reasons=checks.filter(x=>x[1]===true).map(x=>x[0]);
 if(sector?.strong)reasons.push('產業同步轉強');if(five?.total>0)reasons.push('近5日法人淨買超');
 return {r,tr,inst,m,rev,industry,v,five,ten,twenty,ratio,checks,pass,unknown,failed,total,strict,risks,quality,sector,guard,vol20,researchEligible,pendingEligible,stable:!!stable,stableShape:!!stableShape,formalEligible,formalReasons,reasons};
}

const seen=new Set();const all=data.mode==='live'?data.stocks.filter(r=>/^[1-9][0-9]{3}$/.test(r.code)&&Number.isFinite(r.score)&&Number.isFinite(r.volume)&&r.volume>=minShares&&r.date===data.date&&!seen.has(r.code)&&seen.add(r.code)).map(assess):[];
const sort=(a,b)=>Number(b.strict)-Number(a.strict)||b.total-a.total||b.quality-a.quality||b.r.close*b.r.volume-a.r.close*a.r.volume||a.r.code.localeCompare(b.r.code);
const strict=all.filter(x=>x.strict).sort(sort);
const watch=all.filter(x=>x.researchEligible).sort(sort);
const pending=all.filter(x=>x.pendingEligible).sort(sort);
const formal=watch.filter(x=>x.formalEligible);const reserve=formal.filter(x=>x.stable).sort((a,b)=>a.vol20-b.vol20||b.quality-a.quality||a.r.code.localeCompare(b.r.code)).slice(0,2);
const picks=reserve.map(x=>({...x,category:'stable'})),reserved=new Set(picks.map(x=>x.r.code)),sectorCounts=new Map();
const sectorKey=x=>x.industry?.sector||'未分類';for(const x of picks)sectorCounts.set(sectorKey(x),(sectorCounts.get(sectorKey(x))||0)+1);
for(const x of formal){if(picks.length>=10)break;if(reserved.has(x.r.code)||(sectorCounts.get(sectorKey(x))||0)>=3)continue;picks.push({...x,category:x.strict?'strict':x.stable?'balanced':'turnaround'});reserved.add(x.r.code);sectorCounts.set(sectorKey(x),(sectorCounts.get(sectorKey(x))||0)+1)}
const combined=[...watch,...pending];
 const candidateSort=(a,b)=>Number(b.guard.verified)-Number(a.guard.verified)||sort(a,b);
 const displayReserve=combined.filter(x=>x.stableShape).sort((a,b)=>Number(b.guard.verified)-Number(a.guard.verified)||a.vol20-b.vol20||b.quality-a.quality||a.r.code.localeCompare(b.r.code)).slice(0,2);
 const displayPicks=[],displaySeen=new Set(),displaySectors=new Map();function addDisplay(x,category){const k=sectorKey(x);if(displayPicks.length>=10||displaySeen.has(x.r.code)||(displaySectors.get(k)||0)>=3)return;displayPicks.push({...x,category});displaySeen.add(x.r.code);displaySectors.set(k,(displaySectors.get(k)||0)+1)}
 for(const x of displayReserve)addDisplay(x,x.guard.verified?'stable':'pending-stable');for(const x of combined.slice().sort(candidateSort))addDisplay(x,x.guard.verified?(x.strict?'strict':x.stable?'balanced':'turnaround'):'pending');
 const displayAll=[...displayPicks,...combined.slice().sort(candidateSort).filter(x=>!displaySeen.has(x.r.code)).map(x=>({...x,category:x.guard.verified?(x.strict?'strict':x.stable?'balanced':'turnaround'):'pending'}))];
 const diagnostics={display:displayPicks.length,displayStable:displayPicks.filter(x=>['stable','pending-stable'].includes(x.category)).length,scanned:all.length,verified:all.filter(x=>x.guard.verified&&!x.guard.blocked).length,pending:pending.length,eligible:watch.length,formal:formal.length,qualityExcluded:watch.length-formal.length,stable:picks.filter(x=>x.category==='stable').length,concentrationSkipped:formal.length-picks.length};
return {assess,strict,watch,formal,pending,picks,displayPicks,displayAll,diagnostics,minLots,sectors:[...sectorMap.values()].sort((a,b)=>Number(b.strong)-Number(a.strong)||(b.relative??-Infinity)-(a.relative??-Infinity)),benchmark,marketWeak:marketIsWeak(),excluded:all.filter(x=>x.guard.blocked).length};
}
return {build,normalizeLots,VOLUME_TIERS,VERSION};
});
