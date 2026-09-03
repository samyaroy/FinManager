# backend

The backend. Today it contains the database layer only — schema, migrations
and the constraint test suite. Application code lands here later.

```
backend/
├── alembic.ini
├── requirements.txt
├── db/
│   ├── schema/            # the reviewed DDL, one file per module
│   │   ├── 001_foundations.sql … 007_goals_audit_views.sql
│   │   └── down/          # the matching reversals
│   └── tests/
│       └── 900_constraints.sql
└── migrations/            # Alembic, one revision per schema file
```

## Why the SQL is not written as Alembic operations

This schema uses domains, enums, plpgsql functions, declarative partitioning,
`EXCLUDE` constraints and row-level security. Alembic's autogenerate can
express almost none of that, and hand-writing it as `op.*` calls would make
the constraints harder to read than the SQL they replace.

So each revision executes a reviewed `.sql` file, and `--autogenerate` is
deliberately not part of the workflow. Adding a migration means writing a new
pair of `.sql` files and a revision that runs them.

## Running it

From the repository root:

```bash
make db-up        # start Postgres and Redis
make db-migrate   # alembic upgrade head
make db-test      # load into a scratch database and run the 50 constraint tests
make db-reset     # drop, recreate, migrate
```

Or directly:

```bash
cd backend
pip install -r requirements.txt
DATABASE_URL=postgresql+psycopg://supermoney:localdev@localhost:5432/supermoney \
  alembic upgrade head
```

## The constraint suite

`db/tests/900_constraints.sql` attempts 50 operations that the schema should
refuse, and asserts each one is rejected with the expected SQLSTATE. A
constraint nobody has watched fail is a comment, not a guarantee.

Two things worth knowing before writing error handling against it:

- plpgsql surfaces `restrict_violation` as **23001**, not `2F004`.
- plpgsql surfaces `no_data_found` as **P0002**, not SQL's `02000`.

The harness sets `SET CONSTRAINTS ALL IMMEDIATE` inside its exception block —
`DEFERRABLE INITIALLY DEFERRED` triggers otherwise fire at COMMIT, outside the
handler's scope, and appear untested when they are merely untestable.
