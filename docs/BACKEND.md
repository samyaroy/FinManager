# Backend implementation brief

**Audience: an implementing agent.** Read this before writing any code in `api/`.

The database is finished and verified. The frontend is finished and running
against fixtures. Your job is the FastAPI service between them. The contract on
both sides already exists — **do not invent shapes, and do not change the
schema or the frontend to make your code easier.** If something genuinely
cannot be served, say so rather than working around it.

---

## 0. Before you write anything

Read these, in this order:

1. `CLAUDE.md` — invariants and gotchas already paid for.
2. `frontend/src/api/schema.d.ts` — **35 DTOs. This is the response contract.**
3. `frontend/src/api/fixtures/*.ts` — golden example payloads for every endpoint.
4. `DATABASE.md` — why each constraint exists.
5. `api/db/schema/*.sql` — the tables you are querying.

Then run the database and look at it:

```bash
make db-up && make db-migrate && make db-shell
```

**The most important sentence in this document:** the response shapes are
already written down in `schema.d.ts`, and the fixtures are already valid
instances of them. Your endpoints must produce output that is
indistinguishable from the fixture for the same data.

---

## 1. Two traps that will cost you hours

### 1.1 Row-level security is FORCED — set the session variables or you get nothing

All 17 user-owned tables have RLS enabled **and forced**, with policies keyed on
`current_setting('app.user_id')`. A connection that has not set it sees **zero
rows from every table**, with no error. You will think your queries are wrong.

Encrypted columns need `app.enc_key` for `sm_encrypt` / `sm_decrypt`, and
without it those functions raise.

Set both per transaction, never per process:

```python
async def session_scope(user_id: UUID) -> AsyncIterator[AsyncSession]:
    async with SessionLocal() as session:
        await session.execute(
            text("SELECT set_config('app.user_id', :uid, true), "
                 "       set_config('app.enc_key', :key, true)"),
            {"uid": str(user_id), "key": settings.PGCRYPTO_KEY},
        )
        yield session
```

`set_config(..., true)` is transaction-local — it resets on commit, so a pooled
connection cannot leak one user's context into another request. Use
`set_config`, not `SET LOCAL`: `SET LOCAL` cannot take a bind parameter, and
interpolating a user id into DDL-ish SQL is how injection happens.

Write a test that asserts a session **without** `app.user_id` returns zero rows.
That test is what stops someone "fixing" RLS by disabling it.

### 1.2 Money is a decimal string on the wire, never a JSON number

`MoneyDTO` is `{ amount: string, currency: Currency }`. The frontend's entire
money layer depends on this — `parse.ts` is the only place a string becomes a
branded `Money`, and nothing downstream can do float arithmetic on a rupee
because it never holds a `number`.

If you emit `{"amount": 1996075.25}` you have broken that guarantee silently.

```python
class MoneyDTO(BaseModel):
    amount: Annotated[Decimal, PlainSerializer(lambda d: format(d, "f"), return_type=str)]
    currency: Literal["INR", "USD", "AED"]
```

Use `format(d, "f")`, not `str(d)` — `str()` on a Decimal can produce scientific
notation for small quantities, and `0.0000938` BTC is exactly the case where it
does. Quantities are the same: `HoldingDTO.quantity` is a bare decimal string.

**Never** `float()` anywhere in this codebase. Configure the driver to return
`NUMERIC` as `Decimal` and leave it that way.

---

## 2. Layout

```
api/
├── alembic.ini              done
├── requirements.txt         extend, do not rewrite
├── db/                      done — schema, downgrades, constraint tests
├── migrations/              done — import loaders from migrations/sql.py
└── app/                     ← everything you build
    ├── main.py              FastAPI app, router mounting, exception handlers
    ├── core/
    │   ├── config.py        pydantic-settings, reads .env
    │   ├── security.py      argon2, JWT issue/verify, TOTP
    │   └── deps.py          current_user, session_scope, pagination
    ├── db/
    │   ├── session.py       async engine + sessionmaker
    │   └── models.py        SQLAlchemy models mapped to the EXISTING tables
    ├── schemas/             Pydantic models — one module per DTO group
    ├── providers/
    │   ├── base.py          PriceProvider protocol + Quote
    │   ├── yfinance_provider.py
    │   ├── amfi_provider.py
    │   ├── coingecko_provider.py
    │   ├── fx_provider.py
    │   └── registry.py      asset class → ordered provider chain
    ├── services/
    │   ├── ledger.py        transactions → tax_lots → lot_disposals
    │   ├── valuation.py     positions → INR at a dated FX rate
    │   ├── analytics.py     XIRR, TWRR, drawdown, allocation drift
    │   ├── schedules.py     generate schedule_payments from a schedule
    │   ├── income.py        posting, including the derived path
    │   └── tax.py           FIFO gains, advance tax, Schedule FA
    ├── api/v1/              one router module per endpoint group
    └── workers/             APScheduler jobs: fetch, snapshot, generate
```

