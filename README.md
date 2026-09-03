# Super Money

Personal net worth and income tracker for a portfolio spread across Indian banks, brokers, government schemes, US and Dubai equities, and crypto. Replaces a Google Sheet with a ledger-backed app that knows what things are worth today, when they mature, and what tax is already paid.

**React 18 · TypeScript · Vite · Tailwind v4 · shadcn/ui · FastAPI · PostgreSQL 16**

---

## Documentation

| Document | What's in it |
|---|---|
| [`STARTUP.md`](./docs/STARTUP.md) | Exact commands to run the frontend, database services, migrations, and checks |
| [`BACKEND.md`](./docs/BACKEND.md) | Fixed FastAPI behavior and frontend/API contract |
| [`BACKEND_PLAN.md`](./docs/BACKEND_PLAN.md) | Backend delivery phases, acceptance criteria, and verification matrix |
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
| **Frontend** | Complete against fixtures and the HTTP API — every screen in `docs/PRODUCT.md`, 85 tests, builds clean |
| **Database** | Complete — 7 migrations, 40 tables, 122 CHECK constraints, 50/50 constraint tests |
| **Backend** | FastAPI implemented — auth/RLS, reads and writes, FIFO ledger, providers/jobs, analytics/tax, imports, SSE, and demo seed |

The frontend still runs standalone from `src/api/fixtures/`, or it can use the
FastAPI service by setting `VITE_API_URL=http://localhost:8000`.

---

## Quick start

**Prerequisite for the runnable app:** Node `20.19+` or `22.12+`.

```bash
git clone https://github.com/samyaroy/FinManager && cd FinManager

# Frontend — runs on fixtures, no backend needed
cd frontend && npm ci && npm run dev     # http://localhost:5173
```

Leave `VITE_API_URL` unset for fixture mode. For the complete system, use:

```bash
./start.sh
```

Database development additionally requires Python 3.12+, Docker Compose v2,
and `make`:

```bash
# From the repository root, with frontend dependencies already installed
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r backend/requirements.txt

# Database
make db-up          # Postgres + Redis
make db-migrate     # alembic upgrade head
make db-app-role    # provision the non-superuser API role
make db-test        # 50 constraint tests on a scratch database
```

`make help` lists every task. See the complete [local startup
guide](./docs/STARTUP.md) for prerequisites, first-run setup, shutdown, custom
database URLs, authentication, and verification commands.

---

## Environment

The implemented database migration layer accepts either the Makefile variable
`DB_URL` or, when calling Alembic directly, the process variable
`DATABASE_URL`:

```bash
make db-migrate DB_URL=postgresql+psycopg://supermoney:localdev@localhost:5432/supermoney

cd backend
DATABASE_URL=postgresql+psycopg://supermoney:localdev@localhost:5432/supermoney \
  alembic upgrade head
```

The frontend uses fixtures when `VITE_API_URL` is unset. FastAPI consumes:

```bash
DATABASE_URL=postgresql+psycopg://supermoney_app:localapp@localhost:5432/supermoney
REDIS_URL=redis://localhost:6379/0
JWT_SECRET=                    # openssl rand -hex 32
PGCRYPTO_KEY=                  # openssl rand -hex 32 — encrypts IFSC, CIF, folio, income
COINGECKO_DEMO_KEY=            # free tier: 30 req/min, get one
BASE_CURRENCY=INR
MARKET_TZ=Asia/Kolkata
DEMO_AUTH_BYPASS=false         # local-only; rejected in production
SCHEDULER_ENABLED=false

VITE_API_URL=http://localhost:8000
```

`PGCRYPTO_KEY` encrypts identifiers and income at rest; losing it makes those
columns unrecoverable, so back it up somewhere outside this repository.

---

## Scripts

### Frontend (`frontend/`)

```bash
npm run dev          # Vite dev server
npm run build        # tsc --noEmit && vite build
npm run gen:api      # regenerate src/api/schema.d.ts from the running API
npm run check:api    # regenerate and fail on diff — runs in CI
npm run lint         # oxlint
npm run test         # vitest
npm run test:e2e     # placeholder; Playwright/specs are not installed yet
```

### Backend (`backend/`)

```bash
cd backend
uvicorn app.main:app --reload --port 8000
pytest -q
DATABASE_URL=... alembic upgrade head    # apply every migration
DATABASE_URL=... alembic downgrade -1    # roll back one revision
```

`alembic revision --autogenerate` is deliberately not used — see
[`backend/README.md`](./backend/README.md). Scheduled work uses APScheduler in
the API lifespan rather than a separate Celery process.

---

## Repository layout

```
FinManager/
├── backend/                # FastAPI application and database layer
│   ├── app/                # routes, services, providers, workers, seed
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

FastAPI routers live in `app/api/v1/`, providers in `app/providers/`, ledger
and valuation code in `app/services/`, and scheduled fetchers in
`app/workers/`. `docs/SPEC.md` §5 has the full layout.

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

Every source implements one `PriceProvider` protocol with an ordered fallback
registry, so a broker API can be added without changing the portfolio service.
Polling respects weekday exchange hours and batches symbols rather than
fanning out per holding. The current schema has no exchange-holiday table, so
holiday closures remain a follow-up. Failures are recorded in
`provider_health`, allowing the UI to show stale-source context.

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
