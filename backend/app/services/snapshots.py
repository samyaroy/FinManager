from __future__ import annotations

from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession


async def refresh_networth_snapshot(session: AsyncSession, user_id: UUID) -> None:
    """Refresh today's totals and investable category lines in this transaction."""
    await session.execute(
        text("""
          WITH holding_value AS (
            SELECT COALESCE(SUM(
              l.qty_remaining*COALESCE(lp.price,l.cost_per_unit)*
              fx_convert(1,i.currency,'INR',CURRENT_DATE)
            ),0) AS value
            FROM tax_lots l
            JOIN instruments i ON i.id=l.instrument_id
            LEFT JOIN latest_prices lp ON lp.instrument_id=i.id
            WHERE l.qty_remaining>0
          ), cash_value AS (
            SELECT COALESCE(SUM(
              b.balance*fx_convert(1,b.currency,'INR',b.as_of)
            ),0) AS value
            FROM v_account_latest_balance b
            JOIN accounts a ON a.id=b.account_id
            WHERE a.kind IN (
              'SAVINGS','CURRENT','PPF','FIXED_DEPOSIT',
              'RECURRING_DEPOSIT','POST_OFFICE_MIS'
            )
          ), physical_value AS (
            SELECT COALESCE(SUM(
              v.value*fx_convert(1,v.currency,'INR',v.as_of)
            ),0) AS value
            FROM physical_assets p
            JOIN LATERAL (
              SELECT * FROM asset_valuations av
              WHERE av.asset_id=p.id ORDER BY av.as_of DESC LIMIT 1
            ) v ON true WHERE p.disposed_on IS NULL
          ), protection_value AS (
            SELECT COALESCE(SUM(
              v.surrender_value*fx_convert(1,v.currency,'INR',v.as_of)
            ),0) AS value
            FROM policies p
            JOIN LATERAL (
              SELECT * FROM policy_valuations pv
              WHERE pv.policy_id=p.id ORDER BY pv.as_of DESC LIMIT 1
            ) v ON true
          ), liabilities_value AS (
            SELECT COALESCE(SUM(
              abs(b.balance)*fx_convert(1,b.currency,'INR',b.as_of)
            ),0) AS value
            FROM v_account_latest_balance b
            JOIN accounts a ON a.id=b.account_id
            WHERE a.kind IN ('CREDIT_CARD','LOAN')
          )
          INSERT INTO networth_snapshots(
            user_id,as_of,investable,physical,protection,liabilities,currency
          )
          SELECT :uid,CURRENT_DATE,h.value+c.value,p.value,pr.value,l.value,'INR'
          FROM holding_value h,cash_value c,physical_value p,
               protection_value pr,liabilities_value l
          ON CONFLICT(user_id,as_of) DO UPDATE SET
            investable=EXCLUDED.investable,physical=EXCLUDED.physical,
            protection=EXCLUDED.protection,liabilities=EXCLUDED.liabilities,
            computed_at=now()
        """),
        {"uid": user_id},
    )
    await session.execute(
        text("DELETE FROM networth_snapshot_lines WHERE user_id=:uid AND as_of=CURRENT_DATE"),
        {"uid": user_id},
    )
    await session.execute(
        text("""
          WITH position_lines AS (
            SELECT
              CASE
                WHEN i.kind='MUTUAL_FUND' THEN 'MUTUAL_FUNDS'::asset_class
                WHEN i.kind IN ('BOND','SGB') THEN 'BONDS'::asset_class
                WHEN i.kind='CRYPTO' THEN 'CRYPTO'::asset_class
                WHEN i.kind IN ('EQUITY','ETF','REIT') AND i.country='IN'
                  THEN 'EQUITY_IN'::asset_class
                WHEN i.kind IN ('EQUITY','ETF','REIT') AND i.country='US'
                  THEN 'EQUITY_US'::asset_class
                WHEN i.kind IN ('EQUITY','ETF','REIT') AND i.country='AE'
                  THEN 'EQUITY_AE'::asset_class
                ELSE 'OTHER'::asset_class
              END AS category,
              l.qty_remaining*COALESCE(lp.price,l.cost_per_unit)*
                fx_convert(1,i.currency,'INR',CURRENT_DATE) AS value,
              l.qty_remaining*l.cost_per_unit*
                fx_convert(1,i.currency,'INR',l.opened_on) AS cost_basis
            FROM tax_lots l
            JOIN instruments i ON i.id=l.instrument_id
            LEFT JOIN latest_prices lp ON lp.instrument_id=i.id
            WHERE l.qty_remaining>0
          ), account_lines AS (
            SELECT
              CASE
                WHEN a.kind IN ('SAVINGS','CURRENT') THEN 'SAVINGS'::asset_class
                WHEN a.kind IN (
                  'FIXED_DEPOSIT','RECURRING_DEPOSIT','POST_OFFICE_MIS'
                ) THEN 'DEPOSITS'::asset_class
                WHEN a.kind='PPF' THEN 'PPF'::asset_class
                ELSE 'OTHER'::asset_class
              END AS category,
              b.balance*fx_convert(1,b.currency,'INR',b.as_of) AS value,
              b.balance*fx_convert(1,b.currency,'INR',b.as_of) AS cost_basis
            FROM v_account_latest_balance b
            JOIN accounts a ON a.id=b.account_id
            WHERE a.kind IN (
              'SAVINGS','CURRENT','PPF','FIXED_DEPOSIT',
              'RECURRING_DEPOSIT','POST_OFFICE_MIS'
            )
          ), all_lines AS (
            SELECT * FROM position_lines UNION ALL SELECT * FROM account_lines
          )
          INSERT INTO networth_snapshot_lines(
            user_id,as_of,category,value,cost_basis
          )
          SELECT :uid,CURRENT_DATE,category,SUM(value),SUM(cost_basis)
          FROM all_lines GROUP BY category
        """),
        {"uid": user_id},
    )
