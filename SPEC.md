# Super Money — Design & Architecture Spec

**Personal net worth and investment tracker**
React + TypeScript · Python (FastAPI) · PostgreSQL
Draft v1 · Sep 2026

---

## 1. What this replaces, and what it must do better

Your Google Sheets workbook already has the right *shape*: ten asset categories, an **Invested Amount vs Target Amount** column pair per category, a Have / Owe / Total / Target summary, and a per-category sheet with account-level detail. Super Money should keep that mental model exactly — you already think in it — and fix the four things a spreadsheet structurally cannot do.

| # | Sheet limitation | What Super Money does |
|---|---|---|
| 1 | **Stores invested amount, not current value.** Your Indian Stocks page shows ₹67,710 invested; the summary shows ₹135,421. There's no live P&L anywhere. | Live/near-live price per instrument → current value, unrealised gain, day change, XIRR. Cost basis becomes a *derived* number from the transaction ledger, not a hand-typed one. |
| 2 | **"Updated on 8 Feb 2025."** Manual refresh means the numbers are stale the moment you close the tab. | Scheduled fetchers; every number carries a freshness timestamp and a source badge. |
| 3 | **Three currencies, hand-converted.** US Stocks total is `$342.94`, Dubai is `dh1,875.75`, summary is INR. | Every position stores native currency + quantity; INR view is computed at live FX with the rate and time shown. |
| 4 | **Maturity dates are inert text.** You have FDs, RDs, an MIS, SGBs, corporate bonds and a PPF, all with maturity dates scattered across four pages. | A maturity ladder and calendar: what matures when, how much lands, and reinvestment prompts. |

Two more things the sheet does well that must survive: the **Purpose** tag on savings accounts (Travel, Education, Daily Payments, US Remittance…) and the **Maintain Balance Level** column. Those are a goal/bucket system in disguise — promote them to first-class features.

### The reconciliation problem, in your own numbers

While reading the workbook I checked the detail pages against the summary. Three don't agree:

| Category | Summary page | Detail page total | Gap |
|---|---|---|---|
| Indian Stocks | ₹1,35,420.94 | ₹67,710.47 | **₹67,710** |
| Mutual Funds | ₹65,926.00 | ₹67,926.00 | ₹2,000 |
| US Stocks | ₹60,151.68 | $342.94 (≈₹30,000) | **≈₹30,000** |

I can't tell from the PDF alone which side is right — the Indian Stocks gap is almost exactly 2× the detail total, which smells like a formula that double-counts or a stale hardcoded cell. That's the point: **in a spreadsheet, nobody can tell.** Two numbers for the same thing exist side by side and neither is flagged.

A ledger-backed model makes this structurally impossible. There is one place a position's cost basis comes from — the sum of its transactions — and the category total is `SUM()` over the positions. A summary that disagrees with its detail can't be represented. Worth resolving these three by hand before you import, so you start from a clean base.

---

### ⚠️ One thing to change on day one

Your Credit Cards page has a **CVV** column, and several pages carry full account numbers, IFSC codes and CIF IDs in plaintext. A CVV must never be stored anywhere, by anyone — it's prohibited even for payment processors, and it is the single field that turns a leaked card number into a usable card. Drop that column now, before any of this gets built.

Super Money's rule: **store last-4 only** for cards and accounts, encrypt IFSC/CIF/folio/BO-ID at rest with `pgcrypto`, and never render a full number in the UI. You lose nothing — you don't need the full number to track a balance.

---

## 2. Feature map

### 2.1 Dashboard (the landing screen)

