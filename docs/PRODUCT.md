# Super Money — Product Specification

Every screen, what it holds, and what it does when there's nothing to show.
Read with `DESIGN.md` (how it looks) and `FRONTEND_STRUCTURE.md` (where the code lives).

---

## 1. What this is

A single-user personal net worth and income tracker for someone whose money is spread across Indian banks, brokers, government schemes, two foreign markets and a crypto exchange — and who currently keeps all of it in a Google Sheet.

It replaces a workbook with ten asset categories, an Invested vs Target column pair per category, and one detail sheet per category. That mental model is kept intact. What's added is everything a spreadsheet structurally cannot do:

| The sheet | Super Money |
|---|---|
| Stores invested amount; no current value anywhere | Live prices → current value, unrealised P&L, day change, XIRR |
| "Updated on 8 Feb 2025" | Scheduled fetchers; every number carries a source and an age |
| Three currencies converted by hand | Native currency per position, INR computed at a dated FX rate |
| Maturity dates as inert text on four different pages | One calendar: what matures when, what renews when, what tax is due when |
| Balance is one cell, overwritten | Balance is an append-only series you can plot |
| Summary and detail can silently disagree | Totals are derived from a ledger; disagreement is unrepresentable |

**Not a goal:** multi-user, advisor mode, order placement, robo-advice, or anything that recommends a trade. It records, computes and reminds. It doesn't advise.

---

## 2. Principles

1. **The transaction ledger is the only source of truth.** Holdings, cost basis and category totals are derived. If you're adding a `current_value` column, the spreadsheet habit is creeping back.
2. **Say how fresh a number is, always.** Delayed, end-of-day and hand-typed are three different things and must look different.
3. **Depreciating and protective assets stay out of the allocation maths.** A car in the rebalancing denominator distorts every other sleeve.
4. **Log once, derive forever.** Record a bond's rate and frequency and its whole coupon schedule generates itself.
5. **Tax is a planning surface, not a filing.** It estimates and reminds; it never claims to be a return.

---

## 3. Two modes

The app answers two different questions and they want different furniture.

| | **Net worth mode** | **Income mode** |
|---|---|---|
| Question | What do I own, and is it allocated as intended? | What did I earn this FY, and what tax is already paid? |
| Time axis | As at a moment | Accumulated within Apr–Mar |
| Tabs | Overview · Holdings · Brokers · Assets · Insurance · Balances · Calendar | FY summary · Income log · Auto-schedules · TDS & tax |
| Rail | Categories · Physical assets · Protection · Liabilities | Income kinds · Tax paid |
| Default blur | off | **on** |

The mode is the first URL segment, so it survives refresh and is linkable.

---

## 4. Persistent chrome

**Header** — mode switch, tab strip, spacer, blur toggle, theme toggle.

**Left rail** — grouped, clickable, each entry showing a colour swatch, label and current value. Every entry opens a category detail view. Below `lg` it collapses into a sheet.

**Freshness bar** — one line under the header on data screens: which source last updated when, plus the FX rates in use. Reads like `Crypto · live, 14s ago · NSE & NASDAQ · 15-min delayed, 15:24 IST · AMFI NAV · 29 Aug close · Savings, FDs, DFM · manual, 6 days ago · USD ₹88.42 · AED ₹24.07`.

---

## 5. Net worth mode

### 5.1 Overview

The landing screen. Answers "where do I stand" in one viewport.

**Hero card**, two columns:
- Left: *Investable net worth* as the headline figure. Chips for day change, all-time change, portfolio XIRR. A row of Have / Owe / Invested / Total-including-assets. A one-line note explaining that physical and protection assets are excluded from the targets below. Target progress bar with the amount remaining and a projected date at current run-rate.
- Right: 12-month net worth area chart with labelled y-ticks and an emphasised endpoint.

**Allocation drift** (primary column) — one row per category: actual weight as a filled bar, target as a brass tick, signed drift chip, sorted by absolute drift. Footer states the total rupees a full rebalance would move.

**Needs attention** (secondary column) — the rail of things a spreadsheet can't surface. Each item is a badge, a headline and one sentence with the number in it:
- Instruments maturing within 90 days, with days remaining
- Savings accounts below their floor, with the shortfall
- Credit utilisation above 30%
- Dormant accounts
- PPF FY contribution window
- The single largest allocation gap

