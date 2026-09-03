"""Physical assets, the IRDAI depreciation slab, insurance policies, claims and obligations.

Executes db/schema/005_assets_insurance.sql, which is the reviewed source of truth for this
revision. See docs/DATABASE.md for the reasoning behind each constraint.

Revision ID: 0005
Revises: 0004
"""

from alembic import op

from migrations.sql import read_down_sql, read_sql

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None

SQL_FILE = "005_assets_insurance.sql"
DOWN_FILE = "005_assets_insurance.down.sql"


def upgrade() -> None:
    op.execute(read_sql(SQL_FILE))


def downgrade() -> None:
    op.execute(read_down_sql(DOWN_FILE))
