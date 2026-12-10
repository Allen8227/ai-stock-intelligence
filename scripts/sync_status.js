'use strict';
const fs=require('node:fs'),path=require('node:path');
const site=path.join(__dirname,'../site');
const modelVersion=require('../site/selection.js').VERSION;
const day=t=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(t));
const read=n=>{try{return JSON.parse(fs.readFileSync(path.join(site,n),'utf8'))}catch{return null}};
function sessionMatches(date,t){
 const now=new Date(t),p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now).map(x=>[x.type,x.value]));
 const today=p.year+'-'+p.month+'-'+p.day;
 if(date===today)return true;
 const previous=new Date(Date.parse(today+'T00:00:00Z')-86400000).toISOString().slice(0,10);
 return date===previous&&Number(p.hour)*60+Number(p.minute)<525;
}
function ready(d,r,c,k,a,t){
 const date=d?.date;
 return !!(d?.mode==='live'&&sessionMatches(date,t)&&!d.status?.simulation_pending&&r?.market_date===date&&c?.date===date&&k?.date===date&&a?.latest?.date===date&&a.latest.ready===true&&a.version===modelVersion&&
 ['master_twse','master_tpex','revenue_twse','revenue_tpex'].every(x=>r.status?.[x]?.ok===true)&&
 ['inst_twse','inst_tpex','margin_twse','margin_tpex'].every(x=>c.status?.[x]?.ok===true&&c.status[x].date===date)&&
 ['notice_twse','notice_tpex','disposal_twse','disposal_tpex'].every(x=>k.status?.[x]?.ok===true&&k.status[x].date_confirmed===true));
}
function scheduledSlot(cron,start){
 const m=/^(\d{1,2}) (\d{1,2}) \* \* (1-5|2-6)$/.exec(cron||'');
 const t=new Date(start);if(!m||!Number.isFinite(t.getTime()))return null;
 const slot=new Date(t);slot.setUTCHours(+m[2],+m[1],0,0);
 if(slot>t)slot.setUTCDate(slot.getUTCDate()-1);
 const dow=slot.getUTCDay();if(m[3]==='1-5'?(dow<1||dow>5):(dow<2||dow>6))return null;
 const delay=Math.round((t-slot)/1000);if(delay<0||delay>12*3600)return null;
 return {planned:slot.toISOString(),start_delay_seconds:delay};
}
function plan(event,d,r,c,k,a,t,previous=null){
 const date=d?.date||day(t),n=Number(date.slice(-2));
 const monthlyPending=n<=15&&['revenue_twse','revenue_tpex'].some(k=>{const v=r?.status?.[k];return Number(v?.target_count||0)<Number(v?.count||1)});
 const historyPending=!!c?.history_status&&['inst_twse','inst_tpex'].some(k=>Number(c.history_status[k]?.sessions||0)<20);
 const searchPending=['search_funds_twse','search_funds_tpex'].some(k=>r?.status?.[k]?.ok!==true||r.status[k].date!==date);
 return event==='schedule'&&previous?.result!=='failed'&&ready(d,r,c,k,a,t)&&!monthlyPending&&!historyPending&&!searchPending
}
function main(){
 const [d,r,c,k,a]=['data.json','research.json','credit.json','risk.json','recommendations.json'].map(read),env=process.env,now=new Date().toISOString();
 if(process.argv.includes('--plan')){const e=read('ai_portfolio.json');console.log('skip='+(plan(env.SYNC_EVENT,d,r,c,k,a,now,read('sync.json'))&&e?.last_date===d.date&&e?.signal_date===d.date));return}
 if(!process.argv.includes('--write'))return;
 const start=env.SYNC_STARTED||now,slot=env.SYNC_EVENT==='schedule'?scheduledSlot(env.SYNC_CRON,start):null;
 const status={version:'1.7.1',run_id:env.GITHUB_RUN_ID||null,trigger:env.SYNC_EVENT||'unknown',started:start,collection_finished:now,planned:slot?.planned||null,start_delay_seconds:slot?.start_delay_seconds??null,result:env.SYNC_RESULT==='success'?'success':'failed',market_date:d?.date||null,quote_updated:d?.updated||null,simulation_pending:!!d?.status?.simulation_pending,complete:env.SYNC_RESULT==='success'&&ready(d,r,c,k,a,now),stages:Object.fromEntries(['prices','research','credit','risk','recommend','ai','audit'].map(x=>[x,env['SYNC_'+x.toUpperCase()]||'unknown']))};
 fs.writeFileSync(path.join(site,'sync.json.tmp'),JSON.stringify(status));fs.renameSync(path.join(site,'sync.json.tmp'),path.join(site,'sync.json'));
 console.log('Sync status',status);
}
if(require.main===module)main();module.exports={day,ready,scheduledSlot,plan};
