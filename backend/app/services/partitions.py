"""price_snapshots partition upkeep. The SQL lives in migration 0008."""

from __future__ import annotations

from datetime import date

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

DEFAULT_NOT_EMPTY = (
    "price_snapshots_default holds {rows} row(s); it should stay empty. "
    "Run ensure_price_snapshot_partitions() or the maintain-partitions job."
)


async def ensure_partitions(
    session: AsyncSession, first: date | None = None, last: date | None = None
) -> int:
    """Create missing monthly partitions; with no range, DEFAULT's months through month +2."""
    result = await session.execute(
        text("SELECT ensure_price_snapshot_partitions(:first, :last)"),
        {"first": first, "last": last},
    )
    return int(result.scalar_one())


async def default_partition_rows(session: AsyncSession) -> int:
    result = await session.execute(text("SELECT count(*) FROM price_snapshots_default"))
    return int(result.scalar_one())
