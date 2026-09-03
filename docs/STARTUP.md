# Starting Super Money locally

Super Money has two useful local modes:

1. **Frontend only** — instant UI using bundled fixtures; no database or API.
2. **Full system** — React → FastAPI → PostgreSQL, with Redis-backed refresh
   tokens, scheduled price jobs, and optional deterministic demo data.

## Runtime map

| Component | Address | Purpose |
|---|---|---|
| React/Vite | <http://localhost:5173> | Browser application |
| FastAPI | <http://localhost:8000> | JSON API, auth, ledger, analytics, imports, SSE |
| OpenAPI | <http://localhost:8000/docs> | Interactive route documentation |
| PostgreSQL 16 | `localhost:5432` | Ledger and all durable application data |
| Redis 7 | `localhost:6379` | Refresh-token rotation and revocation |
| APScheduler | inside FastAPI | Quotes, generated payments, nightly snapshots |

## Prerequisites

- Node.js `20.19+` or `22.12+` and npm
- Python 3.12+
- Docker with Compose v2
- `make`
- Optional: `psql` for `make db-shell`, `make db-reset`, and `make db-test`

Check them with:

```bash
node --version
npm --version
python3 --version
docker --version
docker compose version
make --version
```

## One-command full-system start

From a fresh clone, run:

```bash
git clone https://github.com/samyaroy/FinManager.git
cd FinManager
./start.sh
```

The root [`start.sh`](../start.sh) script:

1. checks Docker, Compose v2, Node, npm, and Make;
2. runs `npm ci` if frontend dependencies are absent;
3. starts PostgreSQL and Redis;
4. builds FastAPI, applies all migrations, and provisions the RLS-safe runtime role;
5. starts FastAPI and loads deterministic demo data;
6. runs Vite with `VITE_API_URL=http://localhost:8000`.

Open <http://localhost:5173>. Stop Vite with `Ctrl-C`, then stop the API and
infrastructure with:

```bash
make api-down
```

Database data remains in the Docker `pgdata` volume between runs.

## Fastest start: frontend fixtures

This mode is intentionally independent of the backend.

```bash
git clone https://github.com/samyaroy/FinManager.git
cd FinManager/frontend
npm ci
unset VITE_API_URL
npm run dev
```

Open <http://localhost:5173>. With `VITE_API_URL` unset,
`frontend/src/api/client.ts` serves every query from `src/api/fixtures/`.
Writes are simulated; adding a savings account is also reflected in the
in-memory fixture list until the page is reloaded.

## Full system with Docker

From a fresh clone:

```bash
git clone https://github.com/samyaroy/FinManager.git
cd FinManager

cd frontend
npm ci
cd ..

make api-up
make seed-demo-docker
```

`make api-up` performs these operations in order:

1. starts PostgreSQL and Redis and waits for PostgreSQL readiness;
2. builds the FastAPI image;
3. runs `alembic upgrade head` in a one-shot API container;
4. provisions the non-superuser `supermoney_app` runtime role;
5. starts FastAPI on port 8000.

Create `frontend/.env.local` with:

```dotenv
VITE_API_URL=http://localhost:8000
```

Then start Vite in a second terminal:

```bash
make frontend-dev
```

Open <http://localhost:5173>. The Compose API enables `DEMO_AUTH_BYPASS` only
for its local environment, so the current frontend—which does not yet contain
a login screen—can read the seeded `demo@supermoney.local` user. Never enable
that switch outside local development.

Useful checks:

```bash
curl http://localhost:8000/health
curl http://localhost:8000/ready
curl http://localhost:8000/openapi.json
docker compose ps
docker compose logs -f api
```

Stop the stack with:

```bash
make api-down
```

This preserves PostgreSQL data in the `pgdata` volume. Running
`docker compose down --volumes` also deletes that data, so use it only when a
blank database is intentional.

## Full system with host Python

Use this when you want Uvicorn reloads while editing backend code.

### One-time setup

```bash
cd FinManager
python3 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -r backend/requirements.txt

cd frontend
npm ci
cd ..

cp backend/.env.example backend/.env
```

For local UI development, edit `backend/.env` and set:

```dotenv
DEMO_AUTH_BYPASS=true
SCHEDULER_ENABLED=true
```

The example secrets are local placeholders. Generate distinct real values
before any non-local deployment:

```bash
openssl rand -hex 32
openssl rand -hex 32
```

Start infrastructure and prepare data:

```bash
source .venv/bin/activate
make db-up
make db-migrate
make db-app-role
make seed-demo
```

Start FastAPI in one terminal:

```bash
source .venv/bin/activate
make backend-dev
```

Start the frontend in another after creating `frontend/.env.local`:

```dotenv
VITE_API_URL=http://localhost:8000
```

```bash
make frontend-dev
```

The demo seed is deterministic and safe to run repeatedly. Its direct API
credentials are:

```text
email: demo@supermoney.local
password: demo-change-me
```