**Models map to the existing schema.** `alembic revision --autogenerate` is off
(see `api/README.md`). If a model disagrees with the table, the table wins.

Use `psycopg` 3 in async mode — it is already a dependency, it handles
`set_config` bind parameters cleanly, and it returns `NUMERIC` as `Decimal`
without configuration. Do not switch to asyncpg without a reason you can state.

---

## 3. The endpoint contract

29 read endpoints plus writes. Every path is already called by
`frontend/src/api/queries/*.ts`; grep there for the exact call site.

| Method | Path | Returns | Built from |
|---|---|---|---|
| GET | `/v1/networth` | `NetWorthDTO` | latest `networth_snapshots` + live delta |
| GET | `/v1/networth/trend` | `TrendPointDTO[]` | `networth_snapshots` |
| GET | `/v1/networth/allocation` | `AllocationEntryDTO[]` | `v_allocation_drift` |
| GET | `/v1/networth/attention` | `AttentionDTO[]` | `v_account_attention` + maturities + card utilisation |
| GET | `/v1/holdings` | `HoldingDTO[]` | `v_positions_by_instrument` + `latest_prices` + `fx_rates` |
| GET | `/v1/brokers/rollup` | `BrokerRollupDTO[]` | `v_positions_by_account` |
| GET | `/v1/brokers/split-positions` | `SplitPositionDTO[]` | `v_split_positions` |
| GET | `/v1/brokers/reconciliation` | `ReconciliationDTO[]` | ledger totals vs imported summary |
| GET | `/v1/accounts` | `AccountDTO[]` | `accounts` + `v_account_latest_balance` |
| GET | `/v1/balances/history` | `BalancePointDTO[]` | `account_snapshots` |
| GET | `/v1/deposits` | `DepositDTO[]` | `accounts` where kind is a deposit |
| GET | `/v1/bonds` | `BondDTO[]` | positions where `instrument.kind` in (BOND, SGB) |
| GET | `/v1/ppf` | `PpfDTO[]` | `accounts` kind PPF |
| GET | `/v1/mutual-funds` | `MutualFundDTO[]` | positions where kind MUTUAL_FUND |
| GET | `/v1/other-assets` | `OtherAssetDTO[]` | `physical_assets` kind OTHER |
| GET | `/v1/physical-assets` | `PhysicalAssetDTO[]` | `physical_assets` + `vehicle_details` + latest valuation |
| GET | `/v1/policies` | `PolicyDTO[]` | `policies` + latest `policy_valuations` |
| GET | `/v1/credit-cards` | `CreditCardDTO[]` | `accounts` kind CREDIT_CARD |
| GET | `/v1/transactions` | `TransactionDTO[]` | `transactions` |
| GET | `/v1/calendar` | `CalendarEventDTO[]` | `v_calendar` |
| GET | `/v1/schedules` | `ScheduleDTO[]` | `income_schedules` |
| GET | `/v1/schedules/payments` | `ScheduledPaymentDTO[]` | `schedule_payments` |
| GET | `/v1/income/log?fy=` | `IncomeEntryDTO[]` | `income_entries` |
| GET | `/v1/income/summary?fy=` | `IncomeSummaryDTO` | aggregate over `income_entries` |
| GET | `/v1/tax/sources?fy=` | `TaxSourceDTO[]` | `income_sources` + projections |
| GET | `/v1/tax/advance?fy=` | `AdvanceTaxRungDTO[]` | `advance_tax_schedule` + payments |
| GET | `/v1/tax/foreign-assets?cy=` | `ForeignAssetDTO[]` | `foreign_asset_snapshots` |
| GET | `/v1/tax/documents?fy=` | `TaxDocumentDTO[]` | `tax_documents` |
| GET | `/v1/providers/health` | `ProviderHealthDTO[]` | `provider_health` |
| GET | `/v1/fx/rates` | `FxRateDTO[]` | latest row per pair in `fx_rates` |

