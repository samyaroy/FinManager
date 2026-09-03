from __future__ import annotations

from calendar import monthrange
from datetime import date
from decimal import Decimal

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

MONTHS = {"MONTHLY": 1, "QUARTERLY": 3, "HALF_YEARLY": 6, "ANNUAL": 12}
PAYMENTS_PER_YEAR = {"MONTHLY": 12, "QUARTERLY": 4, "HALF_YEARLY": 2, "ANNUAL": 1}


def add_months(value: date, months: int) -> date:
    target = value.month - 1 + months
    year = value.year + target // 12
    month = target % 12 + 1
    return date(year, month, min(value.day, monthrange(year, month)[1]))


def payment_dates(first: date, last: date | None, frequency: str, until: date) -> list[date]:
    end = min(last or until, until)
    if frequency == "ON_MATURITY":
        return [last] if last and first <= last <= until else []
    step = MONTHS[frequency]
    dates: list[date] = []
    current = first
    while current <= end:
        dates.append(current)
        current = add_months(current, step)
    return dates


def per_payment(basis: Decimal, rate: Decimal, frequency: str) -> Decimal:
    if frequency == "ON_MATURITY":
        return (basis * rate / Decimal(100)).quantize(Decimal("0.000001"))
    return (basis * rate / Decimal(100) / PAYMENTS_PER_YEAR[frequency]).quantize(
        Decimal("0.000001")
    )


async def generate_schedule_payments(session: AsyncSession, until: date) -> int:
    result = await session.execute(
        text("SELECT * FROM income_schedules WHERE is_active ORDER BY id")
    )
    inserted = 0
    for schedule in result.mappings():
        amount = per_payment(schedule["basis_amount"], schedule["rate"], schedule["frequency"])
        for due_on in payment_dates(
            schedule["first_due_on"], schedule["last_due_on"], schedule["frequency"], until
        ):
            write = await session.execute(
                text("""
                    INSERT INTO schedule_payments (schedule_id,due_on,amount,currency)
                    VALUES (:id,:due,:amount,:currency)
                    ON CONFLICT (schedule_id,due_on) DO NOTHING
                    RETURNING id
                """),
                {
                    "id": schedule["id"],
                    "due": due_on,
                    "amount": amount,
                    "currency": schedule["currency"],
                },
            )
            if write.scalar_one_or_none() is not None:
                inserted += 1
    return inserted


async def post_due_schedule_payments(session: AsyncSession) -> int:
    """Atomically turn due projections into their single derived income row."""
    result = await session.execute(
        text("""
        SELECT p.id,p.amount,p.currency,s.user_id,s.source_id,s.label,s.is_exempt,
               COALESCE(src.kind,'INTEREST'::income_kind) AS kind,
               COALESCE(src.payer_name,s.label) AS payer,
               src.exemption_ref
          FROM schedule_payments p JOIN income_schedules s ON s.id=p.schedule_id
          LEFT JOIN income_sources src ON src.id=s.source_id
         WHERE p.status='SCHEDULED' AND p.due_on<=CURRENT_DATE
         ORDER BY p.due_on,p.id FOR UPDATE OF p
    """)
    )
    posted = 0
    for payment in result.mappings():
        write = await session.execute(
            text("""
          INSERT INTO income_entries(user_id,origin,schedule_payment_id,source_id,kind,payer_name,received_on,gross_ct,currency,is_taxable,exemption_ref,note)
          VALUES(:uid,'DERIVED',:payment,:source,CAST(:kind AS income_kind),:payer,CURRENT_DATE,sm_encrypt(:gross),CAST(:currency AS ccy),:taxable,:exemption,'Posted from generated schedule')
          ON CONFLICT(schedule_payment_id) DO NOTHING RETURNING id
        """),
            {
                "uid": payment["user_id"],
                "payment": payment["id"],
                "source": payment["source_id"],
                "kind": payment["kind"],
                "payer": payment["payer"],
                "gross": format(payment["amount"], "f"),
                "currency": payment["currency"],
                "taxable": not payment["is_exempt"],
                "exemption": payment["exemption_ref"] if payment["is_exempt"] else None,
            },
        )
        if write.scalar_one_or_none() is not None:
            await session.execute(
                text(
                    "UPDATE schedule_payments SET status='POSTED',posted_on=CURRENT_DATE,actual_amount=amount WHERE id=:id"
                ),
                {"id": payment["id"]},
            )
            posted += 1
    return posted
