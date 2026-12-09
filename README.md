# AI STOCK INTELLIGENCE V1.2 | 台股智慧投資研究平台

## 1. 立即預覽（不必安裝）
解壓縮後雙擊 `site/index.html`。可搜尋、篩選、自選、個股健診、切換四個模擬帳戶、查看交易紀錄與匯出 CSV。展示資料為固定亂數生成的合成價格、法人和交易紀錄，不代表真實歷史或未來績效。網頁沒有券商下單功能。

V1.1：淺色金融儀表板、低飽和藍綠配色、白色卡片及更清晰的圖表。策略與行情更新邏輯沿用 V1.0。

## 2. 部署 GitHub Pages 免費方案（一般公開網站）
1. 登入 https://github.com ，建立一個新 **Public** repository，例如 `ai-stock-intelligence`。不要放入私人持股、成本、個資或 API 金鑰。公開網站和 repo 內所有檔案對外可見。
2. 把本 ZIP 解壓後的內容（包含隱藏的 `.github` 目錄、`scripts`、`site`、`README.md`）放在 repository **根目錄**。可使用 GitHub Desktop（顯示隱藏資料夾）或 git 上傳；若網頁上傳漏掉 `.github`，請建立 `.github/workflows/daily.yml`、`.github/workflows/preview.yml` 並貼入檔案內容。確認 workflow 位於預設分支。
3. Repository → Settings → Pages → Build and deployment → Source → GitHub Actions。Settings → Actions → General 確認允許官方 actions、workflow 有寫入 contents 的權限，預設分支允許機器人提交。組織政策可能限制權限。
4. Actions → Publish preview website → Run workflow，成功後在 Settings → Pages 查看網址。可用手機開啟。
5. Actions → Taiwan stock daily research → Run workflow。成功後會生成 `site/data.json` 和 `state.json.gz`、提交回 repo 並重新部署 Pages。若兩市場日期不同、API 不通或格式不符，更新失敗，不覆蓋先前正式資料；請查看 Actions log 並於稍後重跑。第一次成功前網站明確顯示展示模式。
6. 排程 UTC 10:17、13:17 平日（台灣 18:17、21:17），UTC 00:17 週二至六（台灣 08:17）補抓。GitHub 排程可能延遲、取消或長期無活動停用；遇假日重複日期直接跳過。OpenAPI 可能延遲一天或拒絕雲端 IP，不保證每日成功。應定期檢查 Actions 頁面；如有漏日，需先補足歷史再評估績效。

若先前已部署 V1.0，僅需替換 `site/index.html` 並重新執行 Publish preview website，請保留 `state.json.gz` 及 `site/data.json`，不必重建 repository。

## 3. 本機正式更新（備用）
安裝 Python 3.11+；Windows 若出現時區資料錯誤，執行 `python -m pip install tzdata`。在根目錄開啟終端機：
```
python -m unittest discover -s scripts -p "test_*.py"
python scripts/update.py
python -m http.server 8000 --directory site
```
瀏覽 http://localhost:8000 。若需要每天自動更新，可以使用 Windows 工作排程器或其他主機 cron，但電腦需開機且網路可用。請勿刪除 `state.json.gz`，否則正式歷史與帳戶歸零。重跑同日不會重複交易。正式歷史與展示完全分離。

## 4. 資料及策略
- 上市：https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL
- 上櫃：https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes
- 上市法人：https://www.twse.com.tw/rwd/zh/fund/T86 （以行情交易日查詢；缺資料不開新法人買單）
- 官方規格：https://openapi.twse.com.tw/ 及 https://www.tpex.org.tw/openapi/
- 掃描有有效成交的四位數股票候選及0050；未核對股票主檔，非完整全市場商品。法人 C 僅上市；0050 只作 D 策略基準。至少21筆有效行情才能計算 A/B 評分（MACD 線至少26筆）。保留最近120筆個股行情及帳戶完整交易紀錄；網站顯示最近200筆交易、250筆資產曲線。V1.2 每次更新會分批回補最多35個市場交易日，目標120日；只核對真實上市/上櫃日期相符的資料。歷史只用於指標與日K線，不補造交易。
- A 綜合價量：85分以上，B 前20日高點突破且量比≥1.2，C 上市三大法人淨買超/成交量≥10%，D 持有0050。普通股候選至少10萬成交股數。A/B/C每組100萬、最多10檔，持股收盤跌7%或漲20%排入下一日交易。D 不停損停利。
- 收盤決策，下一次收集到的交易日開盤價作估算成交，收取0.1%單邊滑價、0.1425%手續費最低20元，賣出普通股稅0.3%、0050稅0.1%；不模擬零股實際成交、流動性不足、價格限制、除權息、現金股利或下市處置。缺開盤取消單。漏日可能使執行日期延後；基準未包含股息。績效只是模擬研究，不代表真實可成交價格。股價評分是明確規則，不是訓練過的AI模型。

