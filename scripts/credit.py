"""V1.4: independently verified daily credit and institutional observations."""
import json, re, urllib.parse, argparse
from update import SITE, get, number, date_of, now, save_json
from research import first, code
TW='https://www.twse.com.tw/rwd/zh/'
OT='https://www.tpex.org.tw/openapi/v1/'
def norm(x): return re.sub(r'\s+','',str(x)).lower()
def datecheck(value,date):
    try: return date_of(value)==date
    except (ValueError,TypeError): return False
def snapshot_date(rows,date):
    return bool(rows) and all(datecheck(first(r,'Date','日期'),date) for r in rows)
def margin_record(mp,mt,sp,st,ml=None,note=None):
    mp,mt,sp,st,ml=map(number,(mp,mt,sp,st,ml))
    if any(v is None or v<0 or v!=int(v) for v in (mp,mt,sp,st)): return None
    return {'margin_prev':int(mp),'margin':int(mt),'short_prev':int(sp),'short':int(st),'margin_change':int(mt-mp),'short_change':int(st-sp),'margin_pct':round((mt-mp)/mp*100,3) if mp else None,'short_pct':round((st-sp)/sp*100,3) if sp else None,'short_margin_pct':round(st/mt*100,3) if mt else None,'margin_limit_pct':round(mt/ml*100,3) if ml and ml>0 else None,'note':str(note or '').strip(),'unit':'lots'}
def tw_margin(payload,date):
    if payload.get('stat')!='OK' or not datecheck(payload.get('date'),date): raise ValueError('TWSE margin date mismatch')
    out={}
    for t in payload.get('tables',[]) or [payload]:
        fields=[norm(x) for x in t.get('fields',[])]
        # Dated official table has two groups of previous/current balance, margin then short.
        if len(fields)<14 or not any('代號' in x for x in fields[:2]): continue
        if not ('前日餘額' in fields[5] and '今日餘額' in fields[6] and '前日餘額' in fields[11] and '今日餘額' in fields[12]): continue
        for row in t.get('data',[]):
            if len(row)<14: continue
            c=str(row[0]).strip()
            if not re.fullmatch(r'[1-9][0-9]{3}',c): continue
            m=margin_record(row[5],row[6],row[11],row[12],row[7],row[15] if len(row)>15 else '')
            if m: out[c]=m
    if len(out)<300: raise ValueError('TWSE margin validated rows '+str(len(out))+'; fields '+str([t.get('fields') for t in payload.get('tables',[])])[:400])
    return out
def ot_margin(rows,date,minimum=200):
    if not snapshot_date(rows,date): raise ValueError('TPEx margin date mismatch; returned '+str(sorted({str(first(r,'Date','日期')) for r in rows})[:4]))
    out={}
    for r in rows:
        c=code(r)
        if not re.fullmatch(r'[1-9][0-9]{3}',c): continue
        m=margin_record(first(r,'MarginPurchaseBalancePreviousDay'),first(r,'MarginPurchaseBalance'),first(r,'ShortSaleBalancePreviousDay'),first(r,'ShortSaleBalance'),first(r,'MarginPurchaseLimit','MarginLimit'),first(r,'Note','Remark','備註'))
        if m: out[c]=m
    if len(out)<minimum: raise ValueError('TPEx margin insufficient validated rows '+str(len(out)))
    return out

