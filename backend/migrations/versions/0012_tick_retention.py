"""Tick retention: drop old price_snapshots partitions once price_daily covers them.

Executes db/schema/012_tick_retention.sql, which is the reviewed source of truth for this
revision. Nothing is dropped at migration time. See docs/DAILY_PRICE_HISTORY.md, phase 7.

Revision ID: 0012
Revises: 0011
"""

from alembic import op

from migrations.sql import read_down_sql, read_sql

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None

SQL_FILE = "012_tick_retention.sql"
DOWN_FILE = "012_tick_retention.down.sql"


def upgrade() -> None:
    op.execute(read_sql(SQL_FILE))


def downgrade() -> None:
    op.execute(read_down_sql(DOWN_FILE))
