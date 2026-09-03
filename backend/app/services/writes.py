from __future__ import annotations

from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import CurrentUser
from app.schemas.api import LogIncomeInput, NewSavingsAccountInput, RecordBalancesInput
from app.services.snapshots import refresh_networth_snapshot


async def create_savings_account(
    session: AsyncSession, user: CurrentUser, payload: NewSavingsAccountInput
) -> UUID:
    institution = await session.execute(
        text("""
          INSERT INTO institutions(name,platform_kind,country,is_active)
          VALUES(:name,'BANK','IN',true)
          ON CONFLICT(name) DO UPDATE SET is_active=true
          RETURNING id
        """),
        {"name": payload.institution.strip()},
    )
    institution_id = institution.scalar_one()
    purpose_type = {
        "none": "NONE",
        "floor": "OPERATING",
        "target": "ACCUMULATING",
    }[payload.threshold_mode]
    number = payload.account_number
    created = await session.execute(
        text("""
          INSERT INTO accounts(
            user_id,institution_id,kind,label,currency,number_last4,number_ct,
            ifsc_ct,branch,holder,status,purpose,purpose_type,balance_floor,
            balance_target,opened_on
          ) VALUES(
            :uid,:institution,'SAVINGS',:label,'INR',:last4,
            CASE WHEN :has_number THEN sm_encrypt(:number) END,
            CASE WHEN :has_ifsc THEN sm_encrypt(:ifsc) END,
            :branch,CAST(:holder AS holder_type),'ACTIVE',:purpose,
            CAST(:purpose_type AS purpose_type),:floor,:target,:opened
          ) RETURNING id
        """),
        {
            "uid": user.id,
            "institution": institution_id,
            "label": payload.nickname.strip(),
            "last4": number[-4:] if number else None,
            "has_number": number is not None,
            "number": number,
            "has_ifsc": payload.ifsc is not None,
            "ifsc": payload.ifsc,
            "branch": payload.branch.strip() or None,
            "holder": payload.holder.upper(),
            "purpose": payload.purpose.strip() or None,
            "purpose_type": purpose_type,
            "floor": payload.threshold if payload.threshold_mode == "floor" else None,
            "target": payload.threshold if payload.threshold_mode == "target" else None,
            "opened": payload.opened_on,
        },
    )
    account_id = created.scalar_one()
    await session.execute(
        text("""
          INSERT INTO account_snapshots(account_id,as_of,balance,currency,source)
          VALUES(:account,:as_of,:balance,'INR','MANUAL')
        """),
        {
            "account": account_id,
            "as_of": payload.balance_as_of,
            "balance": payload.opening_balance,
        },
    )
    await refresh_networth_snapshot(session, user.id)
    return account_id


async def record_balances(
    session: AsyncSession, user: CurrentUser, payload: RecordBalancesInput
) -> int:
    for item in payload.balances:
        await session.execute(
            text("""
                INSERT INTO account_snapshots (account_id,as_of,balance,currency,source)
                SELECT a.id,CURRENT_DATE,:amount,a.currency,'MANUAL'
                  FROM accounts a WHERE a.id=:account_id
                ON CONFLICT (account_id,as_of) DO UPDATE SET
                  balance=EXCLUDED.balance,currency=EXCLUDED.currency,
                  source=EXCLUDED.source,recorded_at=now()
            """),
            {"account_id": item.account_id, "amount": item.amount},
        )
    await refresh_networth_snapshot(session, user.id)
    return len(payload.balances)


KIND_TO_DB = {
    "salary": "SALARY",
    "professional": "PROFESSIONAL",
    "interest": "INTEREST",
    "coupon": "INTEREST",
    "dividend": "DIVIDEND",
    "capital_gain": "CAPITAL_GAIN",
    "reimbursement": "REIMBURSEMENT",
    "other": "OTHER",
}


async def log_income(session: AsyncSession, user: CurrentUser, payload: LogIncomeInput) -> UUID:
    tds_present = payload.tds_section is not None
    result = await session.execute(
        text("""
            INSERT INTO income_entries (
              user_id,origin,kind,payer_name,received_on,gross_ct,tds_ct,
              tds_section,currency,is_taxable,exemption_ref,note
            ) VALUES (
              :uid,'MANUAL',CAST(:kind AS income_kind),:payer,:received,
              sm_encrypt(:gross),CASE WHEN :tds_present THEN sm_encrypt(:tds) END,
              :section,'INR',:taxable,:exemption,:note
            ) RETURNING id
        """),
        {
            "uid": user.id,
            "kind": KIND_TO_DB[payload.kind],
            "payer": payload.payer,
            "received": payload.date,
            "gross": format(payload.gross, "f"),
            "tds": format(payload.tds, "f"),
            "tds_present": tds_present,
            "section": payload.tds_section,
            "taxable": payload.taxable,
            "exemption": None if payload.taxable else "User marked non-taxable",
            "note": payload.note,
        },
    )
    return result.scalar_one()
