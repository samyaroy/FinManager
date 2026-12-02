"""networth_snapshots: the one stored computed value, and always rebuildable.

A snapshot for date D is materialised only once every market has closed for
D (the 08:30 IST job does yesterday), from the ledger and price_daily, by
`materialise_snapshot`. The nightly job and `rebuild_networth_snapshots` call
that same function, so the two paths cannot disagree.

The live dashboard figure is not a snapshot: `live_totals` and `live_lines`
compute it from tax_lots and latest_prices on every request, as the nightly
job used to at 23:55, mid-way through the US session.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import Sessions

ZERO = Decimal(0)
REBUILD_CHUNK_DAYS = 31

DEPOSIT_KINDS = {"FIXED_DEPOSIT", "RECURRING_DEPOSIT", "POST_OFFICE_MIS"}
CASH_KINDS = {"SAVINGS", "CURRENT"}
LIABILITY_KINDS = {"CREDIT_CARD", "LOAN"}


class SnapshotError(RuntimeError):
    """A date that cannot be valued honestly, e.g. a lot with no FX rate."""


# ---------------------------------------------------------------------------
# As of a date: the materialised series
# ---------------------------------------------------------------------------


@dataclass
class DaySnapshot:
    on: date
    investable: Decimal
    physical: Decimal
    protection: Decimal
    liabilities: Decimal
    lines: dict[str, tuple[Decimal, Decimal]]
    warnings: list[str] = field(default_factory=list)


async def compute_snapshot(session: AsyncSession, user_id: UUID, on: date) -> DaySnapshot:
    """Net worth at the end of `on`, from the ledger, closes and dated balances.

    Holdings use holding_value_daily (ledger quantity × the latest close on or
    before `on` × the FX rate on `on`). A holding with no close at all is
    valued at cost, never at 0, and named in the warnings. Balances, valuations
    and surrender values use the latest observation on or before `on`.
    """
    lines: dict[str, list[Decimal]] = defaultdict(lambda: [ZERO, ZERO])
    warnings: list[str] = []
    holdings = await session.execute(
        text("""
            SELECT i.uid, instrument_category(i.kind, i.country)::text AS category,
                   hv.value_inr, hv.cost_basis_inr, hv.missing_price, hv.missing_fx
              FROM holding_value_daily(:uid, :on, :on) hv
              JOIN instruments i ON i.id = hv.instrument_id
             ORDER BY i.uid
        """),
        {"uid": user_id, "on": on},
    )
    for row in holdings.mappings():
        cost = row["cost_basis_inr"]
        if cost is None:
            raise SnapshotError(f"{row['uid']}: no FX rate for a lot's trade date")
        value = row["value_inr"]
        if value is None:
            if row["missing_fx"]:
                raise SnapshotError(f"{row['uid']}: no FX rate on or before {on}")
            warnings.append(f"{row['uid']}: no close on or before {on}; valued at cost")
            value = cost
        lines[row["category"]][0] += value
        lines[row["category"]][1] += cost

    balances = await session.execute(
        text("""
            SELECT DISTINCT ON (s.account_id)
                   a.kind::text AS kind,
                   s.balance * fx_convert(1, s.currency, 'INR', s.as_of) AS inr
              FROM account_snapshots s
              JOIN accounts a ON a.id = s.account_id
             WHERE a.user_id = :uid AND s.as_of <= :on
             ORDER BY s.account_id, s.as_of DESC
        """),
        {"uid": user_id, "on": on},
    )
    liabilities = ZERO
    for row in balances.mappings():
        kind, inr = row["kind"], row["inr"]
        if kind in LIABILITY_KINDS:
            liabilities += abs(inr)
            continue
        category = (
            "SAVINGS" if kind in CASH_KINDS
            else "DEPOSITS" if kind in DEPOSIT_KINDS
            else "PPF" if kind == "PPF"
            else None
        )
        if category is None:
            continue  # demat cash and wallets were never part of the total
        lines[category][0] += inr
        lines[category][1] += inr

    physical = (
        await session.execute(
            text("""
                SELECT COALESCE(sum(v.value * fx_convert(1, v.currency, 'INR', v.as_of)), 0)
                  FROM physical_assets p
                  JOIN LATERAL (
                    SELECT av.value, av.currency, av.as_of FROM asset_valuations av
                     WHERE av.asset_id = p.id AND av.as_of <= :on
                     ORDER BY av.as_of DESC LIMIT 1
                  ) v ON true
                 WHERE p.user_id = :uid AND (p.disposed_on IS NULL OR p.disposed_on > :on)
            """),
            {"uid": user_id, "on": on},
        )
    ).scalar_one()
    protection = (
        await session.execute(
            text("""
                SELECT COALESCE(sum(v.surrender_value * fx_convert(1, v.currency, 'INR', v.as_of)), 0)
                  FROM policies p
                  JOIN LATERAL (
                    SELECT pv.surrender_value, pv.currency, pv.as_of FROM policy_valuations pv
                     WHERE pv.policy_id = p.id AND pv.as_of <= :on
                     ORDER BY pv.as_of DESC LIMIT 1
                  ) v ON true
                 WHERE p.user_id = :uid
            """),
            {"uid": user_id, "on": on},
        )
    ).scalar_one()
    investable = sum((value for value, _cost in lines.values()), ZERO)
    return DaySnapshot(
        on=on,
        investable=investable,
        physical=physical,
        protection=protection,
        liabilities=liabilities,
        lines={category: (value, cost) for category, (value, cost) in sorted(lines.items())},
        warnings=warnings,
    )


async def materialise_snapshot(session: AsyncSession, user_id: UUID, on: date) -> DaySnapshot:
    """Compute `on` and upsert it with its category lines, in the caller's transaction."""
    day = await compute_snapshot(session, user_id, on)
    await session.execute(
        text("""
            INSERT INTO networth_snapshots(
              user_id, as_of, investable, physical, protection, liabilities, currency)
            VALUES (:uid, :on, :investable, :physical, :protection, :liabilities, 'INR')
            ON CONFLICT (user_id, as_of) DO UPDATE SET
              investable = EXCLUDED.investable, physical = EXCLUDED.physical,
              protection = EXCLUDED.protection, liabilities = EXCLUDED.liabilities,
              computed_at = now()
        """),
        {
            "uid": user_id,
            "on": on,
            "investable": day.investable,
            "physical": day.physical,
            "protection": day.protection,
            "liabilities": day.liabilities,
        },
    )
    await session.execute(
        text("DELETE FROM networth_snapshot_lines WHERE user_id = :uid AND as_of = :on"),
        {"uid": user_id, "on": on},
    )
    if day.lines:
        await session.execute(
            text("""
                INSERT INTO networth_snapshot_lines(user_id, as_of, category, value, cost_basis)
                VALUES (:uid, :on, CAST(:category AS asset_class), :value, :cost)
            """),
            [
                {"uid": user_id, "on": on, "category": category, "value": value, "cost": cost}
                for category, (value, cost) in day.lines.items()
            ],
        )
    return day


