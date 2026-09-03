# Starting Super Money locally

This guide describes what can actually be started in the repository today.

## Current runtime map

| Component | Command | Address | Current role |
|---|---|---|---|
| React/Vite frontend | `make frontend-dev` | <http://localhost:5173> | Complete UI backed by bundled fixture data |
| PostgreSQL 16 | `make db-up` | `localhost:5432` | Implemented schema and migrations; not yet connected to the UI |
| Redis 7 | `make db-up` | `localhost:6379` | Reserved for the future API/workers; nothing consumes it yet |
| FastAPI | None yet | Planned for `localhost:8000` | Not implemented |
| Background workers | None yet | — | Not implemented |

The only application process currently required to use the product is the
frontend. Starting PostgreSQL and Redis is useful for database development and
migration testing, but it does not change the data displayed by the frontend.

## Prerequisites

- Node.js `20.19+` or `22.12+` (required by the installed Vite version)
- npm (included with Node.js)
- Python 3.12+ for Alembic migrations
- Docker with Compose v2 for PostgreSQL and Redis
- `make`
- Optional: the `psql` client for `make db-shell`, `make db-reset`, and
  `make db-test`

Check the tools you have installed:

```bash
node --version
npm --version
python3 --version
docker --version
docker compose version
make --version
psql --version       # optional unless using the psql-based Make targets
```

## Fastest start: frontend with demo data

From a fresh clone:

```bash
git clone https://github.com/samyaroy/FinManager.git
cd FinManager

cd frontend
npm ci
npm run dev
```

Open <http://localhost:5173>.

Leave `VITE_API_URL` unset. Do **not** copy `frontend/.env.example` to
`frontend/.env` yet: setting that variable switches the UI from fixtures to a
real HTTP API, and that API has not been implemented. If you already have an
environment file, remove or comment out its `VITE_API_URL` line before starting
Vite. A `VITE_API_URL` exported by your shell must also be unset:

```bash
unset VITE_API_URL
```

You can run the same server from the repository root after dependencies are
installed:

```bash
make frontend-dev
```

Stop the frontend with `Ctrl-C`.

## Start every implemented service

This starts PostgreSQL, Redis, applies all database migrations, and starts the
fixture-backed frontend. The database services are independent of the UI until
the API layer is built.

### One-time setup

From the repository root:

```bash
# Frontend dependencies
cd frontend
npm ci
cd ..

# Migration tooling in an isolated Python environment
python3 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -r backend/requirements.txt
```

On later terminal sessions, reactivate the Python environment before running
Alembic-backed Make targets:

```bash
source .venv/bin/activate
```

### Start infrastructure and migrate the database

```bash
make db-up
make db-migrate
docker compose ps
```

The default local connection is:

```text
postgresql+psycopg://supermoney:localdev@localhost:5432/supermoney
```

`make db-up` waits until PostgreSQL reports that it is ready. `make db-migrate`
then applies the seven Alembic revisions.

### Start the frontend

In a second terminal, from the repository root:

```bash
unset VITE_API_URL
make frontend-dev
```

Open <http://localhost:5173>.

### Stop everything

Stop Vite with `Ctrl-C`, then run:

```bash
make db-down
```

`make db-down` removes the containers but preserves PostgreSQL data in the
named `pgdata` volume. `docker compose down --volumes` also deletes that data;
use it only when you intentionally want a blank database.

## Useful verification commands

Frontend checks:

```bash
cd frontend
npm run build
npm test
npm run lint
```

Database checks, after activating `.venv` and starting Docker:

```bash
make db-migrate
make db-test
```

`make db-test` drops and recreates only the local `supermoney_test` scratch
database, migrates it, and runs the 50 database constraint tests. It does not
touch the default `supermoney` database.

To inspect the main local database:

```bash
make db-shell
```

## Configuration that works today

### Database migrations

The Makefile uses `DB_URL`, with the local Docker URL as its default. Override
it when migrating a different database:

```bash
make db-migrate DB_URL='postgresql+psycopg://user:password@host:5432/database'
```

When calling Alembic directly, use `DATABASE_URL` instead:

```bash
cd backend
DATABASE_URL='postgresql+psycopg://user:password@host:5432/database' \
  alembic upgrade head
```

The migration runner reads the process environment; it does not currently load
a `backend/.env` file automatically.

### Frontend data source

| `VITE_API_URL` | Result |
|---|---|
| Unset | Uses `frontend/src/api/fixtures/`; this is the working mode today |
| Set, for example to `http://localhost:8000` | Sends requests to that API and enables the live-price event stream |

## Commands that do not work yet

There is no `backend/app/`, FastAPI application, Uvicorn command, Celery worker,
or API Docker service in this repository. Consequently:

- there is no server to start on port 8000;
- `npm run gen:api` and `npm run check:api` require a future API exposing
  `/openapi.json` and will fail without one;
- `npm run test:e2e` is a placeholder; no Playwright dependency or browser
  specs are installed yet;
- setting `VITE_API_URL` makes the current UI report that it cannot reach the
  server;
- Redis starts successfully but remains idle.

These are implementation gaps, not additional startup steps.
