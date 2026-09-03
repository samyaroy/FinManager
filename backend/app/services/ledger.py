from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import CurrentUser
from app.schemas.api import NewTransactionInput
from app.services.common import ZERO, decimal


@dataclass
class FifoLot:
    opened_on: date
    quantity: Decimal
    cost_per_unit: Decimal


@dataclass(frozen=True)
class FifoDisposal:
    lot_index: int
    quantity: Decimal
    cost_per_unit: Decimal
    proceeds_per_unit: Decimal


def consume_fifo(lots: list[FifoLot], quantity: Decimal, proceeds: Decimal) -> list[FifoDisposal]:
    """Consume positive `quantity` without introducing binary floating point."""
    remaining = quantity
    disposals: list[FifoDisposal] = []
    for index, lot in enumerate(lots):
        if remaining == 0:
            break
        if lot.quantity <= 0:
            continue
        take = min(lot.quantity, remaining)
        disposals.append(FifoDisposal(index, take, lot.cost_per_unit, proceeds))
        lot.quantity -= take
        remaining -= take
    if remaining:
        raise ValueError(f"sell exceeds the open position by {format(remaining, 'f')} units")
    return disposals


async def _resolve_account(session: AsyncSession, broker: str):
    result = await session.execute(
        text("""
            SELECT a.id, trim(a.currency::text) AS currency
              FROM accounts a JOIN institutions i ON i.id=a.institution_id
             WHERE lower(a.label)=lower(:broker) OR lower(i.name)=lower(:broker)
             ORDER BY CASE WHEN lower(a.label)=lower(:broker) THEN 0 ELSE 1 END
             LIMIT 1
        """),
        {"broker": broker},
    )
    row = result.mappings().one_or_none()
    if row is None:
        raise HTTPException(
            status_code=422, detail=f"No account matches broker or institution '{broker}'"
        )
    return row


async def _resolve_instrument(session: AsyncSession, value: str | None):
    if not value:
        return None
    result = await session.execute(
        text("""
            SELECT i.id, trim(i.currency::text) AS currency
              FROM instruments i
             WHERE lower(i.uid)=lower(:value) OR lower(i.name)=lower(:value)
                OR EXISTS (
                    SELECT 1 FROM instrument_identifiers ii
                     WHERE ii.instrument_id=i.id
                       AND (lower(ii.external_id)=lower(:value)
                            OR lower(split_part(ii.external_id,'.',1))=lower(:value))
                )
             LIMIT 1
        """),
        {"value": value},
    )
    row = result.mappings().one_or_none()
    if row is None:
        raise HTTPException(status_code=422, detail=f"Unknown instrument '{value}'")
    return row


def _normalise(
    kind: str, quantity: Decimal | None, amount: Decimal
) -> tuple[str, Decimal, Decimal]:
    db_kind = kind.upper()
    qty = abs(quantity or ZERO)
    cash = abs(amount)
    if kind == "buy":
        cash = -cash
    elif kind == "sell":
        qty = -qty
    elif kind in {"withdrawal", "fee"}:
        cash = -cash
    return db_kind, qty, cash


async def post_transaction(
    session: AsyncSession,
    user: CurrentUser,
    payload: NewTransactionInput,
    *,
    source_ref: str | None = None,
    import_batch_id: UUID | None = None,
) -> UUID:
    account = await _resolve_account(session, payload.broker)
    instrument = await _resolve_instrument(session, payload.instrument)
    db_kind, quantity, cash = _normalise(payload.kind, payload.quantity, payload.amount)
    if payload.kind in {"buy", "sell"} and quantity == 0:
        raise HTTPException(
            status_code=422, detail="Buy and sell transactions require a non-zero quantity"
        )
    price = abs(cash / quantity) if payload.kind in {"buy", "sell"} else None
    currency = instrument["currency"] if instrument else account["currency"]
    result = await session.execute(
        text("""
            INSERT INTO transactions (
                user_id, account_id, instrument_id, txn_type, quantity, price,
                cash_delta, currency, trade_date, source_ref, import_batch_id, note
            ) VALUES (
                :user_id, :account_id, :instrument_id, CAST(:txn_type AS txn_type),
                :quantity, :price, :cash, :currency, :trade_date, :source_ref,
                :import_batch_id, :note
            ) RETURNING id
        """),
        {
            "user_id": user.id,
            "account_id": account["id"],
            "instrument_id": instrument["id"] if instrument else None,
            "txn_type": db_kind,
            "quantity": quantity,
            "price": price,
            "cash": cash,
            "currency": currency,
            "trade_date": payload.date,
            "source_ref": source_ref,
            "import_batch_id": import_batch_id,
            "note": payload.note,
        },
    )
    transaction_id = result.scalar_one()
    if instrument and payload.kind in {"buy", "sell"}:
        await _apply_lot_change(
            session,
            user.id,
            account["id"],
            instrument["id"],
            transaction_id,
            payload.date,
            quantity,
            price or ZERO,
            currency,
        )
    return transaction_id


