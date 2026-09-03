"""Partitioned price history, FX, balance and net-worth snapshots, effective-dated config.

Executes db/schema/004_prices_series.sql, which is the reviewed source of truth for this
revision. See docs/DATABASE.md for the reasoning behind each constraint.

Revision ID: 0004
Revises: 0003
"""

from alembic import op

from migrations.sql import read_down_sql, read_sql

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None

SQL_FILE = "004_prices_series.sql"
DOWN_FILE = "004_prices_series.down.sql"


def upgrade() -> None:
    op.execute(read_sql(SQL_FILE))


def downgrade() -> None:
    op.execute(read_down_sql(DOWN_FILE))