@dataclass
class RebuildResult:
    written: list[date] = field(default_factory=list)
    failed: dict[date, str] = field(default_factory=dict)
    warnings: list[str] = field(default_factory=list)


async def rebuild_networth_snapshots(
    sessions: Sessions, user_id: UUID, first: date, last: date
) -> RebuildResult:
    """Recompute every date in [first, last] through the nightly path.

    One transaction per month of dates, one savepoint per date: a date that
    cannot be valued (no FX rate yet) is skipped and reported, not allowed
    to abort the rest.
    """
    result = RebuildResult()
    day = first
    while day <= last:
        chunk_end = min(last, day + timedelta(days=REBUILD_CHUNK_DAYS - 1))
        async with sessions.scoped(user_id) as session:
            current = day
            while current <= chunk_end:
                try:
                    async with session.begin_nested():
                        snapshot = await materialise_snapshot(session, user_id, current)
                    result.written.append(current)
                    result.warnings.extend(snapshot.warnings)
                except (SnapshotError, DBAPIError) as exc:
                    message = str(getattr(exc, "orig", None) or exc).splitlines()[0]
                    result.failed[current] = message[:300]
                current += timedelta(days=1)
        day = chunk_end + timedelta(days=1)
    # The same holding missing a close on 300 days is one fact, not 300.
    result.warnings = list(dict.fromkeys(_collapse(result.warnings)))
    return result


