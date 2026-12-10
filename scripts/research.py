"""V1.3: public company metadata, monthly revenue, valuation and announcements.
Independent of trading history. Source failures retain previously verified data with explicit status.
"""
import json, re, argparse, csv, io, urllib.request, math
from datetime import date, timedelta
from html.parser import HTMLParser
from update import SITE, get, number, now, date_of, save_json
import update as market
TW='https://openapi.twse.com.tw/v1/'
OT='https://www.tpex.org.tw/openapi/v1/'
SECTORS={'01':'水泥工業','02':'食品工業','03':'塑膠工業','04':'紡織纖維','05':'電機機械','06':'電器電纜','08':'玻璃陶瓷','09':'造紙工業','10':'鋼鐵工業','11':'橡膠工業','12':'汽車工業','14':'建材營造','15':'航運業','16':'觀光餐旅','17':'金融保險','18':'貿易百貨','19':'綜合','20':'其他','21':'化學工業','22':'生技醫療','23':'油電燃氣','24':'半導體','25':'電腦及週邊設備','26':'光電','27':'通信網路','28':'電子零組件','29':'電子通路','30':'資訊服務','31':'其他電子','32':'文化創意','33':'農業科技','35':'綠能環保','36':'數位雲端','37':'運動休閒','38':'居家生活','80':'管理股票'}
def first(r,*keys):
    normalized={str(k).strip().replace(' ','').lower():v for k,v in r.items()}
    for k in keys:
        value=normalized.get(k.strip().replace(' ','').lower())
        if value not in (None,''): return value
    return None
def code(r): return str(first(r,'公司代號','證券代號','股票代號','Code','SecuritiesCompanyCode','SecuritiesCode','CompanyCode','CompanyID','CompanyNo','SecuritiesCompanyID') or '').strip()
def dateval(v):
    try: return date_of(v)
    except (ValueError,TypeError): return None
def master(rows):
    result={}
    for r in rows:
        c=code(r); raw=str(first(r,'產業別','產業類別','IndustryCode','IndustryCategory','Industry','IndustryType','IndustryClassification') or '').strip()
        if not re.fullmatch(r'[1-9][0-9]{3}',c) or not raw: continue
        raw=raw.zfill(2) if raw.isdigit() else raw
        sector=SECTORS.get(raw) if raw.isdigit() else raw
        if not sector: continue
        shares=number(first(r,'已發行普通股數或TDR原股發行股數','已發行普通股數','IssuedShares'))
        result[c]={'name':str(first(r,'公司簡稱','公司名稱','CompanyAbbreviation','CompanyName','Name') or '').strip(),'full_name':str(first(r,'公司名稱','CompanyName') or '').strip(),'sector':sector,'sector_code':raw,'shares':shares if shares and shares>0 else None,'date':dateval(first(r,'出表日期','Date'))}
    return result
def revenue(rows):
    result={}
    for r in rows:
        c=code(r); period=re.sub(r'[^0-9]','',str(first(r,'資料年月','年月','RevenueMonth') or ''))
        if len(period)==5: period=str(int(period[:3])+1911)+period[3:]
        if not re.fullmatch(r'[0-9]{6}',period) or not 1<=int(period[-2:])<=12: continue
        v=number(first(r,'營業收入-當月營收','當月營收','當月營業收入'))
        yoy=number(first(r,'營業收入-去年同月增減(%)','去年同月增減(%)','去年同月增減百分比','營業收入-去年同月增減百分比'))
        mom=number(first(r,'營業收入-上月比較增減(%)','上月比較增減(%)','上月比較增減百分比','營業收入-上月比較增減百分比'))
        if not re.fullmatch(r'[1-9][0-9]{3}',c) or v is None: continue
        item={'period':period[:4]+'-'+period[4:],'revenue_k':v,'yoy':yoy,'mom':mom}
        if c not in result or item['period']>=result[c]['period']: result[c]=item
    return result
