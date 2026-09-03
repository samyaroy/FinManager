# Super Money — Entity Relationship Diagrams

Generated from the live database with `pg_catalog`, not drawn by hand — regenerate after any migration.

| | |
|---|---|
| Tables | 40 |
| Views | 7 |
| CHECK constraints | 122 |
| Foreign keys | 80 |
| Unique constraints & indexes | 61 |
| EXCLUDE constraints | 2 |
| Triggers | 16 |
| RLS-enabled tables | 17 |

**Notation.** `||--o{` is parent to zero-or-many with a NOT NULL child FK; `|o--o{` means the child FK is nullable. `PK` / `FK` / `UK` mark keys. A `_ct` suffix means the column is encrypted at rest with `pgcrypto`. `created_at` and `updated_at` are omitted throughout.

**Two edge families are suppressed on purpose.** Every table references `currencies`, and almost every table references `users`; drawing those 30-odd edges adds no information and dominates the layout. They exist in the database.

---

## Identity & accounts

Who owns what, where it sits, and the one stable identifier every instrument carries.

*6 tables · 5 foreign keys shown*

```mermaid
erDiagram
  users {
    uuid id PK
    citext email UK
    text password_hash
    bytea totp_secret_ct "null"
    ccy base_currency FK
  }
  currencies {
    ccy code PK
    text name
    text symbol
    int2 minor_unit
  }
  institutions {
    uuid id PK
    text name UK
    platform_kind platform_kind
    char country
    bool is_active
  }
  instruments {
    uuid id PK
    text uid UK "ISIN CG or INTERNAL"
    instrument_kind kind
    legal_form legal_form "not asset_class"
    text name
    char isin "ISO 6166 checked, null"
    ccy currency FK
    text exchange "null"
    text sector "null"
    char country "null"
    bool is_active
  }
  instrument_identifiers {
    uuid instrument_id PK,FK
    price_source provider PK
    text external_id
    bool is_primary
  }
  accounts {
    uuid id PK
    uuid user_id FK
    uuid institution_id FK
    uuid parent_account_id FK "DriveWealth via IndMoney, null"
    account_kind kind
    text label
    ccy currency FK
    last4 number_last4 "null"
    bytea number_ct "null"
    bytea ifsc_ct "null"
    bytea cif_ct "null"
    bytea folio_ct "null"
    bytea bo_id_ct "null"
    text branch "null"
    depository depository "null"
    last4 bo_id_last4 "null"
    holder_type holder
    account_status status
    text purpose "null"
    purpose_type purpose_type "OPERATING or ACCUMULATING"
    money_amt balance_floor "operating only, null"
    money_amt balance_target "accumulating only, null"
    date opened_on "null"
    date matures_on "null"
    date closed_on "null"
    money_amt principal "null"
    rate_pct interest_rate "null"
    schedule_frequency payout_frequency "null"
    money_amt maturity_value "null"
    money_amt credit_limit "null"
  }
  accounts |o--o{ accounts : "reached via"
  institutions ||--o{ accounts : "provided by"
  users ||--o{ accounts : "owns"
  instruments ||--o{ instrument_identifiers : "identifies"
  currencies ||--o{ users : "base currency"
```

---

## Ledger & derived positions

The append-only event log, and the FIFO lots and disposals computed from it.

*4 tables · 10 foreign keys shown*

```mermaid
erDiagram
  transactions {
    uuid id PK
    uuid user_id FK
    uuid account_id FK
    uuid instrument_id FK "null"
    txn_type txn_type
    qty quantity "signed by type"
    money_amt price "null"
    money_amt cash_delta "signed by type"
    money_amt fees
    money_amt taxes
    ccy currency FK
    date trade_date
    date settle_date "null"
    text source_ref "idempotent import, null"
    uuid import_batch_id FK "null"
    uuid reverses_id FK "corrections only, null"
    text note "null"
  }
  tax_lots {
    uuid id PK
    uuid user_id FK
    uuid account_id FK
    uuid instrument_id FK
    uuid open_txn_id FK,UK
    date opened_on
    qty qty_opened
    qty qty_remaining
    money_amt cost_per_unit
    ccy currency FK
  }
  lot_disposals {
    uuid id PK
    uuid lot_id FK,UK
    uuid close_txn_id FK,UK
    date disposed_on
    qty qty_disposed
    money_amt proceeds_per_unit
    money_amt cost_per_unit
    ccy currency FK
    int holding_days
    money_amt gain "null"
  }
  import_batches {
    uuid id PK
    uuid user_id FK
    uuid account_id FK "null"
    text mapper
    text file_name
    char file_sha256
    int rows_seen
    int rows_written
    int rows_skipped
    timestamptz started_at
    timestamptz finished_at "null"
    text error "null"
  }
  accounts |o--o{ import_batches : "holds"
  tax_lots ||--o{ lot_disposals : "consumed from"
  transactions ||--o{ lot_disposals : "closed by"
  accounts ||--o{ tax_lots : "holds"
  instruments ||--o{ tax_lots : "identifies"
  transactions ||--o{ tax_lots : "opened by"
  accounts ||--o{ transactions : "holds"
  import_batches |o--o{ transactions : "imported by"
  instruments |o--o{ transactions : "identifies"
  transactions |o--o{ transactions : "reverses"
```

