"""Income sources, generated payment schedules, income entries, TDS and tax compliance.

Executes db/schema/006_income_tax.sql, which is the reviewed source of truth for this
revision. See docs/DATABASE.md for the reasoning behind each constraint.

Revision ID: 0006
Revises: 0005
"""

from alembic import op

from migrations.sql import read_down_sql, read_sql

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None

SQL_FILE = "006_income_tax.sql"
DOWN_FILE = "006_income_tax.down.sql"


def upgrade() -> None:
    op.execute(read_sql(SQL_FILE))


def downgrade() -> None:
    op.execute(read_down_sql(DOWN_FILE))
