"""Daily closes (price_daily) and the backdated-amendment guard.

Executes db/schema/009_price_daily.sql, which is the reviewed source of truth for this
revision. See docs/DAILY_PRICE_HISTORY.md §4.1.

Revision ID: 0009
Revises: 0008
"""

from alembic import op

from migrations.sql import read_down_sql, read_sql

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None

SQL_FILE = "009_price_daily.sql"
DOWN_FILE = "009_price_daily.down.sql"


def upgrade() -> None:
    op.execute(read_sql(SQL_FILE))


def downgrade() -> None:
    op.execute(read_down_sql(DOWN_FILE))
