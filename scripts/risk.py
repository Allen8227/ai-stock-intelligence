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
            if d==date:out[c]={'type':'注意股','date':d,'name':str(first(r,'Name','CompanyName','SecuritiesCompanyName','證券名稱','公司名稱') or ''),'official_count':str(first(r,'NumberOfAnnouncement','NumberOfAnnouncements','累計次數','累計公告次數') or ''),'reason':str(first(r,'TradingInfoForAttention','AttentionInformation','AttentionTradingInformation','注意交易資訊','公布注意交易資訊') or '')}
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
def report_parse(html,key,date,as_of=None,diagnostic=None):
    p=ReportParser();p.feed(html);body=' '.join(p.text)
    notice=key=='notice_twse'
    heading='公布注意有價證券資訊' if notice else '公布處置有價證券資訊'
    match=re.search(re.escape(heading)+r'\s*[（(]([^）)]+)[）)]',body)
    if not match:raise ValueError('Official report heading/range missing')
    range_text=match.group(1)
    range_text=re.sub(r'(\d{3,4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日',r'\1/\2/\3',range_text)
    ds=dates_in(range_text)
    if diagnostic is not None:diagnostic['report_range']=ds[:2]
    if len(ds)<2 or ds[0]!=date or ds[1]<date:raise ValueError('Official report date mismatch')
    if notice and (ds[0]!=date or ds[1]!=date):raise ValueError('Notice query not exact day')
    if not notice:
        stamp=re.search(r'資訊更新日期\s*[：:]\s*(\d{3,4}[/.-]\d{1,2}[/.-]\d{1,2})',date_text(body))
        published=parsedate(stamp.group(1)) if stamp else None
        if diagnostic is not None:diagnostic['report_updated_date']=published
        local=as_of or now()
        next_day=(dt.date.fromisoformat(date)+dt.timedelta(days=1)).isoformat()
        # A dated report refreshed after midnight may still cover the preceding trading session.
        # Never infer completeness from a missing stamp, older report or an arbitrary later day.
        cross_midnight=published==next_day and local.date().isoformat()==next_day and local.time()<dt.time(8,45)
        if published!=date and not cross_midnight:raise ValueError('Disposition report update day unverified: stamp='+str(published)+'; expected='+date)
        if ds[1]<=date:raise ValueError('Disposition range does not cover upcoming day')
    rows=[];header=False
    for row in p.rows:
        if '證券代號' in row and ('日期' in row if notice else '公布日期' in row):header=True;continue
        if not row or not re.fullmatch(r'\d+',row[0].strip()):continue
        if notice and len(row)>=8:
            rows.append({'Code':row[1],'Name':row[2],'NumberOfAnnouncement':row[3],'TradingInfoForAttention':row[4],'Date':row[5]})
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
def report_fetch(key,date,attempts=None):
    end=(dt.date.fromisoformat(date)+dt.timedelta(days=1)).isoformat()
    path='notice' if key=='notice_twse' else 'punish'
    params={'response':'html','startDate':date.replace('-',''),'endDate':(date if path=='notice' else end).replace('-','')}
    errors=[]
    # Both official report routes must independently pass the same date and row validation.
    for route in ('/rwd/zh/announcement/','/announcement/'):
        url='https://www.twse.com.tw'+route+path+'?'+urllib.parse.urlencode(params)
        diagnostic={'source':url,'expected_date':date}
        if attempts is not None:attempts.append(diagnostic)
        try:
            req=urllib.request.Request(url,headers={'User-Agent':'Mozilla/5.0 TaiwanMarketResearch/1.0','Accept':'text/html','Cache-Control':'no-cache'})
            with urllib.request.urlopen(req,timeout=25) as f:html=f.read().decode('utf-8-sig')
            result=report_parse(html,key,date,diagnostic=diagnostic)
            diagnostic['verified']=True
            return (*result,url)
        except Exception as exc:
            diagnostic['verified']=False;diagnostic['error']=str(exc)[:200]
            errors.append(route+': '+str(exc)[:170])
    raise ValueError('; '.join(errors))


def date_text(s):
    return re.sub(r'(\d{3,4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日',r'\1/\2/\3',str(s))