**Category performance** (full width) — invested, current, gain, return, day change, XIRR and weight per category.

### 5.2 Holdings

Every priced position in one table, grouped by asset class with a group header naming the source and its latency. Columns: instrument (ticker + name + freshness mark), ISIN, broker, quantity, average cost, price, INR value, P&L, %, day change. Native currency shown muted beside foreign prices.

Stat tiles: positions, market value, unrealised, day change, currencies.

Unresolved ISINs render as a `resolve` button rather than a blank cell.

### 5.3 Brokers

The same positions pivoted by custodian. Table of platform, type, depository reference, position count, invested, current, P&L, share.

**Split positions** — instruments held at more than one broker, showing each leg and the blended average cost. This is the number the sheet cannot produce.

**Identifier health** — how many ISINs are on file and valid, how many are missing, how many instruments legitimately can't have one.

**Reconciliation** — ledger totals against the old sheet's summary page, by category, with the ratio. Exists to make import discrepancies visible rather than inherited.

### 5.4 Assets

Physical assets: vehicles and jewellery. Table of asset, registration, acquired, age, valuation method, paid, value now, change.

**Depreciation curve** — the IRDAI slab as bands, with each vehicle marked in its current band.

**How these get valued** — the notes panel explaining that the insurance renewal's IDV is a free annual valuation, that the slab runs out at five years, and that registration expires before the vehicle does.

Explicitly outside the allocation targets, and the UI says so rather than leaving a gap.

### 5.5 Insurance

Cover in force against rule-of-thumb benchmarks, presented as conventions rather than advice.

Policy table: policy, type, insurer, cover, annual premium, renewal date, nominee status, surrender value, deduction section.

Premium calendar — every renewal in the next 12 months, on the same clock as maturities.

80C / 80D headroom, with the old-regime-only caveat stated in the panel rather than a footnote.

Notes cover the three things people miss: employer group cover ends with the job; endowment costs far more per rupee of cover than term; a missing nominee delays a claim.

### 5.6 Balances

**Total savings balance** — 12 months of monthly snapshots as a stacked band chart, split into the dominant account and everything else, with a total line on top. A "Record today's balances" action appends a new snapshot per account.

**By account** — sparkline per account, balance a year ago, now, change, target/floor, status.

Status is where the model matters: a **floor** for operating accounts (below it is a problem) and a **target** for accumulating accounts (below it is normal). Same column in the sheet, opposite meanings.

### 5.7 Calendar

**Money in** — the maturity ladder. Bar length is time to maturity; label is the instrument; right column is the amount landing and its terms.

**Money out** — insurance renewals, PUC, servicing, advance tax instalments, on the same 12-month clock.

Axis ticks sit at their true positions on the time scale.

---

## 6. Income mode

### 6.1 FY summary

Header: financial year selector (current plus prior years), gross income logged, net of TDS, and a year-elapsed bar with a projected landing figure.

Stat tiles: gross logged, taxable, TDS deducted, auto-posted, advance tax paid.

**Income by kind** and **month by month** bar charts side by side.

Notes explain what the year looks like — how much logging was automatic, that professional income carries its own TDS section, that reimbursements are logged but not taxed.

### 6.2 Income log

The ledger. Newest first. Columns: date, source, kind, payer, **origin**, gross, TDS, net, taxable.

`origin` is `auto` or `manual` and is the most important column. Salary, reimbursements and professional fees are logged by hand. Interest, coupons and dividends post themselves from instruments already in the portfolio. Without the tag you eventually hand-enter a coupon for a bond that already posted it, and nothing catches a duplicate that looks legitimate on both sides.

`+ Log income` opens a dialog: kind, payer, gross, TDS section and amount, date, taxable flag, note.

### 6.3 Auto-schedules

The feature that removes most of the typing. An instrument's principal, rate, payout frequency and tenure generate every future payment as a dated row.

| Instrument | Frequency | Generates |
|---|---|---|
| Post Office MIS | Monthly | 12 rows/year |
| Sovereign Gold Bond | Half-yearly | 2 rows/year at 2.5% of issue price |
| Corporate NCD | Quarterly | 4 rows/year |
| Cumulative FD | On maturity | 1 row |
| PPF | Annual, 31 March | 1 row, exempt |
| Savings accounts | Quarterly | 1 aggregated row |

