#!/usr/bin/env python3
"""Daily Taiwan market scanner. Python 3.11+, standard library only."""
import argparse, datetime as dt, json, math, re, statistics as st, time, urllib.request, urllib.parse, gzip, os, random
from pathlib import Path
from zoneinfo import ZoneInfo
ROOT=Path(__file__).resolve().parents[1]
SITE=ROOT/'site'; STATE=ROOT/'state.json.gz'
TW='https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL'
OT='https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes'
TZ=ZoneInfo('Asia/Taipei'); INITIAL=1000000; MAXPOS=10; STOP=.07; TAKE=.20; SLIP=.001; FEE=.001425
STRATEGIES={'A':'綜合價量','B':'20日突破','C':'上市法人籌碼','D':'0050 持有基準'}
def now(): return dt.datetime.now(TZ)
def number(x):
    try:
        z=float(str(x).replace(',','').replace(' ','').replace('−','-')); return z if math.isfinite(z) else None
    except (ValueError,TypeError): return None
def date_of(x):
    s=re.sub(r'[^0-9]','',str(x))
    if len(s)==7: s=str(int(s[:3])+1911)+s[3:]
    if len(s)!=8: raise ValueError('Invalid date: '+str(x))
    return dt.date(int(s[:4]),int(s[4:6]),int(s[6:])).isoformat()
def get(url):
    err=None
    for i in range(3):
        try:
            req=urllib.request.Request(url,headers={'User-Agent':'Mozilla/5.0 TaiwanMarketResearch/1.0','Accept':'application/json'})
            with urllib.request.urlopen(req,timeout=30) as f: return json.loads(f.read().decode('utf-8-sig'))
        except Exception as e: err=e; time.sleep(2**i)
    raise RuntimeError(str(err))
def parse(rows,market,minimum=300,include_funds=False):
    if not isinstance(rows,list): raise ValueError('Unexpected response '+market)
    names=('Code','Name','OpeningPrice','HighestPrice','LowestPrice','ClosingPrice','TradeVolume','Change') if market=='TWSE' else ('SecuritiesCompanyCode','CompanyName','Open','High','Low','Close','TradingShares','Change')
    result={}; dates=set()
    for r in rows:
        code=str(r.get(names[0],'')).strip()
        if not (re.fullmatch(r'[1-9][0-9]{3}',code) or code=='0050' or (include_funds and re.fullmatch(r'00[0-9]{2,4}[A-Z]?',code))): continue
        name=str(r.get(names[1],'')).strip(); d=date_of(r.get('Date'))
        op,hi,lo,cl,vol,ch=[number(r.get(k)) for k in names[2:]]
        if not name or any(x is None for x in (op,hi,lo,cl,vol)) or min(op,hi,lo,cl)<=0 or vol<=0 or hi<max(op,cl) or lo>min(op,cl): continue
        dates.add(d); result[code]={'code':code,'name':name,'market':market,'open':op,'high':hi,'low':lo,'close':cl,'volume':int(vol),'pct':round(ch/(cl-ch)*100,2) if ch is not None and cl-ch>0 else None,'date':d}
    if len(result)<minimum or len(dates)!=1: raise ValueError(f'{market}: invalid coverage/dates {len(result)} {dates}')
    return dates.pop(),result

def parse_twse_dated(payload,date,minimum=300,include_funds=False):
    if payload.get('stat')!='OK' or date_of(payload.get('date',''))!=date:
        raise ValueError('TWSE dated report unavailable or date mismatch')
    mapping={'證券代號':'Code','證券名稱':'Name','開盤價':'OpeningPrice','最高價':'HighestPrice','最低價':'LowestPrice','收盤價':'ClosingPrice','成交股數':'TradeVolume','漲跌價差':'Change'}
    rows=[]
    for table in payload.get('tables',[]):
        fields=table.get('fields',[])
        if not set(mapping).issubset(fields): continue
        for values in table.get('data',[]):
            if len(values)<len(fields): continue
            raw=dict(zip(fields,values))
            row={v:raw[k] for k,v in mapping.items()}
            row['Date']=date
            sign=re.sub(r'<[^>]*>','',str(raw.get('漲跌(+/-)',''))).strip()
            change=number(row['Change'])
            row['Change']=(-abs(change) if sign in ('-','−') else abs(change)) if change is not None and sign in ('+','-','−','') else None
            rows.append(row)
        break
    return parse(rows,'TWSE',minimum=minimum,include_funds=include_funds)