---

## Prices, FX & time series

Three temporal patterns: append-only snapshots, effective-dated config, and the nightly rollup.

*9 tables · 6 foreign keys shown*

```mermaid
erDiagram
  price_snapshots {
    uuid instrument_id PK,FK
    timestamptz ts PK
    money_amt price
    ccy currency FK
    price_source source PK
    freshness staleness "recorded at fetch"
  }
  latest_prices {
    uuid instrument_id PK,FK
    timestamptz ts
    money_amt price
    ccy currency FK
    price_source source
    freshness staleness
  }
  fx_rates {
    ccy base PK,FK
    ccy quote PK,FK
    date as_of PK
    numeric rate
    text source
  }
  account_snapshots {
    uuid account_id PK,FK
    date as_of PK
    money_amt balance
    ccy currency FK
    freshness source
  }
  networth_snapshots {
    uuid user_id PK,FK
    date as_of PK
    money_amt investable
    money_amt physical
    money_amt protection
    money_amt liabilities
    money_amt total "null"
    ccy currency FK
  }
  networth_snapshot_lines {
    uuid user_id PK,FK
    date as_of PK,FK
    asset_class category PK
    money_amt value
    money_amt cost_basis
  }
  target_allocations {
    uuid id PK
    uuid user_id FK
    asset_class category
    pct target_pct
    daterange valid "EXCLUDE no overlap"
  }
  interest_rates {
    uuid id PK
    uuid account_id FK
    rate_pct rate
    daterange valid "EXCLUDE no overlap"
    text note "null"
  }
  provider_health {
    price_source provider PK
    timestamptz last_success_at "null"
    timestamptz last_failure_at "null"
    int consecutive_failures
    text last_error "null"
  }
  accounts ||--o{ account_snapshots : "holds"
  currencies ||--o{ fx_rates : "base"
  currencies ||--o{ fx_rates : "quote"
  accounts ||--o{ interest_rates : "holds"
  instruments ||--o{ latest_prices : "identifies"
  instruments ||--o{ price_snapshots : "identifies"
```

---

## Physical assets & insurance

Things that depreciate and things that protect — both in net worth, both outside the allocation targets.

*8 tables · 7 foreign keys shown*

```mermaid
erDiagram
  physical_assets {
    uuid id PK
    uuid user_id FK
    physical_asset_kind kind
    text name
    date acquired_on
    money_amt acquisition_cost
    ccy currency FK
    valuation_method method
    bool is_investable "CHECK false"
    date disposed_on "null"
    money_amt disposal_value "null"
  }
  vehicle_details {
    uuid asset_id PK,FK
    text registration_no UK
    text make
    text model
    text variant "null"
    int2 manufacture_year
    text fuel "null"
    money_amt ex_showroom_price
    bytea engine_no_ct "null"
    bytea chassis_no_ct "null"
    date first_registered
    date rc_valid_till
  }
  asset_valuations {
    uuid asset_id PK,FK
    date as_of PK
    money_amt value
    ccy currency FK
    valuation_method method
    text source_ref "null"
  }
  idv_depreciation_slab {
    int2 age_from_months PK
    int2 age_to_months "null"
    pct depreciation_pct "null"
    text note "null"
  }
  policies {
    uuid id PK
    uuid user_id FK
    policy_kind kind
    text insurer
    text name
    bytea policy_no_ct "null"
    last4 policy_no_last4 "null"
    money_amt sum_assured
    money_amt premium
    schedule_frequency premium_frequency
    ccy currency FK
    date start_date
    date end_date "null"
    date renewal_date "null"
    text nominee_name "null"
    date nominee_updated_on "null"
    nominee_state nominee_state
    text deduction_section "null"
    uuid linked_asset_id FK "null"
    bool is_employer_provided
  }
  policy_valuations {
    uuid policy_id PK,FK
    date as_of PK
    money_amt surrender_value
    ccy currency FK
    text source_ref "null"
  }
  claims {
    uuid id PK
    uuid policy_id FK
    date claimed_on
    money_amt amount_claimed
    money_amt amount_settled "null"
    date settled_on "null"
    text status
    text note "null"
  }
  obligations {
    uuid id PK
    uuid user_id FK
    obligation_kind kind
    text label
    uuid asset_id FK "null"
    uuid policy_id FK "null"
    date due_on
    money_amt amount "null"
    ccy currency FK "null"
    date valid_from "null"
    date valid_to "null"
    date completed_on "null"
    text note "null"
  }
  physical_assets ||--o{ asset_valuations : "valued as"
  policies ||--o{ claims : "covers"
  physical_assets |o--o{ obligations : "valued as"
  policies |o--o{ obligations : "covers"
  physical_assets |o--o{ policies : "linked asset"
  policies ||--o{ policy_valuations : "covers"
  physical_assets ||--o{ vehicle_details : "valued as"
```

