from __future__ import annotations

from decimal import Decimal

from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession


async def parameter(session: AsyncSession, fy: str, key: str, regime: str = "BOTH") -> Decimal:
    result = await session.execute(
        text(
            "SELECT value FROM tax_parameters WHERE fy=:fy AND key=:key "
            "AND regime IN (CAST(:regime AS tax_regime),'BOTH') "
            "ORDER BY regime=CAST(:regime AS tax_regime) DESC LIMIT 1"
        ),
        {"fy": fy, "key": key, "regime": regime},
    )
    value = result.scalar_one_or_none()
    if value is None:
        raise HTTPException(
            status_code=422, detail=f"Missing tax parameter '{key}' for {fy}/{regime}"
        )
    return value
