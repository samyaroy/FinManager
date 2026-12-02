"""Positions and values as of any past date: position_qty_at, holding_value_daily.

Executes db/schema/011_history_valuation.sql, which is the reviewed source of truth for this
revision. See docs/DAILY_PRICE_HISTORY.md §4.2–4.3.

Revision ID: 0011
Revises: 0010
"""

from alembic import op

from migrations.sql import read_down_sql, read_sql

revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None

SQL_FILE = "011_history_valuation.sql"
DOWN_FILE = "011_history_valuation.down.sql"


def upgrade() -> None:
    op.execute(read_sql(SQL_FILE))


def downgrade() -> None:
    op.execute(read_down_sql(DOWN_FILE))