def ot_margin_dated(payload,date,minimum=200):
    if str(payload.get('stat','')).lower()!='ok':raise ValueError('TPEx dated margin status not OK')
    from update import confirmed_tpex_date
    out={}
    for table in payload.get('tables',[]):
        if not confirmed_tpex_date(payload,table,date):continue
        fields=[norm(x) for x in table.get('fields',[])]
        if len(fields)<12 or not any('代號' in x for x in fields[:2]):continue
        # Accept only unambiguous explicitly labelled balance columns; never guess offsets.
        def find(*names):
            return next((i for i,x in enumerate(fields) if any(norm(n)==x for n in names)),None)
        mp=find('融資前日餘額','融資前資餘額','融資前餘額','前資餘額(張)','前資餘額','前資餘額（張）')
        mt=find('融資今日餘額','融資餘額','融資今餘額','資餘額','資餘額(張)','資餘額（張）')
        sp=find('融券前日餘額','融券前券餘額','融券前餘額','前券餘額(張)','前券餘額','前券餘額（張）')
        st=find('融券今日餘額','融券餘額','融券今餘額','券餘額','券餘額(張)','券餘額（張）')
        ml=find('融資限額','資限額');nt=find('備註','註記')
        # Grouped headers may repeat 前日餘額 and 今日餘額; require both repeated labels in order.
        if None in (mp,mt,sp,st):
            prev=[i for i,x in enumerate(fields) if x in ('前日餘額','前日','前餘額')]
            curr=[i for i,x in enumerate(fields) if x in ('今日餘額','今日','今餘額')]
            if len(prev)==2 and len(curr)==2 and prev[0]<curr[0]<prev[1]<curr[1]:mp,mt,sp,st=prev[0],curr[0],prev[1],curr[1]
        if None in (mp,mt,sp,st):continue
        for r in table.get('data',[]):
            if len(r)<len(fields) or not re.fullmatch(r'[1-9][0-9]{3}',str(r[0]).strip()):continue
            m=margin_record(r[mp],r[mt],r[sp],r[st],r[ml] if ml is not None else None,r[nt] if nt is not None else None)
            if m:out[str(r[0]).strip()]=m
    if len(out)<minimum:
        dates=[payload.get('date'),payload.get('title')]+[(t.get('date'),t.get('title')) for t in payload.get('tables',[])]
        raise ValueError('TPEx dated margin insufficient verified rows '+str(len(out))+'; returned dates '+str(dates)[:200]+'; fields '+str([t.get('fields') for t in payload.get('tables',[])])[:250])
    return out

def inst_record(f,t,d,total):
    vals=list(map(number,(f,t,d,total)))
    if any(v is None or v!=int(v) for v in vals): return None
    f,t,d,total=map(int,vals)
    if f+t+d!=total:return None
    return {'foreign':f,'trust':t,'dealer':d,'total':total,'unit':'shares'}
def tw_inst(payload,date,minimum=300):
    if payload.get('stat')!='OK' or not datecheck(payload.get('date'),date): raise ValueError('TWSE institutional date mismatch')
    fields=[norm(x) for x in payload.get('fields',[])]
    def locate(test):
        matches=[i for i,x in enumerate(fields) if test(x)]
        if len(matches)!=1:raise ValueError('Institutional field ambiguous/missing; fields '+str(fields)[:400])
        return matches[0]
    c=locate(lambda x:'證券代號' in x)
    f=locate(lambda x:('外陸資' in x or '外資及陸資' in x) and '不含外資自營商' in x and '買賣超' in x)
    t=locate(lambda x:'投信買賣超' in x)
    d=locate(lambda x:'自營商買賣超股數' in x and '自行買賣' not in x and '避險' not in x and '外資' not in x)
    total=locate(lambda x:'三大法人買賣超' in x)
    out={}
    for r in payload['data']:
        if len(r)<=max(c,f,t,d,total) or not re.fullmatch(r'[1-9][0-9]{3}',str(r[c]).strip()): continue
        x=inst_record(r[f],r[t],r[d],r[total])
        if x:out[str(r[c]).strip()]=x
    if len(out)<minimum:raise ValueError('TWSE institutional validated rows '+str(len(out)))
    return out
def ot_inst(rows,date,minimum=200):
    if not snapshot_date(rows,date):raise ValueError('TPEx institutional date mismatch')
    out={}
    for r in rows:
        c=code(r)
        if not re.fullmatch(r'[1-9][0-9]{3}',c):continue
        x=inst_record(first(r,'Foreign Investors include Mainland Area Investors (Foreign Dealers excluded)-Difference'),first(r,'SecuritiesInvestmentTrustCompanies-Difference'),first(r,'Dealers-Difference'),first(r,'TotalDifference'))
        if x:out[c]=x
    if len(out)<minimum:raise ValueError('TPEx institutional validated rows '+str(len(out)))
    return out