def dated_twse(date,include_funds=False):
    url='https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?'+urllib.parse.urlencode({'response':'json','date':date.replace('-',''),'type':'ALLBUT0999'})
    return parse_twse_dated(get(url),date,include_funds=include_funds)

def institutions(date):
    url='https://www.twse.com.tw/rwd/zh/fund/T86?'+urllib.parse.urlencode({'response':'json','date':date.replace('-',''),'selectType':'ALLBUT0999'})
    payload=get(url)
    if payload.get('stat')!='OK' or date_of(payload.get('date',''))!=date: raise ValueError('T86 date/status mismatch')
    fields=payload['fields']; code=next(i for i,x in enumerate(fields) if '證券代號' in x); total=next(i for i,x in enumerate(fields) if '三大法人買賣超股數' in x)
    return {str(r[code]).strip():number(r[total]) for r in payload['data'] if len(r)>max(code,total)}

HISTORY_LIMIT=120
def confirmed_tpex_date(payload,table,expected):
    # Only use a response with an explicit matching date. TPEx uses ROC or Gregorian formats.
    candidates=[payload.get('date'),table.get('date'),table.get('title'),payload.get('title')]
    for value in candidates:
        if value is None: continue
        raw=str(value)
        try:
            if date_of(raw)==expected: return True
        except (ValueError,TypeError): pass
        for match in re.finditer(r'(?<![0-9])([0-9]{3,4})[年/.-]([0-9]{1,2})[月/.-]([0-9]{1,2})(?:日)?(?![0-9])',raw):
            y,m,d=map(int,match.groups())
            if y<1911: y+=1911
            try:
                if dt.date(y,m,d).isoformat()==expected: return True
            except ValueError: pass
    return False

def parse_tpex_dated(payload,date,minimum=300,include_funds=False):
    if str(payload.get('stat','')).lower()!='ok': raise ValueError('TPEx historical response status not OK')
    mapping={'代號':'SecuritiesCompanyCode','名稱':'CompanyName','開盤':'Open','最高':'High','最低':'Low','收盤':'Close','成交股數':'TradingShares','漲跌':'Change'}
    for table in payload.get('tables',[]):
        fields=[str(x).strip() for x in table.get('fields',[])]
        if not set(mapping).issubset(fields): continue
        if not confirmed_tpex_date(payload,table,date): raise ValueError('TPEx historical report date not verified')
        rows=[]
        for values in table.get('data',[]):
            if len(values)<len(fields): continue
            raw=dict(zip(fields,values)); row={v:raw[k] for k,v in mapping.items()}
            row['Date']=date; row['Change']=re.sub(r'<[^>]*>','',str(row['Change'])).strip()
            rows.append(row)
        return parse(rows,'TPEX',minimum=minimum,include_funds=include_funds)
    raise ValueError('TPEx historical quote table not found')

def dated_tpex(date,include_funds=False):
    url='https://www.tpex.org.tw/www/zh-tw/afterTrading/otc?'+urllib.parse.urlencode({'date':date.replace('-','/'),'type':'EW','response':'json'})
    return parse_tpex_dated(get(url),date,include_funds=include_funds)

def merge_history(s,rows):
    for code,row in rows.items():
        by_date={x['date']:x for x in s['history'].get(code,[])}
        # Preserve previously stored official observations, including live-day volume convention.
        by_date.setdefault(row['date'],row)
        s['history'][code]=[by_date[d] for d in sorted(by_date)[-HISTORY_LIMIT:]]