## 5. 尚未實現
上櫃法人、融資融券、營收財報、新聞分析、完整歷史回測、私人帳號登入及推播通知尚未串接。網站本身沒有持續後台程序；必須由外部主機排程。正式盤後行情及 GitHub Pages 在 V1.1 已驗證；V1.2 的歷史端點需以實際 Actions 執行紀錄確認。投資有風險，請勿據此直接下單。

## V1.2 更新
- 歷史回補：上市 MI_INDEX 與上櫃 afterTrading/otc?type=EW，每次最多35個有效市場交易日；驗證來源日期、筆數、OHLC，去重後保留120個交易日。歷史上櫃成交量可能與每日快照口徑不同，價格未還原權息。遇資料不一致不以假資料填補。
- 同日重新更新只重算指標與圖表，保留四組帳戶現金、持股、交易紀錄與已發出委託；新訊號自後續新交易日起依既有規則進入模擬。
- 網頁提供30／60／120日K線與成交量、台股紅漲綠跌、回補進度、60秒自動刷新（前景頁籤）。正式更新仍依 GitHub Actions 排程，不代表即時行情。


## V1.6 (2026-12-07)

- Shared browser/recorder engine: verified same-day risk flags are mandatory for formal picks; otherwise qualifying names are shown separately as pending review. Known attention/disposal flags are excluded. Target 5–10, at most 10, no forced fills, at most two reserved low-volatility names and three per sector. Same-score risk penalty for volatility and extension; score is not probability. All volume floors remain in shares internally (1 lot = 1,000 shares).
- Existing V1.5.x snapshots remain intact; archive version filter and filtered CSV identify model version. V1.6 snapshots wait until both markets' core and risk sources are confirmed. No retrospective picks.
- Optional browser-local workspace account: salted PBKDF2-SHA256 verifier; watchlist and volume setting separate by local profile. Public GitHub Pages remains public, no server authentication, admin roles, recovery, or cross-device sync. Do not reuse sensitive passwords.
- `node scripts/test_selection_v16.js` runs five deterministic fixture suites; the original five audit suites remain in `scripts/audit.js`. Deployment/data refresh status is reported by GitHub Actions.


## V1.6.1

Home shows up to ten research candidates from verified and pending-risk pools, with up to two low-volatility priorities and max three per sector. Pending candidates never enter formal picks or the archive. TWSE date-validated official HTML reports are attempted when the OpenAPI lacks confirmation; stale or invalid reports do not clear risk. TPEx still requires positive date evidence. Existing data and schedules remain unchanged.


### V1.6.1 surveillance radar

Daily risk collector additionally records positive observed notice dates (distinct market days; lower bound, not legal count), TWSE historical notice report and official cumulative-warning lists. Same-date verification required before a warning can be labeled next-business-day conditional disposition. Existing strict selection and four original risk sources remain unchanged. Missing sources are explicitly marked; no estimated deadline for ordinary attention stocks. Official announced disposal periods take precedence.


## V1.7 (2026-12-08)
- Home defaults to verified formal picks (up to ten, up to two relatively low-volatility priorities, three per sector). Mixed research and pending-risk candidates remain accessible in separate tabs. Never pad missing picks.
- Independent 1,000 / 5,000 / 10,000 lot institutional net-buy threshold on daily strong-stock radar and stock-signal intersection; same-day successful official credit source required, no fallback for this filter. Existing traded-volume floor remains separate. Formal recommendation logic and archive use traded-volume tiers, not the optional radar filter.
- Local account creation requires password confirmation; local password change requires old password. Public quotes and JSON remain public; no server login or cross-device sync. Existing profiles, watchlists, market history, and archived picks are retained.
- Institutional CSV and detail show lots rather than shares. V1.7 archive is versioned, not backfilled.

## V1.7.1 (2026-12-08)
- Eight weekday afternoon/evening attempts (14:37, 16:17, 17:37, 18:17, 18:47, 19:17, 20:17, 21:17 Taiwan time) and Tue–Sat 08:17 retry. Scheduled attempts skip only when today's core data and V1.7 archive are verified and simulation is settled. Manual dispatch still retries. GitHub schedule is best effort.
- Both markets have dated-report fallback; early quotes before 18:17 without T86 may be published while retaining previous simulation state. Archive waits for simulation settlement. No stale quote replacement; failed workflow restores last committed datasets and publishes a failure manifest if possible. Previously verified same-day credit rows and known risk flags survive failed retries.
- Dashboard separates quote date, browser retrieval and actual backend collection start/end; Cloudflare deployment is not inferred. UI release V1.7.1 retains V1.7 model and historical archive identity.

