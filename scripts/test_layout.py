"""Regression: reject escaped views, invalid nesting and viewport layout overflow."""
import argparse
import pathlib
import shutil
import subprocess
import tempfile
import unittest
from html.parser import HTMLParser

ROOT=pathlib.Path(__file__).resolve().parents[1]
SITE=ROOT/'site'
EXPECTED=['home','scan','chips','industry','fundamentals','archive','portfolio','watch','status']
VOID=set('area base br col embed hr img input link meta param source track wbr'.split())

class Markup(HTMLParser):
    def __init__(self):
        super().__init__();self.stack=[];self.views=[];self.locations={}
    def handle_starttag(self,tag,attrs):
        a=dict(attrs);ident=a.get('id')
        if ident:
            if ident in self.locations:raise AssertionError('Duplicate id '+ident)
            self.locations[ident]=[x[1] for x in self.stack]
        if tag=='section' and 'view' in a.get('class','').split():
            assert self.stack[-1][0]=='main',f'View {ident} outside main'
            self.views.append(ident)
        if tag not in VOID:self.stack.append((tag,ident))
    def handle_endtag(self,tag):
        assert self.stack and self.stack[-1][0]==tag, f'Malformed closing tag {tag}: {self.stack[-4:]}'
        self.stack.pop()

class LayoutTest(unittest.TestCase):
    def test_structure(self):
        m=Markup();m.feed((SITE/'index.html').read_text(encoding='utf-8'))
        self.assertEqual(m.stack,[])
        self.assertEqual(m.views,EXPECTED)
        for name in ['syncPanel','syncControl','sourceStatus','recDiagnostics','methodology']:
            self.assertIn('status',m.locations[name])
        self.assertIn('fundamentals',m.locations['newsList'])
        self.assertIn('portfolio',m.locations['acctCards'])
        self.assertIn('globalSearch',m.locations['globalQuery'])
        for name in ['homeE','homeEChart','homeBrief','briefRows','recommendPanel','homeStrategyTabs','strategyCompare','strategyCompareTable']:
            self.assertIn('home',m.locations[name])
        self.assertIn('moreDialog',m.locations['moreTitle'])