def backfill(s,anchor,batch=35):
    # Only enrich prices; never replay trades, change pending orders or reset balances.
    known={r['date'] for r in s['history'].get('0050',[])}
    known.update(s.get('backfill_dates',[]))
    known.add(anchor)
    holidays=set(s.get('history_holidays',[])); fetched=0; attempts=0; failures=0; notes=[]
    start=dt.date.fromisoformat(anchor); deadline=time.monotonic()+480
    for offset in range(1,230):
        if len([d for d in known if d<=anchor])>=HISTORY_LIMIT or fetched>=batch or attempts>=batch+12 or time.monotonic()>deadline: break
        day=start-dt.timedelta(days=offset); date=day.isoformat()
        if day.weekday()>=5 or date in known or date in holidays: continue
        attempts+=1
        try:
            url='https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?'+urllib.parse.urlencode({'response':'json','date':date.replace('-',''),'type':'ALLBUT0999'})
            payload=get(url)
            if '沒有符合條件' in str(payload.get('stat','')):
                holidays.add(date); time.sleep(3); continue
            d1,r1=parse_twse_dated(payload,date)
            d2,r2=dated_tpex(date)
            if d1!=date or d2!=date or '0050' not in r1 or set(r1)&set(r2): raise ValueError('Historical market coverage/date mismatch')
            merge_history(s,{**r1,**r2}); known.add(date); fetched+=1; failures=0
            print('History verified',date,len(r1),len(r2),flush=True)
        except Exception as e:
            failures+=1; notes.append(date+': '+str(e)[:130]); print('History skipped',notes[-1],flush=True)
            if failures>=3: break
        time.sleep(3)
    # Keep only recent sessions and explicitly report partial coverage.
    s['backfill_dates']=sorted(known)[-HISTORY_LIMIT:]; s['history_holidays']=sorted(holidays)[-230:]
    return {'history':f"已核對 {len(s['backfill_dates'])}/{HISTORY_LIMIT} 個市場交易日，本次回補 {fetched} 日；個股有效筆數可能不同，未還原權息。歷史上櫃成交股數來源口徑可能不同。",'history_sessions':len(s['backfill_dates']),'history_target':HISTORY_LIMIT,'history_error':'；'.join(notes[:3]) if notes else '無本批異常'}

def with_history(s,row,inst):
    h=[x for x in s['history'].get(row['code'],[]) if x['date']<=row['date']][-HISTORY_LIMIT:]
    return {**row,**indicators(h),'institution':inst.get(row['code']),'series':[x['close'] for x in h],'history_days':len(h),'bars':[[x['date'],x['open'],x['high'],x['low'],x['close'],x['volume']] for x in h]}

def refresh_snapshot(s,date,rows,inst,status):
    return snapshot(s,date,[with_history(s,r,inst) for r in rows.values()],'live',status)

def avg(v): return sum(v)/len(v)
def ema(v,n):
    s=v[0]
    for x in v[1:]: s=x*2/(n+1)+s*(1-2/(n+1))
    return s
def indicators(history):
    if len(history)<21: return {'score':None,'signal':'資料累積','reason':f'歷史 {len(history)}/21 日','ma5':None,'ma20':None,'rsi':None,'vr':None,'breakout':False,'ret20':None,'macd':None}
    p=[r['close'] for r in history]; v=[r['volume'] for r in history]; m5=avg(p[-5:]); m20=avg(p[-20:]); diff=[b-a for a,b in zip(p[-15:-1],p[-14:])]; gain=sum(max(x,0) for x in diff); loss=sum(max(-x,0) for x in diff); rsi=100*gain/(gain+loss) if gain+loss else 50; vr=v[-1]/max(avg(v[-21:-1]),1); ret=p[-1]/p[-21]-1; br=p[-1]>max(r['high'] for r in history[-21:-1]); macd=ema(p,12)-ema(p,26) if len(p)>=26 else None
    score=round((25 if p[-1]>m20 else 0)+(20 if m5>m20 else 0)+(20 if ret>0 else 0)+(15 if vr>=1.2 else 0)+(10 if 50<=rsi<=75 else 0)+(10 if br else 0))
    sig='強勢訊號' if score>=85 else '轉強觀察' if score>=65 else '持續觀望' if score>=45 else '低檔觀察' if rsi<35 and p[-1]>=p[-2] else '風險警示'
    return dict(score=score,signal=sig,reason=f"收盤{'高於' if p[-1]>m20 else '未高於'}MA20；量比 {vr:.2f}；RSI {rsi:.0f}"+('；20日突破' if br else ''),ma5=round(m5,2),ma20=round(m20,2),rsi=round(rsi,1),vr=round(vr,2),breakout=br,ret20=round(ret*100,2),macd=round(macd,3) if macd is not None else None)