def valuation(rows,market_date):
    result={}
    for r in rows:
        c=code(r)
        date=dateval(first(r,'Date','日期','資料日期','交易日期','TradingDate'))
        if date and date>market_date: continue
        pe=number(first(r,'PEratio','PERatio','本益比','P/E Ratio','PriceEarningRatio'))
        pb=number(first(r,'PBratio','PBRatio','股價淨值比','PriceBookRatio','P/B Ratio'))
        dy=number(first(r,'DividendYield','DividendYield(%)','殖利率(%)','殖利率','Yield','YieldRate','DividendRate'))
        if not re.fullmatch(r'[1-9][0-9]{3}',c) or all(x is None for x in (pe,pb,dy)): continue
        result[c]={'date':date,'pe':pe,'pb':pb,'yield':dy}
    return result
def announcements(rows):
    out=[]
    for r in rows:
        c=code(r); title=str(first(r,'主旨','Subject') or '').strip(); date=dateval(first(r,'發言日期','Date'))
        if c and title and date and date<=now().date().isoformat():
            out.append({'code':c,'date':date,'time':str(first(r,'發言時間','Time') or ''),'title':title[:300]})
    return sorted(out,key=lambda x:(x['date'],x['time']),reverse=True)[:150]
def get_master_csv():
    url='https://mopsfin.twse.com.tw/opendata/t187ap03_O.csv'
    req=urllib.request.Request(url,headers={'User-Agent':'Mozilla/5.0 TaiwanStockResearch/1.0'})
    with urllib.request.urlopen(req,timeout=30) as f:
        raw=f.read()
    for encoding in ('utf-8-sig','cp950','big5'):
        try: return list(csv.DictReader(io.StringIO(raw.decode(encoding))))
        except UnicodeDecodeError: continue
    raise ValueError('Cannot decode official company CSV')
def previous_month(date):
    y,m=map(int,date[:7].split('-'))
    return f'{y if m>1 else y-1:04d}-{m-1 if m>1 else 12:02d}'

