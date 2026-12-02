# FinManager — developer tasks.
# Database, FastAPI, scheduler, and frontend developer tasks.

DB_URL ?= postgresql+psycopg://supermoney:localdev@localhost:5432/supermoney
PSQL   ?= psql postgresql://supermoney:localdev@localhost:5432

.PHONY: help db-up db-down db-migrate db-downgrade db-reset db-test db-shell db-app-role backend-dev backend-test seed-demo seed-demo-docker backfill api-up api-down frontend-dev frontend-test

help:
	@grep -E '^[a-z-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN{FS=":.*?## "}{printf "  \033[36m%-16s\033[0m %s\n", $$1, $$2}'

db-up:  ## start Postgres and Redis
	docker compose up -d postgres redis
	@until docker compose exec -T postgres pg_isready -U supermoney -d supermoney >/dev/null 2>&1; do sleep 1; done
	@echo "postgres ready on :5432"

db-down:  ## stop the containers
	docker compose down

db-migrate:  ## apply every migration
	cd backend && DATABASE_URL="$(DB_URL)" alembic upgrade head

db-downgrade:  ## roll back one revision
	cd backend && DATABASE_URL="$(DB_URL)" alembic downgrade -1

db-reset:  ## drop, recreate and migrate — destroys all local data
	$(PSQL)/postgres -c "DROP DATABASE IF EXISTS supermoney WITH (FORCE)"
	$(PSQL)/postgres -c "CREATE DATABASE supermoney OWNER supermoney"
	$(MAKE) db-migrate

db-test:  ## migrate a scratch database and run the 79 constraint tests (900 + 910)
	$(PSQL)/postgres -c "DROP DATABASE IF EXISTS supermoney_test WITH (FORCE)"
	$(PSQL)/postgres -c "CREATE DATABASE supermoney_test OWNER supermoney"
	cd backend && DATABASE_URL="postgresql+psycopg://supermoney:localdev@localhost:5432/supermoney_test" alembic upgrade head
	$(PSQL)/supermoney_test -v ON_ERROR_STOP=1 -f backend/db/tests/900_constraints.sql
	$(PSQL)/supermoney_test -v ON_ERROR_STOP=1 -f backend/db/tests/910_price_history.sql

db-shell:  ## open a psql session
	$(PSQL)/supermoney

db-app-role:  ## provision the least-privileged local API role and grants
	docker compose exec -T postgres psql -U supermoney -d supermoney -v ON_ERROR_STOP=1 -f /docker-entrypoint-initdb.d/010_app_role.sql

backend-dev:  ## run FastAPI on :8000
	cd backend && uvicorn app.main:app --reload --port 8000

backend-test:  ## run backend tests; DB integration tests need a running Postgres (make db-up)
	cd backend && TEST_DATABASE_ADMIN_URL="$${TEST_DATABASE_ADMIN_URL:-postgresql+psycopg://supermoney:localdev@localhost:5432/postgres}" pytest

seed-demo:  ## seed the migrated database with deterministic demo data
	cd backend && python -m app.scripts.seed --demo

seed-demo-docker:  ## seed demo data using the API image
	docker compose run --rm api python -m app.scripts.seed --demo

backfill:  ## backfill daily closes and FX, rebuild snapshots; e.g. ARGS="--from 2020-01-01 --dry-run"
	cd backend && python -m app.scripts.backfill $(ARGS)

api-up: db-up  ## build, migrate, and start Postgres, Redis, and FastAPI
	docker compose build api
	docker compose run --rm -e DATABASE_URL=postgresql+psycopg://supermoney:localdev@postgres:5432/supermoney api alembic upgrade head
	$(MAKE) db-app-role
	docker compose up -d api

api-down:  ## stop the API and infrastructure containers
	docker compose down

frontend-dev:  ## run the Vite dev server
	cd frontend && npm run dev

frontend-test:  ## run the frontend test suite
	cd frontend && npm test