The browser does not need those credentials while the local-only bypass is on.

### Custom database URLs

Migrations use the owning/admin connection supplied as the Make variable
`DB_URL`; FastAPI uses `DATABASE_URL` from `backend/.env`. Keep those roles
separate so the runtime connection cannot bypass RLS:

```bash
make db-migrate \
  DB_URL='postgresql+psycopg://schema_owner:password@host:5432/supermoney'

cd backend
DATABASE_URL='postgresql+psycopg://app_user:password@host:5432/supermoney' \
  uvicorn app.main:app --port 8000
```

`make db-app-role` provisions the fixed local Docker role only. Provision the
equivalent non-owner, non-superuser role through your database platform in
other environments and grant it table/sequence/function access.

## Adding a savings account

In the browser, open **Net Worth → Balances** and choose **Add savings
account**. Enter the bank, a nickname, optional account number and IFSC,
holder, purpose, optional floor/target, and the current balance. The API writes
the account and its first append-only balance snapshot in one transaction.
Full account numbers and IFSC values are encrypted with `PGCRYPTO_KEY`; the UI
only receives display-safe account information.

The equivalent API call is:

```bash
curl -X POST http://localhost:8000/v1/accounts \
  -H 'Content-Type: application/json' \
  -d '{
    "institution": "HDFC Bank",
    "nickname": "Emergency fund",
    "accountNumber": "123456789012",
    "ifsc": "HDFC0001234",
    "branch": "Salt Lake",
    "holder": "first",
    "purpose": "Six months of expenses",
    "thresholdMode": "target",
    "threshold": "500000",
    "openingBalance": "125000.50",
    "openedOn": "2026-09-03",
    "balanceAsOf": "2026-09-03"
  }'
```

That anonymous request works only when local demo bypass is enabled. With
normal authentication, also pass `Authorization: Bearer <access-token>`.

## Authentication without demo bypass

Seed the demo user, leave `DEMO_AUTH_BYPASS=false`, and sign in:

```bash
curl -i -c cookies.txt -X POST http://localhost:8000/v1/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"demo@supermoney.local","password":"demo-change-me"}'
```

Use the returned `accessToken` as a bearer token. The refresh token is an
HttpOnly cookie and rotates on every successful refresh:

```bash
curl -b cookies.txt -c cookies.txt -X POST http://localhost:8000/v1/auth/refresh
```

## Verification commands

Backend unit and API contract checks:

```bash
source .venv/bin/activate
make backend-test
(cd backend && ruff check app tests)
(cd backend && python -m compileall -q app tests)
```

Frontend checks:

```bash
(cd frontend && npm run build)
(cd frontend && npm test)
(cd frontend && npm run lint)
```

Database constraint and RLS checks require PostgreSQL:

```bash
make db-test
(cd backend && \
  TEST_DATABASE_URL='postgresql+psycopg://supermoney_app:localapp@localhost:5432/supermoney' \
  ../.venv/bin/pytest -q tests/test_rls_integration.py)
```

`make db-test` recreates only the local `supermoney_test` scratch database. It
does not modify the default `supermoney` database.

## Configuration reference

| Variable | Purpose | Local default |
|---|---|---|
| `DATABASE_URL` | runtime connection | local non-superuser `supermoney_app` role |
| `REDIS_URL` | refresh-token store | `redis://localhost:6379/0` |
| `JWT_SECRET` | access and refresh JWT signing | local placeholder |
| `PGCRYPTO_KEY` | field encryption | local placeholder |
| `CORS_ORIGINS` | comma-separated browser origins | Vite localhost origins |
| `DEMO_AUTH_BYPASS` | anonymous seeded-user access | `false` |
| `DEMO_USER_EMAIL` | user selected by local bypass | `demo@supermoney.local` |
| `SCHEDULER_ENABLED` | run jobs inside the API process | `false` |
| `COINGECKO_DEMO_KEY` | optional CoinGecko demo key | empty |
| `BASE_CURRENCY` | reporting currency | `INR` |
| `MARKET_TZ` | scheduler timezone | `Asia/Kolkata` |
| `VITE_API_URL` | frontend API selection | unset = fixtures |

Production startup validation rejects the demo bypass, short/default secrets,
and an insecure refresh cookie. Back up `PGCRYPTO_KEY` outside the repository:
losing it makes encrypted identifiers and income unrecoverable.

## Current schema-bound limitations

The API does not fabricate values the existing database cannot represent:

- broker reconciliation returns an empty list because no imported-sheet
  baseline table exists;
- card due dates and jewellery weights have no source column, so their read
  models use documented fallback/null values;
- market polling observes weekdays and exchange hours, but the schema has no
  exchange-holiday table to supply holiday closures;
- normal browser authentication still needs a frontend login/bootstrap screen;
  local API mode therefore uses the explicitly gated demo bypass.

These are schema or frontend follow-ups, not hidden startup requirements.