def dated_ot_inst(payload,date,minimum=200):
    from update import confirmed_tpex_date
    if str(payload.get('stat','')).lower()!='ok':raise ValueError('TPEx dated institutional status not OK')
    for table in payload.get('tables',[]):
        if not confirmed_tpex_date(payload,table,date):continue
        fields=[norm(x) for x in table.get('fields',[])]
        def locate(fn):
            a=[i for i,x in enumerate(fields) if fn(x)]
            return a[0] if len(a)==1 else None
        c=locate(lambda x:'代號' in x)
        f=locate(lambda x:('外資' in x or '外陸資' in x) and ('不含' in x or '除外' in x) and ('買賣超' in x or '淨買' in x))
        t=locate(lambda x:'投信' in x and ('買賣超' in x or '淨買' in x))
        d=locate(lambda x:'自營商' in x and '外資' not in x and '外陸資' not in x and '自行' not in x and '避險' not in x and ('買賣超' in x or '淨買' in x))
        total=locate(lambda x:('三大法人' in x or '合計' in x) and '自營商' not in x and ('買賣超' in x or '淨買' in x))
        grouped=fields==['代號','名稱']+['買進股數','賣出股數','買賣超股數']*7+['三大法人買賣超股數合計']
        if grouped:c,f,t,d,total=0,4,13,22,23
        if None in (c,f,t,d,total):continue
        out={}
        for row in table.get('data',[]):
            if len(row)<=max(c,f,t,d,total):continue
            k=str(row[c]).strip()
            if not re.fullmatch(r'[1-9][0-9]{3}',k):continue
            if grouped:
                nums=[number(v) for v in row[2:24]]
                if len(nums)!=22 or any(v is None for v in nums):continue
                if any(nums[i]-nums[i+1]!=nums[i+2] for i in range(0,21,3)):continue
                if nums[2]+nums[5]!=nums[8] or nums[14]+nums[17]!=nums[20]:continue
            record=inst_record(row[f],row[t],row[d],row[total])
            if record:out[k]=record
        if len(out)>=minimum:return out
    raise ValueError('TPEx historical institutional columns not validated: '+str([t.get('fields') for t in payload.get('tables',[])])[:400])
def historical_institution(prices,history,days):
    import time
    sessions=sorted({b[0] for r in prices['stocks'] if r['code']=='0050' for b in r.get('bars',[])})[-20:]
    anchor=prices['date'];report={}
    for key in ('inst_twse','inst_tpex'):
        done=set(days.get(key,[]));errors=[];fetched=0
        for date in reversed(sessions):
            if date==anchor or date in done:continue
            if fetched>=4 or len(errors)>=2:break
            try:
                if key=='inst_twse':
                    q=urllib.parse.urlencode({'date':date.replace('-',''),'selectType':'ALLBUT0999','response':'json'})
                    values=tw_inst(get(TW+'fund/T86?'+q),date)
                else:
                    y,m,d=map(int,date.split('-'));roc=f'{y-1911}/{m:02d}/{d:02d}'
                    q=urllib.parse.urlencode({'type':'Daily','sect':'EW','date':roc,'id':'','response':'json'})
                    values=dated_ot_inst(get('https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade?'+q),date)
                for code,row in values.items():
                    k=key+':'+code;prev={v['date']:v for v in history.get(k,[])}
                    prev[date]={'date':date,'total':row['total'],'foreign':row['foreign'],'trust':row['trust'],'dealer':row['dealer']}
                    history[k]=[prev[d] for d in sorted(prev)[-20:]]
                done.add(date);fetched+=1
            except Exception as e:errors.append(date+': '+str(e)[:450])
            time.sleep(1)
        days[key]=sorted(done.intersection(sessions))
        report[key]={'sessions':len(days[key]),'target':20,'added':fetched,'errors':errors}
        print('history',key,report[key],flush=True)
    return report

