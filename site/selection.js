/* V1.7: shared selection engine for browser and immutable daily recorder. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.StockSelection=api})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const fmt=(v,d=0)=>v==null?'—':Number(v).toLocaleString('zh-TW',{minimumFractionDigits:d,maximumFractionDigits:d});
const pct=v=>v==null?'—':(v>0?'+':'')+fmt(v,2)+'%';
const VERSION='2.0.0';
const VOLUME_TIERS=[1000,5000,10000];
const normalizeLots=n=>VOLUME_TIERS.includes(Number(n))?Number(n):1000;

const STRATEGIES=['多頭趨勢','低檔反轉','箱型突破','法人布局','強勢回檔','波段成長','波動收斂','穩健低波動','相對強度領先','VCP量縮突破','唐奇安突破','DMI趨勢','均線回升','威廉反轉','產業領先','產業補漲','投信布局','融資沉澱','價值成長','多因子優選'];
const mean=a=>a.length?a.reduce((s,v)=>s+v,0)/a.length:null;
const finite=Number.isFinite;
const allTrue=a=>a.every(x=>x===true);
function indicators(b){
 const empty={history:0};if(!Array.isArray(b)||!b.length||!b.every((x,i)=>Array.isArray(x)&&x.length>=6&&x.slice(1,6).every(finite)&&x[1]>0&&x[3]>0&&x[4]>0&&x[2]>=Math.max(x[1],x[4])&&x[3]<=Math.min(x[1],x[4])&&x[5]>=0&&(!i||x[0]>b[i-1][0])))return empty;
 const p=b.map(x=>x[4]),h=b.map(x=>x[2]),l=b.map(x=>x[3]),v=b.map(x=>x[5]),n=b.length,c=p.at(-1),prev=p.at(-2);
 const ma=(k,off=0)=>n>=k+off?mean(p.slice(n-k-off,n-off)):null;
 const roc=k=>n>k?(c/p[n-1-k]-1)*100:null;
 const slope=ma(20,5)>0?(ma(20)/ma(20,5)-1)*100:null;
 const ema=(a,k)=>{const out=[];let z=mean(a.slice(0,k));if(a.length<k)return out;out.push(z);for(const x of a.slice(k)){z+=(x-z)*2/(k+1);out.push(z)}return out};
 const e12=ema(p,12),e26=ema(p,26),dif=e26.map((x,i)=>e12[i+14]-x),sig=ema(dif,9),hist=sig.map((x,i)=>dif[i+8]-x);
 const difLast=dif.at(-1)??null,signal=sig.at(-1)??null,macdHist=hist.at(-1)??null,prevHist=hist.at(-2)??null;
 let k=50,d=50,priorK=null,priorD=null;for(let i=8;i<n;i++){const hi=Math.max(...h.slice(i-8,i+1)),lo=Math.min(...l.slice(i-8,i+1)),rsv=hi>lo?(p[i]-lo)/(hi-lo)*100:50;priorK=k;priorD=d;k=(2*k+rsv)/3;d=(2*d+k)/3}
 let gains=[],losses=[],tr=[],plus=[],minus=[],posFlow=[],negFlow=[],obv=[0];const tp=b.map(x=>(x[2]+x[3]+x[4])/3);
 for(let i=1;i<n;i++){const delta=p[i]-p[i-1];gains.push(Math.max(0,delta));losses.push(Math.max(0,-delta));tr.push(Math.max(h[i]-l[i],Math.abs(h[i]-p[i-1]),Math.abs(l[i]-p[i-1])));const u=h[i]-h[i-1],z=l[i-1]-l[i];plus.push(u>z&&u>0?u:0);minus.push(z>u&&z>0?z:0);posFlow.push(tp[i]>tp[i-1]?tp[i]*v[i]:0);negFlow.push(tp[i]<tp[i-1]?tp[i]*v[i]:0);obv.push(obv.at(-1)+Math.sign(delta)*v[i])}
 const wilder=(a,k)=>{if(a.length<k)return [];let x=mean(a.slice(0,k)),out=[x];for(const z of a.slice(k)){x=(x*(k-1)+z)/k;out.push(x)}return out};
 const atrSeries=wilder(tr,14),plusSeries=wilder(plus,14),minusSeries=wilder(minus,14),dx=atrSeries.map((a,i)=>{const x=plusSeries[i],y=minusSeries[i];return a>0&&x+y>0?Math.abs(x-y)/(x+y)*100:0}),adx=wilder(dx,14).at(-1)??null,atr=atrSeries.at(-1)??null;
 const g=wilder(gains,14).at(-1),loss=wilder(losses,14).at(-1),rsi=g===undefined?null:g+loss===0?50:100*g/(g+loss);
 const recentTP=tp.slice(-20),tpMean=mean(recentTP),dev=mean(recentTP.map(x=>Math.abs(x-tpMean))),cci=n>=20?(dev>0?(tp.at(-1)-tpMean)/(.015*dev):0):null;
 const pf=posFlow.slice(-14).reduce((s,x)=>s+x,0),nf=negFlow.slice(-14).reduce((s,x)=>s+x,0),mfi=n>=15?(pf+nf===0?50:100*pf/(pf+nf)):null;
 const widthAt=(off)=>{const a=p.slice(n-20-off,n-off);if(a.length!==20)return null;const m=mean(a);return m>0?400*Math.sqrt(mean(a.map(x=>(x-m)**2)))/m:null};
 const bbWidth=n>=20?widthAt(0):null,bbPrior=n>=40?Array.from({length:20},(_,i)=>widthAt(i+1)):[],bbSqueeze=bbPrior.length===20&&bbWidth<=Math.min(...bbPrior)*1.15;
 const prevHigh=n>=21?Math.max(...h.slice(-21,-1)):null,prevLow=n>=21?Math.min(...l.slice(-21,-1)):null;
 const vr=n>=21&&mean(v.slice(-21,-1))>0?v.at(-1)/mean(v.slice(-21,-1)):null;
 const returns=p.slice(1).map((z,i)=>(z/p[i]-1)*100),r20=returns.slice(-20),vol20=r20.length===20?Math.sqrt(mean(r20.map(x=>x*x))):null;
 let peak=0,dd=0;for(const z of p.slice(-60)){peak=Math.max(peak,z);dd=Math.min(dd,(z/peak-1)*100)}
 const a=b.at(-1),z=b.at(-2),y=b.at(-3),bull=x=>x&&x[4]>x[1],bear=x=>x&&x[4]<x[1],body=x=>Math.abs(x[4]-x[1]);
 const soldiers=!!(y&&bull(y)&&bull(z)&&bull(a)&&y[4]<z[4]&&z[4]<a[4]&&z[1]>=y[1]&&z[1]<=y[4]&&a[1]>=z[1]&&a[1]<=z[4]);
 const engulf=!!(z&&bear(z)&&bull(a)&&a[1]<=z[4]&&a[4]>=z[1]);
 const morning=!!(y&&bear(y)&&body(z)<=body(y)*.35&&bull(a)&&a[4]>=(y[1]+y[4])/2&&Math.max(z[1],z[4])<=(y[1]+y[4])/2);
 let doubleBottom=false;if(n>=30){const q=p.slice(-30,-1);for(let i=2;i<q.length-7&&!doubleBottom;i++){if(q[i]>q[i-1]||q[i]>q[i+1])continue;for(let j=i+5;j<q.length-1;j++){if(q[j]>q[j-1]||q[j]>q[j+1]||Math.abs(q[j]/q[i]-1)>.035)continue;const neck=Math.max(...q.slice(i+1,j));if(neck>=Math.max(q[i],q[j])*1.04&&c>neck){doubleBottom=true;break}}}}
 const range=(a,z)=>{const hi=Math.max(...h.slice(a,z)),lo=Math.min(...l.slice(a,z));return lo>0?(hi/lo-1)*100:null};
 const rangeOld=n>=31?range(-31,-21):null,rangeMid=n>=31?range(-21,-11):null,rangeRecent=n>=31?range(-11,-1):null;
 const dry=n>=31&&mean(v.slice(-11,-1))<=mean(v.slice(-31,-21))*.8;
 const vcp=n>=31&&rangeOld>=rangeMid*1.15&&rangeMid>=rangeRecent*1.15&&rangeRecent<=8&&dry&&c>Math.max(...h.slice(-11,-1))&&vr>=1.2;
 const hi14=n>=14?Math.max(...h.slice(-14)):null,lo14=n>=14?Math.min(...l.slice(-14)):null;
 const williams=n>=14?(hi14>lo14?-100*(hi14-c)/(hi14-lo14):-50):null;
 const prevHi=n>=15?Math.max(...h.slice(-15,-1)):null,prevLo=n>=15?Math.min(...l.slice(-15,-1)):null,willPrev=n>=15?(prevHi>prevLo?-100*(prevHi-prev)/(prevHi-prevLo):-50):null;
 const plusDI=atr>0?100*plusSeries.at(-1)/atr:null,minusDI=atr>0?100*minusSeries.at(-1)/atr:null;
 const donchian=n>=56&&c>Math.max(...h.slice(-56,-1));
 const boxBreak=n>=21&&c>prevHigh&&prevHigh/prevLow<=1.22;
 const flagBreak=n>=31&&p[n-6]/p[n-26]>1.08&&Math.max(...h.slice(-6,-1))/Math.min(...l.slice(-6,-1))<1.08&&c>Math.max(...h.slice(-6,-1));
 return {history:n,ret60:roc(60),williams,willPrev,plusDI,minusDI,vcp,rangeOld,rangeMid,rangeRecent,dry,donchian,ma50:ma(50),ma5:ma(5),ma10:ma(10),ma20:ma(20),ma60:ma(60),ma120:ma(120),slope,adx,dif:difLast,signal,macdHist,prevHist,k:n>=12?k:null,d:n>=12?d:null,kCross:n>=13&&priorK<=priorD&&k>d,rsi,cci,roc:roc(10),ret5:roc(5),ret20:roc(20),vr,obvDelta:n>=11?obv.at(-1)-obv.at(-11):null,mfi,volumeBreak:n>=21&&v.at(-1)>Math.max(...v.slice(-21,-1)),divergence:n>=11&&c<p[n-11]&&obv.at(-1)>obv.at(-11),soldiers,engulf,morning,doubleBottom,boxBreak,flagBreak,bbWidth,bbSqueeze,atr,atrPct:atr===null?null:atr/c*100,drawdown:n>=60?dd:null,vol20,extension:ma(20)>0?(c/ma(20)-1)*100:null,priorHigh:prevHigh,priorLow:prevLow,pullback:n>=10&&Math.min(...l.slice(-6,-1))<=ma(10)*1.025&&c>ma(10)&&c>prev};
}
function strategySignals(x,t,relative){
 const {r,inst,five,ten,twenty,ratio,rev,v,sector}=x,c=r.close;
 const gt=(a,b)=>finite(a)&&finite(b)&&a>b,ge=(a,b)=>finite(a)&&finite(b)&&a>=b,le=(a,b)=>finite(a)&&finite(b)&&a<=b,band=(a,l,h)=>ge(a,l)&&le(a,h);
 const cross=finite(t.macdHist)&&finite(t.prevHist)&&t.macdHist>t.prevHist;
 const checks=[
 [STRATEGIES[0],gt(t.ma5,t.ma10)&&gt(t.ma10,t.ma20),[gt(c,t.ma20),gt(t.slope,0),ge(t.adx,20),band(t.rsi,48,78),gt(t.macdHist,0)]],
 [STRATEGIES[1],t.kCross||t.engulf||t.morning||t.doubleBottom||t.divergence,[band(t.rsi,32,62),cross,gt(c,t.ma5),gt(t.obvDelta,0)||gt(t.mfi,45),ge(r.pct,0)]],
 [STRATEGIES[2],t.boxBreak||t.flagBreak,[ge(t.vr,1.3),gt(t.obvDelta,0),band(t.rsi,50,80),le(t.extension,15),gt(t.roc,0)]],
 [STRATEGIES[3],!!five&&five.total>0&&five.positive>=3,[gt(inst?.total,0),gt(ten?.total,0),ge(ratio,1),band(t.extension,-8,10),gt(t.obvDelta,0)]],
 [STRATEGIES[4],gt(t.ma20,t.ma60)&&t.pullback,[gt(t.slope,0),gt(c,t.ma10),cross,band(t.rsi,45,70),le(t.extension,10)]],
 [STRATEGIES[5],gt(rev?.yoy,0)&&gt(t.ma20,t.ma60),[gt(rev?.mom,0),band(v?.pe,0.01,60),gt(t.ret20,0),gt(relative,0),!!sector?.strong]],
 [STRATEGIES[6],t.bbSqueeze&&gt(c,t.ma20),[cross,ge(t.vr,1),gt(t.obvDelta,0),band(t.rsi,45,72),le(t.atrPct,5)]],
 [STRATEGIES[7],le(t.vol20,2.8)&&gt(t.ma20,t.ma60)&&!!five&&five.total>0,[gt(rev?.yoy,0),le(t.atrPct,3),ge(t.drawdown,-12),band(t.extension,0,8),band(v?.pe,0.01,35)]],
 [STRATEGIES[8],ge(x.rs20,80)&&ge(x.rs60,70),[gt(c,t.ma20),gt(t.slope,0),gt(relative,0),gt(t.obvDelta,0),le(t.extension,15)]],
 [STRATEGIES[9],t.vcp,[gt(c,t.ma20),gt(t.ma20,t.ma60),ge(x.rs20,65),gt(t.obvDelta,0),band(t.rsi,45,80)]],
 [STRATEGIES[10],t.donchian,[ge(t.vr,1.2),gt(t.obvDelta,0),ge(x.rs60,70),le(t.extension,15),band(t.rsi,45,80)]],
 [STRATEGIES[11],gt(t.plusDI,t.minusDI)&&ge(t.adx,25),[gt(t.slope,0),gt(t.macdHist,0),ge(x.rs20,70),gt(t.obvDelta,0),le(t.extension,12)]],
 [STRATEGIES[12],gt(c,t.ma50)&&gt(t.ma20,t.ma50)&&gt(t.ma50,t.ma120),[gt(t.slope,0),ge(x.rs60,75),gt(t.ret20,0),gt(t.obvDelta,0),le(t.extension,12)]],
 [STRATEGIES[13],le(t.willPrev,-80)&&gt(t.williams,-80),[gt(c,t.ma5),cross,gt(t.obvDelta,0),band(t.rsi,35,65),ge(r.pct,0)]],
 [STRATEGIES[14],!!sector?.strong&&ge(x.rs20,80),[gt(relative,0),gt(t.ret20,0),gt(c,t.ma20),gt(t.obvDelta,0),le(t.extension,12)]],
 [STRATEGIES[15],!!sector?.strong&&band(x.rs20,35,65)&&gt(t.ret5,0),[gt(t.macdHist,t.prevHist),gt(c,t.ma5),gt(t.obvDelta,0),ge(t.vr,1),le(t.extension,8)]],
 [STRATEGIES[16],!!five&&five.trust>0&&!!ten&&ten.trust>0,[gt(inst?.trust,0),ge(x.rs20,60),gt(c,t.ma20),gt(t.obvDelta,0),le(t.extension,10)]],
 [STRATEGIES[17],finite(x.m?.margin_change)&&x.m.margin_change<0&&gt(t.ret5,0),[gt(c,t.ma20),gt(t.obvDelta,0),ge(x.rs20,60),gt(inst?.total,0),le(t.extension,10)]],
 [STRATEGIES[18],band(v?.pe,.01,20)&&ge(rev?.yoy,10),[gt(rev?.mom,0),gt(t.ret20,0),gt(c,t.ma20),gt(five?.total,0),ge(x.rs20,60)]],
 [STRATEGIES[19],ge(x.factorScore,80)&&x.factorCoverage===5,[ge(x.rs20,70),ge(x.rs60,60),gt(five?.total,0),gt(t.obvDelta,0),le(t.extension,12)]]
 ];
 return checks.filter(([,core,flags])=>core&&flags.filter(Boolean).length>=4).map(([name,,flags])=>({name,score:60+flags.filter(Boolean).length*8})).sort((a,b)=>b.score-a.score||STRATEGIES.indexOf(a.name)-STRATEGIES.indexOf(b.name));
}

function build(data,research,credit,risk,minLots=1000){
minLots=normalizeLots(minLots);const minShares=minLots*1000;
const marketDates=(data.stocks.find(r=>r.code==='0050')?.bars||[]).map(b=>b[0]);
const meta=(r,p)=>research?.records?.[p+'_'+(r.market==='TWSE'?'twse':'tpex')]?.[r.code]||null;
function creditRow(r,p){const k=p+'_'+(r.market==='TWSE'?'twse':'tpex');return credit?.date===data.date&&credit.status?.[k]?.ok===true&&credit.status?.[k]?.date===data.date?credit.records?.[k]?.[r.code]||null:null}
function riskFor(r){const keys=['notice','disposal'].map(x=>x+'_'+(r.market==='TWSE'?'twse':'tpex'));const current=risk?.date===data.date;const labels=current?keys.map(k=>risk.records?.[k]?.[r.code]?.type).filter(Boolean):[];return {blocked:labels.length>0,labels,verified:!!current&&keys.every(k=>risk.status?.[k]?.ok===true&&risk.status?.[k]?.date_confirmed===true)}}
function ret5(r){const end=marketDates.at(-1),begin=marketDates.at(-6);if(!begin||end!==data.date)return null;const b=r.bars||[];const a=b.find(x=>x[0]===begin),z=b.find(x=>x[0]===end);return a&&z&&a[4]>0?(z[4]/a[4]-1)*100:null}
// Rank on a common exchange-session calendar and the full ordinary-stock universe,
 // independent of the user's volume filter. Ties receive the midpoint percentile.
const universe=data.mode==='live'?data.stocks.filter(r=>/^[1-9][0-9]{3}$/.test(r.code)&&r.date===data.date):[];
const rankMaps=new Map(),techCache=new Map();
function exactReturn(r,n){const ds=marketDates.slice(-(n+1)),b=r.bars||[],tail=b.slice(-(n+1));if(ds.length!==n+1||ds.at(-1)!==data.date||tail.length!==n+1||tail.some((z,i)=>z[0]!==ds[i]||!finite(z[4])||z[4]<=0)||tail.at(-1)[4]!==r.close)return null;return (tail.at(-1)[4]/tail[0][4]-1)*100}
for(const n of [20,60]){const rows=universe.map(r=>[r.code,exactReturn(r,n)]).filter(z=>finite(z[1])).sort((a,b)=>a[1]-b[1]||a[0].localeCompare(b[0])),m=new Map();for(let i=0;i<rows.length;){let j=i+1;while(j<rows.length&&rows[j][1]===rows[i][1])j++;const rank=rows.length>1?100*(i+j-1)/2/(rows.length-1):50;for(let k=i;k<j;k++)m.set(rows[k][0],rank);i=j}rankMaps.set(n,m)}
function tech(r){if(!techCache.has(r))techCache.set(r,indicators(r.bars||[]));return techCache.get(r)}
function factors(x,t){const rs20=rankMaps.get(20).get(x.r.code)??null,rs60=rankMaps.get(60).get(x.r.code)??null,clip=v=>Math.max(0,Math.min(100,v));
 const f=[finite(rs20)&&finite(rs60)?(rs20+rs60)/2:null,finite(x.rev?.yoy)&&finite(x.v?.pe)&&x.v.pe>0?clip(50+x.rev.yoy-1.2*x.v.pe):null,x.five&&finite(x.ratio)?clip(50+Math.min(30,x.ratio*4)+(x.five.total>0?x.five.positive*4:-20)):null,finite(t.vol20)&&finite(t.atrPct)?clip(100-t.vol20*10-t.atrPct*5):null,finite(t.slope)&&finite(t.ret20)?clip(50+t.slope*5+t.ret20*2):null];
 const present=f.filter(finite);return {rs20,rs60,factorScore:present.length===5?mean(present):null,factorCoverage:present.length};
}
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
function assessBase(r){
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

// Parallel formal admission: preserve the old path and require corroborated new signals.
function assess(r){
 const x=assessBase(r),b=r.bars||[],tail=marketDates.slice(-30);
 const eligible=data.mode==='live'&&r.date===data.date&&x.guard.verified&&!x.guard.blocked&&research?.market_date===data.date&&x.inst?.total>0&&(x.inst.foreign>0||x.inst.trust>0)&&x.checks[2][1]===true&&x.checks[5][1]===true&&tail.length===30&&tail.at(-1)===data.date&&b.slice(-30).map(z=>z[0]).join('|')===tail.join('|')&&b.at(-1)?.[4]===r.close&&finite(r.pct)&&r.pct>=-5&&r.pct<=7;
 if(!eligible)return {...x,strategies:[],advancedChecks:[],strategyScore:null,strategyFormal:false,legacyFormal:x.formalEligible};
 const t=tech(r),rel=ret5(r),relative=finite(rel)&&finite(benchmark)?rel-benchmark:null;
 const gt=(a,z)=>finite(a)&&finite(z)&&a>z,ge=(a,z)=>finite(a)&&finite(z)&&a>=z,le=(a,z)=>finite(a)&&finite(z)&&a<=z,band=(a,l,h)=>ge(a,l)&&le(a,h);
 if(t.history<30||!le(t.vol20,6.5)||!le(t.atrPct,8)||!le(t.extension,18))return {...x,technical:t,relative,strategies:[],advancedChecks:[],strategyScore:null,strategyFormal:false,legacyFormal:x.formalEligible};
 const factor=factors(x,t);Object.assign(x,factor);
 const strategies=strategySignals(x,t,relative),strategyScore=strategies[0]?.score??null;
 const patterns=t.soldiers||t.engulf||t.morning||t.doubleBottom||t.boxBreak||t.flagBreak||t.divergence;
 const advancedChecks=[
  ['趨勢結構',gt(t.ma5,t.ma10)||gt(t.slope,0)||gt(t.ma20,t.ma60)],
  ['動能確認',band(t.rsi,35,78)&&(gt(t.macdHist,t.prevHist)||gt(t.macdHist,0)||t.kCross||gt(t.cci,0))],
  ['量價確認',gt(t.obvDelta,0)&&(ge(t.mfi,50)||ge(t.vr,1.2)||t.volumeBreak)],
  ['型態與相對強度',!!patterns||ge(t.adx,20)||gt(relative,0)]
 ];
 const confirmations=advancedChecks.filter(z=>z[1]===true).length;
 const period=x.rev?.period,monthIndex=z=>Number(z.slice(0,4))*12+Number(z.slice(5,7))-1;
 const age=typeof period==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(period)?monthIndex(data.date)-monthIndex(period):null;
 const freshFundamentals=x.checks[4][1]===true&&age!==null&&age>=1&&age<=2&&(!finite(x.v?.pe)||x.v.pe>0);
 const verifiedFlows=ge(x.ratio,1)&&!!x.five&&x.five.total>0&&x.five.positive>=2;
 const controlledRisk=band(r.pct,-3,5)&&le(t.vol20,5)&&le(t.atrPct,5)&&band(t.extension,-10,12)&&band(t.rsi,35,78);
 const legacySignals=strategies.filter(z=>STRATEGIES.indexOf(z.name)<8),newSignals=strategies.filter(z=>STRATEGIES.indexOf(z.name)>=8);
 const strongSignal=legacySignals.some(z=>z.score===100)||legacySignals.length>=2&&ge(legacySignals[0]?.score,92)||newSignals.some(z=>z.score===100)&&ge(x.rs20,75)&&ge(x.factorScore,70)&&r.score>=75;
 const weakMarketOK=!marketIsWeak()||r.score>=85&&confirmations===4;
 const strategyFormal=!!(freshFundamentals&&verifiedFlows&&controlledRisk&&strongSignal&&confirmations>=3&&weakMarketOK);
 const formalEligible=x.formalEligible||strategyFormal;
 const stableViaStrategy=strategyFormal&&strategies.some(z=>z.name===STRATEGIES[7])&&le(t.vol20,2.8)&&le(Math.abs(r.pct),3)&&finite(x.m?.margin_pct)&&x.m.margin_pct<=5&&gt(t.ma20,t.ma60);
 return {...x,technical:t,relative,strategies,strategyScore,advancedChecks,confirmations,strategyFormal,legacyFormal:x.formalEligible,formalEligible,researchEligible:x.researchEligible||strategyFormal,stable:x.stable||stableViaStrategy,stableShape:x.stableShape||stableViaStrategy,formalReasons:formalEligible?[]:x.formalReasons,reasons:[...x.reasons,...(strategyFormal?strategies.map(z=>z.name):[])],risks:strategyFormal?x.risks.filter(z=>!z.startsWith('未達正式品質門檻')&&!z.startsWith('研究候選，未通過全部嚴選條件')):x.risks};
}
const seen=new Set();const all=data.mode==='live'?data.stocks.filter(r=>/^[1-9][0-9]{3}$/.test(r.code)&&Number.isFinite(r.score)&&Number.isFinite(r.volume)&&r.volume>=minShares&&r.date===data.date&&!seen.has(r.code)&&seen.add(r.code)).map(assess):[];
const sort=(a,b)=>Number(b.strict)-Number(a.strict)||Number(b.formalEligible)-Number(a.formalEligible)||((b.strategyScore??0)-(a.strategyScore??0))||b.total-a.total||b.quality-a.quality||b.r.close*b.r.volume-a.r.close*a.r.volume||a.r.code.localeCompare(b.r.code);
const strict=all.filter(x=>x.strict).sort(sort);
const watch=all.filter(x=>x.researchEligible).sort(sort);
const pending=all.filter(x=>x.pendingEligible).sort(sort);
const formal=watch.filter(x=>x.formalEligible);const reserve=formal.filter(x=>x.stable).sort((a,b)=>a.vol20-b.vol20||b.quality-a.quality||a.r.code.localeCompare(b.r.code)).slice(0,2);
const picks=reserve.map(x=>({...x,category:'stable'})),reserved=new Set(picks.map(x=>x.r.code)),sectorCounts=new Map();
const sectorKey=x=>x.industry?.sector||'未分類';for(const x of picks)sectorCounts.set(sectorKey(x),(sectorCounts.get(sectorKey(x))||0)+1);
for(const x of formal){if(picks.length>=10)break;if(reserved.has(x.r.code)||(sectorCounts.get(sectorKey(x))||0)>=3)continue;picks.push({...x,category:x.strict?'strict':x.stable?'balanced':x.strategyFormal&&!x.legacyFormal?'strategy':'turnaround'});reserved.add(x.r.code);sectorCounts.set(sectorKey(x),(sectorCounts.get(sectorKey(x))||0)+1)}
const combined=[...watch,...pending];
 const candidateSort=(a,b)=>Number(b.guard.verified)-Number(a.guard.verified)||sort(a,b);
 const displayReserve=combined.filter(x=>x.stableShape).sort((a,b)=>Number(b.guard.verified)-Number(a.guard.verified)||a.vol20-b.vol20||b.quality-a.quality||a.r.code.localeCompare(b.r.code)).slice(0,2);
 const displayPicks=[],displaySeen=new Set(),displaySectors=new Map();function addDisplay(x,category){const k=sectorKey(x);if(displayPicks.length>=10||displaySeen.has(x.r.code)||(displaySectors.get(k)||0)>=3)return;displayPicks.push({...x,category});displaySeen.add(x.r.code);displaySectors.set(k,(displaySectors.get(k)||0)+1)}
 for(const x of displayReserve)addDisplay(x,x.guard.verified?'stable':'pending-stable');for(const x of combined.slice().sort(candidateSort))addDisplay(x,x.guard.verified?(x.strict?'strict':x.stable?'balanced':'turnaround'):'pending');
 const displayAll=[...displayPicks,...combined.slice().sort(candidateSort).filter(x=>!displaySeen.has(x.r.code)).map(x=>({...x,category:x.guard.verified?(x.strict?'strict':x.stable?'balanced':'turnaround'):'pending'}))];
 // All strategy matches remain inspectable; only the qualified subset enters picks.
const multiAll=all.filter(x=>x.strategies?.length>0).map(x=>({...x,category:'multi'}));
multiAll.sort((a,b)=>b.strategyScore-a.strategyScore||b.strategies.length-a.strategies.length||b.quality-a.quality||a.r.code.localeCompare(b.r.code));
const multiPicks=[],multiSectors=new Map();for(const x of multiAll){const k=sectorKey(x);if(multiPicks.length>=10)break;if((multiSectors.get(k)||0)>=3)continue;multiPicks.push(x);multiSectors.set(k,(multiSectors.get(k)||0)+1)}
// Technical radar is independent of same-day credit/research availability. It is
// explicitly non-recommendation, never in formal picks, archive, or simulated buys.
const radar=[];
for(const x of all){const r=x.r,tail=marketDates.slice(-30),b=r.bars||[];if(x.guard.blocked||x.checks[5][1]!==true||tail.length!==30||tail.at(-1)!==data.date||b.slice(-30).map(z=>z[0]).join('|')!==tail.join('|')||b.at(-1)?.[4]!==r.close)continue;
 const t=tech(r);if(t.history<30||!finite(t.vol20)||t.vol20>6.5||!finite(t.atrPct)||t.atrPct>8||!finite(t.extension)||t.extension>18||!finite(r.pct)||r.pct<-5||r.pct>7)continue;
 const factor=factors(x,t),rel=ret5(r),relative=finite(rel)&&finite(benchmark)?rel-benchmark:null;
 // Do not consume stale research/sector data in a price-only signal.
 const input={...x,...factor,rev:research?.market_date===data.date?x.rev:null,v:research?.market_date===data.date?x.v:null,sector:research?.market_date===data.date?x.sector:null};
 const signals=strategySignals(input,t,relative).filter(z=>[0,1,2,4,6,8,9,10,11,12,13,14,15].includes(STRATEGIES.indexOf(z.name)));
 if(signals.length&&!x.formalEligible&&!x.strategies?.length)radar.push({...x,...factor,technical:t,relative,strategies:signals,strategyScore:signals[0].score,category:'radar',formalEligible:false});
}
radar.sort((a,b)=>b.strategyScore-a.strategyScore||(b.rs20??-1)-(a.rs20??-1)||a.r.code.localeCompare(b.r.code));
const radarPicks=[],radarSectors=new Map();for(const x of radar){const k=sectorKey(x);if(radarPicks.length>=10)break;if((radarSectors.get(k)||0)>=3)continue;radarPicks.push(x);radarSectors.set(k,(radarSectors.get(k)||0)+1)}
// First-failure funnel, mutually exclusive; formal picks use two alternative paths.
const funnel=[['未達成交量或行情不足',0],['注意／處置風險',0],['風險資料待確認',0],['財務／信用資料未齊',0],['法人籌碼未達',0],['技術或其他品質未達',0],['符合正式品質',0]];
const allBy=new Map(all.map(x=>[x.r.code,x]));for(const r of universe){const x=allBy.get(r.code);let k;if(!x||x.checks[5][1]!==true)k=0;else if(x.guard.blocked)k=1;else if(!x.guard.verified)k=2;else if(x.formalEligible)k=6;else if(research?.market_date!==data.date||x.checks[2][1]===null||x.checks[4][1]===null||!x.inst||!x.five)k=3;else if(x.checks[1][1]!==true)k=4;else k=5;funnel[k][1]++}
const strategyCounts=STRATEGIES.map(name=>({name,count:multiAll.filter(x=>x.strategies.some(s=>s.name===name)).length}));
const diagnostics={universe:universe.length,radar:radar.length,strategyFormal:formal.filter(x=>x.strategyFormal).length,newStrategyFormal:formal.filter(x=>x.strategyFormal&&!x.legacyFormal).length,display:displayPicks.length,displayStable:displayPicks.filter(x=>['stable','pending-stable'].includes(x.category)).length,scanned:all.length,verified:all.filter(x=>x.guard.verified&&!x.guard.blocked).length,pending:pending.length,eligible:watch.length,formal:formal.length,qualityExcluded:watch.length-formal.length,stable:picks.filter(x=>x.category==='stable').length,concentrationSkipped:formal.length-picks.length};
return {assess,strict,watch,formal,pending,picks,displayPicks,displayAll,multiAll,multiPicks,radar,radarPicks,funnel,strategyCounts,diagnostics,minLots,sectors:[...sectorMap.values()].sort((a,b)=>Number(b.strong)-Number(a.strong)||(b.relative??-Infinity)-(a.relative??-Infinity)),benchmark,marketWeak:marketIsWeak(),excluded:all.filter(x=>x.guard.blocked).length};
}
return {build,indicators,strategySignals,STRATEGIES,normalizeLots,VOLUME_TIERS,VERSION};
});