PROBE=r"""
<script>
window.addEventListener('load',()=>{
 const out=document.createElement('pre');out.id='layout-test-result';document.body.append(out);
 try{
 const main=document.querySelector('main'),notice=document.getElementById('notice');
 const all=[...document.querySelectorAll('section.view')];
 if(all.length!==9||all.some(el=>el.parentElement!==main))throw Error('View nesting');
 for(const el of all){
   go(el.id);
   const visible=all.filter(x=>getComputedStyle(x).display!=='none');
   if(visible.length!==1||visible[0]!==el)throw Error('Visibility '+el.id);
   const a=el.getBoundingClientRect(),b=main.getBoundingClientRect(),n=notice.getBoundingClientRect();
   if(a.width<=0||a.left<b.left-2||a.right>b.right+2||a.top<n.bottom-2||a.top-n.bottom>36)throw Error('Content position '+el.id+' '+JSON.stringify({top:a.top,notice:n.bottom,left:a.left,right:a.right}));
   if(document.documentElement.scrollWidth>innerWidth+2)throw Error('Horizontal overflow '+el.id+' '+document.documentElement.scrollWidth+'/'+innerWidth);
   if(el.id!=='status'&&el.querySelector('#syncControl,#methodology,#recDiagnostics'))throw Error('Diagnostic leak '+el.id);
   if(el.id==='portfolio'){
     const cards=document.getElementById('acctCards').getBoundingClientRect();
     if(cards.top-a.top>12||cards.height<=0)throw Error('Portfolio starts with gap');
   }
 }
 if(document.getElementById('methodology').open)throw Error('Rules not collapsed');
 go('home');
 const dock=document.querySelector('.mobileDock'),side=document.querySelector('aside'),mobile=innerWidth<=900;
 if(mobile){
   if(getComputedStyle(dock).position!=='fixed'||getComputedStyle(dock).display==='none'||getComputedStyle(side).display!=='none')throw Error('Mobile navigation');
   const rect=dock.getBoundingClientRect();if(rect.left<-1||rect.right>innerWidth+1||Math.abs(rect.bottom-innerHeight)>2)throw Error('Dock geometry');
   document.getElementById('mobileMore').click();if(!document.getElementById('moreDialog').open)throw Error('More menu did not open');
   document.querySelector('#moreDialog [data-view="chips"]').click();if(view!=='chips'||document.getElementById('moreDialog').open||!document.getElementById('mobileMore').classList.contains('active'))throw Error('More menu routing');
   document.querySelector('.mobileDock [data-view="home"]').click();if(view!=='home'||document.getElementById('mobileMore').classList.contains('active'))throw Error('Dock routing');
 }else{
   if(getComputedStyle(side).display==='none'||getComputedStyle(dock).display!=='none')throw Error('Desktop navigation');
   setHomeFocus('performance');const e=document.getElementById('homeE').getBoundingClientRect(),brief=document.getElementById('homeBrief').getBoundingClientRect();if(Math.abs(e.top-brief.top)>2||e.right>brief.left+1)throw Error('Desktop hero grid');
 }
 for(const [focus,id] of [['buy','recommendPanel'],['holding','holdingDecisionPanel'],['market','dailyRadar'],['performance','strategyCompare']]){
   document.querySelector('[data-home-focus-choice="'+focus+'"]').click();
   if(getComputedStyle(document.getElementById(id)).display==='none')throw Error('Home focus unavailable '+focus);
   for(const [other,otherId] of [['buy','recommendPanel'],['holding','holdingDecisionPanel'],['market','dailyRadar'],['performance','strategyCompare']])if(other!==focus&&getComputedStyle(document.getElementById(otherId)).display!=='none')throw Error('Home focus leak '+other);
   if(document.querySelectorAll('[data-home-focus-choice][aria-pressed="true"]').length!==1)throw Error('Home focus active state');
   if(document.documentElement.scrollWidth>innerWidth+2)throw Error('Home focus overflow '+focus);
 }
 setHomeFocus('performance');
 for(const k of ['A','B','C','D','E']){
   document.querySelector('[data-home-strategy="'+k+'"]').click();
   const a=homeAccount();if(homeStrategy!==k||a.id!==k||!document.getElementById('homeStrategyTitle').textContent.startsWith(k+' 策略'))throw Error('Strategy switch '+k);
   if(document.querySelectorAll('[data-home-strategy][aria-pressed="true"]').length!==1||readHomeStrategy()!==k)throw Error('Strategy preference '+k);
   if(document.documentElement.scrollWidth>innerWidth+2)throw Error('Strategy overflow '+k);
 }
 document.querySelector('[data-compare-strategy="B"]').click();if(homeStrategy!=='B')throw Error('Comparison routing');
 document.getElementById('homeEOpen').click();if(view!=='portfolio'||account!=='B')throw Error('Home portfolio routing');
 go('home');chooseHomeStrategy('E');if(homeStrategy!=='E'||readHomeStrategy()!=='E')throw Error('Restore default fixture');
 const records='ABCDE'.split('').map((id,i)=>({id,curve:[{date:'2026-12-01',value:100},{date:'2026-12-02',value:100+i*5}]}));
 const cmp=comparableReturns(records);if(cmp.rows[0].id!=='E'||cmp.rows[0].rank!==1||cmp.rows[4].id!=='A'||cmp.rows[4].rank!==5||cmp.start!=='2026-12-01')throw Error('Same-period ranking');
 records[4].curve=records[4].curve.slice(-1);if(comparableReturns(records).rows.length)throw Error('Insufficient dates ranked');
 if(realizedForCompare({closed:2,equity:100,trades:[{side:'賣出',pnl:10}]})!==null||realizedForCompare({closed:1,equity:100,trades:[{side:'賣出',pnl:10}]})!==10)throw Error('Partial realized PnL');
 if(document.querySelectorAll('#strategyCompareTable tbody tr').length!==5)throw Error('Comparison row count');
 go('home');document.getElementById('briefOpen').click();if(recommendMode!=='formal')throw Error('Brief routing');
 window.scrollTo(0,0);

 const status=document.getElementById('notice'),mode=document.getElementById('mode');
 status.classList.add('live');mode.classList.add('live');
 if(getComputedStyle(mode).backgroundColor!=='rgb(244, 241, 232)'||getComputedStyle(mode).color!=='rgb(120, 91, 43)')throw Error('Default gold status');
 if(getComputedStyle(status).backgroundColor!=='rgb(247, 249, 252)'||getComputedStyle(status).borderLeftColor!=='rgb(47, 72, 101)')throw Error('Default slate notice');
 if(document.querySelector('.palettePreview'))throw Error('Preview control still visible');
 render();
 const exact=searchStocks('２３３０')[0];if(exact?.code!=='2330')throw Error('Exact/fullwidth search');
 if(searchStocks('臺積電')[0]?.code!=='2330')throw Error('Chinese alias');
 for(const el of all){
   go(el.id);document.getElementById('globalOpen').click();document.getElementById('globalQuery').value='2330';renderGlobalSearch();
   if(!document.getElementById('globalSearch').classList.contains('open')||!document.querySelector('[data-search-code="2330"]'))throw Error('Search availability '+el.id);
   const bounds=document.querySelector('#globalSearch .modal').getBoundingClientRect();if(bounds.left<0||bounds.right>innerWidth+1)throw Error('Search modal overflow');
   document.querySelector('[data-search-code="2330"]').click();if(!document.getElementById('detail').classList.contains('open')||!document.getElementById('detailTitle').textContent.includes('2330'))throw Error('Search detail '+el.id);
   document.getElementById('closeDetail').click();
 }
 // Exact floor tests exercise DOM onchange handlers, not just pure model functions.
 const savedData=data,savedCredit=credit,savedMin=minLots,savedInst=instLots;
 go('scan');$('signal').value='';$('query').value='';$('market').value='';
 const instTiers=[1000,2000,3000,5000,7500,10000,15000,20000,30000];
 for(const id of ['scanInstLots','radarInstLots'])if([...$(id).options].map(o=>Number(o.value)).join(',')!==instTiers.join(','))throw Error('Institution dropdown tiers '+id);
 const fixtureRows=[999999,1000000,5000000,10000000].flatMap((volume,i)=>[null,-1000000,...instTiers.flatMap(n=>[n*1000-1,n*1000])].map((institution,j)=>({...savedData.stocks[0],code:String(8000+i*100+j),market:'TWSE',volume,institution,pct:5,signal:'強勢訊號'})));
 data={...savedData,mode:'demo',stocks:fixtureRows};credit=null;selectionCache=null;
 for(const v of [1000,5000,10000])for(const n of instTiers){
   $('scanMinLots').value=String(v);$('scanMinLots').dispatchEvent(new Event('change',{bubbles:true}));
   $('scanInstLots').value=String(n);$('scanInstLots').dispatchEvent(new Event('change',{bubbles:true}));
   const expected=fixtureRows.filter(r=>r.volume>=v*1000&&Number.isFinite(r.institution)&&r.institution>=n*1000).map(r=>r.code).sort().join(',');
   if(filter().map(r=>r.code).sort().join(',')!==expected||$('radarMinLots').value!==String(v)||$('radarInstLots').value!==String(n))throw Error('Volume/institution controls '+v+'/'+n);
 }
 go('home');setHomeFocus('market');$('radarPrice').click();$('radarInstLots').value='7500';$('radarInstLots').dispatchEvent(new Event('change',{bubbles:true}));
 if(radarMode!=='inst'||$('scanInstLots').value!=='7500'||!$('radarInst').classList.contains('active'))throw Error('Radar threshold must activate institution mode');
 window.StockWorkspace.applyCloudPrefs({watchlist:[...watch],min_lots:5000});if(instLots!==7500)throw Error('Member preferences reset institution tier');
 data=savedData;credit=savedCredit;selectionCache=null;setMinLots(savedMin);setInstLots(savedInst);
 // Deterministic synthetic OHLC fixture; no actual recommendation/portfolio history changed.
 const sourceRow=data.stocks.find(r=>r.code==='2330'),bars=Array.from({length:60},(_,i)=>[new Date(Date.UTC(2026,7,1+i)).toISOString().slice(0,10),100+i,102+i,98+i,101+i,1000000+i*1000]);
 data={...data,stocks:data.stocks.map(r=>r.code==='2330'?{...sourceRow,bars}:r)};selectionCache=null;
 detail('2330');if(!chartContext||chartContext.bars.length<30)throw Error('K-line fixture unavailable');
 const graph=$('detailChart'),rect=graph.getBoundingClientRect(),py=rect.top+rect.height*.35;
 const pointer=(type,id,x)=>graph.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:id,pointerType:'touch',button:0,buttons:type==='pointerup'?0:1,clientX:rect.left+rect.width*x,clientY:py}));
 pointer('pointerdown',1,.3);const selected=chartSelected;pointer('pointermove',1,.7);
 if(!selected||!chartSelected||chartSelected===selected||!$('chartReadout').textContent.includes(chartSelected))throw Error('Touch cursor does not follow finger');
 pointer('pointerup',1,.7);
 const beforeZoom=chartWindow.count;pointer('pointerdown',1,.35);pointer('pointerdown',2,.65);pointer('pointermove',2,.9);
 if(chartWindow.count>=beforeZoom||chartWindow.start<0||chartWindow.start+chartWindow.count>chartContext.full.length)throw Error('Touch pinch zoom bounds');
 pointer('pointerup',2,.9);pointer('pointerup',1,.35);
 if(chartPointers.size!==0)throw Error('Stuck touch pointers');
 // Six distinct detail tabs, synchronized chart controls and genuine OHLC aggregation.
 for(const k of ['overview','technical','chips','fundamental','diagnosis','chart']){
   document.querySelector('[data-detail-tab="'+k+'"]').click();
   const ids=['detailOverview','detailCharts','detail-technical','detail-chips','detail-fundamental','detail-diagnosis'];
   if(ids.filter(id=>!$(id).hidden).length!==1)throw Error('Detail tabs overlap '+k);
   if(document.querySelector('[data-detail-tab="'+k+'"]').getAttribute('aria-selected')!=='true')throw Error('Detail tab aria '+k);
 }
 const days=aggregateChartBars(bars,'day'),weeks=aggregateChartBars(bars,'week'),months=aggregateChartBars(bars,'month');
 const total=xs=>xs.reduce((n,b)=>n+b[5],0);
 if(weeks.length>=days.length||months.length>=weeks.length||total(days)!==total(weeks)||total(days)!==total(months)||weeks[0][1]!==days[0][1]||months.at(-1)[4]!==days.at(-1)[4])throw Error('OHLC aggregation');
 for(const p of ['week','month','day']){document.querySelector('[data-period="'+p+'"]').click();if(chartContext.full.length!==aggregateChartBars(bars,p).length)throw Error('Chart period '+p)}
 for(const mode of ['volume','macd','kd','rsi','dmi','obv','atr','bb','momentum']){$('indicatorSelect').value=mode;$('indicatorSelect').dispatchEvent(new Event('change'));if(!$('trendChart').innerHTML||chartIndicator!==mode)throw Error('Indicator '+mode)}
 const ma=document.querySelector('[data-chart-ma="5"]');ma.checked=false;ma.dispatchEvent(new Event('change'));if(chartMAs.has(5))throw Error('MA toggle');ma.checked=true;ma.dispatchEvent(new Event('change'));
 $('chartFocus').click();if(!$('detail').classList.contains('chartFocus'))throw Error('Chart focus');$('chartFocus').click();
 if(innerWidth<=900){const rect=$('detailModal').getBoundingClientRect(),outer=$('detail').getBoundingClientRect(),vw=document.documentElement.clientWidth,vh=document.documentElement.clientHeight;if(Math.abs(rect.width-outer.width)>2||Math.abs(rect.height-outer.height)>2||Math.abs(outer.width-vw)>2||Math.abs(outer.height-vh)>2||Math.abs(rect.left)>2||Math.abs(rect.top)>2)throw Error('Mobile detail not full screen '+JSON.stringify({rect:[rect.width,rect.height,rect.left,rect.top],outer:[outer.width,outer.height],viewport:[vw,vh],inner:[innerWidth,innerHeight]}))}
 const bb=$('chartBands');bb.checked=true;bb.dispatchEvent(new Event('change'));if(!graph.querySelector('[data-band]')||!$('volumeChart').querySelector('[data-chart-cursor]'))throw Error('Chart bands and volume synchronization');bb.checked=false;bb.dispatchEvent(new Event('change'));
 if(!$('volumeInfo').textContent.includes('張'))throw Error('Volume readout');
 $('chartTheme').click();if(!$('detail').classList.contains('chartLight'))throw Error('Light chart theme');$('chartTheme').click();
 const quoteFixture={...sourceRow,date:bars.at(-1)[0],bars},oldMode=data.mode,oldResearch=research;
 data={...data,mode:'live'};research={records:{news_twse:[{code:'2330',date:bars.at(-1)[0],time:'180000',title:'月營收公告'},{code:'2330',date:'2099-01-01',time:'180000',title:'Future'}],ownership:{'2330':[{date:'2026-08-07',small50:20,large400:60,large1000:50},{date:'2026-08-14',small50:19,large400:61,large1000:51}]}}};
 candleChart(graph,quoteFixture);if(!graph.querySelector('[data-event-marker]')||!$('chartEventList').textContent.includes('月營收公告')||$('chartEventList').textContent.includes('Future'))throw Error('Official event marker or future exclusion');
 $('chartEvents').checked=false;$('chartEvents').dispatchEvent(new Event('change'));if(graph.querySelector('[data-event-marker]'))throw Error('Event toggle');$('chartEvents').checked=true;$('chartEvents').dispatchEvent(new Event('change'));
 if(!ownershipDetail(quoteFixture).includes('超過400張'))throw Error('Ownership summary');
 data={...data,mode:oldMode};research=oldResearch;chartQuote=data.stocks.find(r=>r.code==='2330');candleChart(graph,chartQuote);
 const model=comparableStockSeries([{code:'2330',name:'A',quote:quoteFixture},{code:'2317',name:'B',quote:{...quoteFixture,bars:bars.map(b=>[b[0],...b.slice(1,5).map(x=>x*2),b[5]])}}],20);
 if(!model||model.days.length!==20||model.sets.some(s=>s.points[0].value!==0)||Math.abs(model.sets[0].points.at(-1).value-model.sets[1].points.at(-1).value)>1e-8)throw Error('Common date normalized comparisons');
 if(comparableStockSeries([{code:'2330',quote:quoteFixture},{code:'2317',quote:{...quoteFixture,date:'2020-01-01'}}],20)!==null)throw Error('Stale quote comparison');
 const riskStats=priceRiskStats([{value:0},{value:10},{value:-5},{value:5}]);if(Math.abs(riskStats.draw-(-13.63636363636))>1e-7||riskStats.ret!==5||!Number.isFinite(riskStats.vol))throw Error('Price risk statistics');
 if(priceRiskStats([{value:0},{value:-100}])!==null)throw Error('Invalid price risk');
 const dSaved=data,cSaved=credit,rSaved=research;const commonDays=bars.slice(-20).map(b=>b[0]),lastDate=commonDays.at(-1);
 data={...data,mode:'live',date:lastDate,stocks:[{code:'0050',bars}]};
 const key='inst_twse';credit={history_days:{[key]:commonDays.filter((_,i)=>i!==16)},history:{[key+':2330']:commonDays.map(date=>({date,total:2000,foreign:1000,trust:500,dealer:500}))}};
 const sample={code:'2330',market:'TWSE',date:lastDate};
 const hist=institutionHistory(sample);if(hist.length!==20||hist[16].total!==null||hist[19].dealer!==.5||!institutionTrendDetail(sample).includes('19 / 20'))throw Error('Institutional verified dates and gaps');
 research={records:{ownership:{'2330':[{date:commonDays[1],small50:20,large400:60,large1000:45},{date:commonDays[0],small50:21,large400:59,large1000:44},{date:'2099-01-01',small50:20,large400:60,large1000:45},{date:commonDays[2],small50:80,large400:60,large1000:45}]}}};
 const own=ownershipHistory(sample);if(own.length!==2||own[0].date!==commonDays[0]||!ownershipDetail(sample).includes('chipHistoryChart'))throw Error('Ownership sorted dates and validation');
 const fs=flowWindowStats(hist,3,'total');if(!fs||fs.sum!==6||fs.streak!==3||flowWindowStats(hist,5,'total')!==null)throw Error('Flow rank gap handling');
 const past=new Date(lastDate.slice(0,7)+'-01T00:00:00Z');past.setUTCMonth(past.getUTCMonth()-1);const pastMonth=past.toISOString().slice(0,7);
 research.records.revenue_history_twse={'2330':[{period:pastMonth,revenue_k:250000,yoy:12,mom:4},{period:lastDate.slice(0,7),revenue_k:999999},{period:'2099-01',revenue_k:999999}]};
 if(revenueHistoryRows(sample).length!==1||!revenueTrendDetail(sample).includes('2.50'))throw Error('Revenue date exclusion or unit conversion');
 if(priceAlertState({direction:'above',price:100},{date:lastDate,close:100},lastDate,'live')!=='符合警示'||priceAlertState({direction:'below',price:100},{date:lastDate,close:101},lastDate,'live')!=='尚未達標'||priceAlertState({direction:'above',price:100},{date:'2000-01-01',close:150},lastDate,'live')!=='待正式行情'||priceAlertState({direction:'above',price:100},{date:lastDate,close:150},lastDate,'demo')!=='待正式行情')throw Error('Alert threshold or stale/demo exclusion');
 data=dSaved;credit=cSaved;research=rSaved;
 const prefs=JSON.parse(localStorage.getItem('stock.chart.preferences'));if(prefs.period!=='day'||prefs.indicator!=='momentum')throw Error('Chart preferences');

 $('detailBackSearch').click();$('globalQuery').value='2330';renderGlobalSearch();const result=$('globalResults').querySelector('[data-search-code="2330"]');if(!result)throw Error('Search result');result.click();
 $('detailBackSearch').click();if(!$('recentStocks').querySelector('[data-search-code="2330"]'))throw Error('Recent search missing');$('clearRecentSearch').click();if(recentSearches().length)throw Error('Clear recent search');$('globalClose').click();if(!$('detail').classList.contains('open'))throw Error('Search back to stock');
 const hadWatch=watch.has('2330');watch.add('2330');go('watch');if(!$('watchTable').querySelector('.watchSpark'))throw Error('Watchlist sparkline');
 if(!setWatchGroup('2330',1))throw Error('Group save');document.querySelector('[data-watch-group="1"]').click();if(!$('watchTable').querySelector('[data-watch-assign="2330"]'))throw Error('Watch group filtering');$('watchGroupName').value='測試名單';$('watchGroupRename').click();if(!watchGroupPrefs().names.includes('測試名單'))throw Error('Group rename');
 const oldAlerts=priceAlertRules();$('alertStock').value='2330';$('alertDirection').value='above';$('alertPrice').value='123.45';$('alertSave').click();if(!priceAlertRules().some(r=>r.code==='2330'&&r.price===123.45))throw Error('Save price alert');
 const alertIdx=priceAlertRules().findIndex(r=>r.code==='2330'&&r.direction==='above');$('alertTable').querySelector('[data-alert-delete="'+alertIdx+'"]').click();if(priceAlertRules().some(r=>r.code==='2330'&&r.direction==='above'))throw Error('Delete price alert');
 saveAlerts(oldAlerts);renderPriceAlerts();
 setWatchGroup('2330',0);document.querySelector('[data-watch-group="0"]').click();if(!hadWatch)watch.delete('2330');
 $('closeDetail').click();data=savedData;selectionCache=null;go('home');
 const originalData=data,originalResearch=research;
 data={...data,mode:'live'};research={records:{master_twse:{'2330':{sector:'半導體',name:'台積電'},'1111':{sector:'水泥',name:'測試公司'}},search_funds_twse:{'00919':{code:'00919',name:'測試基金',market:'TWSE',date:data.date,close:20,volume:10,pct:1}}}};
 if(searchStocks('半導體')[0]?.code!=='2330'||searchStocks('測試公司')[0]?.quote!==null||searchStocks('00919','fund')[0]?.code!=='00919')throw Error('Master/fund search');
 detail('1111');if(!document.getElementById('detailCharts').hidden)throw Error('Missing quote chart');document.getElementById('closeDetail').click();
 detail('00919');if(!document.getElementById('detailTitle').textContent.includes('00919'))throw Error('Fund detail');document.getElementById('closeDetail').click();
 data=originalData;research=originalResearch;
 out.textContent='LAYOUT-PASS '+innerWidth+'px '+innerHeight+'px 9 views, 27 threshold combinations, touch cursor/pinch';
 }catch(e){out.textContent='LAYOUT-FAIL '+e.message;}
 if(window.parent!==window)window.parent.postMessage({kind:'stock-layout-result',text:out.textContent},'*');
});
</script>"""

