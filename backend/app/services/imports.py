from __future__ import annotations

import csv
import hashlib
import io
from datetime import datetime
from decimal import Decimal

from fastapi import HTTPException, UploadFile
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import CurrentUser
from app.schemas.api import ImportResultDTO, NewTransactionInput
from app.services.ledger import post_transaction
from app.services.snapshots import refresh_networth_snapshot

MAPPERS = {
    "zerodha": (
        {
            "date": "trade_date",
            "instrument": "symbol",
            "isin": "isin",
            "quantity": "quantity",
            "price": "price",
            "kind": "trade_type",
        },
        {"buy": "buy", "sell": "sell"},
        "%Y-%m-%d",
        "Zerodha",
    ),
    "icici-direct": (
        {
            "date": "Transaction Date",
            "instrument": "Stock Symbol",
            "isin": "ISIN Code",
            "quantity": "Quantity",
            "price": "Rate",
            "kind": "Action",
        },
        {"Buy": "buy", "Sell": "sell"},
        "%d-%b-%Y",
        "ICICI Direct",
    ),
    "vested": (
        {
            "date": "Date",
            "instrument": "Symbol",
            "quantity": "Quantity",
            "price": "Price",
            "amount": "Amount",
            "kind": "Side",
        },
        {"BUY": "buy", "SELL": "sell"},
        "%m/%d/%Y",
        "Vested",
    ),
    "coindcx": (
        {
            "date": "created_at",
            "instrument": "market",
            "quantity": "total_quantity",
            "price": "avg_price",
            "kind": "side",
        },
        {"buy": "buy", "sell": "sell"},
        "ISO",
        "CoinDCX",
    ),
    "cams-cas": (
        {
            "date": "Date",
            "instrument": "Scheme Name",
            "isin": "ISIN",
            "quantity": "Units",
            "price": "NAV",
            "amount": "Amount",
            "kind": "Transaction Type",
        },
        {"Purchase": "buy", "Redemption": "sell"},
        "%d-%b-%Y",
        "CAMS",
    ),
}


def _date(value: str, pattern: str):
    if pattern == "ISO":
        return datetime.fromisoformat(value.replace("Z", "+00:00")).date()
    return datetime.strptime(value, pattern).date()


async def import_csv(
    session: AsyncSession,
    user: CurrentUser,
    mapper_name: str,
    upload: UploadFile,
) -> ImportResultDTO:
    config = MAPPERS.get(mapper_name)
    if config is None:
        raise HTTPException(status_code=404, detail=f"Unknown import mapper '{mapper_name}'")
    columns, kinds, date_pattern, broker = config
    content = await upload.read()
    digest = hashlib.sha256(content).hexdigest()
    decoded = content.decode("utf-8-sig")
    source_rows = list(csv.DictReader(io.StringIO(decoded)))
    account = await session.execute(
        text(
            """SELECT a.id FROM accounts a JOIN institutions i ON i.id=a.institution_id WHERE lower(a.label)=lower(:broker) OR lower(i.name) LIKE lower(:like) ORDER BY a.created_at LIMIT 1"""
        ),
        {"broker": broker, "like": f"%{broker}%"},
    )
    account_id = account.scalar_one_or_none()
    if account_id is None:
        raise HTTPException(status_code=422, detail=f"No account is configured for {broker}")
    batch = await session.execute(
        text(
            """INSERT INTO import_batches(user_id,account_id,mapper,file_name,file_sha256,rows_seen) VALUES(:uid,:aid,:mapper,:name,:sha,:seen) RETURNING id"""
        ),
        {
            "uid": user.id,
            "aid": account_id,
            "mapper": mapper_name,
            "name": upload.filename or "upload.csv",
            "sha": digest,
            "seen": len(source_rows),
        },
    )
    batch_id = batch.scalar_one()
    written = 0
    skipped = 0
    for index, row in enumerate(source_rows, start=2):
        canonical = {key: row.get(header, "").strip() for key, header in columns.items()}
        source_ref = f"{digest}:{index}"
        exists = await session.execute(
            text("SELECT 1 FROM transactions WHERE account_id=:aid AND source_ref=:ref"),
            {"aid": account_id, "ref": source_ref},
        )
        if exists.scalar_one_or_none():
            skipped += 1
            continue
        try:
            kind = kinds[canonical["kind"]]
            quantity = Decimal(canonical["quantity"])
            price = Decimal(canonical.get("price") or "0")
            amount = Decimal(canonical.get("amount") or "0")
            if amount == 0:
                amount = price * quantity
            payload = NewTransactionInput(
                date=_date(canonical["date"], date_pattern),
                kind=kind,
                instrument=canonical.get("instrument") or canonical.get("isin"),
                broker=broker,
                quantity=quantity,
                amount=amount,
                note=f"Imported from {upload.filename or 'CSV'}",
                category_key="mutual-funds"
                if mapper_name == "cams-cas"
                else "crypto"
                if mapper_name == "coindcx"
                else "equity-us"
                if mapper_name == "vested"
                else "equity-indian",
            )
            await post_transaction(
                session, user, payload, source_ref=source_ref, import_batch_id=batch_id
            )
            written += 1
        except (KeyError, ValueError, ArithmeticError):
            skipped += 1
    await session.execute(
        text(
            "UPDATE import_batches SET rows_written=:written,rows_skipped=:skipped,finished_at=now() WHERE id=:id"
        ),
        {"written": written, "skipped": skipped, "id": batch_id},
    )
    if written:
        await refresh_networth_snapshot(session, user.id)
    return ImportResultDTO(
        batch_id=batch_id, rows_seen=len(source_rows), rows_written=written, rows_skipped=skipped
    )
