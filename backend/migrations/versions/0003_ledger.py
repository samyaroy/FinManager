"""Append-only transaction ledger with sign conventions, plus FIFO tax lots and disposals.

Executes db/schema/003_ledger.sql, which is the reviewed source of truth for this
revision. See docs/DATABASE.md for the reasoning behind each constraint.

Revision ID: 0003
Revises: 0002
"""

from alembic import op

from migrations.sql import read_down_sql, read_sql

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

SQL_FILE = "003_ledger.sql"
DOWN_FILE = "003_ledger.down.sql"


def upgrade() -> None:
    op.execute(read_sql(SQL_FILE))


def downgrade() -> None:
    op.execute(read_down_sql(DOWN_FILE))
