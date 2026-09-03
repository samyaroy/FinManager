"""Extensions, domains, enums, ISIN and financial-year functions, encryption helpers, users.

Executes db/schema/001_foundations.sql, which is the reviewed source of truth for this
revision. See docs/DATABASE.md for the reasoning behind each constraint.

Revision ID: 0001
Revises: -
"""

from alembic import op

from migrations.sql import read_down_sql, read_sql

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None

SQL_FILE = "001_foundations.sql"
DOWN_FILE = "001_foundations.down.sql"


def upgrade() -> None:
    op.execute(read_sql(SQL_FILE))


def downgrade() -> None:
    op.execute(read_down_sql(DOWN_FILE))