def warning_twse(html,date):
    p=ReportParser();p.feed(html);body=' '.join(p.text)
    m=re.search(r'(\d{3,4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日\s*(?:公布注意累計次數可能達處置標準|達本公司.{0,25}公布注意交易資訊.{0,20}累計次數異常)',body)
    if not m or parsedate('/'.join(m.groups()))!=date:raise ValueError('Warning report date unverified')
    out={};header=False
    for row in p.rows:
        if '證券代號' in row and any('情形' in x for x in row):header=True;continue
        if len(row)>=4 and re.fullmatch(r'\d+',row[0]) and re.fullmatch(r'[1-9]\d{3}',row[1]):
            if not row[3].strip():raise ValueError('Missing warning reason')
            out[row[1]]={'name':row[2],'detail':row[3],'date':date}
    if not header:raise ValueError('Warning report columns missing')
    if not out and not re.search(r'查無資料|無符合|沒有符合|無資料|No Data',body,re.I):raise ValueError('No explicit warning rows (could be non-stock securities)')
    return out
def warning_tpex(rows,date):
    if not isinstance(rows,list) or not rows:raise ValueError('Undated or empty warning response')
    out={};dated=0
    for x in rows:
        d=parsedate(first(x,'Date','AnnouncementDate','TradingDate','資料日期','公布日期','日期'))
        if d!=date:continue
        dated+=1;c=code(x)
        if not re.fullmatch(r'[1-9]\d{3}',c):continue
        detail=first(x,'TradingInfoForAttention','TradingWarningNote','WarningNote','Note','Description','AttentionInformation','近期達本中心「公布注意交易資訊」標準之情形','近期達本中心公布注意交易資訊標準之情形','公布注意累計次數異常情形')
        if not detail:
            # Preserve original source text only when a uniquely identified description exists.
            options=[str(v) for k,v in x.items() if v and re.search(r'note|reason|description|condition|warning|attention|情形|原因',str(k),re.I) and not re.search(r'date|code|name',str(k),re.I)]
            detail=options[0] if len(options)==1 else None
        if not detail:raise ValueError('Warning detail field unrecognized')
        out[c]={'name':str(first(x,'Name','CompanyName','SecuritiesCompanyName','證券名稱','公司名稱') or ''),'detail':str(detail),'date':date}
    if not dated:raise ValueError('Warning date not confirmed')
    return out
def collect_warnings(date):
    sources={'twse':'https://www.twse.com.tw/announcement/notetrans?response=html&date='+date.replace('-',''),'tpex':'https://www.tpex.org.tw/openapi/v1/tpex_trading_warning_note'}
    out={};status={}
    for market,url in sources.items():
        try:
            if market=='twse':
                req=urllib.request.Request(url,headers={'User-Agent':'Mozilla/5.0 TaiwanMarketResearch/1.0','Accept':'text/html'})
                with urllib.request.urlopen(req,timeout=25) as f:rows=warning_twse(f.read().decode('utf-8-sig'),date)
            else:rows=warning_tpex(get(url),date)
            out[market]=rows;status[market]={'ok':True,'date':date,'source':url,'count':len(rows)}
        except Exception as exc:out[market]={};status[market]={'ok':False,'date':date,'source':url,'error':str(exc)[:250]}
    return out,status
def observed_notices(rows,date,calendar):
    # Only positively observed notice dates; absence in an incomplete feed is NOT clearance.
    out={};days=set(calendar)
    if not isinstance(rows,list):return out
    for row in rows:
        d=parsedate(first(row,'Date','AnnouncementDate','公布日期','公告日期','發佈日期','TradingDate','AttentionDate','DateOfAnnouncement'));c=code(row)
        if d in days and d<=date and re.fullmatch(r'[1-9]\d{3}',c):out.setdefault(c,set()).add(d)
    return {c:sorted(ds) for c,ds in out.items()}
