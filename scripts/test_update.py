import unittest
from update import *
class ResearchTests(unittest.TestCase):
    def test_date_and_schema(self):
        self.assertEqual(date_of('1151204'),'2026-12-04')
        tw={'Date':'1151204','Code':'2330','Name':'Test','OpeningPrice':'100','HighestPrice':'110','LowestPrice':'90','ClosingPrice':'105','TradeVolume':'1,000','Change':'5'}
        ot={'Date':'1151204','SecuritiesCompanyCode':'3324','CompanyName':'Test OTC','Open':'100','High':'110','Low':'90','Close':'105','TradingShares':'1,000','Change':'5'}
        for row,market in [(tw,'TWSE'),(ot,'TPEX')]:
            d,r=parse([row],market,minimum=1);self.assertEqual(d,'2026-12-04'); self.assertEqual(next(iter(r.values()))['pct'],5)
        with self.assertRaises(ValueError):parse([tw],'TWSE')
    def test_dated_twse(self):
        fields=['證券代號','證券名稱','成交股數','開盤價','最高價','最低價','收盤價','漲跌(+/-)','漲跌價差']
        payload={'stat':'OK','date':'20261207','tables':[{'fields':fields,'data':[['2330','Test','1,000','100','110','90','95','<p>-</p>','5']]}]}
        d,r=parse_twse_dated(payload,'2026-12-07',minimum=1)
        self.assertEqual(d,'2026-12-07'); self.assertEqual(r['2330']['pct'],-5)
        with self.assertRaises(ValueError):parse_twse_dated(payload,'2026-12-04',minimum=1)
    def test_warmup(self):
        self.assertIsNone(indicators([{'close':100,'volume':1,'high':101}]*20)['score'])
    def test_no_lookahead_and_cost(self):
        s=initial(); r={'code':'0050','name':'test','market':'TWSE','open':100,'high':101,'low':99,'close':100,'volume':100000,'pct':0,'date':'2026-12-03'}
        process(s,'2026-12-03',{'0050':r},{})
        a=s['accounts']['D'];self.assertEqual(a['positions'],{});self.assertEqual(len(a['pending']),1)
        r2={**r,'date':'2026-12-04','open':105,'close':106,'high':107}
        process(s,'2026-12-04',{'0050':r2},{})
        self.assertAlmostEqual(a['trades'][0]['price'],105.105);self.assertEqual(a['trades'][0]['signal_date'],'2026-12-03');self.assertGreater(a['positions']['0050']['cost'],a['positions']['0050']['qty']*105)
        with self.assertRaises(ValueError):process(s,'2026-12-04',{'0050':r2},{})
    def test_demo(self):
        d=demo();self.assertEqual(d['mode'],'demo');self.assertEqual(len(d['accounts']),4)
        for a in d['accounts']:
            self.assertGreaterEqual(a['cash'],0);self.assertLessEqual(len(a['positions']),10);self.assertTrue(all(t['date']>t['signal_date'] for t in a['trades']));self.assertAlmostEqual(a['equity'],a['cash']+sum(p['value'] for p in a['positions']),delta=.1)

    def test_history_tpex_schema(self):
        fields=['代號','名稱','開盤','最高','最低','收盤','成交股數','漲跌']
        payload={'stat':'ok','date':'115/12/04','tables':[{'fields':fields,'data':[['3324','Test','100','110','90','105','1000','5']]}]}
        date,rows=parse_tpex_dated(payload,'2026-12-04',minimum=1)
        self.assertEqual(date,'2026-12-04');self.assertEqual(rows['3324']['volume'],1000)
        with self.assertRaises(ValueError):parse_tpex_dated(payload,'2026-12-07',minimum=1)
    def test_history_merge_preserves_accounts(self):
        import copy
        s=initial(); r={'code':'0050','name':'Test','market':'TWSE','open':100,'high':101,'low':99,'close':100,'volume':100000,'pct':0,'date':'2026-12-07'}
        process(s,r['date'],{'0050':r},{})
        before=copy.deepcopy(s['accounts'])
        for i in range(1,140):
            d=(dt.date(2026,12,7)-dt.timedelta(days=i)).isoformat()
            merge_history(s,{'0050':{**r,'date':d}})
        merge_history(s,{'0050':{**r,'close':1}})
        self.assertEqual(s['history']['0050'][-1]['close'],100)
        self.assertEqual(len(s['history']['0050']),120)
        d=refresh_snapshot(s,r['date'],{'0050':r},{},{})
        self.assertEqual(s['accounts'],before);self.assertEqual(len(d['stocks'][0]['bars']),120)
        self.assertIsNotNone(d['stocks'][0]['score'])
        self.assertEqual(d['accounts'][3]['pending'][0]['date'],r['date'])

if __name__=='__main__':unittest.main()
