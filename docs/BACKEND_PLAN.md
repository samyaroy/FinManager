# FastAPI backend implementation plan

This plan turns the fixed contracts in `docs/BACKEND.md`,
`frontend/src/api/schema.d.ts`, and `backend/db/schema/*.sql` into a runnable
service. The database schema and frontend DTOs remain authoritative; the
backend adapts to them rather than changing them.

Implementation status (2026-09-03): all six phases are present in the
repository. Unit, API-contract, lint, compile, and frontend checks pass. The
PostgreSQL migration/constraint/RLS/seed smoke remains an environment-specific
verification step because Docker and a local PostgreSQL server were not
available on the implementation machine; the exact command is recorded in
`docs/STARTUP.md`.

## Delivery principles

1. Preserve decimal values end to end. PostgreSQL `NUMERIC` becomes
   `Decimal`; money and quantities serialize as plain decimal strings.
2. Apply `app.user_id` and `app.enc_key` transaction-locally on every
   user-scoped database session so forced RLS remains effective with pooled
   connections.
3. Keep the ledger append-only. Posting and FIFO lot derivation share one
   transaction; corrections create exact reversal rows.
4. Keep tax rules in `tax_parameters`, provider freshness in stored data, and
   historical FX conversion tied to the valuation date.
5. Make external providers injectable and test them with recorded payloads,
   never live network calls.
6. Keep production authentication strict. A local-only demo-user bypass is
   explicit configuration because the current frontend has no login screen or
   initial access-token bootstrap.

## Phase 1 — application foundation

- Add FastAPI, Pydantic settings, async psycopg/SQLAlchemy, JWT/Argon2/TOTP,
  multipart, scheduler, analytics, and test dependencies.
- Build environment-backed settings with startup validation for secrets.
- Build the async engine/session factory and RLS-aware transaction scope.
- Map the existing tables used by the API without enabling schema generation.
- Add CORS, request IDs, health/readiness endpoints, and SQLSTATE-to-HTTP error
  handling.

Acceptance:

- The app imports without opening a database connection.
- Readiness reports database failure without crashing the process.
- Unit tests prove decimal string serialization and safe SQL error mapping.
- PostgreSQL integration tests prove a session without `app.user_id` sees no
  protected rows and a scoped session sees only its own row.

## Phase 2 — authentication and isolation

- Implement Argon2 password hashing, signed short-lived access JWTs, rotated
  refresh JWTs, optional TOTP, secure refresh cookies, and logout revocation.
- Resolve the current user from bearer authentication for production routes.
- Permit an explicitly enabled `DEMO_AUTH_BYPASS` only in non-production
  environments, resolving `DEMO_USER_EMAIL` for local frontend integration.

Acceptance:

- Login returns an access token and sets the refresh cookie.
- Refresh rotates the token identifier and rejects replay.
- Logout revokes the active refresh family and clears the cookie.
- Disabled demo mode never authenticates an anonymous request.

## Phase 3 — fixed DTO contract and read API

- Define the 35 DTOs with one camel-case alias policy.
- Implement all read routes listed in `docs/BACKEND.md` using the existing
  tables and views.
- Centralize money, quantity, category, enum, and masked-identifier mappings.
- Return useful empty states for a newly migrated but unseeded database.

Acceptance:

- OpenAPI includes every contracted route and response model.
- Contract tests validate representative responses against the DTO models.
- Every monetary amount is a JSON string inside `MoneyDTO`; quantities are
  also strings.

## Phase 4 — writes and domain services

- Implement transaction posting, exact reversal, FIFO lot consumption, and a
  deterministic `rebuild_lots` path.
- Implement append-only balance snapshots and encrypted manual income entries.
- Implement idempotent schedule generation and derived-income posting.
- Implement mapped multipart CSV import with file-level and row-level
  idempotency.

Acceptance:

- A sell spanning multiple lots creates one disposal per consumed lot.
- Incremental FIFO state equals a rebuild over randomized ledgers.
- Duplicate schedule posting and duplicate import map to HTTP 409.
- Database constraints remain the final validator and surface clear errors.

## Phase 5 — valuation, providers, tax, and analytics

- Add dated FX conversion and portfolio valuation services.
- Add batched Yahoo, AMFI, CoinGecko, and Frankfurter/RBI-compatible provider
  adapters behind a common protocol and ordered registry.
- Persist every provider outcome and its declared freshness.
- Add XIRR/TWRR/drawdown/allocation helpers and tax queries that read all rates
  and thresholds from `tax_parameters`.

Acceptance:

- Missing FX maps to a provider-aware 503 response.
- XIRR matches a known spreadsheet series to four decimal places and returns
  `null` when cashflows have no sign change.
- Provider tests use recorded responses and exercise fallback plus health
  recording.

## Phase 6 — runtime jobs, SSE, seed, and operations

- Add APScheduler jobs for price fetches, schedule generation, and nightly net
  worth snapshots.
- Add an SSE quote channel with keepalives and disconnect handling.
- Add a deterministic demo seeder covering multi-broker holdings, fractional
  quantities, three currencies, schedules, maturities, and foreign assets.
- Add Docker API service wiring, Make targets, environment examples, and
  startup documentation.

Acceptance:

- The API starts with `make backend-dev` and the complete local stack starts
  with documented commands.
- The seeded L&T position blends 13 units to `3452.0915` average cost.
- The frontend can run against the API in demo-auth mode with
  `VITE_API_URL=http://localhost:8000`.

## Verification matrix

| Area | Verification |
|---|---|
| Formatting | Ruff/compile checks and `git diff --check` |
| Unit | Schemas, security, FIFO, schedules, analytics, provider parsing |
| API | FastAPI dependency-overridden route and auth tests |
| Database | Migration round trip, constraint suite, RLS isolation, seed smoke |
| Frontend | 85 tests, production build, account-create and shell-layout smoke |
| Operations | Compose validation, health/readiness checks, startup guide |

Database-backed checks require PostgreSQL 16 with the seven existing
migrations applied. They are marked separately so unit tests remain usable in
environments without Docker.
