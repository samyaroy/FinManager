# Super Money

Personal net worth and income tracker for a portfolio spread across Indian banks, brokers, government schemes, US and Dubai equities, and crypto. Replaces a Google Sheet with a ledger-backed app that knows what things are worth today, when they mature, and what tax is already paid.

**React 18 · TypeScript · Vite · Tailwind v4 · shadcn/ui · FastAPI · PostgreSQL 16**

---

## Documentation

| Document | What's in it |
|---|---|
| [`PRODUCT.md`](./docs/PRODUCT.md) | Every screen, its contents, and its empty/loading/error states |
| [`DESIGN.md`](./docs/DESIGN.md) | Design tokens, shadcn setup, component mapping, custom components |
| [`FRONTEND_STRUCTURE.md`](./docs/FRONTEND_STRUCTURE.md) | Frontend file tree and the types that hold it together |
| [`DATABASE.md`](./docs/DATABASE.md) | Schema design, the constraints that encode business rules, and how they were verified |
| [`ERD.md`](./docs/ERD.md) | Entity relationship diagrams, generated from the live catalog |
| [`SPEC.md`](./docs/SPEC.md) | Data model, price providers, income schedules, tax rules, build order |
| [`CLAUDE.md`](./CLAUDE.md) | Project instructions Claude Code loads automatically — invariants, gotchas, conventions |

Together these are enough to rebuild the app from nothing.

---

## What is built

| Layer | State |
|---|---|
| **Frontend** | Complete against a fixture layer — every screen in `docs/PRODUCT.md`, 83 tests, builds clean |
| **Database** | Complete — 7 migrations, 40 tables, 122 CHECK constraints, 50/50 constraint tests |
| **Backend** | Not started. `backend/` holds the database layer only |

The frontend runs standalone today: it reads `src/api/fixtures/`, so you can
see every screen without a server. Wiring it to a real API is the next step
after the backend exists.

---

## Quick start

**Prerequisites:** Node 20+, Python 3.12+, Docker.

```bash
git clone https://github.com/samyaroy/FinManager && cd FinManager

# Frontend — runs on fixtures, no backend needed
cd frontend && npm ci && npm run dev     # http://localhost:5173

# Database
pip install -r backend/requirements.txt
make db-up          # Postgres + Redis
make db-migrate     # alembic upgrade head
make db-test        # 50 constraint tests on a scratch database
```

`make help` lists every task.

---

## Environment

```bash
# backend/.env
DATABASE_URL=postgresql+asyncpg://supermoney:localdev@localhost:5432/supermoney
REDIS_URL=redis://localhost:6379/0
JWT_SECRET=                    # openssl rand -hex 32
PGCRYPTO_KEY=                  # openssl rand -hex 32 — encrypts IFSC, CIF, folio, income
COINGECKO_DEMO_KEY=            # free tier: 30 req/min, get one
BASE_CURRENCY=INR
MARKET_TZ=Asia/Kolkata

# frontend/.env
VITE_API_URL=http://localhost:8000
```

`PGCRYPTO_KEY` is not optional. It encrypts identifiers and income at rest. Lose it and those columns are unrecoverable — back it up somewhere that isn't this repo.

---

## Scripts

### Frontend (`frontend/`)

```bash
npm run dev          # Vite dev server
npm run build        # tsc --noEmit && vite build
npm run gen:api      # regenerate src/api/schema.d.ts from the running API
npm run check:api    # regenerate and fail on diff — runs in CI
npm run lint         # eslint + prettier
npm run test         # vitest
npm run test:e2e     # playwright
```

### Backend (`backend/`)

Only the database layer exists today, so only the migration commands run:

```bash
cd backend
DATABASE_URL=... alembic upgrade head    # apply every migration
DATABASE_URL=... alembic downgrade -1    # roll back one revision
```

`alembic revision --autogenerate` is deliberately not used — see
[`backend/README.md`](./backend/README.md). The FastAPI, Celery and pytest
commands arrive with the application code.

---

## Repository layout

```
FinManager/
├── backend/                # the database layer today; the API lands here
│   ├── db/
│   │   ├── schema/         # reviewed DDL, one file per module, plus down/
│   │   └── tests/          # 900_constraints.sql — 50 refusals
│   ├── migrations/         # Alembic, one revision per schema file
│   ├── alembic.ini
│   └── requirements.txt
├── frontend/               # React app — see docs/FRONTEND_STRUCTURE.md
├── docs/                   # PRODUCT · DESIGN · FRONTEND_STRUCTURE
│                           # DATABASE · ERD · SPEC
├── .github/workflows/      # database.yml — migrate, round trip, constraints
├── docker-compose.yml      # Postgres 16 + Redis
├── Makefile                # make help
└── CLAUDE.md               # project instructions, loaded automatically
```

