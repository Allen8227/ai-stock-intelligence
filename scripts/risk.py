"""Official market surveillance snapshots. Missing or stale dates do not mean risk-free."""
import argparse,json,re,datetime as dt
from update import SITE,get,now,save_json,date_of
from research import first,code
SOURCES={
 'notice_twse':'https://openapi.twse.com.tw/v1/announcement/notice',
 'disposal_twse':'https://openapi.twse.com.tw/v1/announcement/punish',
 'notice_tpex':'https://www.tpex.org.tw/openapi/v1/tpex_trading_warning_information',
 'disposal_tpex':'https://www.tpex.org.tw/openapi/v1/tpex_disposal_information'}
def parsedate(x):
    try:return date_of(x)
    except (TypeError,ValueError):return None
def dates_in(s):
    return [d for x in re.findall(r'(?<!\d)(?:\d{3,4}[/.-]\d{1,2}[/.-]\d{1,2}|\d{7,8})(?!\d)',str(s or '')) if (d:=parsedate(x))]
def parse(rows,key,date):
    if not isinstance(rows,list) or not rows:raise ValueError('Empty or invalid response; no dated clearance')
    out={}; dates=[];valid=0
    for r in rows:
        c=code(r);d=parsedate(first(r,'Date','AnnouncementDate','公布日期','公告日期','發佈日期','TradingDate','AttentionDate','DateOfAnnouncement'))
        if d:dates.append(d)
        if not c or not d:continue
        valid+=1
        if not re.fullmatch(r'[1-9][0-9]{3}',c) or d>date:continue
        if key.startswith('notice'):
            if d==date:out[c]={'type':'注意股','date':d}
        else:
            p=first(r,'DispositionPeriod','DisposalPeriod','處置期間','處置起訖期間','處置起迄期間','處置起訖日期')
            ds=dates_in(p)
            if len(ds)<2:
                start=parsedate(first(r,'DispositionStartDate','DisposalStartDate','處置起日','處置開始日期'))
                end=parsedate(first(r,'DispositionEndDate','DisposalEndDate','處置迄日','處置結束日期'))
                ds=[start,end] if start and end else []
            if len(ds)>=2 and ds[-1]>=date:
                out[c]={'type':'處置股','date':d,'start':ds[0],'end':ds[-1]}
            elif len(ds)<2 and (dt.date.fromisoformat(date)-dt.date.fromisoformat(d)).days<=30:
                out[c]={'type':'處置期間待核','date':d}
    if not valid:raise ValueError('No explicit dated records; keys '+str(list(rows[0]))[:300])
    return out,max(dates),valid
def run():
    date=json.loads((SITE/'data.json').read_text())['date'];status={};records={}
    for k,url in SOURCES.items():
        try:
            flags,latest,n=parse(get(url),k,date)
            records[k]=flags;status[k]={'ok':True,'latest_record':latest,'date_confirmed':latest==date,'count':len(flags),'source':url,'fetched':now().isoformat(timespec='seconds'),'rows':n}
        except Exception as e:
            records[k]={};status[k]={'ok':False,'date_confirmed':False,'count':0,'source':url,'error':str(e)[:350]}
        print(k,status[k],flush=True)
    save_json(SITE/'risk.json',{'date':date,'updated':now().isoformat(timespec='seconds'),'records':records,'status':status})
def selftest():
    r=[{'Code':'2330','Date':'1151207','DispositionPeriod':'115/12/08～115/12/14'}]
    assert parse(r,'disposal_twse','2026-12-07')[0]['2330']['end']=='2026-12-14'
    assert parse([{'Code':'2330','Date':'1151204'}],'notice_twse','2026-12-07')[0]=={}
    try:parse([{'Code':'','Date':''}],'notice_twse','2026-12-07');assert False
    except ValueError:pass
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--self-test',action='store_true');a=p.parse_args();selftest() if a.self_test else run()