Writes the UI performs:

| Method | Path | Notes |
|---|---|---|
| POST | `/v1/transactions` | Derives lots **in the same transaction**. Never a bare INSERT. |
| POST | `/v1/transactions/{id}/reverse` | The only correction path — no PATCH, no DELETE |
| POST | `/v1/balances` | Batch: one `account_snapshots` row per account |
| POST | `/v1/income` | Manual entries only; derived entries come from the scheduler |
| POST | `/v1/import/{mapper}` | Multipart CSV; writes an `import_batches` row |
| POST | `/v1/auth/login` · `/v1/auth/refresh` · `/v1/auth/logout` | See `client.ts` |
| GET | `/v1/stream/prices` | SSE, `event: quote`, see `stream.ts` for the payload |

**There is deliberately no `PATCH /v1/transactions/{id}` and no `DELETE`.** The
ledger is append-only and the database will refuse you. Do not add an endpoint
that tries.

### Serialization

The DTOs are camelCase (`valueInr`, `averageCost`, `dayChangePct`,
`inrPerUnit`, `lastSuccess`) and your Python is snake_case. Configure it once
on a shared base model rather than aliasing 200 fields by hand:

```python
class ApiModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        from_attributes=True,
    )
```

---

## 4. Errors

The frontend's `normaliseError` reads `detail`, `provider` and `lastSuccess`
from the body. A provider failure must populate the last two so the UI can say
*"NSE prices last updated 40 min ago"* rather than showing a bare spinner —
that behaviour is specified in `DESIGN.md` §10 and the components already
handle it.

The database raises on violations; catch and map rather than pre-validating
everything in Python. **Do not duplicate the constraints as Python checks** —
two copies of a rule drift, and the schema's copy is the one that cannot be
bypassed.

| SQLSTATE | Meaning | HTTP |
|---|---|---|
| `23514` | CHECK violation | 422 with the constraint name in `detail` |
| `23505` | Unique violation | 409 — usually a duplicate `source_ref` on re-import |
| `23P01` | EXCLUDE violation | 409 — overlapping effective-dated period |
| `23503` | FK violation | 422 |
| `23001` | Append-only trigger, or a backdated snapshot amendment | 409 |
| `P0002` | `fx_convert` found no rate | 503 with `provider: "fx"` |

`23001` and `P0002` are not the codes you would guess — plpgsql surfaces
`restrict_violation` as `23001` rather than `2F004`, and `no_data_found` as
`P0002` rather than `02000`. This is in `CLAUDE.md` too.

---

## 5. Services — the rules that matter

**`ledger.py`** — posting a transaction and deriving its lot must be one
transaction. A BUY opens a `tax_lots` row; a SELL consumes open lots in FIFO
order (`opened_on, id`), writing one `lot_disposals` row per lot touched and
decrementing `qty_remaining`. A sell spanning three lots produces three
disposals. The `check_lot_not_overdrawn` trigger is deferred, so it fires at
commit — do not assume a mid-transaction read is safe.

Provide `rebuild_lots(user_id, instrument_id)` that truncates and recomputes
from the ledger. Its output must be identical to the incremental path; make
that a property test.

**`valuation.py`** — INR value resolves through `fx_convert` at the *trade or
valuation date*, never today's rate. An old report must not change value when
reopened next week.

**`schedules.py`** — four fields (principal, rate, frequency, tenure) generate
every `schedule_payments` row. Generation must be idempotent: the unique
constraint on `(schedule_id, due_on)` means re-running it inserts nothing.
Posting a payment as income goes through the `schedule_payment_id` link, and
the partial unique index makes a second post impossible — let it raise rather
than checking first.

**`analytics.py`** — XIRR via `scipy.optimize.brentq` on the cashflow series;
guard the no-sign-change case rather than letting it throw. Compute
server-side: `frontend/src/domain/xirr.ts` exists only for optimistic preview.