def history_twse(date,calendar):
    if not calendar:return {}
    url='https://www.twse.com.tw/announcement/notice?'+urllib.parse.urlencode({'response':'html','startDate':calendar[0].replace('-',''),'endDate':date.replace('-','')})
    req=urllib.request.Request(url,headers={'User-Agent':'Mozilla/5.0 TaiwanMarketResearch/1.0','Accept':'text/html'})
    with urllib.request.urlopen(req,timeout=25) as f:html=f.read().decode('utf-8-sig')
    p=ReportParser();p.feed(html);body=' '.join(p.text)
    m=re.search(r'公布注意有價證券資訊\s*[（(]([^）)]+)[）)]',body)
    if not m:raise ValueError('Historical notice range missing')
    ds=dates_in(date_text(m.group(1)))
    if len(ds)<2 or ds[0]!=calendar[0] or ds[1]!=date:raise ValueError('Historical notice range mismatch')
    rows=[];header=False
    for row in p.rows:
        if '證券代號' in row and '日期' in row:header=True;continue
        if len(row)>=8 and re.fullmatch(r'\d+',row[0]):rows.append({'Code':row[1],'Date':row[5]})
    if not header or not rows:raise ValueError('Historical notice rows missing')
    return observed_notices(rows,date,calendar)
def merge_observed(old,new,calendar):
    return {c:sorted((set(old.get(c,[]))|set(new.get(c,[])))&set(calendar)) for c in set(old)|set(new) if (set(old.get(c,[]))|set(new.get(c,[])))&set(calendar)}

def run():
    data=json.loads((SITE/'data.json').read_text());date=data['date'];status={};records={}
    calendar=sorted({b[0] for x in data.get('stocks',[]) if x.get('code')=='0050' for b in x.get('bars',[]) if b[0]<=date})[-30:]
    if date not in calendar:calendar=sorted(set(calendar+[date]))[-30:]
    try:prior=json.loads((SITE/'risk.json').read_text())
    except (OSError,ValueError):prior={}
    previous=prior.get('notice_history',{})
    same_day=prior if prior.get('date')==date else {}
    history={m:merge_observed(previous.get(m,{}),{},calendar) for m in ('twse','tpex')};history_status={}
    for k,url in SOURCES.items():
        try:
            raw=get(url);flags,latest,n=parse(raw,k,date)
            if k.startswith('notice'):
                market=k.split('_')[1];history[market]=merge_observed(history[market],observed_notices(raw,date,calendar),calendar)
            records[k]=flags;status[k]={'ok':True,'latest_record':latest,'date_confirmed':latest==date,'count':len(flags),'source':url,'fetched':now().isoformat(timespec='seconds'),'rows':n}
        except Exception as e:
            records[k]={};status[k]={'ok':False,'date_confirmed':False,'count':0,'source':url,'error':str(e)[:350]}
        attempts=[]
        if k.endswith('_twse') and not status[k].get('date_confirmed'):
            try:
                flags,latest,n,url=report_fetch(k,date,attempts)
                records[k]={**records[k],**flags};status[k]={'ok':True,'date_confirmed':True,'latest_record':latest,'count':len(records[k]),'source':url,'fetched':now().isoformat(timespec='seconds'),'rows':n,'method':'official dated HTML report'}
            except Exception as e:status[k]['fallback_error']=str(e)[:400]
        status[k]['checked_for']=date
        status[k]['attempted_at']=now().isoformat(timespec='seconds')
        if attempts:status[k]['report_attempts']=attempts
        old=same_day.get('status',{}).get(k,{})
        if status[k].get('date_confirmed'):
            status[k]['last_verified']={'date':date,'fetched':status[k].get('fetched'),'source':status[k].get('source'),'latest_record':status[k].get('latest_record')}
        elif old.get('date_confirmed'):
            status[k]['last_verified']={'date':date,'fetched':old.get('fetched'),'source':old.get('source'),'latest_record':old.get('latest_record')}
        elif old.get('last_verified',{}).get('date')==date:status[k]['last_verified']=old['last_verified']
        if not status[k].get('date_confirmed'):
            records[k]={**same_day.get('records',{}).get(k,{}),**records[k]}
            status[k]['count']=len(records[k])
            if same_day.get('records',{}).get(k):status[k]['retained_flags']=True
        print(k,status[k],flush=True)
    for market in ('twse','tpex'):
        today={c:[date] for c in records.get('notice_'+market,{})};history[market]=merge_observed(history[market],today,calendar)
    try:
        history['twse']=merge_observed(history['twse'],history_twse(date,calendar),calendar);history_status['twse']={'ok':True,'start':calendar[0],'end':date}
    except Exception as exc:history_status['twse']={'ok':False,'error':str(exc)[:250]}
    history_status['tpex']={'ok':status.get('notice_tpex',{}).get('ok',False),'note':'observed dated records only; not full history'}
    warnings,warning_status=collect_warnings(date)
    save_json(SITE/'risk.json',{'date':date,'updated':now().isoformat(timespec='seconds'),'records':records,'status':status,'notice_history':history,'history_status':history_status,'warning_records':warnings,'warning_status':warning_status,'calendar':calendar})
