"""Goals, import batches, audit log, row-level security policies and the read views.

Executes db/schema/007_goals_audit_views.sql, which is the reviewed source of truth for this
revision. See docs/DATABASE.md for the reasoning behind each constraint.

Revision ID: 0007
Revises: 0006
"""

from alembic import op

from migrations.sql import read_down_sql, read_sql

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None

SQL_FILE = "007_goals_audit_views.sql"
DOWN_FILE = "007_goals_audit_views.down.sql"


def upgrade() -> None:
    op.execute(read_sql(SQL_FILE))


def downgrade() -> None:
    op.execute(read_down_sql(DOWN_FILE))