class RevenueHTML(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.rows=[];self.row=None;self.cell=None;self.span=1
    def handle_starttag(self,tag,attrs):
        if tag=='tr': self.row=[];self.cell=None
        elif tag in ('td','th') and self.row is not None:
            self.cell=[];self.span=int(dict(attrs).get('colspan','1') or 1)
    def handle_data(self,data):
        if self.cell is not None:self.cell.append(data)
    def handle_endtag(self,tag):
        if tag in ('td','th') and self.cell is not None and self.row is not None:
            self.row.append(''.join(self.cell).strip());self.row.extend(['']*max(0,self.span-1));self.cell=None
        elif tag=='tr' and self.row is not None:
            self.rows.append(self.row);self.row=None;self.cell=None

def parse_month_html(raw,period):
    y,m=map(int,period.split('-'))
    plain=re.sub(r'<[^>]*>',' ',raw)
    if not re.search(rf'(?:{y}|{y-1911})\s*(?:年|/)\s*0?{m}\s*(?:月|[/\s])',plain):
        raise ValueError('Official report period not confirmed')
    parser=RevenueHTML();parser.feed(raw);out={};header=False
    def norm(x):return re.sub(r'\s+','',x)
    for cells in parser.rows:
        row=[norm(x) for x in cells]
        if len(row)>=7 and '公司代號' in row[0] and '公司名稱' in row[1] and '當月營收' in row[2] and '上月營收' in row[3] and ('去年當月營收' in row[4] or '去年同月營收' in row[4]) and '上月比較增減' in row[5] and '去年同月增減' in row[6]:
            header=True;continue
        if not header or len(row)<7 or not re.fullmatch(r'[1-9][0-9]{3}',row[0]):continue
        v=number(row[2])
        if v is None:continue
        out[row[0]]={'period':period,'revenue_k':v,'mom':number(row[5]),'yoy':number(row[6])}
    if not header:raise ValueError('Official monthly revenue table header not recognized')
    return out

def fetch_month(period,market,part):
    y,m=map(int,period.split('-'));url=f'https://mopsov.twse.com.tw/nas/t21/{market}/t21sc03_{y-1911}_{m}_{part}.html'
    req=urllib.request.Request(url,headers={'User-Agent':'Mozilla/5.0 TaiwanStockResearch/1.0'})
    with urllib.request.urlopen(req,timeout=15) as f:raw=f.read()
    for encoding in ('utf-8-sig','cp950','big5'):
        try: html=raw.decode(encoding);break
        except UnicodeDecodeError:continue
    else:raise ValueError('Cannot decode monthly revenue report')
    return parse_month_html(html,period),url

def merge_revenue(*datasets):
    out={}
    for rows in datasets:
        for c,v in rows.items():
            if c not in out or v['period']>=out[c]['period']:out[c]=v
    return out

def revenue_history_merge(old,datasets,target,observed):
    periods=[target]
    for _ in range(11):periods.append(previous_month(periods[-1]))
    allowed=set(periods);out={}
    def insert(c,q):
        if not re.fullmatch(r'[1-9][0-9]{3}',c) or not isinstance(q,dict):return
        p=q.get('period');v=q.get('revenue_k')
        if p not in allowed or not isinstance(v,(int,float)) or not math.isfinite(v):return
        safe={k:q.get(k) if isinstance(q.get(k),(int,float)) and math.isfinite(q[k]) else None for k in ('revenue_k','yoy','mom')}
        out.setdefault(c,{})[p]={'period':p,**safe,'observed':q.get('observed') or observed}
    for c,rows in (old or {}).items():
        if isinstance(rows,list):
            for q in rows:insert(c,q)
    for dataset in datasets:
        for c,q in dataset.items():insert(c,q)
    return {c:[rows[p] for p in sorted(rows)] for c,rows in out.items()}

def revenue_history_data(prior,key,datasets,target):
    name='revenue_history_'+key
    old=prior.get('records',{}).get(name,{})
    if not isinstance(old,dict):old={}
    prev=prior.get('status',{}).get(name,{})
    today=now().date().isoformat()
    history=revenue_history_merge(old,datasets,target,today)
    periods=[target]
    for _ in range(11):periods.append(previous_month(periods[-1]))
    coverage={p:sum(any(q['period']==p for q in rows) for rows in history.values()) for p in periods}
    minimum=500 if key=='twse' else 300
    missing=[p for p in periods[1:] if coverage[p]<minimum]
    errors=[];attempted=prev.get('attempted_period')
    # One additional historical month per market per day, bounded official requests.
    if missing and prev.get('attempted_on')!=today:
        attempted=missing[0];extra=[]
        for part in (0,1):
            try:
                rows,url=fetch_month(attempted,'sii' if key=='twse' else 'otc',part)
                extra.append(rows)
            except Exception as exc:errors.append(str(exc)[:160])
        history=revenue_history_merge(history,extra,target,today)
        coverage={p:sum(any(q['period']==p for q in rows) for rows in history.values()) for p in periods}
    return history,{'ok':bool(history),'count':len(history),'target_period':target,'period_counts':coverage,'complete_months':sum(v>=minimum for v in coverage.values()),'attempted_on':today if missing else prev.get('attempted_on'),'attempted_period':attempted,'errors':errors or (prev.get('errors',[]) if prev.get('attempted_on')==today else []),'source':'https://mopsov.twse.com.tw/nas/t21/','fetched':now().isoformat(timespec='seconds')}

def fund_quotes(date,key,prior):
    # Separate research-only quote index. Never feed ETFs into trading or selection.
    name='TWSE' if key=='twse' else 'TPEX'
    url=market.TW if key=='twse' else market.OT
    dated=market.dated_twse if key=='twse' else market.dated_tpex
    previous=prior.get('records',{}).get('search_funds_'+key,{})
    if not isinstance(previous,dict):previous={}
    oldstatus=prior.get('status',{}).get('search_funds_'+key,{})
    if oldstatus.get('ok') is True and oldstatus.get('date')==date and previous:
        return previous,oldstatus
    try:
        try:
            d,rows=market.parse(get(url),name,include_funds=True)
            if d!=date:raise ValueError('OpenAPI date mismatch')
            if not any(re.fullmatch(r'00[0-9]{2,4}[A-Z]?',c) and c!='0050' for c in rows):raise ValueError('Fund coverage absent')
        except Exception:
            d,rows=dated(date,include_funds=True)
        if d!=date:raise ValueError('Fund report date mismatch')
        out={}
        for c,row in rows.items():
            if not re.fullmatch(r'00[0-9]{2,4}[A-Z]?',c) or c=='0050':continue
            prev=previous.get(c,{})
            bars={x[0]:x for x in prev.get('bars',[]) if len(x)==6 and x[0]<=date}
            bars[date]=[date,row['open'],row['high'],row['low'],row['close'],row['volume']]
            out[c]={**row,'bars':[bars[d] for d in sorted(bars)[-120:]]}
        if not out:raise ValueError('No validated fund rows')
        # Keep the last known quote for previously observed funds not in today's rows.
        # UI always shows its actual quote date; no artificial marks.
        out={**previous,**out}
        return out,{'ok':True,'date':date,'count':len(out),'current_count':sum(x.get('date')==date for x in out.values()),'fetched':now().isoformat(timespec='seconds'),'source':url}
    except Exception as e:
        return previous,{'ok':False,'date':oldstatus.get('date'),'count':len(previous),'current_count':sum(x.get('date')==date for x in previous.values()),'fetched':oldstatus.get('fetched'),'source':url,'error':str(e)[:180]}

TDCC='https://openapi.tdcc.com.tw/v1/opendata/1-5'
TDCC_CSV='https://opendata.tdcc.com.tw/getOD.ashx?id=1-5'
def merge_announcements(old,current,today):
    cutoff=(date.fromisoformat(today)-timedelta(days=180)).isoformat()
    records={}
    for n in [*(old if isinstance(old,list) else []),*current]:
        if cutoff<=n.get('date','')<=today and n.get('code') and n.get('title'):
            records[(n['code'],n['date'],n.get('time',''),n['title'])]=n
    return sorted(records.values(),key=lambda x:(x['date'],x.get('time','')),reverse=True)[:6000]
def tdcc_csv_rows(raw):
    for encoding in ('utf-8-sig','cp950','big5'):
        try: text=raw.decode(encoding);break
        except UnicodeDecodeError:continue
    else: raise ValueError('TDCC CSV encoding not recognized')
    reader=csv.DictReader(io.StringIO(text))
    if not reader.fieldnames or not {'資料日期','證券代號','持股分級'}.issubset({k.strip() for k in reader.fieldnames}):
        raise ValueError('TDCC CSV header not recognized')
    return list(reader)

def fetch_tdcc_csv():
    req=urllib.request.Request(TDCC_CSV,headers={'User-Agent':'Mozilla/5.0 TaiwanStockResearch/1.0','Accept':'text/csv,*/*'})
    with urllib.request.urlopen(req,timeout=35) as f: raw=f.read(20_000_001)
    if len(raw)>20_000_000:raise ValueError('TDCC CSV exceeds limit')
    return tdcc_csv_rows(raw)

def ownership_snapshot(rows,today):
    grouped={}
    for r in rows:
        if not isinstance(r,dict):continue
        c=code(r) or str(first(r,'Securities Code','stockNo','stockId','stockCode') or '').strip(); d=dateval(first(r,'資料日期','DataDate','Date','data_date')); level=number(first(r,'持股分級','HoldingLevel','ShareholdingLevel','Securities Holding Range','holding_range'))
        proportion=number(first(r,'占集保庫存數比例%','佔集保庫存數比例%','占集保庫存數比例','Proportion','Percentage','Percentage of Centrally Deposited Securities','percentage_of_centrally_deposited_securities'))
        if not re.fullmatch(r'[1-9][0-9]{3}',c) or not d or d>today or level not in range(1,16) or proportion is None or not math.isfinite(proportion) or not 0<=proportion<=100:continue
        key=(d,c); levels=grouped.setdefault(key,{})
        if level in levels and levels[level]!=proportion:levels[0]=None
        levels[level]=proportion
    if not grouped:raise ValueError('TDCC schema or date not recognized')
    latest=max(d for d,c in grouped)
    out={}
    for (d,c),levels in grouped.items():
        if d!=latest or set(levels)!=set(range(1,16)) or not 90<=sum(levels.values())<=101:continue
        out[c]={'date':d,'small50':round(sum(levels[i] for i in range(1,9)),4),'large400':round(sum(levels[i] for i in range(12,16)),4),'large1000':levels[15]}
    return latest,out
def ownership_data(prior):
    old=prior.get('records',{}).get('ownership',{})
    if not isinstance(old,dict):old={}
    prev=prior.get('status',{}).get('ownership',{})
    today=now().date().isoformat()
    if prev.get('ok') and str(prev.get('fetched',''))[:10]==today and old:return old,prev
    source=TDCC_CSV;errors=[]
    try:
        # The official downloadable CSV is documented by the open-data catalog.
        # Try the documented JSON endpoint if CSV fails validation.
        for url,fetch in [(TDCC_CSV,fetch_tdcc_csv),(TDCC,lambda:get(TDCC))]:
            try:
                rows=fetch()
                if isinstance(rows,dict):rows=rows.get('data') or rows.get('records')
                if not isinstance(rows,list):raise ValueError('TDCC non-list response')
                d,parsed=ownership_snapshot(rows,today)
                if len(parsed)<500:raise ValueError('TDCC insufficient verified coverage '+str(len(parsed)))
                if prev.get('date') and d<prev['date']:raise ValueError('TDCC stale snapshot')
                source=url;break
            except Exception as exc:
                errors.append(url+': '+str(exc)[:160])
        else:raise ValueError(' | '.join(errors))
        result=dict(old)
        for c,v in parsed.items():
            hist={q['date']:q for q in old.get(c,[]) if q.get('date')<=today}
            hist[d]=v;result[c]=[hist[k] for k in sorted(hist)[-12:]]
        return result,{'ok':True,'date':d,'count':len(parsed),'fetched':now().isoformat(timespec='seconds'),'source':source}
    except Exception as exc:
        return old,{'ok':False,'date':prev.get('date'),'count':prev.get('count',0),'fetched':prev.get('fetched'),'source':source,'error':str(exc)[:420]}

def run():
    path=SITE/'research.json'
    prior=json.loads(path.read_text(encoding='utf-8')) if path.exists() else {}
    prices=json.loads((SITE/'data.json').read_text(encoding='utf-8'))
    market_date=prices['date']; records={}; status={}; target=previous_month(now().date().isoformat())
    sources=[
      ('master_twse',TW+'opendata/t187ap03_L',master,500),
      ('master_tpex',OT+'mopsfin_t187ap03_O',master,300),
      ('revenue_twse',TW+'opendata/t187ap05_L',revenue,300),
      ('revenue_tpex',OT+'mopsfin_t187ap05_O',revenue,200),
      ('valuation_twse',TW+'exchangeReport/BWIBBU_ALL',lambda a:valuation(a,market_date),300),
      ('valuation_tpex',OT+'tpex_mainboard_peratio_analysis',lambda a:valuation(a,market_date),200),
      ('news_twse',TW+'opendata/t187ap04_L',announcements,0),
      ('news_tpex',OT+'mopsfin_t187ap04_O',announcements,0)]
    for key,url,parse,minimum in sources:
        try:
            rows=get(url)
            if not isinstance(rows,list): raise ValueError('Non-list response')
            parsed=parse(rows)
            if key=='master_tpex' and len(parsed)<minimum:
                print('TPEx master schema keys:', list(rows[0].keys()) if rows else [],flush=True)
                rows=get_master_csv()
                parsed=parse(rows)
                url='https://mopsfin.twse.com.tw/opendata/t187ap03_O.csv'
            if len(parsed)<minimum or (rows and not parsed): raise ValueError('Insufficient validated rows: '+str(len(parsed)))
            records[key]=parsed; status[key]={'ok':True,'count':len(parsed),'fetched':now().isoformat(timespec='seconds'),'source':url}
        except Exception as e:
            records[key]=prior.get('records',{}).get(key,[] if key.startswith('news') else {})
            prev=prior.get('status',{}).get(key,{})
            status[key]={'ok':False,'count':len(records[key]),'fetched':prev.get('fetched'),'source':url,'error':str(e)[:180]}
        if key.startswith('news_'):
            records[key]=merge_announcements(prior.get('records',{}).get(key,[]),records[key],now().date().isoformat())
            status[key]['count']=len(records[key])
        if key.startswith('revenue_'):
            old=prior.get('records',{}).get(key,{})
            current=records[key] if status[key]['ok'] else {}
            merged=merge_revenue(old,current)
            extra=[];errors=[];sources_used=[]
            if not merged or sum(v['period']==target for v in merged.values())<len(merged):
                for part in (0,1):
                    try:
                        rows,source=fetch_month(target,'sii' if key.endswith('twse') else 'otc',part)
                        extra.append(rows);sources_used.append(source)
                    except Exception as exc:errors.append(str(exc)[:150])
            merged=merge_revenue(merged,*extra)
            hk=key.removeprefix('revenue_')
            name='revenue_history_'+hk
            records[name],status[name]=revenue_history_data(prior,hk,[old,current,*extra],target)
            print(name,status[name],flush=True)
            records[key]=merged
            st=status[key];st.update({'count':len(merged),'target_period':target,'target_count':sum(v['period']==target for v in merged.values()),'latest_period':max((v['period'] for v in merged.values()),default=None),'month_sources':sources_used,'month_errors':errors})
            if any(extra):
                st['fetched']=now().isoformat(timespec='seconds')
        print(key,status[key],flush=True)
    for key in ('twse','tpex'):
        k='search_funds_'+key
        records[k],status[k]=fund_quotes(market_date,key,prior)
        print(k,status[k],flush=True)
    records['ownership'],status['ownership']=ownership_data(prior)
    print('ownership',status['ownership'],flush=True)
    save_json(path,{'version':'1.3','market_date':market_date,'updated':now().isoformat(timespec='seconds'),'records':records,'status':status})
def selftest():
    m=master([{'公司代號':'2330','產業別':'24','出表日期':'1151207','已發行普通股數或TDR原股發行股數':'1,000'}])
    assert m['2330']['sector']=='半導體' and m['2330']['shares']==1000
    assert not master([{'公司代號':'2330','產業別':'99'}])
    assert master([{'公司代號':'2330','公司簡稱':'台積電','產業別':'24'}])['2330']['name']=='台積電'
    sample=[{'Code':'00919','Name':'ETF測試','Date':'20261208','OpeningPrice':'20','HighestPrice':'21','LowestPrice':'19','ClosingPrice':'21','TradeVolume':'100','Change':'1'},{'Code':'2330','Name':'台積電','Date':'20261208','OpeningPrice':'100','HighestPrice':'105','LowestPrice':'99','ClosingPrice':'102','TradeVolume':'100','Change':'2'}]
    assert '00919' not in market.parse(sample,'TWSE',minimum=1)[1]
    assert '00919' in market.parse(sample,'TWSE',minimum=1,include_funds=True)[1]
    from unittest.mock import patch
    fixture=sample+[dict(sample[1],Code=str(1000+i)) for i in range(300)]
    with patch.object(market,'TW','fixture'),patch(__name__+'.get',return_value=fixture):
        rows,status=fund_quotes('2026-12-08','twse',{})
        assert status['ok'] and list(rows)==['00919'] and rows['00919']['bars'][0][0]=='2026-12-08'
    r=revenue([{'公司代號':'2330','資料年月':'11511','營業收入-當月營收':'1,000','營業收入-去年同月增減(%)':'12.3'}])
    assert r['2330']['period']=='2026-11' and r['2330']['yoy']==12.3
    assert not valuation([{'Code':'2330','Date':'20261208','PEratio':'12'}],'2026-12-07')
    assert valuation([{'Code':'2330','PEratio':'12'}],'2026-12-07')['2330']['date'] is None
    assert announcements([{'公司代號':'2330','發言日期':'1151207','主旨 ':'Test'}])[0]['title']=='Test'
    assert previous_month('2026-01-01')=='2025-12'
    assert previous_month('2026-12-08')=='2026-11'
    raw='<h2>115年11月營收</h2><table><tr><th>公司代號</th><th>公司名稱</th><th>當月營收</th><th>上月營收</th><th>去年當月營收</th><th>上月比較增減(%)</th><th>去年同月增減(%)</th></tr><tr><td>2330</td><td>測試</td><td>1,234</td><td>1,000</td><td>1,100</td><td>23.4</td><td>12.18</td></tr></table>'
    parsed=parse_month_html(raw,'2026-11')
    assert parsed['2330']['revenue_k']==1234 and parsed['2330']['yoy']==12.18
    try:parse_month_html(raw,'2026-10');assert False
    except ValueError:pass
    assert merge_revenue(parsed,{'2330':{'period':'2026-10'}})['2330']['period']=='2026-11'
    tdcc=[{'資料日期':'20261204','證券代號':'2330 ','持股分級':str(i),'占集保庫存數比例%':str(5 if i<15 else 30)} for i in range(1,16)]
    d,hold=ownership_snapshot(tdcc,'2026-12-10')
    assert d=='2026-12-04' and hold['2330']['small50']==40 and hold['2330']['large400']==45 and hold['2330']['large1000']==30
    assert not ownership_snapshot(tdcc[:-1],'2026-12-10')[1]
    raw='資料日期,證券代號,持股分級,人數,股數,占集保庫存數比例%\n20261204,2330 ,1,100,1000,1.23\n'.encode('utf-8-sig')
    assert tdcc_csv_rows(raw)[0]['證券代號'].strip()=='2330'
    try:tdcc_csv_rows(b'<html>error</html>');assert False
    except ValueError:pass
    from unittest.mock import patch
    with patch(__name__+'.fetch_tdcc_csv',return_value=tdcc),patch(__name__+'.get',return_value=tdcc):
        _,status=ownership_data({});assert not status['ok'] and 'coverage' in status['error']
    n={'code':'2330','date':'2026-12-04','time':'120000','title':'測試公告'}
    assert merge_announcements([n],[n],'2026-12-10')==[n]
    assert not merge_announcements([dict(n,date='2020-01-01')],[],'2026-12-10')
    hist=revenue_history_merge({'2330':[{'period':'2026-10','revenue_k':100,'observed':'2026-11-10'},{'period':'2020-01','revenue_k':20}]},[{'2330':{'period':'2026-11','revenue_k':150,'yoy':10}},{'2330':{'period':'2027-01','revenue_k':1000}}],'2026-11','2026-12-11')
    assert [q['period'] for q in hist['2330']]==['2026-10','2026-11']
    assert hist['2330'][0]['observed']=='2026-11-10' and hist['2330'][1]['mom'] is None
    assert revenue_history_merge({},[{'2330':{'period':'2026-11','revenue_k':float('nan')}}],'2026-11','2026-12-11')=={}
    print('Research metadata, ownership, revenue history and announcement archive tests passed')
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--self-test',action='store_true');a=p.parse_args()
    selftest() if a.self_test else run()