**`tax.py`** — every rate and threshold comes from the `tax_parameters` table.
**Do not hardcode a tax number anywhere.** They change with each Budget and
historic years must keep computing with the rules that applied then.

**`providers/`** — one protocol, ordered fallback chain per asset class:

```python
class PriceProvider(Protocol):
    name: PriceSource
    async def get_quotes(self, symbols: Sequence[str]) -> dict[str, Quote]: ...
```

Batch symbols; never one request per holding. Respect NSE hours and a holiday
table. Record every outcome in `provider_health` — the freshness bar reads it.
Write the `staleness` value at fetch time (`LIVE` for CoinGecko, `DELAYED` for
yfinance, `EOD` for AMFI); the UI must never infer it.

Providers must be testable without network. Use recorded fixtures; a test suite
that fails when Yahoo is down is not a test suite.

---

## 6. Build order, with definition of done

Do not start a phase until the previous one's check passes.

| # | Scope | Done when |
|---|---|---|
| 1 | Config, async session, RLS dependency, health endpoint | A test asserts a session without `app.user_id` returns zero rows, and one with it returns the seeded row |
| 2 | Auth: argon2, JWT + refresh rotation, TOTP | `client.ts`'s 401-refresh-replay path works against the real server |
| 3 | Read endpoints over seeded data | `npm run gen:api` then `git diff --exit-code src/api/schema.d.ts` is clean |
| 4 | `POST /v1/transactions` + lot derivation | `rebuild_lots` and the incremental path agree on a 200-transaction property test |
| 5 | Providers + scheduled fetch + `provider_health` | Holdings show live prices with correct `staleness`; a provider outage returns 503 with `lastSuccess` |
| 6 | Schedules, income posting, balances write | Generating twice inserts nothing; posting a payment twice raises 409 |
| 7 | Analytics and tax | XIRR matches a spreadsheet check to 4dp on a known series |
| 8 | SSE, CSV import, nightly snapshot | Frontend runs with `VITE_API_URL` set and no fixtures |

**Phase 3's check is the important one.** `frontend/src/api/schema.d.ts` is
currently hand-written. Once your server is up, regenerating it from the live
OpenAPI document must produce no diff. A diff means your response models
disagree with what the frontend already renders — fix the backend, not the
frontend, unless the DTO is genuinely wrong and you say why.

---

## 7. Seed data

Add `app/scripts/seed.py --demo` producing a portfolio that exercises the hard
cases, because these are where bugs hide:

- One instrument held at two brokers (blended average cost must come out right).
- A position with 8-decimal quantity (`1.18918002` NVDA) and one with 7
  (`0.0000938` BTC).
- Holdings in all three currencies.
- A matured deposit and a running one.
- An instrument with no ISIN (crypto) and one with a missing ISIN to resolve.
- A schedule that has posted some payments and has more due.
- A foreign account, so Schedule FA has something to snapshot.

The verified reference figure: **L&T, 3 units at ₹3,640.63 plus 10 at
₹3,395.53, must blend to 13 units at ₹3,452.0915.** If your seed produces that,
your lot derivation is right. `api/db/tests/900_constraints.sql` seeds exactly
this case — reuse its fixtures.

---

## 8. Do not

- Do not weaken or drop a constraint to make an insert work. The constraint is
  the specification; if it blocks you, your data is wrong.
- Do not add a `current_value` column or cache a computed portfolio total.
- Do not put income or TDS amounts into any provider call signature.
- Do not add a `cvv` column, in any form, for any reason.
- Do not `float()` a monetary value.
- Do not hardcode a tax rate.
- Do not change `frontend/src/api/schema.d.ts` to match your output. It is the
  contract; your output matches it.
- Do not run `alembic revision --autogenerate`.
- Do not commit a migration that fails upgrade → downgrade to base → upgrade.
  CI checks it.

---

## 9. When you are unsure

The database is the authority on what is legal, `schema.d.ts` on what is
returned, and `PRODUCT.md` on what a screen needs. If all three are silent,
stop and ask rather than choosing — a wrong guess here is expensive to unpick
later, and the schema will not save you from a plausible-looking wrong answer
in application code.