When the API is written it goes under `backend/app/` — routers in `app/api/v1/`,
`PriceProvider` implementations in `app/providers/`, ledger and valuation in
`app/services/`, scheduled fetchers in `app/workers/`. `docs/SPEC.md` §5 has the
full layout.

---

## Market data

| Asset | Source | Cadence | Reality |
|---|---|---|---|
| Indian equities | yfinance (`RELIANCE.NS`) | 60s in market hours | ~15 min delayed |
| Mutual funds | AMFI via `api.mfapi.in` | Daily, ~21:05 IST | End-of-day NAV by design |
| US equities | yfinance | 60s in US hours | ~15 min delayed |
| Crypto | CoinGecko | 60s | Genuinely live |
| FX (USD, AED → INR) | Frankfurter / ECB | Daily | Reference rates |
| Gold (for SGB) | Yahoo `GC=F` | Daily | |
| Dubai (DFM/ADX) | — | Manual | No usable free feed |

Every source implements one `PriceProvider` protocol with an ordered fallback chain, so swapping in a broker API later (Kite, Upstox) is one new class and a config row. Polling respects NSE hours and an exchange holiday table, batches symbols rather than fanning out per holding, and records failures in `provider_health` so the UI can say *"NSE prices last updated 40 min ago"* instead of quietly showing stale numbers as current.

---

## Common tasks

### Add a shadcn component

```bash
cd frontend && npx shadcn@latest add <component>
```

Lands in `src/ui/primitives/` per the aliases in `components.json`. Don't edit generated primitives directly — wrap them in `src/ui/` if you need app-specific behaviour.

### Add an asset category

Categories are config, not pages. One file plus one line:

```ts
// src/domain/categories/gold-etf.ts
export const goldEtf: CategoryView<GoldEtfRow> = {
  key: "gold-etf",
  title: "Gold ETF",
  group: "investable",
  accent: "cat-bonds",
  useData: () => useHoldings("gold-etf"),
  stats: [...],
  spreads: [...],
  columns: [...],
  allocation: { targeted: true, targetPct: 2.0 },
};

// src/domain/categories/registry.ts
export const REGISTRY = { ...existing, "gold-etf": goldEtf };
```

No new route, no new component. `CategoryPage` renders all of them.

### Add a price provider

Implement `get_quotes(symbols) -> dict[str, Quote]` in `backend/app/providers/`, register it for an asset class, add the mapping rows to `instrument_identifiers`. Nothing else moves.

---

## Testing

```
frontend/src/money/__tests__/    # exhaustive — this is where bugs cost the most
frontend/src/domain/__tests__/   # ISIN check digit, FY boundaries, drift maths
frontend/tests/e2e/              # Playwright: mode switch, drill-down, log income
backend/db/tests/                # 50 constraint refusals, run by `make db-test`
backend/tests/                   # ledger → lots, XIRR, schedules, tax (with the API)
```

Three things to test before anything else, because each has a wrong answer that looks plausible: rupee formatting (`₹19,96,075`, `₹19.96L`, `₹1.2Cr`), financial-year boundaries (31 March vs 1 April, plus the calendar-year path for Schedule FA), and the ISIN check digit.

---

## Security

This app aggregates an entire financial life in one place. That concentration is the reason it deserves better handling than a personal project usually gets.

- **Never store a CVV.** Not encrypted, not hashed, not at all. Cards keep last-4 only.
- Account numbers, IFSC, CIF, folio, BO ID, engine and chassis numbers are encrypted at rest with `pgcrypto`. Only last-4 is stored in the clear.
- Income and TDS columns are encrypted at the column, with the key held outside the database.
- **Income never enters a provider call signature.** Every other number gets sent outward to look something up; income has nothing to look up. Make that structural so it can't leak when someone adds a source later.
- JWT with refresh rotation, argon2 password hashing, TOTP 2FA.
- Run it behind Tailscale or on a private network, not the open internet.
- Nightly `pg_dump`, encrypted, to object storage — and actually test a restore.

---

## Disclaimer

Tax figures are estimates based on rules that change with every Budget; check them with a CA before acting. Cover-adequacy benchmarks are conventions, not advice. Free price sources are delayed — only crypto is genuinely live. Nothing this app produces is a recommendation to buy, sell or hold anything.