def account(): return {'cash':INITIAL,'positions':{},'trades':[],'curve':[],'pending':[],'last':None}
def initial(): return {'history':{},'accounts':{k:account() for k in STRATEGIES},'last':None}
def fee(amount): return max(20,amount*FEE)
def equity(a,rows): return a['cash']+sum(p['qty']*rows.get(c,{}).get('close',p['last']) for c,p in a['positions'].items())
def execute(a,rows,date):
    # Prior close signals only. No same-day close fill; unavailable opening quote cancels order.
    for order in sorted(a['pending'],key=lambda x:x['side']!='sell'):
        c=order['code']; r=rows.get(c); pos=a['positions'].get(c)
        if not r or r['open']<=0: continue
        if order['side']=='sell' and pos:
            px=r['open']*(1-SLIP); gross=px*pos['qty']; net=gross-fee(gross)-gross*(.001 if c=='0050' else .003); a['cash']+=net
            a['trades'].append(dict(date=date,signal_date=order['date'],code=c,name=pos['name'],side='賣出',qty=pos['qty'],price=round(px,3),reason=order['reason'],pnl=round(net-pos['cost'],2),ret=round((net/pos['cost']-1)*100,2))); del a['positions'][c]
        elif order['side']=='buy' and not pos and len(a['positions'])<MAXPOS:
            px=r['open']*(1+SLIP); budget=min(a['cash'],order['budget']); q=max(0,math.floor((budget-20)/(px*(1+FEE))))
            if q<=0: continue
            cost=q*px+fee(q*px)
            if cost>a['cash']: continue
            a['cash']-=cost; a['positions'][c]=dict(name=r['name'],qty=q,entry=px,cost=cost,date=date,last=r['close'])
            a['trades'].append(dict(date=date,signal_date=order['date'],code=c,name=r['name'],side='買進',qty=q,price=round(px,3),reason=order['reason'],pnl=None,ret=None))
    a['pending']=[]
def process(s,date,rows,inst,mode='live',status=None):
    if s['last'] and date<=s['last']: raise ValueError('Date not newer: '+date)
    for c,r in rows.items():
        h=s['history'].setdefault(c,[]); h.append(r); s['history'][c]=h[-HISTORY_LIMIT:]
    stocks=[]
    for c,r in rows.items():
        stocks.append(with_history(s,r,inst))
    ranked=sorted((x for x in stocks if x['code']!='0050' and x['score'] is not None and x['volume']>=1000000),key=lambda x:(-x['score'],-(x['vr'] or 0),x['code']))
    picks={'A':[x for x in ranked if x['score']>=85], 'B':[x for x in ranked if x['breakout'] and x['vr']>=1.2], 'C':sorted([x for x in stocks if x['code']!='0050' and x['market']=='TWSE' and x['volume']>=1000000 and x['institution'] is not None and x['institution']/x['volume']>=.10],key=lambda x:(-x['institution']/x['volume'],x['code'])), 'D':[x for x in stocks if x['code']=='0050']}
    for k,a in s['accounts'].items():
        execute(a,rows,date)
        for c,p in a['positions'].items():
            if c in rows: p['last']=rows[c]['close']
        eq=equity(a,rows); a['curve'].append({'date':date,'value':round(eq,2)}); a['last']=date
        exits=[]
        if k!='D':
            for c,p in a['positions'].items():
                if c not in rows: continue
                ret=rows[c]['close']/p['entry']-1
                if ret<=-STOP or ret>=TAKE: exits.append({'date':date,'code':c,'side':'sell','reason':'停損' if ret<=-STOP else '停利'})
        slots=(1 if k=='D' else MAXPOS)-len(a['positions'])+len(exits)
        buys=[]
        for r in picks[k]:
            if len(buys)>=slots: break
            if r['code'] in a['positions']: continue
            buys.append({'date':date,'code':r['code'],'side':'buy','reason':STRATEGIES[k],'budget':eq if k=='D' else eq/MAXPOS})
        a['pending']=exits+buys
    s['last']=date
    return snapshot(s,date,stocks,mode,status or {})