async def _apply_lot_change(
    session: AsyncSession,
    user_id: UUID,
    account_id: UUID,
    instrument_id: UUID,
    transaction_id: UUID,
    traded_on: date,
    signed_quantity: Decimal,
    price: Decimal,
    currency: str,
) -> None:
    if signed_quantity > 0:
        await session.execute(
            text("""
                INSERT INTO tax_lots (
                    user_id,account_id,instrument_id,open_txn_id,opened_on,
                    qty_opened,qty_remaining,cost_per_unit,currency
                ) VALUES (:uid,:aid,:iid,:tid,:day,:qty,:qty,:cost,:currency)
            """),
            {
                "uid": user_id,
                "aid": account_id,
                "iid": instrument_id,
                "tid": transaction_id,
                "day": traded_on,
                "qty": signed_quantity,
                "cost": price,
                "currency": currency,
            },
        )
        return

    result = await session.execute(
        text("""
            SELECT id,opened_on,qty_remaining,cost_per_unit
              FROM tax_lots
             WHERE user_id=:uid AND account_id=:aid AND instrument_id=:iid
               AND qty_remaining>0
             ORDER BY opened_on,id FOR UPDATE
        """),
        {"uid": user_id, "aid": account_id, "iid": instrument_id},
    )
    db_lots = result.mappings().all()
    states = [
        FifoLot(r["opened_on"], decimal(r["qty_remaining"]), decimal(r["cost_per_unit"]))
        for r in db_lots
    ]
    try:
        disposals = consume_fifo(states, abs(signed_quantity), price)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)
        ) from exc
    for disposal in disposals:
        lot = db_lots[disposal.lot_index]
        await session.execute(
            text("UPDATE tax_lots SET qty_remaining=qty_remaining-:qty WHERE id=:id"),
            {"qty": disposal.quantity, "id": lot["id"]},
        )
        await session.execute(
            text("""
                INSERT INTO lot_disposals (
                    lot_id,close_txn_id,disposed_on,qty_disposed,
                    proceeds_per_unit,cost_per_unit,currency,holding_days
                ) VALUES (:lot,:txn,:day,:qty,:proceeds,:cost,:currency,:days)
            """),
            {
                "lot": lot["id"],
                "txn": transaction_id,
                "day": traded_on,
                "qty": disposal.quantity,
                "proceeds": price,
                "cost": disposal.cost_per_unit,
                "currency": currency,
                "days": (traded_on - lot["opened_on"]).days,
            },
        )


async def reverse_transaction(
    session: AsyncSession, user: CurrentUser, transaction_id: UUID
) -> UUID:
    result = await session.execute(
        text("SELECT * FROM transactions WHERE id=:id FOR UPDATE"), {"id": transaction_id}
    )
    original = result.mappings().one_or_none()
    if original is None:
        raise HTTPException(status_code=404, detail="Transaction not found")
    result = await session.execute(
        text("""
            INSERT INTO transactions (
                user_id,account_id,instrument_id,txn_type,quantity,price,cash_delta,
                fees,taxes,currency,trade_date,reverses_id,note
            ) VALUES (
                :uid,:aid,:iid,'REVERSAL',-:qty,:price,-:cash,:fees,:taxes,
                :currency,CURRENT_DATE,:original,:note
            ) RETURNING id
        """),
        {
            "uid": user.id,
            "aid": original["account_id"],
            "iid": original["instrument_id"],
            "qty": original["quantity"],
            "price": original["price"],
            "cash": original["cash_delta"],
            "fees": original["fees"],
            "taxes": original["taxes"],
            "currency": original["currency"],
            "original": original["id"],
            "note": f"Reversal of {original['id']}",
        },
    )
    reversal_id = result.scalar_one()
    if original["instrument_id"]:
        await rebuild_lots(session, user.id, original["instrument_id"])
    return reversal_id


async def rebuild_lots(session: AsyncSession, user_id: UUID, instrument_id: UUID) -> None:
    """Recompute lots while treating a transaction and its reversal as cancelled."""
    await session.execute(
        text(
            "DELETE FROM lot_disposals WHERE lot_id IN (SELECT id FROM tax_lots WHERE user_id=:uid AND instrument_id=:iid)"
        ),
        {"uid": user_id, "iid": instrument_id},
    )
    await session.execute(
        text("DELETE FROM tax_lots WHERE user_id=:uid AND instrument_id=:iid"),
        {"uid": user_id, "iid": instrument_id},
    )
    result = await session.execute(
        text("""
            SELECT t.* FROM transactions t
             WHERE t.user_id=:uid AND t.instrument_id=:iid AND t.txn_type<>'REVERSAL'
               AND NOT EXISTS (SELECT 1 FROM transactions r WHERE r.reverses_id=t.id)
             ORDER BY t.trade_date,t.created_at,t.id
        """),
        {"uid": user_id, "iid": instrument_id},
    )
    for txn in result.mappings():
        if txn["txn_type"] in {"BUY", "SIP"}:
            await _apply_lot_change(
                session,
                user_id,
                txn["account_id"],
                instrument_id,
                txn["id"],
                txn["trade_date"],
                decimal(txn["quantity"]),
                decimal(txn["price"]),
                txn["currency"],
            )
        elif txn["txn_type"] == "SELL":
            await _apply_lot_change(
                session,
                user_id,
                txn["account_id"],
                instrument_id,
                txn["id"],
                txn["trade_date"],
                decimal(txn["quantity"]),
                decimal(txn["price"]),
                txn["currency"],
            )