def selftest():
    assert parsedate('*115/12/7')=='2026-12-07'
    wh='<h2>115年12月07日 公布注意累計次數可能達處置標準之有價證券一覽表</h2><table><tr><th>編號</th><th>證券代號</th><th>證券名稱</th><th>近期達本公司標準之情形</th></tr><tr><td>1</td><td>2330</td><td>台積電</td><td>連續二次</td></tr></table>'
    assert warning_twse(wh,'2026-12-07')['2330']['detail']=='連續二次'
    try:warning_twse(wh,'2026-12-08');assert False
    except ValueError:pass
    assert warning_tpex([{'Date':'1151207','Code':'2330','Note':'連續二次'}],'2026-12-07')['2330']['detail']=='連續二次'
    assert merge_observed({'2330':['2026-12-04','2026-12-07']},{'2330':['2026-12-07']},['2026-12-07'])=={'2330':['2026-12-07']}
    notice='<h2>公布注意有價證券資訊 (115年12月07日 至 115年12月07日 全部上市有價證券)</h2><table><tr><th>編號</th><th>證券代號</th><th>證券名稱</th><th>累計次數</th><th>注意交易資訊</th><th>日期</th><th>收盤價</th><th>本益比</th></tr><tr><td>1</td><td>2330</td><td>台積電</td><td>1</td><td>測試</td><td>115.12.07</td><td>100</td><td>20</td></tr></table>'
    assert '2330' in report_parse(notice,'notice_twse','2026-12-07')[0]
    try:report_parse(notice,'notice_twse','2026-12-08');assert False
    except ValueError:pass
    disposition='<h2>公布處置有價證券資訊 (115/12/07 至 115/12/08) 資訊更新日期：115/12/07</h2><table><tr><th>編號</th><th>公布日期</th><th>證券代號</th></tr><tr><td>1</td><td>*115/12/04</td><td>2330</td><td>測試</td><td>1</td><td>條件</td><td>115/12/07～115/12/10</td><td>措施</td><td>內容</td></tr></table>'
    diag={}
    assert '2330' in report_parse(disposition,'disposal_twse','2026-12-07',diagnostic=diag)[0]
    assert diag['report_updated_date']=='2026-12-07' and diag['report_range']==['2026-12-07','2026-12-08']
    stale={}
    try:report_parse(disposition.replace('資訊更新日期：115/12/07','資訊更新日期：115/12/06'),'disposal_twse','2026-12-07',diagnostic=stale);assert False
    except ValueError:assert stale['report_updated_date']=='2026-12-06'
    midnight=disposition.replace('資訊更新日期：115/12/07','資訊更新日期：115年12月08日')
    assert '2330' in report_parse(midnight,'disposal_twse','2026-12-07',dt.datetime(2026,12,8,0,30))[0]
    for invalid in [dt.datetime(2026,12,7,23,59),dt.datetime(2026,12,8,8,45),dt.datetime(2026,12,9,0,30)]:
        try:report_parse(midnight,'disposal_twse','2026-12-07',invalid);assert False
        except ValueError:pass
    r=[{'Code':'2330','Date':'1151207','DispositionPeriod':'115/12/08～115/12/14'}]
    assert parse(r,'disposal_twse','2026-12-07')[0]['2330']['end']=='2026-12-14'
    assert parse([{'Code':'2330','Date':'1151204'}],'notice_twse','2026-12-07')[0]=={}
    try:parse([{'Code':'','Date':''}],'notice_twse','2026-12-07');assert False
    except ValueError:pass
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--self-test',action='store_true');a=p.parse_args();selftest() if a.self_test else run()