- **Net worth hero**: Have − Owe = Net Worth, with day change (₹ and %), and progress toward your target (₹23,00,000 in the sheet).
- **Allocation: actual vs target.** Your sheet already has both donuts side by side. Make it one chart with a *drift* readout — Deposit Accounts 45.4% actual vs 44.0% target = +1.4pp. Sort by absolute drift so the worst offender is first.
- **Rebalance suggestions**: "Crypto is 0.5% under target — ₹10,499 to bring to weight." Derived from drift × net worth, netted against target.
- **Sparkline strip**: net worth over 30d / 1y / all, with investable and total plotted separately.
- **Attention rail** (this is the killer feature the sheet can't do):
  - FDs maturing in the next 90 days
  - Savings accounts below their Maintain Balance Level
  - Credit card utilisation over 30%
  - Dormant/inoperative accounts (you have three)
  - PPF: annual ₹1.5L deposit window closing
- **Freshness bar**: last successful fetch per data source, with a manual refresh.

### 2.2 Holdings

One table per asset class, matching your sheet's ten categories, each expandable:

| Category | Live? | Source | Key extra columns |
|---|---|---|---|
| Savings Accounts | Manual | — | Purpose, Maintain Level, Status, Bank |
| Deposit Accounts (FD/RD/MIS) | Accrued | Computed | Maturity date, maturity amount, effective rate, days left |
| Bonds (SGB + Corporate) | Semi-live | Gold price / manual | Coupon, XIRR to maturity, demat, issuer |
| PPF | Accrued | Rate table | FY contribution used, 15-yr maturity |
| Mutual Funds | Daily NAV | AMFI | Category, folio, units, NAV date |
| Indian Stocks | ~15-min | Yahoo | Broker, BO ID, sector, day change |
| US Stocks | ~15-min | Yahoo | USD value, INR at live FX |
| Dubai Stocks (DFM/ADX) | Delayed/manual | Limited | AED value, INR at live FX |
| Crypto | Live | CoinGecko | 24h change |
| Others | Manual | — | Free-form (gold, real estate, misc) |

Row-level: quantity, avg cost, current price, current value, unrealised P&L (₹ and %), day change, weight in portfolio. Sortable, filterable by broker/account, with a **privacy blur toggle** for screen-sharing.

### 2.3 Transactions

The **ledger is the source of truth** — this is the biggest architectural shift from the sheet. Holdings and cost basis are computed from it, never typed. Types: `BUY`, `SELL`, `SIP`, `DIVIDEND`, `INTEREST`, `BONUS`, `SPLIT`, `DEPOSIT`, `WITHDRAWAL`, `FEE`, `TAX`, `TRANSFER`.

- CSV import with per-broker mappers (Upstox, IndMoney/DriveWealth, Binance, Wint Wealth, CAMS/KFin consolidated MF statement).
- CAS (Consolidated Account Statement) PDF parser for NSDL/CDSL — one upload backfills your entire demat history.
- Manual entry form with instrument autocomplete.
- Corporate actions applied automatically to affected lots.

### 2.4 Analytics

- **XIRR** (money-weighted) per holding, per category, and portfolio-wide — the number the sheet can't produce and the one that actually tells you if you're doing well.
- **TWRR** vs benchmark (Nifty 50 TRI, S&P 500) so you can separate your timing from the market's.
- **Drawdown** curve and worst-month table.
- **Exposure breakdowns**: sector, market cap, geography, currency, issuer concentration.
- **Income calendar**: FD/MIS interest, bond coupons, SGB half-yearly interest, dividends — projected 12 months forward.
- **Tax view** (Indian FY, Apr–Mar): FIFO lot matching, realised STCG/LTCG split by holding period, and a loss-harvesting candidate list. *Rates change with each Budget — keep them in a config table, not in code, and treat the output as a working estimate to check with your CA, not a filing.*

### 2.5 Goals & Buckets

Promote the sheet's Purpose column: each goal has a target amount, target date, linked accounts/holdings, and a computed required monthly run-rate vs your actual. Emergency fund, Travel, Education, Long-term Savings, UAE Remittance — they're already in your data.

### 2.6 Accounts

Registry of every bank, broker, AMC and wallet: masked identifiers, status, holder type (you track 1st/2nd applicant — keep it), branch, opening date. Dormancy warnings.

### 2.7 Physical assets

Vehicles, jewellery and anything else you own that has no price feed. Depreciation schedule per asset, renewal and RC dates on the shared calendar, and a hard separation from the investable portfolio. See §4C.

### 2.8 Income & tax readiness

Income sources, TDS credits, advance tax instalments, foreign-asset disclosure, and a document tracker that says what arrives when. See §4D and §4F.

### 2.9 Insurance

Life, health and motor policies: cover in force, premium renewals on the shared calendar, surrender values that count as assets, nominee status, and the 80C/80D link. See §4I.

---

## 3. Market data — what "real time" honestly means

You chose free sources. That's the right call for a personal tracker, but the design has to be honest about latency, and the UI should show it rather than imply a live tick.

| Asset | Source | Cadence | Reality |
|---|---|---|---|
| Indian equities | `yfinance` (`RELIANCE.NS`, `INFY.NS`) | 60s in market hours | **~15 min delayed.** True real-time needs a broker API (Kite/Upstox) tied to your own account. |
| Mutual funds | AMFI via `api.mfapi.in` — no key, no rate limit, ~6 refreshes/day | Once daily, ~21:05 IST | NAV is inherently **T+1 end-of-day**. Never render it as a live price. |
| US equities | `yfinance` | 60s in US hours | ~15 min delayed. |
| Crypto | CoinGecko | 60s | Genuinely live. Public tier is 5–15 calls/min; a free **Demo key raises it to 30/min** — get one. |
| FX (USD/AED → INR) | Frankfurter / ECB | Daily | ECB reference rates; fine for valuation, not for remittance decisions. |
| Gold (for SGB) | Yahoo `GC=F` or IBJA | Daily | SGB market price on exchange is thin — value off gold, and separately show the RBI redemption schedule. |
| Dubai (DFM/ADX) | Sparse free coverage | Manual/weekly | Be realistic: budget for manual updates here. |

**Design rule — a `PriceProvider` protocol.** Every source implements `get_quotes(symbols) -> dict[str, Quote]`. Providers are registered per asset class with an ordered fallback chain. When you later want Kite's real-time ticks, you write one new provider class and change a config row — nothing else in the app moves. This is the single most important structural decision in the data layer.

**Scheduling that respects the calendar:** poll only during NSE hours (09:15–15:30 IST) on trading days; hold an exchange holiday table; back off exponentially on failure; never fan out one request per holding — batch symbols and cache in Redis with a TTL just under the poll interval. A `provider_health` table tracks consecutive failures so the UI can say "NSE prices last updated 40 min ago" instead of quietly showing stale numbers as current.

---

## 4. Data model (PostgreSQL 16)

```
users ──┬─ accounts ──┬─ transactions ──┬─ instruments ─┬─ instrument_identifiers
        │             │                 │               └─ price_snapshots
        │             └─ account_snapshots (balances for non-instrument accounts)
        ├─ liabilities ─ liability_snapshots
        ├─ goals ─ goal_links
        ├─ target_allocations
        └─ manual_assets ─ asset_valuations
```

### Core tables

**`instruments`** — the security master. `id, uid, kind (EQUITY|MF|BOND|SGB|CRYPTO|ETF|REIT), name, isin, legal_form, currency, exchange, sector, is_active`. One row per real-world security, deduped by `uid`. See §4A for the identity rules — this is the table everything else hangs off.

**`instrument_identifiers`** — the mapping layer that makes multi-source work: `instrument_id, provider (yfinance|amfi|coingecko), external_id ('INFY.NS' | '119551' | 'bitcoin')`. Without this table you end up hardcoding symbol translation in fetchers, and it becomes unmaintainable by the third provider.

**`accounts`** — `id, user_id, kind (SAVINGS|DEMAT|MF_FOLIO|FD|RD|PPF|WALLET|CARD), platform_kind, parent_account_id, institution, depository, masked_number, folio_no, ifsc_enc, cif_enc, branch, holder_type, status, purpose, maintain_balance, opened_on, matures_on, currency`. See §4B for the broker-specific fields.
Encrypted columns use `pgcrypto`; only last-4 is stored unencrypted.

**`transactions`** — append-only ledger. `id, account_id, instrument_id?, type, quantity NUMERIC(28,10), price NUMERIC(20,6), currency, fees, taxes, trade_date, settle_date, external_ref, note`. Numeric, never float — you hold `1.18918002` NVDA and `0.0000938` BTC, and float rounding on fractional crypto is a real bug class. Unique index on `(account_id, external_ref)` makes CSV re-import idempotent.

**`lots`** — FIFO tax lots, derived from transactions on write. `instrument_id, account_id, open_date, qty_open, cost_per_unit, closed_by_txn_id?`. Recomputable from scratch; cached for speed.

**`price_snapshots`** — `instrument_id, ts, price, currency, source`. Partition by month, or use TimescaleDB if history grows past a few million rows. Keep 1-min granularity for 7 days, daily closes forever.

**`fx_rates`** — `base, quote, rate, as_of, source`. Every INR conversion in the app resolves through this table, never a constant.

**`networth_snapshots`** — nightly materialisation of total assets, liabilities, and per-category values. This is what powers the trend chart; recomputing history from the ledger on every page load would be slow and pointless.

**`target_allocations`** — `category, target_pct, effective_from`. Versioned, so changing your target doesn't rewrite history. Your current row set is Savings 24 / Deposits 44 / PPF 10 / Bonds 5 / MF 5 / Indian Stocks 5 / US 2.5 / Dubai 2.5 / Crypto 0.5 / Others 1.5.

### Derived, not stored

Current value, unrealised P&L, XIRR, allocation %, drift, goal progress. All computed from ledger + latest price + FX. If you find yourself adding a `current_value` column, that's the spreadsheet habit creeping back.

---

## 4A. Instrument identity: ISIN as the primary key

You asked for ISIN everywhere. It's the right call, and it's load-bearing for more than lookup — **ISIN is what makes the broker-wise view possible.** Without a stable cross-broker identifier, "3 L&T on Upstox" and "10 L&T on IndMoney" are two unrelated rows, which is exactly what they are in your sheet today. With one, they're two lots of one instrument.

### The rule

Every row in `instruments` carries a `uid` that is never null and never changes:

| Case | `uid` | Example |
|---|---|---|
| Security with an ISIN | `ISIN:<isin>` | `ISIN:INE018A01030` |
| Crypto (no ISIN exists) | `<provider>:<id>` | `CG:bitcoin` |
| Deposits, PPF, cash | `INTERNAL:<account>-<seq>` | `INTERNAL:FD-HDFC-5507` |

`isin CHAR(12)` stays its own nullable column with a **unique partial index** (`WHERE isin IS NOT NULL`), so two rows can never claim the same ISIN, but instruments that legitimately have none aren't forced into a fake one. Dedupe on import is `uid`, not name or ticker — tickers get reused, names get spelled three ways, ISINs don't.

### Validate on write

ISIN is ISO 6166: two-letter country code, nine-character NSIN, one check digit computed Luhn-style after expanding letters to numbers (A=10 … Z=35). Reject anything that fails, at the API boundary:

```python
def isin_valid(code: str) -> bool:
    code = code.strip().upper()
    if len(code) != 12 or not code[:2].isalpha() or not code[11].isdigit():
        return False
    body = "".join(str(ord(c) - 55) if c.isalpha() else c for c in code[:11])
    total = 0
    for i, ch in enumerate(reversed(body)):
        d = int(ch) * (2 if i % 2 == 0 else 1)
        total += d - 9 if d > 9 else d
    return (10 - total % 10) % 10 == int(code[11])
```

**I ran this against all 17 ISINs in your workbook — every one passes.** Your data is clean enough to key on directly.

### What the prefix tells you

Indian ISINs encode the instrument's legal structure, which is useful and slightly treacherous:

- `INE…` — company: equity and corporate debt. Your HDFC Bank `INE040A01034`, L&T `INE018A01030`, Muthoot NCD `INE296G07192`.
- `INF…` — mutual fund scheme. Your Tata Nifty Midcap 150 Momentum `INF959L01FP2`.
- `IN0…` — government securities, including SGBs. Your `IN0020230069` and `IN0020230184`.
- `US…` — US securities, CUSIP-derived (`US67066G1040` = CUSIP `67066G104` + check digit).
- `AE…` — UAE. Your Easy Lease `AEE002801018`.

The treacherous part: **your SBI Nifty Bank ETF is `INF200KA1580`.** It trades on the NSE like a stock and sits under "Indian Stocks" in your sheet, but the `INF` prefix says it's legally a mutual fund scheme — and so its price comes from AMFI's NAV feed *and* from the exchange, which are different numbers. Keep `asset_class` (how you think about it) and `legal_form` (what it is) as separate columns and never derive one from the other.

### Backfilling the blanks

Eight of your positions have no ISIN on file — mostly DriveWealth fractional holdings and MF folios where the column was left empty. Two sources close that gap without typing:

- **AMFI's scheme master** maps scheme code ↔ ISIN ↔ scheme name for every Indian MF. One file, refreshed daily.
- **The NSDL/CDSL CAS** carries ISIN on every line by construction. One upload backfills your entire demat side.

Until resolved, those rows stay usable with an `INTERNAL:` uid and flag as unresolved in the UI rather than blocking import.

---

## 4B. The broker dimension

A position is `(instrument, account)` — that pair is the grain of the `lots` table, and it's what lets the same data answer two questions:

```sql
-- by instrument: what do I own, blended across brokers?
SELECT i.uid, i.name, SUM(l.qty_open) AS qty,
       SUM(l.qty_open * l.cost_per_unit) / SUM(l.qty_open) AS avg_cost
FROM lots l JOIN instruments i USING (instrument_id)
WHERE l.closed_by_txn_id IS NULL
GROUP BY i.uid, i.name;

-- by broker: what sits where?
SELECT a.institution, COUNT(*) AS positions,
       SUM(l.qty_open * l.cost_per_unit) AS invested
FROM lots l JOIN accounts a USING (account_id)
WHERE l.closed_by_txn_id IS NULL
GROUP BY a.institution;
```

**In your current data, two positions are split across brokers:**

| Instrument | ISIN | Upstox | IndMoney | Blended |
|---|---|---|---|---|
| Larsen & Toubro | `INE018A01030` | 3 @ ₹3,640.63 | 10 @ ₹3,395.53 | **13 @ ₹3,452.09** |
| HDFC Bank | `INE040A01034` | 3 @ ₹1,453.00 | 2 @ ₹1,799.50 | **5 @ ₹1,591.60** |

Your sheet shows these as four unrelated rows across two BO IDs, so the blended average cost — the number you'd actually use to decide whether to add or trim — doesn't exist anywhere in it.

### Modelling the platforms

`accounts` needs a few broker-specific fields your sheet already tracks:

- `depository` — `CDSL` | `NSDL` | `NULL`. **Format check worth enforcing:** CDSL BO IDs are 16 numeric digits (your Upstox `1208180087970662`, IndMoney `1209550000534951`); NSDL demat IDs are `IN` + 14 digits (your Wint Wealth `IN30463320460361`). A validator on this catches transposed digits on entry.
- `platform_kind` — `DEMAT` | `US_BROKER` | `AMC_DIRECT` | `BOND_PLATFORM` | `FD_AGGREGATOR` | `EXCHANGE_WALLET` | `BANK`. Your ten platforms don't all behave alike: Wint Wealth and RBI Retail Direct hold bonds without being brokers, Stable Money brokers FDs it doesn't custody, and DriveWealth sits behind IndMoney.
- `parent_account_id` — because DriveWealth is reached *through* IndMoney and Alpaca through its own app. Without this, "how much is at IndMoney" has two defensible answers and you'll get a different one each time you ask.
- `folio_no` for AMC-direct MF holdings, which are keyed by folio rather than by demat.

### Where this shows up in the UI

- **A Brokers tab**: per-platform invested / current / P&L / share, with depository reference and position count.
- **A broker filter and a `group by` toggle** on the Holdings table — same rows, pivoted by instrument or by platform.
- **A split-position callout**, so consolidation is visible rather than something you have to reconstruct.
- **Per-broker XIRR**, which answers a question the blended number hides: whether your Upstox picks are actually doing better than your IndMoney ones.

---

## 4C. Physical assets: things that depreciate

Cars, bikes and jewellery belong in net worth. They do **not** belong in the allocation targets, and conflating the two is the most common way a personal finance tool starts lying to its owner.

### Two net worth figures, not one

```
investable_net_worth = financial assets − liabilities     ← allocation targets apply here
total_net_worth      = investable + physical assets       ← the honest headline
```

Your target weights say Deposits 44%, Equity 5%, and so on. Drop a ₹4.4L car into the denominator and every one of those percentages moves, the rebalancing engine starts telling you to buy equity to offset a vehicle, and the drift chart becomes noise. Keep `is_investable` on the asset and let the allocation query filter on it. Both figures show on the dashboard; only one drives the maths.

### Schema

**`physical_assets`** — `id, user_id, kind (VEHICLE|PROPERTY|JEWELLERY|ELECTRONICS|OTHER), name, acquired_on, acquisition_cost, currency, valuation_method, is_investable (default false), linked_liability_id, disposed_on`.

**`vehicle_details`** — one-to-one extension: `registration_no, make, model, variant, manufacture_year, fuel, ex_showroom_price, engine_no_enc, chassis_no_enc, rc_valid_till`. Engine and chassis numbers get the same `pgcrypto` treatment as account numbers; you have no operational need to see them in full.

**`asset_valuations`** — `asset_id, as_of, value, source (IDV|QUOTE|MODEL|MANUAL), note`. Append-only, so the depreciation curve is history rather than a recomputation.

**`asset_obligations`** — `asset_id, kind (INSURANCE|PUC|RC_RENEWAL|ROAD_TAX|SERVICE|WARRANTY), valid_from, valid_to, amount, provider, reference`. This is what feeds the calendar.

### Valuation methods

Nothing here has a price feed, so the method has to be explicit per asset:

| Method | Use for | How |
|---|---|---|
| `IDV` | Vehicles | IRDAI depreciation slab on ex-showroom price |
| `QUOTE` | Vehicles past 5 years | Periodic resale quote, entered manually |
| `MODEL` | Jewellery | Current IBJA/spot gold rate × net weight, less making charges |
| `MANUAL` | Property, everything else | You enter it; the app nags when it goes stale |

The **IRDAI slab** is the standard basis for a vehicle's Insured Declared Value:

| Age | Depreciation |
|---|---|
| Under 6 months | 5% |
| 6 months – 1 year | 15% |
| 1 – 2 years | 20% |
| 2 – 3 years | 30% |
| 3 – 4 years | 40% |
| 4 – 5 years | 50% |
| Over 5 years | Not prescribed — agreed with the insurer |

**The useful consequence: your insurance renewal is already a free annual valuation.** The IDV printed on the policy is an insurer's assessment of what the vehicle is currently worth. Mark the asset to it at each renewal and you get a third-party number once a year without chasing resale quotes. Past year five the slab stops and the method must switch to `QUOTE` — build that transition in rather than letting the curve flat-line silently.

### Obligations are the other half of the calendar

You already have a maturity ladder for money coming in. Vehicles generate money going out on a schedule — insurance, PUC (six-month validity), servicing, road tax — and a private vehicle's RC runs 15 years from first registration. These are the same shape of object as an FD maturity: a dated amount attached to an asset. Put them on **one calendar with two directions** rather than building a second feature.

That calendar is also where the tax dates below belong, which is the whole argument for merging them.

---

## 4D. Income and tax readiness

The framing that makes this worth building: **the department already sees most of your financial life.** Your FD interest, dividends and securities trades flow into the Annual Information Statement whether or not you track them. Because the ledger holds the same transactions, Super Money can assemble what your AIS *will* say months before it appears — and reconcile line by line when it does.

That turns "get my tax info beforehand" from a wish into a query.

### Schema

**`income_sources`** — `id, user_id, kind (SALARY|INTEREST|DIVIDEND|CAPITAL_GAIN|RENT|OTHER), payer_name, payer_tan, tds_section, frequency, is_exempt, exemption_ref`.

**`income_entries`** — `source_id, period_start, period_end, gross_enc, deductions_enc, tds_deducted_enc, currency, evidence_doc_id`.

**`tds_credits`** — `deductor_tan, section, amount, quarter, fy, matched_to_26as BOOLEAN, matched_on`. The `matched_to_26as` flag is the reconciliation the module exists for.

**`tax_documents`** — `doc_type, fy_or_cy, period, due_date, received_on, status, file_ref`.

### What it computes

**Advance tax planner.** Applies once the year's liability reaches **₹10,000**. The instalments are *cumulative*, which is the part people get wrong:

| Due date | Cumulative % |
|---|---|
| 15 June | 15% |
| 15 September | 45% |
| 15 December | 75% |
| 15 March | 100% |

Miss one and interest runs under s.234C on the shortfall; underpay for the year and s.234B applies. Since the ledger already projects your FD interest, coupons and realised gains, the app can compute each instalment from real numbers instead of a guess — and put the four dates on the same calendar as your PUC renewal.

**TDS threshold watch.** Bank and post office interest attracts TDS under s.194A once it crosses **₹50,000 per payer** in a year (₹1,00,000 for senior citizens), at 10% with PAN on file and 20% without. Your deposits are spread across six institutions, so each is well under — but the app should project per payer and warn before a renewal pushes one over, since that's when a Form 15G becomes relevant.

**Exemptions the ledger already knows about.** PPF interest is exempt under s.10(11). Capital gain on Sovereign Gold Bonds held to maturity is exempt for individuals. Both should show as a separate line rather than being quietly netted into "income" — your 2031 and 2032 SGB redemptions are a materially different event from selling an equity lot.

### Foreign assets — the part that actually matters for you

You hold US equities through DriveWealth and Dubai equities through International Securities. That triggers obligations most portfolio trackers ignore entirely:

- **Schedule FA runs on the calendar year.** Everything else in Indian tax is April–March; Schedule FA reports foreign assets **as at 31 December**. Two clocks in one return is exactly the kind of thing you forget in July. The app should snapshot foreign positions automatically on 31 Dec so the figure exists when the ITR asks for it.
- **It is not value-gated.** The obligation applies to resident holders of foreign assets regardless of size — your ~₹41,000 at DriveWealth counts the same as a large holding. It's a reporting duty, not a tax.
- **Form 67 must precede the ITR.** US dividends are withheld at **25%** for Indian residents under the India–US treaty (30% if no W-8BEN is on file with the broker). Reclaiming that as foreign tax credit requires Form 67 **on or before the ITR due date** — filed a day late, the credit is forfeited entirely. That deserves a hard alert, not a soft one.
- Holding foreign assets also means **ITR-2** rather than ITR-1, which the document tracker should state plainly.

### Storing salary changes the threat model

Everything else in this app is a number you'd grumble about leaking. Salary is a different category, and it's worth deciding the handling before the first row goes in:

- **Encrypt at the column, not just the disk.** `income_entries.gross` and TDS fields behind `pgcrypto`, with the key held outside the database, so a stolen dump isn't a payslip.
- **Income never enters a provider call.** Every other figure in the app gets sent outward to look something up. Income has nothing to look up — make that structural, with no income field in any provider signature, so it can't leak by accident when someone adds a source later.
- **Blur defaults on for this view**, with a deliberate reveal, rather than sharing the one global toggle.

*Every figure and rule in this section was current as of September 2026 and changes with each Budget. Keep rates and thresholds in a config table, treat the output as a working estimate, and have your CA check it before you file — this is a planning tool, not tax advice.*

---

## 4E. Two modes, one dataset

The app has two jobs that share a ledger but not a question. **Net worth mode** asks *what do I own, and is it allocated the way I intended.* **Income mode** asks *what did I earn this financial year, and what tax has already been taken.* They want different tabs, a different left rail, and a different time axis — net worth is a running total at a point in time, income is a total accumulated within a financial year.

So it's a top-level mode switch, not a tab:

| | Net worth mode | Income mode |
|---|---|---|
| Tabs | Overview · Holdings · Brokers · Assets · Insurance · Balances · Calendar | FY summary · Income log · Auto-schedules · TDS & tax |
| Rail | Categories, physical assets, protection, liabilities | Income kinds, tax paid |
| Axis | as-at a date | within FY, Apr–Mar |
| Scoped by | account and instrument | financial year |

### The left rail is navigation, not decoration

Every rail entry opens a detail view with columns that suit *that* category — savings accounts want purpose, branch and maintain-level; deposits want tenure, maturity date and booking platform; bonds want ISIN, coupon and demat. One generic table would serve none of them well.

Build it as **one renderer driven by a per-category column config**, not thirteen hand-written pages:

```python
CATEGORY_VIEWS = {
  "savings":  {"columns": [...], "spreads": ["by_institution"],   "stats": [...]},
  "deposits": {"columns": [...], "spreads": ["by_institution", "by_instrument_type"]},
  ...
}
```

Each view is a header (value, weight vs target, drift), stat tiles, one or two spread charts, the detail table, and an observations panel. Adding a fourteenth category is a config entry.

---

## 4F. Income logging

Two things enter the income ledger, and keeping them distinguishable is the whole design.

**What you log by hand:** salary, reimbursements, professional and freelance fees, rent, anything with no instrument behind it.

**What logs itself:** interest, coupons, dividends, and realised gains — because the instrument that generates them is already in the portfolio. An `origin` field (`MANUAL` | `DERIVED`) marks which, and it must be visible in the UI. Without it you will eventually enter a coupon by hand for a bond that already posted it, and no reconciliation will catch a duplicate that looks legitimate on both sides.

### Reimbursements are received but not earned

Travel and internet reimbursements land in your bank account and belong in the log — leaving them out breaks bank reconciliation. But they are a repayment of expense, not income, and including them breaks the tax number. So `is_taxable` is a per-entry flag rather than a property of the income kind, and gross income and taxable income are two separate totals on the FY summary. Same for PPF interest, which is real income that is exempt under s.10(11).

### TDS lives on the entry

Every income entry carries `tds_section` and `tds_amount`. Salary is s.192, professional fees s.194J at 10%, interest s.194A, bond coupons s.193, dividends s.194. They all credit against the same PAN in Form 26AS but reconcile against *different deductors*, so the section and the deductor's TAN have to survive on the row — that's what makes "does 26AS match what I logged" a query rather than an afternoon.

---

## 4G. Generated income schedules

This is the feature that removes most of the typing. **Log the instrument once; the income logs itself.**

A deposit or bond carries four fields — principal, rate, payout frequency, tenure — and those four generate every future interest payment as a dated row:

| Instrument | Frequency | Generates |
|---|---|---|
| Post Office MIS | Monthly | 12 rows a year, ₹2,775 each |
| Sovereign Gold Bond | Half-yearly | 2 rows a year at 2.5% of issue price |
| Corporate NCD | Quarterly | 4 rows a year at the coupon rate |
| Cumulative FD | On maturity | 1 row, the full interest |
| PPF | Annual, 31 March | 1 row, exempt |
| Savings accounts | Quarterly | 1 row per quarter, aggregated |

Payments exist first as **scheduled** projections and become **actual** entries on their date. That single state change is what lets the FY summary answer both "what have I earned" and "what will I earn" from one table — your remaining FY income stops being an estimate.

Three rules that stop this going wrong:

- **Accrual is not receipt.** A cumulative FD accrues interest every year but pays once at maturity. The schedule tracks both: accrual drives the tax view, receipt drives bank reconciliation. Conflating them is exactly how FD interest gets declared in the wrong year.
- **Version the rate.** Savings and PPF rates change. Store rate with an `effective_from` date so a change regenerates *future* payments without rewriting posted ones.
- **Reconcile, don't trust.** A generated payment is a prediction. When the bank credits a different amount, the actual wins and the variance is worth surfacing — that's usually TDS you didn't model.

---

## 4H. Balance history

Your sheet holds one balance per savings account, overwritten on each update, so the history doesn't exist. Make balances **append-only snapshots** instead:

```sql
account_snapshots (account_id, as_of DATE, balance NUMERIC, source, PRIMARY KEY (account_id, as_of))
```

An "update balances" action writes one row per account rather than editing a cell. Twelve monthly updates give you 108 rows across nine accounts and, with them, a shape: which accounts are working balances that oscillate, which are accumulating, and which are quietly draining.

### One column, two meanings

Your sheet's **Maintain Balance Level** is doing two different jobs and the app should split them:

- For operating accounts — Travel, Education, Daily Payments — it's a **floor**, a minimum the balance shouldn't fall below. Falling under it is a problem.
- For accumulation accounts — Long-term Savings at ₹5,00,000, UAE Remittance at ₹25,000 — it's a **target** you're working toward. Being under it is the normal state.

With one column and one comparison, a goal at 79% of target renders identically to an account that's overdrawn. An `account_purpose_type` enum of `OPERATING | ACCUMULATING` fixes it, and the accumulating ones become goals with a run-rate.

---

## 4I. Insurance

Insurance touches three parts of this app at once, which is the argument for putting it inside rather than in a folder:

- **Net worth** — most policies are not assets. Term cover has no value until it pays out and should never appear in a balance. But an endowment, money-back or ULIP policy has a **surrender value** that is a real asset, and it's the one most people forget to count. Model it like a physical asset: `is_investable = false`, valued from the annual surrender-value statement rather than guessed.
- **Calendar** — every premium is a dated outflow, and a lapsed motor policy isn't just uninsured, it's an offence to drive on. Premiums belong on the same calendar as FD maturities and advance-tax dates.
- **Tax** — life premiums drive 80C, health premiums drive 80D. Both are **old-regime only**; neither exists under the new regime, which is now the default.

### Schema

**`policies`** — `id, user_id, kind (TERM_LIFE|ENDOWMENT|ULIP|HEALTH|ACCIDENT|MOTOR|HOME), insurer, policy_no_enc, sum_assured, premium, premium_frequency, start_date, end_date, renewal_date, nominee_name, nominee_updated_on, deduction_section, linked_asset_id, surrender_value`.

**`policy_valuations`** — surrender value over time, for the policies that have one.

**`claims`** — `policy_id, date, amount_claimed, amount_settled, status`. Needed for the no-claim-bonus trade-off on motor: a small claim now costs NCB later, and that decision needs history.

### What it should compute

- **Cover adequacy** against conventions (10–15× income for term life), stated as a convention rather than advice — dependants, liabilities and years to retirement set the real number.
- **Employer vs owned cover, separately.** Group health ends the day the job does, usually with no portability worth relying on, and a replacement bought later costs more with every waiting period restarted. The number to plan around is the cover you own.
- **Cover per rupee of premium**, which makes the term-vs-endowment gap visible without editorialising.
- **Nominee status**, because a missing or stale nominee is the most common cause of a delayed claim and costs nothing to fix.
- **80C crowding.** PPF plus life premiums often fills most of the ₹1,50,000 cap before any ELSS is considered — worth seeing before, not after.
- **Motor IDV feeds the vehicle valuation** in §4C. One number, two uses: the insurer's assessment is both your premium basis and your asset mark.

*80C, 80D and their caps apply under the old regime only and change with each Budget. Treat every figure here as a working estimate to check with your CA.*

---

## 5. Backend architecture (Python)

```
app/
├── api/v1/            # FastAPI routers: holdings, transactions, analytics, accounts, goals
├── core/              # config, security, deps
├── db/                # SQLAlchemy 2.0 models, Alembic migrations
├── providers/         # PriceProvider implementations
│   ├── base.py        # Protocol + Quote dataclass
│   ├── yfinance_provider.py
│   ├── amfi_provider.py
│   ├── coingecko_provider.py
│   └── fx_provider.py
├── services/
│   ├── ledger.py      # transaction → lots, cost basis
│   ├── valuation.py   # positions → current value in INR
│   ├── analytics.py   # XIRR, TWRR, drawdown, drift
│   ├── tax.py         # FIFO matching, STCG/LTCG, harvesting
│   └── ingest/        # broker CSV mappers, CAS PDF parser
├── workers/           # Celery beat tasks: fetch prices, nightly snapshot, alerts
└── main.py
```

**Stack:** FastAPI · SQLAlchemy 2.0 (async) · Pydantic v2 · Alembic · Celery + Redis (or APScheduler if you'd rather not run a broker) · `scipy.optimize.brentq` for XIRR · `pandas` for the ingest mappers.

**Key endpoints:**
```
GET  /api/v1/networth                 # summary + day change + target progress
GET  /api/v1/holdings?category=       # positions with live valuation
GET  /api/v1/allocation               # actual vs target + drift + rebalance deltas
GET  /api/v1/analytics/xirr?scope=
GET  /api/v1/calendar/maturities?days=90
GET  /api/v1/tax/realised?fy=2026-27
POST /api/v1/transactions
POST /api/v1/import/{broker}
GET  /api/v1/stream                   # SSE push for price ticks
```

**Auth:** single-user, but build it properly — JWT with refresh rotation, argon2 password hash, TOTP 2FA. This app aggregates your entire financial life in one place; that concentration is exactly why it deserves better auth than a personal project usually gets.

**Deployment:** Docker Compose (api, worker, beat, postgres, redis, caddy). Run it on a VPS or a home box behind Tailscale rather than the open internet. Nightly `pg_dump` encrypted to object storage — and actually test a restore once.

---

## 6. Frontend architecture (React + TypeScript)

**Stack:** Vite · React 18 · TypeScript strict · TanStack Query (server state) · Zustand (UI state only) · React Router · Tailwind · Recharts or visx · `react-hook-form` + `zod`.

```
src/
├── api/          # generated client from OpenAPI + typed hooks
├── components/   # NetWorthHero, AllocationDonut, HoldingsTable, MaturityLadder,
│                 # AttentionRail, FreshnessBar, PrivacyToggle
├── features/     # dashboard, holdings, transactions, analytics, goals, accounts
├── lib/          # formatINR (lakh/crore), fx, dates (Indian FY)
└── routes/
```

**Type generation is not optional.** Run `openapi-typescript` against FastAPI's schema in CI. Hand-written API types drift from the backend within two weeks and you'll spend more time on that than on features.

### Formatting rules that matter for an Indian app

- **Lakh/crore grouping**: `₹19,96,075` — use `Intl.NumberFormat('en-IN')`, don't hand-roll it.
- **Compact mode** for tiles: `₹19.96L`, `₹1.2Cr`.
- **Financial year** Apr–Mar everywhere in tax and annual views; calendar year nowhere.
- **Gain/loss colour**: green up / red down is the Indian and US convention (inverted from Japan/China) — fine here, but never encode gain/loss by colour *alone*: always pair with a `+`/`−` sign and an arrow, so it survives colour-blindness and greyscale printing.
- **Currency badges** on every US/AED row showing native amount on hover, INR as the primary figure.

### UI principles

1. **Freshness is part of the data.** Every price shows its age. A stale number in a finance app is worse than a missing one, because you'll act on it.
2. **Live vs derived vs manual** get three distinct visual treatments — a pulsing dot for live crypto, a date stamp for daily NAV, a pencil for manually maintained values. Your Dubai holdings and savings balances are manual; the UI must not let them masquerade as live.
3. **Privacy blur** as a one-key toggle. You'll open this on a train.
4. **Dark by default**, light available. Both must be first-class — you'll use this at 11pm and at noon.
5. **Mobile is a real target**, not a courtesy. Checking net worth is a phone activity; entering transactions is a desktop one. Design the dashboard mobile-first and let the transaction forms be desktop-heavy.

---

## 7. Build order

| Phase | Scope | Why this order |
|---|---|---|
| **0** | Schema + Alembic + auth + Docker Compose + **ISIN validator and `uid` scheme** | Everything else sits on the ledger, and the ledger sits on instrument identity. Retrofitting a primary key after import is the one migration you really don't want. |
| **1** | Manual CRUD for accounts/transactions + net worth summary | You can already import your sheet and have parity — a working product on day ~10. |
| **2** | Price providers: AMFI, then yfinance, then CoinGecko, then FX | AMFI first: no key, no rate limit, easiest win, and MFs are where NAV lookup saves you the most typing. |
| **3** | Dashboard: allocation vs target, drift, rebalance, attention rail | The features that made you want to leave the sheet. |
| **4** | Analytics: XIRR, TWRR, benchmark, drawdown | Needs a few weeks of snapshot history to be meaningful, so it lands naturally here. |
| **5** | Ingest: broker CSV mappers, CAS PDF parser | Highest effort per feature; do it once the model is stable. |
| **6** | Physical assets, insurance, obligations calendar | Small schema, immediate payoff: renewal dates are the ones you actually miss, and insurance premiums join the same calendar. |
| **7** | Balance snapshots + category detail views | Snapshots must start early — history you didn't record can't be backfilled. Start writing them in phase 1 even if the charts land here. |
| **8** | Income mode: log, generated schedules, TDS watch, advance tax, Schedule FA | Needs a full FY of ledger data to project well, so it lands last — but the 31 Dec foreign snapshot should run before your first December. |
| **9** | Alerts, PWA, polish | |

**Do phase 1 as a real migration of your actual sheet.** Ten categories, ~60 rows. If the model can't hold your existing data cleanly, you'll find out in week two rather than month three.

---

## 8. Honest risks

- **Yahoo is unofficial and unstable.** `yfinance` breaks a few times a year when Yahoo changes its endpoints. The provider abstraction is your insurance; pin the version and expect to bump it.
- **Scraping NSE directly gets you blocked.** Their site is aggressive about cookies and user-agents. Prefer Yahoo's aggregation over hitting `nseindia.com` yourself.
- **Dubai/DFM free data barely exists.** Plan for manual entry with a "last updated" nudge rather than promising yourself you'll find an API.
- **Fractional quantities everywhere.** Your DriveWealth positions go to 8 decimals and BTC to 7. `NUMERIC`, never `FLOAT`, end to end — including in the TypeScript layer, where you should carry these as strings and format at the edge rather than through JS numbers.
- **Scope.** The maturity ladder and allocation drift are what make this better than the sheet. Ship those before benchmark comparison and tax harvesting, however interesting those are to build.

---

*Rates, tax rules, and API limits cited here were current as of September 2026 and should be re-verified before you rely on them. This is a design document, not financial or tax advice.*
