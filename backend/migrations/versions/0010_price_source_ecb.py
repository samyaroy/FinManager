"""The ECB price_source value, and FX provider health moved from RBI to ECB.

ALTER TYPE … ADD VALUE runs in its own autocommit block: PostgreSQL will not
let a transaction use an enum value it added, and the SQL file that follows
uses it. Executes db/schema/010_price_source_ecb.sql afterwards.

Revision ID: 0010
Revises: 0009
"""

from alembic import op

from migrations.sql import read_down_sql, read_sql

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None

SQL_FILE = "010_price_source_ecb.sql"
DOWN_FILE = "010_price_source_ecb.down.sql"


def upgrade() -> None:
    with op.get_context().autocommit_block():
        op.execute("ALTER TYPE price_source ADD VALUE IF NOT EXISTS 'ECB'")
    op.execute(read_sql(SQL_FILE))


def downgrade() -> None:
    op.execute(read_down_sql(DOWN_FILE))