## V1.8 (2026-12-08)
- E forward-only account: independent NT$1m; only immutable same-day verified V1.7 1,000-lot official picks, no retrospective entries. Stable up to 2 positions, other picks up to 8, target 40% each group, reserve 20% at order creation, per-name cap 20%/10%; price movements may change weights. 5% stop / 12% take at close, exact next session open estimates with fees, slippage and tax. Missing next-session quotes or missed sessions cancel; stop signals may be regenerated at later close. No actual trading. Same-date 0050 price benchmark from inception close excludes dividends and costs. E separate tracked state; A–D history and pending orders retained, A–C new signals minimum 1,000 lots.
- UI keeps full sync panels in settings only, home KPI tracks E, E comparison in portfolio. Model archive remains V1.7.

## V1.8.1 — monthly revenue and sector drill-down
- Current previous-month MOPS reports (TWSE/TPEX domestic and foreign issuers) are checked when OpenAPI records lag; verify table period and columns, merge per stock without downgrading newer months, keep last known data. Partial filings allowed, not fabricated. Default fundamental view shows target month only; all latest records remains available. During days 1–15, incomplete target-month coverage prevents automatic skip.
- Heatmap and ranking click selects constituent table and scrolls/focuses it, with back button; no change to E trading rules.

## V1.9 preview (opt-in; root remains public)
Existing Supabase RLS tables. Email/password, HttpOnly Secure SameSite access cookie up to 1 hour, no secret key or refresh token. Each preview data/API request validates active membership. Cloud watchlist and minimum traded lots only. Public root/GitHub Pages and market data stay public; not a whole-site paywall. Deploy current Worker using wrangler.jsonc, open /v19/ and verify /v19/api/health. GitHub Pages cannot run the Worker. Bootstrap: Supabase Authentication > Users > Add user > Create new user with actual email/password, confirm email, then SQL editor: insert into public.stock_members(user_id,role,active) values ('OWNER_AUTH_UUID','admin',true); copy actual UUID. Do not send passwords in chat or commit them. Disable public signup in Auth settings before production. Add member by creating auth user plus active member row; deactivate by setting active=false. Admin link opens Supabase dashboard; no privileged in-app admin mutations. Production requires removal of public-origin bypass and live tests. Run node scripts/test_auth_preview.mjs. No paid services added.

## V1.8.2 open release
- Formal selection model 1.8.2: preserves six weights and existing volume/risk checks; separate formal quality gate (score 75/85 in weak markets, buy ratio 1%, volatility <=5%, at least two positive institutional days if five complete; otherwise strict only, revenue age 1-2 months, no known nonpositive PE). Broad research list remains visible, no padding. Archive by new model version, old records preserved.
- TPEx dated ROC and Gregorian margin fallback, same-date validation required; dated institutional fallback; history retry when <20 sessions. Nine existing schedules unchanged. E account retains capital, trades, prior signals; new signals use verified model 1.8.2 only. No retroactive trades. Adds realized/unrealized P&L, profit factor, sample count, exposure, stale marks. Existing 0050 price benchmark and risk rules unchanged. V1.9 preview remains dormant, root public.

### V1.8.2 layout maintenance
Fixed extra closing div at the fundamentals news header that prematurely closed the shell/main in browsers. All nine views are direct main children. Main top-aligned, portfolio cards precede selected account metrics, one-day charts compact, mobile grids constrained. Rules, formulas and detailed diagnostics consolidated in collapsed system settings, actual data/necessary risk and missing-data notices retained. Browser regression checks both viewport sizes and all nine views; selection/portfolio/data logic unchanged.

- R2 maintenance: visible build label, separate quote refresh and full page reload, no-store for root HTML on Cloudflare static assets. Open tabs must navigate/reload to receive changed HTML; quote polling alone does not update layout.

## V1.8.3 global search (open release)
- Shared search in every view, Ctrl/Cmd+K, fullwidth and 台/臺 normalization, exact-code ranking, market and fund filters, pagination, keyboard selection, opens existing research dialog. Search includes main market quotes, named company-master entries with no quote, and separately collected 00-prefix listed/OTC fund quotes. No filter by recommendation or turnover. Missing and stale quotes explicitly dated. ETF/fund history starts when collected; ordinary-company financial selection rules not applied to funds. Watchlist supports fund suffix codes and missing quote entries. No live intraday feed, emerging market, or comprehensive nontraded fund master added.
- Research-only ETF/fund ingestion uses existing exchange quote sources with dated fallback, preserves last valid dates and accumulates up to 120 daily bars. Default trading parser remains unchanged. New source retry gates in sync plan. V1.8.2 selection model and simulation history unchanged. Browser test covers search across all nine views and quote-less/fund fixtures at both widths.

