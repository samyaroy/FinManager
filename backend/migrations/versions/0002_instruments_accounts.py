"""Instrument identity keyed on uid, provider identifier mapping, institutions and accounts.

Executes db/schema/002_instruments_accounts.sql, which is the reviewed source of truth for this
revision. See docs/DATABASE.md for the reasoning behind each constraint.

Revision ID: 0002
Revises: 0001
"""

from alembic import op

from migrations.sql import read_down_sql, read_sql

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None

SQL_FILE = "002_instruments_accounts.sql"
DOWN_FILE = "002_instruments_accounts.down.sql"


def upgrade() -> None:
    op.execute(read_sql(SQL_FILE))


def downgrade() -> None:
    op.execute(read_down_sql(DOWN_FILE))
