from __future__ import annotations

from datetime import date
from decimal import Decimal

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession


async def convert(
    session: AsyncSession,
    amount: Decimal,
    from_currency: str,
    to_currency: str,
    on: date,
) -> Decimal:
    result = await session.execute(
        text("SELECT fx_convert(:amount,CAST(:source AS ccy),CAST(:target AS ccy),:on)"),
        {"amount": amount, "source": from_currency, "target": to_currency, "on": on},
    )
    return result.scalar_one()
