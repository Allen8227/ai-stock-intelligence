"""V1.3: public company metadata, monthly revenue, valuation and announcements.
Independent of trading history. Source failures retain previously verified data with explicit status.
"""
import json, re, argparse, csv, io, urllib.request
from update import SITE, get, number, now, date_of, save_json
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
        result[c]={'sector':sector,'sector_code':raw,'shares':shares if shares and shares>0 else None,'date':dateval(first(r,'出表日期','Date'))}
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
        result[c]={'period':period[:4]+'-'+period[4:],'revenue_k':v,'yoy':yoy,'mom':mom}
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
def run():
    path=SITE/'research.json'
    prior=json.loads(path.read_text(encoding='utf-8')) if path.exists() else {}
    prices=json.loads((SITE/'data.json').read_text(encoding='utf-8'))
    market_date=prices['date']; records={}; status={}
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
        print(key,status[key],flush=True)
    save_json(path,{'version':'1.3','market_date':market_date,'updated':now().isoformat(timespec='seconds'),'records':records,'status':status})
def selftest():
    m=master([{'公司代號':'2330','產業別':'24','出表日期':'1151207','已發行普通股數或TDR原股發行股數':'1,000'}])
    assert m['2330']['sector']=='半導體' and m['2330']['shares']==1000
    assert not master([{'公司代號':'2330','產業別':'99'}])
    r=revenue([{'公司代號':'2330','資料年月':'11511','營業收入-當月營收':'1,000','營業收入-去年同月增減(%)':'12.3'}])
    assert r['2330']['period']=='2026-11' and r['2330']['yoy']==12.3
    assert not valuation([{'Code':'2330','Date':'20261208','PEratio':'12'}],'2026-12-07')
    assert valuation([{'Code':'2330','PEratio':'12'}],'2026-12-07')['2330']['date'] is None
    assert announcements([{'公司代號':'2330','發言日期':'1151207','主旨 ':'Test'}])[0]['title']=='Test'
    print('Research metadata tests passed')
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--self-test',action='store_true');a=p.parse_args()
    selftest() if a.self_test else run()