## V1.9.1 Private password preview
Public root intentionally remains V1.8.3 until real login verified. /v19/ retains existing Supabase users, checks confirmed email and active membership; full administrator panel requires a separate Cloudflare Worker encrypted secret SUPABASE_ADMIN_SECRET (modern sb_secret_ key, never commit or send in chat). If absent, dashboard management remains available. Admin create confirms email by administrator responsibility; only member roles may be modified; reset may leave existing access tokens valid until expiration, so disable membership for immediate access denial. Disable public signup in Supabase Auth settings before private launch. GitHub Pages/raw repository must be closed for true privacy. No Cloudflare Access subscription required.

### V1.9.2 member center preview
Native admin-only member management in System Settings (list, filter, create, enable/disable, reset). Worker requires authenticated active admin for script and APIs; production encrypted SUPABASE_ADMIN_SECRET (sb_secret_) still required. No secret is committed. Public root remains unchanged; close Pages/raw access and disable signup only after owner login and admin tests. Initial password reset does not guarantee immediate revocation of old access tokens; disable membership first when needed.

### V1.9.3 mandatory login cutover
Cloudflare production root redirects to authenticated /v19/platform/. All requests run Worker first, public raw assets denied; version URLs disabled. Only login portal, login script and health check are unauthenticated. Daily research retains its nine schedules and no longer publishes Pages. Pages workflow publishes a retirement notice only while repository is public. Owner must disable signup in Supabase Auth settings, verify login with existing admin, revoke exposed key if not already done, unpublish Pages and switch repository visibility to private after setting free usage limits. Raw GitHub contents are still public until visibility changes. Disable any separate Cloudflare branch previews in dashboard. No new billing plan or domain. Existing historical public copies cannot be recalled.

### V1.9.4 membership repair
Member administration now uses Supabase Edge Function stock-member-admin with verify_jwt=true and independent authenticated confirmed active-admin checks, using only built-in server-side project keys for privileged calls. The Worker forwards the user session, never the admin secret. Source under supabase/functions/stock-member-admin matches the deployed function. Remove SUPABASE_ADMIN_SECRET from Cloudflare after verification; revoke previously exposed keys. The mobile form explicitly validates required email and initial password, shows errors and does not display zero members on read failure. Public signup and GitHub private visibility still require owner verification. No new billing plan.

### V2.0 Premium
Desktop research terminal with fixed/sticky sidebar, adaptive tablet and mobile bottom navigation, real E-account equity history and formal selection summary; refined typography, color, spacing, score dial and member header. Same protected data paths, membership functions, daily collection, V1.8.2 selection and E strategy accounting. No push notifications, fake quotes or fabricated curves. Browser regression tests cover 1440/1024/768/430/375 viewports, all nine views, mobile navigation and search. PWA and Web Push remain separate planned releases.

### V2.0.1 home portfolio switch
A–E dashboard selector defaults to E and persists per browser/device via localStorage; opens the selected strategy's detailed portfolio. Comparison shows existing reported equity, cumulative return, drawdown, realized P&L only when complete or provided by E metrics, and closed-trade win rate. Common-period rankings use first and last dates shared by all five equity curves; fewer than two common dates means no rank, display mode never ranks. Existing history, simulation logic, auth and data collection unchanged. No cloud preference/schema changes or notifications added.

### V2.0.2 Premium Gold
Finalizes user-selected A palette: muted gold official-market label, cool gray-blue update notice. Both desktop and mobile use the same defaults, no query-string preview switch. Retains V2.0.1 portfolio selection/comparison, price red/green semantics, research logic, authentication and data schedules.

### Stability regression pass
The daily audit DOM harness supports the current chart cursor and admin-only quota selector; all five audit suites remain mandatory. UI builds also run the same data/DOM audit and sync scheduling checks. The browser test uses fixed iframe dimensions and rejects any width/height mismatch; tests 9 independent volume/institution threshold combinations and synthetic touch cursor/pinch gestures. A failed sync cannot be marked complete or skipped on its next scheduled attempt. The home status shows a concise retained-data warning when the latest sync manifest failed. No strategy, stored market history, database membership or deployment secrets changed. Repository visibility remains an owner-controlled action.

### Institutional buy tier expansion
The institutional net-buy filter supports 1,000 / 2,000 / 3,000 / 5,000 / 7,500 / 10,000 / 15,000 / 20,000 / 30,000 lots, independent of the original three volume floors. Radar institutional selection activates price+institution mode. Member preference loading no longer resets the browser-local institutional tier. The home brief differentiates zero formal picks from pending-risk-check candidates and opens the pending list where relevant. No selection model, archived recommendations, risk checks, E simulation or backend preference schema changed. Regression coverage expands to 27 volume/institution combinations and exact boundaries.
