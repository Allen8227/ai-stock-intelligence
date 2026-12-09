/* V1.8 forward-only virtual portfolio; no broker access. */
'use strict';
const fs=require('node:fs'),path=require('node:path');
const INITIAL=1000000,STOP=.05,TAKE=.12,SLIP=.001,FEE=.001425,TAX=.003,MODEL=require('../site/selection.js').VERSION;
const round=x=>Math.round(x*100)/100,fee=x=>Math.max(20,x*FEE);
const day=t=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(t));
const fresh=()=>({version:'1.8',id:'E',name:'AI 精選模擬投資',initial:INITIAL,cash:INITIAL,positions:[],trades:[],pending:[],curve:[],benchmark:[],last_date:null,started:null,signal_date:null,signal_status:'等待首次正式行情',events:[],base_close:null,equity:INITIAL,return_pct:0,drawdown:0,win:null,closed:0,benchmark_pct:null,excess_pct:null});
const validPrice=x=>Number.isFinite(x)&&x>0;
function advance(old,data,archive,now){
 const a=JSON.parse(JSON.stringify(old)),date=data?.date,today=day(now);
 if(data?.mode!=='live'||date!==today||data.status?.simulation_pending||a.last_date&&date<a.last_date)return a;
 const rows=new Map(data.stocks.filter(r=>r.date===date).map(r=>[r.code,r])),base=rows.get('0050');
 if(!base||!validPrice(base.close)||base.bars?.at(-1)?.[0]!==date)return a;
 const calendar=base.bars.map(b=>b[0]),event=(type,code,reason)=>a.events.push({date,type,code,reason});
 const group=p=>p.category==='stable'?'stable':'strong',value=p=>p.qty*p.last;
 const sum=(g)=>a.positions.filter(p=>group(p)===g).reduce((v,p)=>v+value(p),0);
 const equity=()=>a.cash+a.positions.reduce((v,p)=>v+value(p),0);
 if(!a.started){a.started=date;a.base_close=base.close;}
 if(a.last_date!==date){
  for(const order of a.pending.slice().sort((x,y)=>Number(x.side==='buy')-Number(y.side==='buy'))){
   const next=calendar.find(d=>d>order.date),r=rows.get(order.code),pos=a.positions.find(p=>p.code===order.code);
   if(next!==date||!validPrice(r?.open)){event('取消',order.code,'缺指定次一交易日開盤或排程漏日；不補造交易');continue}
   if(order.side==='sell'&&pos){
    const px=r.open*(1-SLIP),gross=px*pos.qty,net=gross-fee(gross)-gross*TAX;
    a.cash+=net;a.trades.push({date,signal_date:order.date,code:pos.code,name:pos.name,side:'賣出',qty:pos.qty,price:round(px),pnl:round(net-pos.cost),reason:order.reason,category:pos.category});
    a.positions=a.positions.filter(p=>p.code!==pos.code);
   }else if(order.side==='buy'&&!pos&&a.positions.length<10){
    const g=group(order);if(a.positions.filter(p=>group(p)===g).length>=(g==='stable'?2:8)){event('取消',order.code,'持股分類已滿');continue}
    const px=r.open*(1+SLIP),budget=Math.min(order.budget,Math.max(0,a.cash-order.reserve));
    let qty=Math.max(0,Math.floor((budget-20)/(px*(1+FEE))));
    const cost=qty*px+fee(qty*px);
    if(qty<=0||cost>budget||cost>a.cash){event('取消',order.code,'可用資金不足');continue}
    a.cash-=cost;a.positions.push({code:order.code,name:order.name,category:order.category,qty,entry:px,cost,date,last:r.close&&validPrice(r.close)?r.close:px});
    a.trades.push({date,signal_date:order.date,code:order.code,name:order.name,side:'買進',qty,price:round(px),pnl:null,reason:order.reason,category:order.category,model:order.model||'1.7'});
   }
  }
  a.pending=[];a.last_date=date;
 }
 // Mark holdings using today's actual close; a missing quote retains last known mark.
 for(const p of a.positions){const r=rows.get(p.code);if(validPrice(r?.close)){p.last=r.close;p.mark_date=date}else p.mark_date=p.mark_date||p.date;}
 a.equity=round(equity());a.return_pct=round((a.equity/INITIAL-1)*100);
 const benchmark=round(INITIAL*base.close/a.base_close);a.benchmark_pct=round((benchmark/INITIAL-1)*100);a.excess_pct=round(a.return_pct-a.benchmark_pct);
 const put=(arr,value)=>{const i=arr.findIndex(x=>x.date===date);if(i<0)arr.push({date,value});else arr[i].value=value};
 put(a.curve,a.equity);put(a.benchmark,benchmark);
 let peak=INITIAL,dd=0;for(const p of a.curve){peak=Math.max(peak,p.value);dd=Math.min(dd,p.value/peak-1)}a.drawdown=round(dd*100);
 const sales=a.trades.filter(t=>t.side==='賣出'&&Number.isFinite(t.pnl));a.closed=sales.length;a.win=sales.length?round(100*sales.filter(t=>t.pnl>0).length/sales.length):null;
 const grossWin=sales.reduce((n,t)=>n+Math.max(0,t.pnl),0),grossLoss=sales.reduce((n,t)=>n+Math.max(0,-t.pnl),0);
 a.metrics={realized:round(grossWin-grossLoss),unrealized:round(a.positions.reduce((n,p)=>n+value(p)-p.cost,0)),profit_factor:grossLoss>0?round(grossWin/grossLoss):null,avg_trade:sales.length?round((grossWin-grossLoss)/sales.length):null,wins:sales.filter(t=>t.pnl>0).length,losses:sales.filter(t=>t.pnl<0).length,flat:sales.filter(t=>t.pnl===0).length,exposure_pct:a.equity>0?round(100*(a.equity-a.cash)/a.equity):null,stale_marks:a.positions.filter(p=>p.mark_date!==date).length,sessions:a.curve.length,model:MODEL};
 // Stop/take signals are independent of whether today's new picks are complete.
 if(a.exit_date!==date){
  for(const p of a.positions){const r=rows.get(p.code);if(!validPrice(r?.close))continue;const ret=r.close/p.entry-1;if(ret<=-STOP||ret>=TAKE)a.pending.push({date,code:p.code,side:'sell',reason:ret<=-STOP?'停損 −5%':'停利 +12%'});}
  a.exit_date=date;
 }
 const snap=archive?.days?.find(x=>x.date===date&&x.version===MODEL&&x.min_lots===1000&&x.created&&day(x.created)===date&&Date.parse(x.created)<=Date.parse(now));
 const ready=archive?.latest?.date===date&&archive.latest.ready===true&&snap&&Array.isArray(snap.entries);
 if(a.signal_date!==date){
  if(!ready){a.signal_status='等待當日正式精選封存；不新增買單';}
  else {
   const entries=snap.entries.filter(x=>x.risk_verified===true&&x.formal_quality_verified===true&&x.volume_shares>=1000000&&/^[1-9]\d{3}$/.test(x.code)&&x.code!=='0050');
   const seen=new Set(a.positions.map(p=>p.code)),reserve=equity()*.2;
   let slots=10-a.positions.length,available=Math.max(0,a.cash-reserve);
   for(const g of ['stable','strong']){
    const limit=g==='stable'?2:8,held=a.positions.filter(p=>group(p)===g).length;
    let list=[];for(const x of entries){if((x.category==='stable'?'stable':'strong')!==g||seen.has(x.code))continue;seen.add(x.code);list.push(x);if(list.length>=Math.min(limit-held,slots))break}
    if(limit-held<=0||slots<=0)continue;
    const room=Math.min(Math.max(0,equity()*.4-sum(g)),available);
    const each=Math.min(room/Math.max(1,list.length),equity()*(g==='stable'?.2:.1));
    for(const x of list){if(each<20||slots<=0)break;a.pending.push({date,code:x.code,name:x.name,side:'buy',category:x.category==='stable'?'stable':'strong',budget:each,reserve,model:MODEL,reason:'正式精選封存｜'+(g==='stable'?'相對穩健':'強勢研究')});available-=each;slots--}
   }
   a.signal_date=date;a.signal_model=MODEL;a.signal_status=a.pending.some(x=>x.side==='buy'&&x.date===date)?'正式精選已建立次日買單':'正式清單已核對，無符合配置的新買單';
  }
 }
 a.cash=round(a.cash);for(const p of a.positions){p.ret=round((p.last/p.entry-1)*100);p.value=round(value(p))}
 a.updated=now;a.events=a.events.slice(-200);return a;
}
function main(){const dir=path.join(__dirname,'../site'),read=n=>JSON.parse(fs.readFileSync(path.join(dir,n),'utf8')),file=path.join(dir,'ai_portfolio.json');
 const a=advance(read('ai_portfolio.json'),read('data.json'),read('recommendations.json'),new Date().toISOString());
 fs.writeFileSync(file+'.tmp',JSON.stringify(a));fs.renameSync(file+'.tmp',file);console.log('E strategy',a.last_date,a.equity,a.signal_status,a.pending.length);
}
if(require.main===module)main();module.exports={fresh,advance};