---

## Income & generated schedules

Log the instrument once; the coupon schedule generates itself and posts exactly once.

*4 tables · 6 foreign keys shown*

```mermaid
erDiagram
  income_sources {
    uuid id PK
    uuid user_id FK
    income_kind kind
    text payer_name
    text payer_tan "null"
    text tds_section "null"
    bool is_exempt
    text exemption_ref "null"
    bool is_active
  }
  income_schedules {
    uuid id PK
    uuid user_id FK
    uuid account_id FK "null"
    uuid instrument_id FK "null"
    uuid source_id FK "null"
    text label
    money_amt basis_amount
    rate_pct rate
    schedule_frequency frequency
    ccy currency FK
    date first_due_on
    date last_due_on "null"
    bool is_exempt
    bool accrues_annually
    bool is_active
  }
  schedule_payments {
    uuid id PK
    uuid schedule_id FK,UK
    date due_on UK
    money_amt amount
    ccy currency FK
    payment_status status "SCHEDULED then POSTED"
    date posted_on "null"
    money_amt actual_amount "null"
    money_amt variance "null"
    text fy "null"
  }
  income_entries {
    uuid id PK
    uuid user_id FK
    uuid source_id FK "null"
    income_origin origin
    uuid schedule_payment_id FK "unique - posts once, null"
    income_kind kind
    text payer_name
    date received_on
    bytea gross_ct
    bytea tds_ct "null"
    text tds_section "null"
    ccy currency FK
    bool is_taxable "per entry not per kind"
    text exemption_ref "null"
    text fy "null"
    text note "null"
  }
  income_sources |o--o{ income_entries : "attributed to"
  schedule_payments |o--o{ income_entries : "posts once as"
  accounts |o--o{ income_schedules : "holds"
  income_sources |o--o{ income_schedules : "attributed to"
  instruments |o--o{ income_schedules : "identifies"
  income_schedules ||--o{ schedule_payments : "generates"
```

---

## Tax & compliance

TDS credits, advance tax, the calendar-year foreign disclosure, and the document tracker.

*6 tables · 1 foreign keys shown*

```mermaid
erDiagram
  tds_credits {
    uuid id PK
    uuid user_id FK,UK
    text deductor_name
    text deductor_tan UK
    text section UK
    text fy UK
    int2 quarter UK
    bytea amount_ct
    bool matched_to_26as
    date matched_on "null"
  }
  tax_parameters {
    uuid id PK
    text fy UK
    text regime UK
    text key UK
    numeric value
    text unit
    text note "null"
  }
  advance_tax_schedule {
    text fy PK
    int2 instalment_no PK
    date due_on
    pct cumulative_pct
  }
  advance_tax_payments {
    uuid id PK
    uuid user_id FK,UK
    text fy UK
    int2 instalment_no UK
    date paid_on
    bytea amount_ct
    text challan_ref "null"
  }
  foreign_asset_snapshots {
    uuid user_id PK,FK
    int calendar_year PK
    uuid account_id PK,FK
    date as_of "pinned to 31 Dec"
    money_amt closing_value
    money_amt peak_value
    ccy currency FK
    money_amt inr_value
    numeric fx_rate_used
  }
  tax_documents {
    uuid id PK
    uuid user_id FK
    text doc_type
    text period_label
    bool uses_calendar_year
    text source
    date due_on "null"
    date received_on "null"
    text status
    text file_ref "null"
  }
  accounts ||--o{ foreign_asset_snapshots : "holds"
```

---

## Goals & audit

Buckets promoted from the sheet's Purpose column, and a change log that records metadata but never values.

*3 tables · 3 foreign keys shown*

```mermaid
erDiagram
  goals {
    uuid id PK
    uuid user_id FK,UK
    text name UK
    money_amt target_amount
    date target_date "null"
    ccy currency FK
    bool is_achieved
    date achieved_on "null"
  }
  goal_links {
    uuid goal_id FK
    uuid account_id FK "null"
    uuid instrument_id FK "null"
    pct weight
  }
  audit_log {
    int8 id PK
    timestamptz occurred_at
    text actor
    uuid app_user_id "null"
    text table_name
    text row_id
    char operation
    text[] changed_columns "null"
  }
  accounts |o--o{ goal_links : "holds"
  goals ||--o{ goal_links : "funds"
  instruments |o--o{ goal_links : "identifies"
```

---