def snapshot(s,date,stocks,mode,status):
    accounts=[]
    for k,a in s['accounts'].items():
        curve=a['curve']; peak=INITIAL; dd=0
        for point in curve: peak=max(peak,point['value']); dd=min(dd,point['value']/peak-1)
        sales=[t for t in a['trades'] if t['side']=='賣出']; eq=curve[-1]['value'] if curve else INITIAL
        positions=[{'code':c,**p,'ret':round((p['last']/p['entry']-1)*100,2),'value':round(p['qty']*p['last'],2)} for c,p in a['positions'].items()]
        accounts.append(dict(id=k,name=STRATEGIES[k],equity=eq,cash=round(a['cash'],2),return_pct=round((eq/INITIAL-1)*100,2),drawdown=round(dd*100,2),win=round(100*sum(t['pnl']>0 for t in sales)/len(sales),1) if sales else None,closed=len(sales),positions=positions,trades=a['trades'][-200:],curve=curve[-250:],pending=a['pending']))
    return {'mode':mode,'date':date,'updated':now().isoformat(timespec='seconds'),'status':status,'stocks':stocks,'accounts':accounts,'config':{'initial':INITIAL,'maxpos':MAXPOS,'stop':STOP*100,'take':TAKE*100},'coverage':{'twse':sum(r['market']=='TWSE' for r in stocks),'tpex':sum(r['market']=='TPEX' for r in stocks),'scored':sum(r['score'] is not None for r in stocks),'institution':sum(r['institution'] is not None for r in stocks)}}
def save_json(path,obj):
    tmp=path.with_suffix(path.suffix+'.tmp'); tmp.write_text(json.dumps(obj,ensure_ascii=False,separators=(',',':'),allow_nan=False),encoding='utf-8'); os.replace(tmp,path)
def save_state(s):
    tmp=STATE.with_suffix('.tmp');
    with gzip.open(tmp,'wt',encoding='utf-8') as f: json.dump(s,f,ensure_ascii=False,separators=(',',':'))
    os.replace(tmp,STATE)
def market_snapshot(url,market,dated,today,try_today=True):
    try:
        d,rows=parse(get(url),market)
    except Exception:
        if not try_today: raise
        return dated(today)
    if try_today and d<today:
        try:
            print(f'{market} latest API {d}; trying dated report {today}',flush=True)
            return dated(today)
        except Exception as exc:
            print(f'{market} dated report not ready: {str(exc)[:180]}',flush=True)
    return d,rows