def browser():
    chrome=shutil.which('google-chrome') or shutil.which('chromium') or shutil.which('chromium-browser')
    if not chrome:raise RuntimeError('Chrome/Chromium not installed')
    with tempfile.TemporaryDirectory() as tmp:
        d=pathlib.Path(tmp)
        for name in ('selection.js','profiles.js'):shutil.copy(SITE/name,d/name)
        src=(SITE/'index.html').read_text(encoding='utf-8')
        assert '</body>' in src
        (d/'index.html').write_text(src.replace('</body>',PROBE+'</body>'),encoding='utf-8')
        for width,height in [(1440,900),(1024,768),(768,1024),(430,844),(375,812)]:
            # Chrome may clamp a top-level window to 500px; a fixed iframe has the actual requested CSS viewport.
            wrapper=d/f'viewport-{width}.html'
            wrapper.write_text(f'''<!doctype html><meta charset="utf-8"><style>html,body{{margin:0;padding:0}}iframe{{display:block;width:{width}px;height:{height}px;border:0}}</style><pre id="layout-test-result">WAIT</pre><script>addEventListener('message',e=>{{if(e.source===document.querySelector('iframe').contentWindow&&e.data?.kind==='stock-layout-result')document.getElementById('layout-test-result').textContent=e.data.text}})</script><iframe src="index.html"></iframe>''',encoding='utf-8')
            result=subprocess.run([chrome,'--headless','--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--allow-file-access-from-files','--no-first-run','--user-data-dir='+str(d/('profile'+str(width))),f'--window-size={max(width,500)},{height+100}','--virtual-time-budget=6000','--dump-dom',wrapper.as_uri()],capture_output=True,text=True,timeout=60)
            import re,html
            match=re.search(r'<pre id="layout-test-result">([^<]*)</pre>',result.stdout)
            msg=html.unescape(match.group(1)) if match else 'No browser result: '+result.stderr[-600:]
            print(msg,flush=True)
            assert result.returncode==0 and msg.startswith('LAYOUT-PASS'),msg
            actual=int(msg.split()[1][:-2]);actual_height=int(msg.split()[2][:-2]);assert (actual,actual_height)==(width,height),f'Expected {width}x{height}: {msg}'

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--browser',action='store_true');args=parser.parse_args()
    result=unittest.TextTestRunner().run(unittest.defaultTestLoader.loadTestsFromTestCase(LayoutTest))
    if not result.wasSuccessful():raise SystemExit(1)
    if args.browser:browser()