Table: instrument, basis, rate, frequency, per payment, posted this FY, next due, remaining this FY. Then a payment calendar of every scheduled credit to 31 March, taxable and exempt distinguished.

Three rules stated in the notes panel: accrual is not receipt; rates need an effective-from date; a generated payment is a prediction, and the bank's actual wins.

### 6.4 TDS & tax

- Income sources with section, projected FY amount, treatment, TDS threshold and TDS so far.
- Non-salary income breakdown chart.
- **Advance tax ladder** — 15 Jun / Sep / Dec / Mar at cumulative 15/45/75/100%, with the ₹10,000 threshold stated.
- **Foreign asset disclosure** — Schedule FA runs on the calendar year while everything else is Apr–Mar; it isn't value-gated; Form 67 must precede the ITR or the credit is forfeited; foreign assets mean ITR-2.
- **Document calendar** — Form 16, 26AS, AIS/TIS, interest certificates, broker P&L, Form 67, Schedule FA, ITR — each with period, source, availability or due date, status, and what it's for.
- **Salary handling** panel — encrypt at the column, keep income out of every provider call, default blur on.

---

## 7. Category detail views

Every rail entry opens one. Same skeleton, different columns:

**Header** — swatch, title, subtitle, current value, gain chip, and (only where the category has a target) a weight-vs-target bar with the drift in pp and rupees.

**Stat tiles → spread charts → detail table → observations.**

| Category | Distinctive columns | Spreads |
|---|---|---|
| Savings | purpose, branch, holder, status, balance, floor/target, gap | by institution |
| Deposits | type, booked via, opened, matures, status, principal, maturity value | by institution, by instrument type |
| Bonds & SGB | issuer, scheme, ISIN, units, held via, demat, matures, type | by bond type |
| PPF | institution, account, branch, opened, matures, balance | — |
| Mutual funds | fund house, scheme, category, folio, invested, current, gain | by scheme category |
| Indian stocks | ISIN, broker, qty, avg cost, price, value, P&L | position sizes |
| US stocks | ISIN, qty (8dp), cost $, price $, value ₹, P&L | position sizes in USD |
| Dubai stocks | ISIN, exchange, qty, cost dh, price dh, value ₹ | — |
| Crypto | synthetic identifier, platform, qty (8dp), cost, price, value | — |
| Others | item, type, value | — |
| Vehicles | registration, acquired, age, method, paid, value now, change | — |
| Jewellery | acquired, weight, method, paid, value now, change | — |
| Life / Health / Motor | insurer, type, cover, premium, renewal, nominee, surrender value | — |
| Credit cards | card, variant, status, limit, utilised, available, utilisation % | limit used vs available |

**Observations panel** — three or four findings derived from the rows, each a badge, a headline and one sentence. These are computed, not written: "seven of eight deposits have matured", "four index funds tracking two nearly identical indices", "86% of the balance is in one account".

---

## 8. States

| State | Behaviour |
|---|---|
| Loading | `Skeleton` at final row height. No layout shift, no spinner over a whole page. |
| Empty category | Explain what would go here and offer the action that fills it. "Others" shows its unfunded target and candidates worth recording. |
| No transactions yet | The import path, not a blank table: broker CSV, CAS upload, manual entry. |
| Stale price | Number renders with its freshness mark plus an explicit age. Never silently current. |
| Provider down | Banner naming the source and its last success, with retry. Other sources keep working. |
| Missing ISIN | `resolve` button in the cell, not an empty cell. |
| Foreign price unavailable | Manual mark and a nudge showing how long since the last update. |
| Blur on | Every `data-blurable` value blurred; layout unchanged so nothing reflows. |

---

## 9. Interaction model

- Rail click → category detail. Tab click → clears rail selection.
- Mode switch → swaps tab strip and rail, returns to that mode's last tab.
- Tables sort on any numeric column; filter by broker or account where relevant.
- Blur is a one-key toggle. Theme follows the system unless explicitly set.
- Every action that changes data confirms with a toast naming what changed.
- Everything meaningful is visible on load. Nothing waits on scroll.

---

## 10. Disclaimers the product carries

Rendered in the UI, not just in these docs:

- Tax figures are estimates on rules that change every Budget. Check with a CA.
- Cover adequacy benchmarks are conventions, not advice.
- Free price sources are delayed; only crypto is genuinely live.
- Nothing here is a recommendation to buy, sell or hold.