def _collapse(messages: list[str]) -> list[str]:
    return [message.split(": no close on or before")[0] + ": valued at cost (no close)"
            if ": no close on or before" in message else message for message in messages]


async def series_start(session: AsyncSession, user_id: UUID) -> date | None:
    """The first date this user has anything to value."""
    return (
        await session.execute(
            text("""
                SELECT min(d) FROM (
                  SELECT min(trade_date) AS d FROM transactions WHERE user_id = :uid
                  UNION ALL
                  SELECT min(s.as_of) FROM account_snapshots s
                    JOIN accounts a ON a.id = s.account_id WHERE a.user_id = :uid
                  UNION ALL
                  SELECT min(v.as_of) FROM asset_valuations v
                    JOIN physical_assets p ON p.id = v.asset_id WHERE p.user_id = :uid
                ) firsts
            """),
            {"uid": user_id},
        )
    ).scalar_one_or_none()


async def snapshot_rebuild_from(
    session: AsyncSession, user_id: UUID, through: date
) -> date | None:
    """The earliest date in the series that is missing or computed from stale inputs.

    Stale means a transaction, balance or close dated on or before the
    snapshot date arrived after the snapshot was computed: a backdated BUY
    changes every snapshot since its trade date.
    """
    start = await series_start(session, user_id)
    if start is None or start > through:
        return None
    return (
        await session.execute(
            text("""
                SELECT min(d) FROM (
                  SELECT min(g::date) AS d
                    FROM generate_series(CAST(:start AS date), CAST(:through AS date),
                                         interval '1 day') g
                   WHERE NOT EXISTS (SELECT 1 FROM networth_snapshots s
                                      WHERE s.user_id = :uid AND s.as_of = g::date)
                  UNION ALL
                  SELECT min(t.trade_date) FROM transactions t
                   WHERE t.user_id = :uid AND t.trade_date <= :through
                     AND t.created_at > (SELECT min(s.computed_at) FROM networth_snapshots s
                                          WHERE s.user_id = :uid AND s.as_of >= t.trade_date)
                  UNION ALL
                  SELECT min(b.as_of) FROM account_snapshots b
                    JOIN accounts a ON a.id = b.account_id
                   WHERE a.user_id = :uid AND b.as_of <= :through
                     AND b.recorded_at > (SELECT min(s.computed_at) FROM networth_snapshots s
                                           WHERE s.user_id = :uid AND s.as_of >= b.as_of)
                  UNION ALL
                  SELECT min(p.trade_date) FROM price_daily p
                   WHERE p.trade_date <= :through
                     AND p.fetched_at > now() - interval '7 days'
                     AND p.instrument_id IN (SELECT instrument_id FROM transactions
                                              WHERE user_id = :uid AND instrument_id IS NOT NULL)
                     AND p.fetched_at > (SELECT min(s.computed_at) FROM networth_snapshots s
                                          WHERE s.user_id = :uid AND s.as_of >= p.trade_date)
                ) candidates
            """),
            {"uid": user_id, "start": start, "through": through},
        )
    ).scalar_one_or_none()


# ---------------------------------------------------------------------------
# Live: what the dashboard shows now, never stored
# ---------------------------------------------------------------------------

LIVE_TOTALS_SQL = """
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
  SELECT h.value+c.value AS investable, p.value AS physical, pr.value AS protection,
         l.value AS liabilities,
         h.value+c.value+p.value+pr.value-l.value AS total
  FROM holding_value h,cash_value c,physical_value p,
       protection_value pr,liabilities_value l
"""

LIVE_LINES_SQL = """
  WITH position_lines AS (
    SELECT instrument_category(i.kind, i.country) AS category,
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
  SELECT category::text AS category, SUM(value) AS value, SUM(cost_basis) AS cost_basis
  FROM all_lines GROUP BY category ORDER BY category
"""


async def live_totals(session: AsyncSession) -> dict[str, Decimal]:
    """Net worth now, from tax_lots and latest_prices, inside the caller's RLS scope."""
    return dict((await session.execute(text(LIVE_TOTALS_SQL))).mappings().one())


async def live_lines(session: AsyncSession) -> list[dict]:
    """Per-category value and cost now, the same categories the snapshot lines use."""
    return [dict(row) for row in (await session.execute(text(LIVE_LINES_SQL))).mappings()]
