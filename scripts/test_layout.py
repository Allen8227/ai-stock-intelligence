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
   const e=document.getElementById('homeE').getBoundingClientRect(),brief=document.getElementById('homeBrief').getBoundingClientRect();if(Math.abs(e.top-brief.top)>2||e.right>brief.left+1)throw Error('Desktop hero grid');
 }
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
 const before=getComputedStyle(mode).backgroundColor;
 document.documentElement.dataset.palette='gold';if(getComputedStyle(mode).backgroundColor!=='rgb(244, 241, 232)')throw Error('Gold palette');
 document.documentElement.dataset.palette='slate';if(getComputedStyle(mode).backgroundColor!=='rgb(35, 51, 71)')throw Error('Slate palette');
 if(getComputedStyle(document.querySelector('.palettePreview')).display==='none')throw Error('Preview control');
 delete document.documentElement.dataset.palette;if(getComputedStyle(mode).backgroundColor!==before||getComputedStyle(document.querySelector('.palettePreview')).display!=='none')throw Error('Default palette changed');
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
 const originalData=data,originalResearch=research;
 data={...data,mode:'live'};research={records:{master_twse:{'2330':{sector:'半導體',name:'台積電'},'1111':{sector:'水泥',name:'測試公司'}},search_funds_twse:{'00919':{code:'00919',name:'測試基金',market:'TWSE',date:data.date,close:20,volume:10,pct:1}}}};
 if(searchStocks('半導體')[0]?.code!=='2330'||searchStocks('測試公司')[0]?.quote!==null||searchStocks('00919','fund')[0]?.code!=='00919')throw Error('Master/fund search');
 detail('1111');if(!document.getElementById('detailCharts').hidden)throw Error('Missing quote chart');document.getElementById('closeDetail').click();
 detail('00919');if(!document.getElementById('detailTitle').textContent.includes('00919'))throw Error('Fund detail');document.getElementById('closeDetail').click();
 data=originalData;research=originalResearch;
 out.textContent='LAYOUT-PASS '+innerWidth+'px 9 views';
 }catch(e){out.textContent='LAYOUT-FAIL '+e.message;}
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
            result=subprocess.run([chrome,'--headless','--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--allow-file-access-from-files','--no-first-run','--user-data-dir='+str(d/('profile'+str(width))),f'--window-size={width},{height}','--virtual-time-budget=4000','--dump-dom',(d/'index.html').as_uri()],capture_output=True,text=True,timeout=45)
            import re,html
            match=re.search(r'<pre id="layout-test-result">([^<]*)</pre>',result.stdout)
            msg=html.unescape(match.group(1)) if match else 'No browser result: '+result.stderr[-600:]
            print(msg,flush=True)
            assert result.returncode==0 and msg.startswith('LAYOUT-PASS'),msg
            actual=int(msg.split()[1][:-2]);assert (actual>900 if width>900 else actual<=900),msg

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--browser',action='store_true');args=parser.parse_args()
    result=unittest.TextTestRunner().run(unittest.defaultTestLoader.loadTestsFromTestCase(LayoutTest))
    if not result.wasSuccessful():raise SystemExit(1)
    if args.browser:browser()
