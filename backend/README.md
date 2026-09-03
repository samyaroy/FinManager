# Super Money backend

The backend is a FastAPI service over the existing PostgreSQL schema. It keeps
the database DDL authoritative: SQLAlchemy maps and SQL services read the
tables but never create or alter them.

## Layout

```text
backend/
├── app/
│   ├── api/v1/       # authentication and portfolio HTTP routes
│   ├── core/         # settings, auth, token rotation, dependencies, errors
│   ├── db/           # async engine, RLS transaction scope, table mappings
│   ├── providers/    # Yahoo, AMFI, CoinGecko, FX and market windows
│   ├── schemas/      # camel-case wire DTOs; decimal-string serializers
│   ├── scripts/      # deterministic demo seed
│   ├── services/     # reads, FIFO ledger, schedules, tax, analytics, imports
│   ├── workers/      # APScheduler jobs
│   └── main.py       # app, lifespan, CORS, health and readiness
├── db/
│   ├── schema/       # reviewed PostgreSQL DDL
│   └── tests/        # 50 constraint-refusal tests
├── migrations/      # Alembic revisions executing the reviewed SQL
└── tests/            # backend unit/API and optional PostgreSQL integration tests
```

The complete implementation plan and acceptance matrix are in
[`docs/BACKEND_PLAN.md`](../docs/BACKEND_PLAN.md). Full-system commands are in
[`docs/STARTUP.md`](../docs/STARTUP.md).

## Run locally

```bash
# Repository root
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r backend/requirements.txt
cp backend/.env.example backend/.env

make db-up
make db-migrate
make db-app-role
make seed-demo
make backend-dev
```

FastAPI listens on <http://localhost:8000>, readiness is
`GET /ready`, and interactive OpenAPI documentation is at
<http://localhost:8000/docs>.

For a Docker-only API/database start:

```bash
make api-up
make seed-demo-docker
```

## Security boundary

Every authenticated request opens a transaction and sets both
`app.user_id` and `app.enc_key` with PostgreSQL's transaction-local
`set_config`. Forced RLS therefore remains active even through pooled
connections, while encrypted account identifiers and income can only be
decrypted inside the request transaction.

The API connects as `supermoney_app`, not the migration-owning `supermoney`
superuser. This distinction is required: PostgreSQL superusers bypass RLS even
on tables configured with `FORCE ROW LEVEL SECURITY`.

Access tokens are short-lived JWTs. Refresh tokens are HttpOnly cookies with a
Redis-backed, atomic rotate-on-use record. Passwords use Argon2; a populated
TOTP secret makes login require a TOTP code.

`DEMO_AUTH_BYPASS=true` exists only because the current browser app has no
login bootstrap. Settings validation refuses it in production.

## Financial invariants

- PostgreSQL `NUMERIC` is loaded as `Decimal`; monetary and quantity DTOs
  serialize as plain decimal strings.
- Transactions are append-only. Corrections create a reversal and FIFO lots
  are rebuilt from the remaining economic events.
- A sell can consume several acquisition lots and records one disposal per
  consumed lot.
- Balance history and valuations append snapshots instead of overwriting the
  prior observation.
- FX conversion uses the requested valuation date and the latest available
  prior rate.
- Provider results carry their source and freshness; failures update
  `provider_health`.

## Tests

```bash
source .venv/bin/activate
cd backend
ruff check app tests
python -m compileall -q app tests
pytest -q
```

The PostgreSQL RLS test is skipped unless `TEST_DATABASE_URL` is set:

```bash
TEST_DATABASE_URL='postgresql+psycopg://supermoney_app:localapp@localhost:5432/supermoney' \
  pytest -q tests/test_rls_integration.py
```

The independent schema constraint suite is run from the repository root:

```bash
make db-test
```

## Why migrations execute SQL files

The schema uses domains, enums, PL/pgSQL functions, declarative partitioning,
`EXCLUDE` constraints, and forced row-level security. Alembic autogenerate
cannot faithfully express that design. Each revision therefore executes a
reviewed `db/schema/*.sql` file; `alembic revision --autogenerate` is
deliberately not part of this workflow.