def run():
    prices=json.loads((SITE/'data.json').read_text(encoding='utf-8'));date=prices['date']
    path=SITE/'credit.json'; prior=json.loads(path.read_text(encoding='utf-8')) if path.exists() else {}
    prior=prior if prior.get('date')==date else {}
    q=urllib.parse.urlencode({'date':date.replace('-',''),'selectType':'ALL','response':'json'})
    iq=urllib.parse.urlencode({'date':date.replace('-',''),'selectType':'ALLBUT0999','response':'json'})
    sources=[('margin_twse',TW+'marginTrading/MI_MARGN?'+q,tw_margin),('margin_tpex',OT+'tpex_mainboard_margin_balance',ot_margin),('inst_twse',TW+'fund/T86?'+iq,tw_inst),('inst_tpex',OT+'tpex_3insti_daily_trading',ot_inst)]
    records={};status={}
    for key,url,fn in sources:
        try:
            try: records[key]=fn(get(url),date)
            except Exception:
                y,m,d=map(int,date.split('-'));roc=f'{y-1911}/{m:02d}/{d:02d}'
                if key=='inst_tpex':
                    url='https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade?'+urllib.parse.urlencode({'type':'Daily','sect':'EW','date':roc,'id':'','response':'json'})
                    records[key]=dated_ot_inst(get(url),date)
                elif key=='margin_tpex':
                    errors=[]
                    for value in (roc,date.replace('-','/')):
                        url='https://www.tpex.org.tw/www/zh-tw/margin/balance?'+urllib.parse.urlencode({'date':value,'response':'json'})
                        try:
                            payload=get(url)
                            records[key]=ot_margin_dated(payload,date)
                            break
                        except Exception as exc:
                            errors.append(value+': '+str(exc)[:180])
                    else:raise ValueError('TPEx margin dated attempts: '+' | '.join(errors))
                else:raise
            status[key]={'ok':True,'date':date,'count':len(records[key]),'source':url,'fetched':now().isoformat(timespec='seconds')}
        except Exception as e:
            records[key]=prior.get('records',{}).get(key,{})
            prev=prior.get('status',{}).get(key,{})
            if records[key] and prev.get('ok') is True and prev.get('date')==date:
                status[key]={**prev,'retained':True,'retry_error':str(e)[:500]}
            else:
                status[key]={'ok':False,'date':date if records[key] else None,'count':len(records[key]),'source':url,'fetched':prev.get('fetched'),'error':str(e)[:500]}
        print(key,status[key],flush=True)
    # Daily snapshots only, retain up to 20 validated sessions per stock, without fake backfill.
    history={};days={}
    if path.exists():
        old=json.loads(path.read_text(encoding='utf-8'));history=old.get('history',{});days=old.get('history_days',{})
    for key in ('inst_twse','inst_tpex'):
        if not (status[key].get('ok') is True and status[key].get('date')==date):continue
        days[key]=sorted(set(days.get(key,[]))|{date})[-20:]
        for c,row in records[key].items():
            k=key+':'+c; prev={v['date']:v for v in history.get(k,[])}
            prev[date]={'date':date,'total':row['total'],'foreign':row['foreign'],'trust':row['trust'],'dealer':row['dealer']}
            history[k]=[prev[d] for d in sorted(prev)[-20:]]
    report=historical_institution(prices,history,days)
    save_json(path,{'date':date,'updated':now().isoformat(timespec='seconds'),'records':records,'status':status,'history':history,'history_days':days,'history_status':report})
def selftest():
    assert margin_record(100,110,10,12)['margin_pct']==10
    assert margin_record(0,2,0,1)['margin_pct'] is None
    assert margin_record(-1,0,0,0) is None
    assert inst_record(100,20,-10,110)['total']==110
    assert inst_record(100,20,-10,120) is None
    row={'Date':'1151207','SecuritiesCompanyCode':'2330','MarginPurchaseBalancePreviousDay':'100','MarginPurchaseBalance':'110','ShortSaleBalancePreviousDay':'5','ShortSaleBalance':'6'}
    assert ot_margin([row],'2026-12-07',1)['2330']['short_change']==1
    try: ot_margin([row],'2026-12-04',1);assert False
    except ValueError:pass
    p={'stat':'OK','date':'20261207','fields':['證券代號','外陸資買賣超股數(不含外資自營商)','投信買賣超股數','自營商買賣超股數','三大法人買賣超股數'],'data':[['2330','100','20','-10','110']]}
    assert tw_inst(p,'2026-12-07',1)['2330']['foreign']==100
    fields=['代號','名稱','前資餘額(張)','資買','資賣','現償','資餘額','資屬證金','資使用率(%)','資限額','前券餘額(張)','券賣','券買','券償','券餘額','券屬證金','券使用率(%)','券限額','資券相抵(張)','備註']
    p={'stat':'ok','date':'115/12/07','tables':[{'fields':fields,'data':[['3324','Test','100','20','10','0','110','0','10','1000','5','2','1','0','6','0','1','100','0','']]}]}
    assert ot_margin_dated(p,'2026-12-07',1)['3324']['margin_change']==10
    try:ot_margin_dated(p,'2026-12-08',1);assert False
    except ValueError:pass
    fields=['代號','名稱']+['買進股數','賣出股數','買賣超股數']*7+['三大法人買賣超股數合計']
    row=['3324','Test',100,20,80,10,5,5,110,25,85,40,20,20,30,20,10,2,7,-5,32,27,5,105]
    p={'stat':'ok','date':'115/12/07','tables':[{'fields':fields,'data':[row]}]}
    assert dated_ot_inst(p,'2026-12-07',1)['3324']['total']==105
    print('Credit validation passed')
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--self-test',action='store_true');a=p.parse_args()
    selftest() if a.self_test else run()
