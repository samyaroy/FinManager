"""Price partitions that never run out, and the ingest_runs log.

Executes db/schema/008_price_partitions.sql, which is the reviewed source of truth for this
revision. See docs/DAILY_PRICE_HISTORY.md §3.1 and docs/PRICE_HISTORY_NOTES.md.

Revision ID: 0008
Revises: 0007
"""

from alembic import op

from migrations.sql import read_down_sql, read_sql

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None

SQL_FILE = "008_price_partitions.sql"
DOWN_FILE = "008_price_partitions.down.sql"


def upgrade() -> None:
    op.execute(read_sql(SQL_FILE))


def downgrade() -> None:
    op.execute(read_down_sql(DOWN_FILE))