def live():
    s=initial()
    if STATE.exists():
        with gzip.open(STATE,'rt',encoding='utf-8') as f: s=json.load(f)
    local=now();today=local.date().isoformat()
    d1,r1=market_snapshot(TW,'TWSE',dated_twse,today,local.weekday()<5)
    d2,r2=market_snapshot(OT,'TPEX',dated_tpex,today,local.weekday()<5)
    if d1<d2:
        try:
            print(f'TWSE snapshot {d1} older than TPEX {d2}; checking dated official TWSE report')
            d1,r1=dated_twse(d2)
        except Exception as e:
            raise RuntimeError(f'TWSE dated fallback unavailable for {d2}: {e}; no update committed') from e
    if d2<d1:
        print(f'TPEX snapshot {d2} older than TWSE {d1}; checking dated official TPEX report')
        d2,r2=dated_tpex(d1)
    if d1!=d2: raise RuntimeError(f'Market dates differ {d1} / {d2}; no update committed')
    prior=json.loads((SITE/'data.json').read_text(encoding='utf-8')) if (SITE/'data.json').exists() else {}
    if prior.get('mode')=='live' and d1<prior.get('date',''):
        raise RuntimeError('Stale market source; previous published data retained')
    if prior.get('mode')=='live' and d1<today and d1==prior.get('date') and local.weekday()<5 and not prior.get('status',{}).get('simulation_pending'):
        print('No new validated market date (holiday or delayed source); retaining quote timestamp')
        return
    if d1>now().date().isoformat(): raise RuntimeError('Future date')
    if d1!=now().date().isoformat() and now().weekday()<5: print(f'NOTICE: market date {d1} differs from local date (holiday or delayed feed)')
    if s['last'] and d1<s['last']: print('Stale source; previous data retained'); return
    if '0050' not in r1: raise RuntimeError('0050 missing; no update committed')
    if set(r1)&set(r2): raise RuntimeError('Duplicate stock codes across markets')
    try: inst=institutions(d1); ist='上市 T86 已取得；上櫃尚未串接'
    except Exception as e: inst={}; ist='上市 T86 未取得，C 不產生買進訊號：'+str(e)[:150]
    rows={**r1,**r2}
    hist=backfill(s,d1)
    status={'prices':'兩市場日期一致','institution':ist,**hist}
    if s['last']!=d1 and not inst and d1==today and (local.hour,local.minute)<(18,17):
        merge_history(s,rows)
        status['simulation_pending']=True
        status['simulation_note']='已更新收盤行情；模擬帳戶仍為上次結算，等待上市法人或18:17後結算'
        save_json(SITE/'data.json',refresh_snapshot(s,d1,rows,inst,status))
        print('Published quotes only; simulation state unchanged',d1)
        return
    if s['last']==d1:
        # Same-day refresh: scores and OHLC only, no orders or trades replayed.
        if prior.get('date')==d1 and not prior.get('status',{}).get('simulation_pending'):
            rows={r['code']:{k:r[k] for k in ('code','name','market','open','high','low','close','volume','pct','date')} for r in prior['stocks']}
            if not inst: inst={r['code']:r.get('institution') for r in prior['stocks']}; status['institution']='沿用同日已取得法人資料'
        merge_history(s,rows)
        obj=refresh_snapshot(s,d1,rows,inst,status)
    else:
        obj=process(s,d1,rows,inst,status=status)
    save_json(SITE/'data.json',obj); save_state(s); print('Updated',d1,len(obj['stocks']))
def demo():
    rng=random.Random(66); s=initial(); tickers=[('2330','台積電','TWSE',960),('2383','台光電','TWSE',720),('6213','聯茂','TWSE',390),('2368','金像電','TWSE',260),('8039','台虹','TWSE',75),('2317','鴻海','TWSE',190),('2308','台達電','TWSE',450),('3017','奇鋐','TWSE',620),('3324','雙鴻','TPEX',680),('3661','世芯-KY','TWSE',2200),('6488','環球晶','TPEX',380),('3529','力旺','TPEX',1700),('0050','元大台灣50','TWSE',55),('3037','欣興','TWSE',165),('2345','智邦','TWSE',780),('2379','瑞昱','TWSE',510),('6415','矽力*-KY','TWSE',340),('3105','穩懋','TPEX',125),('2454','聯發科','TWSE',1350),('2408','南亞科','TWSE',58)]
    prices={c:b for c,n,m,b in tickers}; end=dt.date(2026,12,4); dates=[end-dt.timedelta(days=i) for i in range(95) if (end-dt.timedelta(days=i)).weekday()<5][::-1]
    for j,d in enumerate(dates):
        rows={}; inst={}
        for i,(c,n,m,b) in enumerate(tickers):
            prev=prices[c]; drift=[.004,.008,.007,.003,-.002,.002,.005,.003,.002,-.001][i%10]; change=rng.gauss(drift,.025); op=prev*(1+rng.gauss(0,.009)); cl=round(prev*(1+change),2); prices[c]=cl; vol=int(rng.uniform(200000,4000000)*(2 if change>.04 else 1)); rows[c]=dict(code=c,name=n,market=m,open=round(op,2),high=round(max(op,cl)*1.012,2),low=round(min(op,cl)*.987,2),close=cl,volume=vol,pct=round(change*100,2),date=d.isoformat());
            if m=='TWSE': inst[c]=int(vol*rng.uniform(-.15,.2))
        obj=process(s,d.isoformat(),rows,inst,'demo',{'prices':'人工生成的展示資料，非真實行情','institution':'虛擬法人資料','history':'合成歷史，不可用作投資決策'})
    return obj
if __name__=='__main__':
    p=argparse.ArgumentParser(); p.add_argument('--demo',action='store_true'); args=p.parse_args(); SITE.mkdir(exist_ok=True)
    if args.demo: save_json(SITE/'demo.json',demo())
    else: live()
