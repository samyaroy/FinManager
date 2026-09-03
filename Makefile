# FinManager — developer tasks.
# The database layer is the only backend piece implemented so far.

DB_URL ?= postgresql+psycopg://supermoney:localdev@localhost:5432/supermoney
PSQL   ?= psql postgresql://supermoney:localdev@localhost:5432

.PHONY: help db-up db-down db-migrate db-downgrade db-reset db-test db-shell frontend-dev frontend-test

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

db-test:  ## migrate a scratch database and run the 50 constraint tests
	$(PSQL)/postgres -c "DROP DATABASE IF EXISTS supermoney_test WITH (FORCE)"
	$(PSQL)/postgres -c "CREATE DATABASE supermoney_test OWNER supermoney"
	cd backend && DATABASE_URL="postgresql+psycopg://supermoney:localdev@localhost:5432/supermoney_test" alembic upgrade head
	$(PSQL)/supermoney_test -v ON_ERROR_STOP=1 -f backend/db/tests/900_constraints.sql

db-shell:  ## open a psql session
	$(PSQL)/supermoney

frontend-dev:  ## run the Vite dev server
	cd frontend && npm run dev

frontend-test:  ## run the frontend test suite
	cd frontend && npm test
