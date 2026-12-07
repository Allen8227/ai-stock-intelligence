"""Official market surveillance snapshots. Missing or stale dates do not mean risk-free."""
import argparse,json,re,datetime as dt,urllib.request,urllib.parse
from html.parser import HTMLParser
from update import SITE,get,now,save_json,date_of
from research import first,code
SOURCES={
 'notice_twse':'https://openapi.twse.com.tw/v1/announcement/notice',
 'disposal_twse':'https://openapi.twse.com.tw/v1/announcement/punish',
 'notice_tpex':'https://www.tpex.org.tw/openapi/v1/tpex_trading_warning_information',
 'disposal_tpex':'https://www.tpex.org.tw/openapi/v1/tpex_disposal_information'}
def parsedate(x):
    try:
        m=re.fullmatch(r'\s*\*?\s*(\d{3,4})[./-](\d{1,2})[./-](\d{1,2})\s*',str(x or ''))
        if m:
            y,mo,d=map(int,m.groups());return dt.date(y+1911 if y<1911 else y,mo,d).isoformat()
        return date_of(x)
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
class ReportParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True);self.text=[];self.rows=[];self.row=None;self.cell=None
    def handle_starttag(self,tag,attrs):
        if tag=='tr':self.row=[]
        if tag in ('td','th') and self.row is not None:self.cell=[]
    def handle_data(self,data):
        self.text.append(data)
        if self.cell is not None:self.cell.append(data)
    def handle_endtag(self,tag):
        if tag in ('td','th') and self.cell is not None and self.row is not None:
            self.row.append(' '.join(self.cell).strip());self.cell=None
        if tag=='tr' and self.row is not None:
            self.rows.append(self.row);self.row=None;self.cell=None
def report_parse(html,key,date):
    p=ReportParser();p.feed(html);body=' '.join(p.text)
    notice=key=='notice_twse'
    heading='公布注意有價證券資訊' if notice else '公布處置有價證券資訊'
    match=re.search(re.escape(heading)+r'\s*[（(]([^）)]+)[）)]',body)
    if not match:raise ValueError('Official report heading/range missing')
    range_text=match.group(1)
    range_text=re.sub(r'(\d{3,4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日',r'\1/\2/\3',range_text)
    ds=dates_in(range_text)
    if len(ds)<2 or not ds[0]<=date<=ds[1]:raise ValueError('Official report date mismatch')
    if notice and (ds[0]!=date or ds[1]!=date):raise ValueError('Notice query not exact day')
    if not notice:
        stamp=re.search(r'資訊更新日期\s*[：:]\s*(\d{3,4}[/.-]\d{1,2}[/.-]\d{1,2})',body)
        if not stamp or parsedate(stamp.group(1))!=date:raise ValueError('Disposition report update day unverified')
        if ds[1]<=date:raise ValueError('Disposition range does not cover upcoming day')
    rows=[];header=False
    for row in p.rows:
        if '證券代號' in row and ('日期' in row if notice else '公布日期' in row):header=True;continue
        if not row or not re.fullmatch(r'\d+',row[0].strip()):continue
        if notice and len(row)>=8:
            rows.append({'Code':row[1],'Date':row[5]})
        elif not notice and len(row)>=9:
            rows.append({'Code':row[2],'Date':row[1],'DispositionPeriod':row[6]})
        else:raise ValueError('Official report row shape changed')
    if not header:raise ValueError('Official report columns missing')
    if not rows:
        if re.search(r'查無資料|無符合條件|沒有符合|No Data',body,re.I):return {},None,0
        raise ValueError('No rows and no explicit empty result')
    if any(not re.fullmatch(r'\d+[A-Za-z]?',str(x['Code']).strip()) or not parsedate(x['Date']) for x in rows):raise ValueError('Official report row validation failed')
    if notice and any(parsedate(x['Date'])!=date for x in rows):raise ValueError('Official notice contains wrong date')
    return parse(rows,key,date)
def report_fetch(key,date):
    end=(dt.date.fromisoformat(date)+dt.timedelta(days=1)).isoformat()
    path='notice' if key=='notice_twse' else 'punish'
    params={'response':'html','startDate':date.replace('-',''),'endDate':(date if path=='notice' else end).replace('-','')}
    url='https://www.twse.com.tw/announcement/'+path+'?'+urllib.parse.urlencode(params)
    req=urllib.request.Request(url,headers={'User-Agent':'Mozilla/5.0 TaiwanMarketResearch/1.0','Accept':'text/html'})
    with urllib.request.urlopen(req,timeout=25) as f:html=f.read().decode('utf-8-sig')
    return (*report_parse(html,key,date),url)

def run():
    date=json.loads((SITE/'data.json').read_text())['date'];status={};records={}
    for k,url in SOURCES.items():
        try:
            flags,latest,n=parse(get(url),k,date)
            records[k]=flags;status[k]={'ok':True,'latest_record':latest,'date_confirmed':latest==date,'count':len(flags),'source':url,'fetched':now().isoformat(timespec='seconds'),'rows':n}
        except Exception as e:
            records[k]={};status[k]={'ok':False,'date_confirmed':False,'count':0,'source':url,'error':str(e)[:350]}
        if k.endswith('_twse') and not status[k].get('date_confirmed'):
            try:
                flags,latest,n,url=report_fetch(k,date)
                records[k]={**records[k],**flags};status[k]={'ok':True,'date_confirmed':True,'latest_record':latest,'count':len(records[k]),'source':url,'fetched':now().isoformat(timespec='seconds'),'rows':n,'method':'official dated HTML report'}
            except Exception as e:status[k]['fallback_error']=str(e)[:250]
        print(k,status[k],flush=True)
    save_json(SITE/'risk.json',{'date':date,'updated':now().isoformat(timespec='seconds'),'records':records,'status':status})
def selftest():
    assert parsedate('*115/12/7')=='2026-12-07'
    notice='<h2>公布注意有價證券資訊 (115年12月07日 至 115年12月07日 全部上市有價證券)</h2><table><tr><th>編號</th><th>證券代號</th><th>證券名稱</th><th>累計次數</th><th>注意交易資訊</th><th>日期</th><th>收盤價</th><th>本益比</th></tr><tr><td>1</td><td>2330</td><td>台積電</td><td>1</td><td>測試</td><td>115.12.07</td><td>100</td><td>20</td></tr></table>'
    assert '2330' in report_parse(notice,'notice_twse','2026-12-07')[0]
    try:report_parse(notice,'notice_twse','2026-12-08');assert False
    except ValueError:pass
    disposition='<h2>公布處置有價證券資訊 (115/12/07 至 115/12/08) 資訊更新日期：115/12/07</h2><table><tr><th>編號</th><th>公布日期</th><th>證券代號</th></tr><tr><td>1</td><td>*115/12/04</td><td>2330</td><td>測試</td><td>1</td><td>條件</td><td>115/12/07～115/12/10</td><td>措施</td><td>內容</td></tr></table>'
    assert '2330' in report_parse(disposition,'disposal_twse','2026-12-07')[0]
    r=[{'Code':'2330','Date':'1151207','DispositionPeriod':'115/12/08～115/12/14'}]
    assert parse(r,'disposal_twse','2026-12-07')[0]['2330']['end']=='2026-12-14'
    assert parse([{'Code':'2330','Date':'1151204'}],'notice_twse','2026-12-07')[0]=={}
    try:parse([{'Code':'','Date':''}],'notice_twse','2026-12-07');assert False
    except ValueError:pass
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--self-test',action='store_true');a=p.parse_args();selftest() if a.self_test else run()
