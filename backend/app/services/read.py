from __future__ import annotations

import calendar as month_calendar
from datetime import date
from decimal import Decimal
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas.api import (
    AccountDTO,
    AdvanceTaxRungDTO,
    AllocationEntryDTO,
    AttentionDTO,
    BalancePointDTO,
    BondDTO,
    BrokerRollupDTO,
    CalendarEventDTO,
    CreditCardDTO,
    DepositDTO,
    ForeignAssetDTO,
    FxRateDTO,
    HoldingDTO,
    IncomeEntryDTO,
    IncomeSummaryDTO,
    InstrumentDTO,
    KindAmountDTO,
    MonthAmountDTO,
    MutualFundDTO,
    NetWorthDTO,
    OtherAssetDTO,
    PhysicalAssetDTO,
    PolicyDTO,
    PpfDTO,
    PricedDTO,
    ProviderHealthDTO,
    ReconciliationDTO,
    ScheduledPaymentDTO,
    ScheduleDTO,
    SplitLegDTO,
    SplitPositionDTO,
    TaxDocumentDTO,
    TaxSourceDTO,
    TransactionDTO,
    TrendPointDTO,
)
from app.services.analytics import xirr
from app.services.common import (
    CATEGORY_LABELS,
    ZERO,
    category_for_instrument,
    decimal,
    financial_year_bounds,
    instrument_traits,
    isin_status,
    iso_now,
    money_of,
    percentage,
)
from app.services.snapshots import live_lines, live_totals


async def rows(session: AsyncSession, sql: str, params: dict[str, Any] | None = None):
    result = await session.execute(text(sql), params or {})
    return result.mappings().all()


async def holdings(session: AsyncSession) -> list[HoldingDTO]:
    data = await rows(
        session,
        """
        SELECT l.account_id, l.instrument_id, i.uid, i.name, i.isin,
               i.kind::text AS kind, i.legal_form::text AS legal_form,
               trim(i.currency::text) AS currency, i.exchange, i.country,
               a.label AS broker, SUM(l.qty_remaining) AS quantity,
               SUM(l.qty_remaining * l.cost_per_unit *
                   fx_convert(1,i.currency,'INR',l.opened_on)) AS cost_basis_inr,
               SUM(l.qty_remaining * l.cost_per_unit) / NULLIF(SUM(l.qty_remaining), 0) AS avg_cost,
               lp.price, lp.ts, lp.source::text AS price_source,
               lp.staleness::text AS staleness,
               fx_convert(1,i.currency,'INR',CURRENT_DATE) AS fx_rate,
               previous.price AS previous_price
          FROM tax_lots l
          JOIN instruments i ON i.id = l.instrument_id
          JOIN accounts a ON a.id = l.account_id
          LEFT JOIN latest_prices lp ON lp.instrument_id = i.id
          LEFT JOIN LATERAL (
            SELECT ps.price FROM price_snapshots ps
             WHERE ps.instrument_id = i.id
               AND (lp.ts IS NULL OR ps.ts < lp.ts)
             ORDER BY ps.ts DESC LIMIT 1
          ) previous ON true
         WHERE l.qty_remaining > 0
         GROUP BY l.account_id, l.instrument_id, i.uid, i.name, i.isin, i.kind,
                  i.legal_form, i.currency, i.exchange, i.country, a.label,
                  lp.price, lp.ts, lp.source, lp.staleness, previous.price
         ORDER BY i.name, a.label
        """,
    )
    output: list[HoldingDTO] = []
    for item in data:
        currency = item["currency"]
        quantity = decimal(item["quantity"])
        average = decimal(item["avg_cost"])
        native_price = decimal(item["price"] if item["price"] is not None else average)
        fx = decimal(item["fx_rate"])
        invested_inr = decimal(item["cost_basis_inr"])
        native_value = quantity * native_price
        value_inr = native_value * fx
        gain = value_inr - invested_inr
        previous = decimal(
            item["previous_price"] if item["previous_price"] is not None else native_price
        )
        day_change = (native_price - previous) * quantity * fx
        kind = item["kind"]
        asset_class, legal_form = instrument_traits(kind, item["legal_form"])
        ticker = item["uid"].split(":", 1)[1] if item["uid"].startswith("CG:") else None
        if item["uid"].startswith("ISIN:"):
            ticker = None
        source = item["staleness"] or "DERIVED"
        as_of = item["ts"] or iso_now()
        category = category_for_instrument(kind, item["country"])
        output.append(
            HoldingDTO(
                id=f"{item['instrument_id']}:{item['account_id']}",
                instrument=InstrumentDTO(
                    uid=item["uid"],
                    name=item["name"],
                    ticker=ticker,
                    isin=item["isin"].strip() if item["isin"] else None,
                    isin_status=isin_status(item["isin"], kind),
                    asset_class=asset_class,
                    legal_form=legal_form,
                    currency=currency,
                    exchange=item["exchange"]
                    if item["exchange"] in {"NSE", "BSE", "NASDAQ", "NYSE", "DFM", "ADX", "OTC"}
                    else None,
                    category_key=category,
                ),
                broker=item["broker"],
                quantity=quantity,
                average_cost=money_of(average, currency),
                invested=money_of(invested_inr),
                price=PricedDTO(
                    price=money_of(native_price, currency),
                    source=source,
                    as_of=as_of,
                    provider=item["price_source"] or "ledger",
                ),
                value_inr=money_of(value_inr),
                value_native=money_of(native_value, currency),
                unrealised=money_of(gain),
                unrealised_pct=percentage(gain, invested_inr),
                day_change=money_of(day_change),
                day_change_pct=percentage(native_price - previous, previous),
            )
        )
    return output


async def networth(session: AsyncSession) -> NetWorthDTO:
    """The live headline: tax_lots × latest_prices now, never a stored snapshot.

    networth_snapshots holds completed days only (yesterday is materialised at
    08:30 IST, once every market has closed), so the dashboard computes the
    figure for "now" itself, exactly as the 23:55 job used to.
    """
    totals = await live_totals(session)
    lines = await live_lines(session)
    target = (
        await session.execute(
            text(
                """SELECT target_amount FROM goals WHERE NOT is_achieved
                    ORDER BY target_date NULLS LAST LIMIT 1"""
            )
        )
    ).scalar_one_or_none()
    item = {
        "as_of": date.today(),
        "currency": "INR",
        "investable": totals["investable"],
        "physical": totals["physical"],
        "protection": totals["protection"],
        "liabilities": totals["liabilities"],
        "total": totals["total"],
        "invested": sum((decimal(line["cost_basis"]) for line in lines), ZERO),
        "target": target,
    }
    currency = item["currency"]
    invested = decimal(item["invested"])
    investable = decimal(item["investable"])
    have = investable + decimal(item["physical"]) + decimal(item["protection"])
    change = investable - invested
    positions = await holdings(session)
    position_value = sum((decimal(row.value_inr.amount) for row in positions), ZERO)
    day_change = sum((decimal(row.day_change.amount) for row in positions), ZERO)
    flow_rows = await rows(
        session,
        """SELECT trade_date,
                  cash_delta*fx_convert(1,currency,'INR',trade_date) AS value
             FROM transactions WHERE instrument_id IS NOT NULL
             ORDER BY trade_date,created_at""",
    )
    cashflows = [(row["trade_date"], decimal(row["value"])) for row in flow_rows]
    if position_value:
        cashflows.append((item["as_of"], position_value))
    return_xirr = xirr(cashflows)
    return NetWorthDTO(
        investable=money_of(investable, currency),
        total_including_assets=money_of(item["total"], currency),
        have=money_of(have, currency),
        owe=money_of(item["liabilities"], currency),
        invested=money_of(invested, currency),
        day_change=money_of(day_change, currency),
        day_change_pct=percentage(day_change, investable - day_change),
        all_time_change=money_of(change, currency),
        all_time_change_pct=percentage(change, invested),
        xirr_pct=float(return_xirr * Decimal(100)) if return_xirr is not None else None,
        target=money_of(item["target"], currency),
        projected_target_date=None,
        as_of=iso_now(),
    )


async def trend(
    session: AsyncSession, first: date | None = None, last: date | None = None
) -> list[TrendPointDTO]:
    return [
        TrendPointDTO(date=r["as_of"], value=money_of(r["total"], r["currency"]))
        for r in await rows(
            session,
            """SELECT as_of, total, trim(currency::text) AS currency FROM networth_snapshots
                WHERE (CAST(:first AS date) IS NULL OR as_of >= :first)
                  AND (CAST(:last AS date) IS NULL OR as_of <= :last)
                ORDER BY as_of""",
            {"first": first, "last": last},
        )
    ]


async def allocation(session: AsyncSession) -> list[AllocationEntryDTO]:
    """Allocation now, from the same live lines as the headline."""
    targets = {
        row["category"]: row["target_pct"]
        for row in await rows(
            session,
            """SELECT category::text AS category, target_pct FROM target_allocations
                WHERE valid @> CURRENT_DATE""",
        )
    }
    data = [
        {
            "category": line["category"],
            "value": line["value"],
            "invested": line["cost_basis"],
            "target_pct": targets.get(line["category"]),
        }
        for line in await live_lines(session)
    ]
    result: list[AllocationEntryDTO] = []
    for item in data:
        key, label = CATEGORY_LABELS[item["category"]]
        current, invested = decimal(item["value"]), decimal(item["invested"])
        gain = current - invested
        result.append(
            AllocationEntryDTO(
                key=key,
                label=label,
                current=money_of(current),
                invested=money_of(invested),
                gain=money_of(gain),
                gain_pct=percentage(gain, invested),
                day_change=money_of(0),
                xirr_pct=None,
                target_pct=float(item["target_pct"]) if item["target_pct"] is not None else None,
            )
        )
    return result


async def attention(session: AsyncSession) -> list[AttentionDTO]:
    data = await rows(session, "SELECT * FROM v_account_attention ORDER BY reason, label")
    output: list[AttentionDTO] = []
    for item in data:
        reason = item["reason"]
        if reason == "BELOW_TARGET":
            continue
        kind = "dormant" if reason == "DORMANT" else "below_floor"
        output.append(
            AttentionDTO(
                id=str(item["account_id"]),
                kind=kind,
                badge="Dormant" if kind == "dormant" else "Below floor",
                headline=item["label"],
                detail=item["purpose"] or "Account needs attention",
                href="/networth/category/savings",
            )
        )
    maturities = await rows(
        session,
        """SELECT id,label,matures_on,status::text AS status
             FROM accounts
            WHERE (status='ACTIVE' AND matures_on BETWEEN CURRENT_DATE AND CURRENT_DATE + 90)
               OR (status='MATURED' AND matures_on IS NOT NULL)
            ORDER BY matures_on""",
    )
    for item in maturities:
        matured = item["status"] == "MATURED" or item["matures_on"] < date.today()
        output.append(
            AttentionDTO(
                id=str(item["id"]),
                kind="maturing",
                badge="Matured" if matured else "Maturing",
                headline=item["label"],
                detail=("Matured on " if matured else "Matures on ")
                + item["matures_on"].isoformat(),
                href="/networth/category/deposits",
            )
        )
    cards = await rows(
        session,
        """SELECT a.id,a.label,a.credit_limit,COALESCE(abs(b.balance),0) AS used
             FROM accounts a
             LEFT JOIN v_account_latest_balance b ON b.account_id=a.id
            WHERE a.kind='CREDIT_CARD' AND a.status='ACTIVE'
              AND COALESCE(abs(b.balance),0)/NULLIF(a.credit_limit,0)>=0.30""",
    )
    for item in cards:
        output.append(
            AttentionDTO(
                id=str(item["id"]),
                kind="utilisation",
                badge=f"{percentage(decimal(item['used']), decimal(item['credit_limit'])):.1f}%",
                headline=f"{item['label']} utilisation is above 30%",
                detail="High credit utilisation can affect the credit profile.",
                href="/networth/category/credit-cards",
            )
        )
    return output


async def accounts(session: AsyncSession) -> list[AccountDTO]:
    data = await rows(
        session,
        """
        SELECT a.*, i.name AS institution, b.balance, b.currency AS balance_currency,
               b.as_of FROM accounts a JOIN institutions i ON i.id=a.institution_id
          LEFT JOIN v_account_latest_balance b ON b.account_id=a.id
         WHERE a.kind IN ('SAVINGS','CURRENT') AND a.status IN ('ACTIVE','DORMANT')
         ORDER BY i.name, a.label
    """,
    )
    output: list[AccountDTO] = []
    for item in data:
        target_mode = item["purpose_type"] == "ACCUMULATING"
        output.append(
            AccountDTO(
                id=str(item["id"]),
                institution=item["institution"],
                nickname=item["label"],
                purpose=item["purpose"] or "",
                branch=item["branch"] or "",
                holder=item["holder"]
                .lower()
                .replace("first", "Single")
                .replace("second", "Single")
                .replace("joint", "Joint"),
                status=item["status"].lower(),
                balance=money_of(
                    item["balance"], (item["balance_currency"] or item["currency"]).strip()
                ),
                threshold_mode="target" if target_mode else "floor",
                threshold=money_of(
                    item["balance_target"] if target_mode else item["balance_floor"],
                    item["currency"].strip(),
                )
                if (item["balance_target"] if target_mode else item["balance_floor"]) is not None
                else None,
                last_updated=item["as_of"] or date.today(),
                category_key="savings",
            )
        )
    return output


async def balance_history(session: AsyncSession) -> list[BalancePointDTO]:
    data = await rows(
        session,
        """
        SELECT to_char(s.as_of, 'YYYY-MM') AS month, s.account_id, s.balance,
               trim(s.currency::text) AS currency
          FROM account_snapshots s JOIN accounts a ON a.id=s.account_id
         WHERE a.kind IN ('SAVINGS','CURRENT') ORDER BY s.as_of, s.account_id
    """,
    )
    return [
        BalancePointDTO(
            month=r["month"],
            account_id=str(r["account_id"]),
            balance=money_of(r["balance"], r["currency"]),
        )
        for r in data
    ]


async def deposits(session: AsyncSession) -> list[DepositDTO]:
    type_map = {"FIXED_DEPOSIT": "FD", "RECURRING_DEPOSIT": "RD", "POST_OFFICE_MIS": "MIS"}
    data = await rows(
        session,
        """
        SELECT a.*, i.name AS institution FROM accounts a JOIN institutions i ON i.id=a.institution_id
         WHERE a.kind IN ('FIXED_DEPOSIT','RECURRING_DEPOSIT','POST_OFFICE_MIS') ORDER BY a.matures_on
    """,
    )
    return [
        DepositDTO(
            id=str(r["id"]),
            institution=r["institution"],
            type=type_map[r["kind"]],
            booked_via=r["institution"],
            opened=r["opened_on"] or date.today(),
            matures=r["matures_on"] or date.today(),
            status=r["status"].lower(),
            principal=money_of(r["principal"], r["currency"].strip()),
            maturity_value=money_of(r["maturity_value"] or r["principal"], r["currency"].strip()),
            rate_pct=float(r["interest_rate"]),
        )
        for r in data
    ]


async def bonds(session: AsyncSession) -> list[BondDTO]:
    data = await rows(
        session,
        """
        SELECT p.instrument_id, p.name, p.isin, p.kind::text AS kind, p.quantity,
               p.cost_basis, p.currency::text AS currency, COALESCE(lp.price*p.quantity,p.cost_basis) AS current,
               a.label AS account_label, a.number_last4, COALESCE(s.last_due_on,a.matures_on) AS matures,
               s.rate, s.frequency::text AS frequency, ins.name AS issuer
          FROM v_positions_by_instrument p
          LEFT JOIN latest_prices lp ON lp.instrument_id=p.instrument_id
          LEFT JOIN tax_lots l ON l.instrument_id=p.instrument_id AND l.user_id=p.user_id AND l.qty_remaining>0
          LEFT JOIN accounts a ON a.id=l.account_id
          LEFT JOIN institutions ins ON ins.id=a.institution_id
          LEFT JOIN income_schedules s ON s.instrument_id=p.instrument_id AND s.is_active
         WHERE p.kind IN ('BOND','SGB') GROUP BY p.instrument_id,p.name,p.isin,p.kind,p.quantity,p.cost_basis,p.currency,lp.price,a.label,a.number_last4,s.last_due_on,a.matures_on,s.rate,s.frequency,ins.name
    """,
    )
    output = []
    for r in data:
        output.append(
            BondDTO(
                id=str(r["instrument_id"]),
                issuer=r["issuer"] or "Unknown issuer",
                scheme=r["name"],
                isin=r["isin"].strip() if r["isin"] else None,
                isin_status=isin_status(r["isin"], r["kind"]),
                units=decimal(r["quantity"]),
                held_via=r["account_label"] or "",
                demat=f"•••• {r['number_last4']}" if r["number_last4"] else "",
                matures=r["matures"] or date.today(),
                bond_type="SGB" if r["kind"] == "SGB" else "NCD",
                invested=money_of(r["cost_basis"]),
                current=money_of(r["current"]),
                coupon_pct=float(r["rate"] or 0),
                frequency=(r["frequency"] or "ANNUAL").lower(),
            )
        )
    return output


async def ppf(session: AsyncSession) -> list[PpfDTO]:
    data = await rows(
        session,
        """
        SELECT a.*, i.name AS institution, b.balance,
          COALESCE((SELECT SUM(t.cash_delta) FROM transactions t WHERE t.account_id=a.id AND t.txn_type='DEPOSIT' AND indian_fy(t.trade_date)=indian_fy(CURRENT_DATE)),0) AS contributed,
          b.as_of FROM accounts a JOIN institutions i ON i.id=a.institution_id
          LEFT JOIN v_account_latest_balance b ON b.account_id=a.id WHERE a.kind='PPF'
    """,
    )
    return [
        PpfDTO(
            id=str(r["id"]),
            institution=r["institution"],
            account=f"•••• {r['number_last4'] or 'XXXX'}",
            branch=r["branch"] or "",
            opened=r["opened_on"] or date.today(),
            matures=r["matures_on"] or date.today(),
            balance=money_of(r["balance"], r["currency"].strip()),
            contributed_this_fy=money_of(r["contributed"], r["currency"].strip()),
        )
        for r in data
    ]


async def mutual_funds(session: AsyncSession) -> list[MutualFundDTO]:
    data = await rows(
        session,
        """
        SELECT p.instrument_id,p.name,p.quantity,p.cost_basis,p.avg_cost,p.currency::text AS currency,
               i.sector, a.number_last4, ins.name AS fund_house, lp.price,lp.ts,lp.source::text AS source,lp.staleness::text AS staleness
          FROM v_positions_by_instrument p JOIN instruments i ON i.id=p.instrument_id
          LEFT JOIN latest_prices lp ON lp.instrument_id=p.instrument_id
          LEFT JOIN tax_lots l ON l.instrument_id=p.instrument_id AND l.user_id=p.user_id AND l.qty_remaining>0
          LEFT JOIN accounts a ON a.id=l.account_id LEFT JOIN institutions ins ON ins.id=a.institution_id
         WHERE p.kind='MUTUAL_FUND' GROUP BY p.instrument_id,p.name,p.quantity,p.cost_basis,p.avg_cost,p.currency,i.sector,a.number_last4,ins.name,lp.price,lp.ts,lp.source,lp.staleness
    """,
    )
    output = []
    for r in data:
        current = decimal(r["price"] or r["avg_cost"]) * decimal(r["quantity"])
        invested = decimal(r["cost_basis"])
        gain = current - invested
        currency = r["currency"].strip()
        output.append(
            MutualFundDTO(
                id=str(r["instrument_id"]),
                fund_house=r["fund_house"] or "",
                scheme=r["name"],
                category=r["sector"] or "Mutual fund",
                folio=f"•••• {r['number_last4'] or 'XXXX'}",
                units=decimal(r["quantity"]),
                invested=money_of(invested, currency),
                current=money_of(current, currency),
                nav=PricedDTO(
                    price=money_of(r["price"] or r["avg_cost"], currency),
                    source=r["staleness"] or "DERIVED",
                    as_of=r["ts"] or iso_now(),
                    provider=r["source"] or "ledger",
                ),
                gain=money_of(gain, currency),
                gain_pct=percentage(gain, invested),
                xirr_pct=None,
            )
        )
    return output


async def other_assets(session: AsyncSession) -> list[OtherAssetDTO]:
    data = await rows(
        session,
        """SELECT p.id,p.name,p.kind::text AS kind,p.currency::text AS currency,v.value,v.as_of,v.source_ref FROM physical_assets p LEFT JOIN LATERAL (SELECT * FROM asset_valuations av WHERE av.asset_id=p.id ORDER BY av.as_of DESC LIMIT 1) v ON true WHERE p.kind='OTHER' AND p.disposed_on IS NULL""",
    )
    return [
        OtherAssetDTO(
            id=str(r["id"]),
            item=r["name"],
            type=r["kind"].title(),
            value=money_of(r["value"], r["currency"].strip()),
            note=r["source_ref"] or "",
            last_updated=r["as_of"] or date.today(),
        )
        for r in data
    ]


async def physical_assets(session: AsyncSession) -> list[PhysicalAssetDTO]:
    data = await rows(
        session,
        """SELECT p.*,vd.registration_no,v.value,v.as_of,v.method::text AS value_method FROM physical_assets p LEFT JOIN vehicle_details vd ON vd.asset_id=p.id LEFT JOIN LATERAL (SELECT * FROM asset_valuations av WHERE av.asset_id=p.id ORDER BY av.as_of DESC LIMIT 1) v ON true WHERE p.kind IN ('VEHICLE','JEWELLERY') AND p.disposed_on IS NULL ORDER BY p.name""",
    )
    output = []
    for r in data:
        paid = decimal(r["acquisition_cost"])
        value = decimal(r["value"] if r["value"] is not None else paid)
        change = value - paid
        output.append(
            PhysicalAssetDTO(
                id=str(r["id"]),
                item=r["name"],
                kind=r["kind"].lower(),
                registration=r["registration_no"],
                acquired=r["acquired_on"],
                weight_grams=None,
                method=(r["value_method"] or r["method"]).replace("_", " ").title(),
                paid=money_of(paid, r["currency"].strip()),
                value_now=money_of(value, r["currency"].strip()),
                change=money_of(change, r["currency"].strip()),
                change_pct=percentage(change, paid),
                last_updated=r["as_of"] or r["acquired_on"],
            )
        )
    return output


async def policies(session: AsyncSession) -> list[PolicyDTO]:
    data = await rows(
        session,
        """SELECT p.*,v.surrender_value FROM policies p LEFT JOIN LATERAL (SELECT surrender_value FROM policy_valuations pv WHERE pv.policy_id=p.id ORDER BY pv.as_of DESC LIMIT 1) v ON true ORDER BY p.renewal_date""",
    )

    def broad_kind(kind: str) -> str:
        return (
            "motor" if kind == "MOTOR" else "health" if kind in {"HEALTH", "ACCIDENT"} else "life"
        )

    return [
        PolicyDTO(
            id=str(r["id"]),
            policy=r["name"],
            number=f"•••• {r['policy_no_last4'] or 'XXXX'}",
            kind=broad_kind(r["kind"]),
            subtype=r["kind"].replace("_", " ").title(),
            insurer=r["insurer"],
            cover=money_of(r["sum_assured"], r["currency"].strip()),
            annual_premium=money_of(r["premium"], r["currency"].strip()),
            renewal=r["renewal_date"] or r["end_date"] or r["start_date"],
            nominee=r["nominee_name"],
            surrender_value=money_of(r["surrender_value"], r["currency"].strip())
            if r["surrender_value"] is not None
            else None,
            deduction_section=r["deduction_section"],
        )
        for r in data
    ]


async def credit_cards(session: AsyncSession) -> list[CreditCardDTO]:
    data = await rows(
        session,
        """SELECT a.*,i.name AS institution,COALESCE(abs(b.balance),0) AS utilised FROM accounts a JOIN institutions i ON i.id=a.institution_id LEFT JOIN v_account_latest_balance b ON b.account_id=a.id WHERE a.kind='CREDIT_CARD' AND a.status<>'CLOSED'""",
    )
    output = []
    for r in data:
        limit = decimal(r["credit_limit"])
        used = decimal(r["utilised"])
        available = max(ZERO, limit - used)
        output.append(
            CreditCardDTO(
                id=str(r["id"]),
                card=r["institution"],
                variant=r["label"],
                last4=r["number_last4"] or "XXXX",
                status="blocked" if r["status"] == "DORMANT" else "active",
                limit=money_of(limit, r["currency"].strip()),
                utilised=money_of(used, r["currency"].strip()),
                available=money_of(available, r["currency"].strip()),
                utilisation_pct=percentage(used, limit),
                due_date=date.today(),
            )
        )
    return output


async def broker_rollup(session: AsyncSession) -> list[BrokerRollupDTO]:
    data = await rows(
        session,
        """SELECT v.*,i.platform_kind::text AS platform_kind, a.number_last4, COALESCE(SUM(l.qty_remaining*COALESCE(lp.price,l.cost_per_unit)),v.cost_basis) AS current FROM v_positions_by_account v JOIN accounts a ON a.id=v.account_id JOIN institutions i ON i.id=a.institution_id JOIN tax_lots l ON l.account_id=v.account_id AND l.qty_remaining>0 LEFT JOIN latest_prices lp ON lp.instrument_id=l.instrument_id GROUP BY v.user_id,v.account_id,v.account_label,v.institution,v.account_kind,v.open_positions,v.cost_basis,i.platform_kind,a.number_last4""",
    )
    total = sum((decimal(r["current"]) for r in data), ZERO)
    kind_map = {
        "DEMAT_BROKER": "Broker",
        "US_BROKER": "Broker",
        "BANK": "Bank",
        "EXCHANGE_WALLET": "Exchange",
        "AMC_DIRECT": "Registrar",
    }
    return [
        BrokerRollupDTO(
            id=str(r["account_id"]),
            platform=r["institution"],
            type=kind_map.get(r["platform_kind"], "Broker"),
            depository_ref=f"•••• {r['number_last4']}" if r["number_last4"] else r["account_label"],
            positions=r["open_positions"],
            invested=money_of(r["cost_basis"]),
            current=money_of(r["current"]),
            pnl=money_of(decimal(r["current"]) - decimal(r["cost_basis"])),
            share_pct=percentage(decimal(r["current"]), total),
        )
        for r in data
    ]


async def split_positions(session: AsyncSession) -> list[SplitPositionDTO]:
    parents = await rows(session, "SELECT * FROM v_split_positions ORDER BY name")
    output = []
    for parent in parents:
        legs = await rows(
            session,
            """SELECT a.label AS broker,SUM(l.qty_remaining) AS quantity,SUM(l.qty_remaining*l.cost_per_unit)/SUM(l.qty_remaining) AS average_cost,i.currency::text AS currency FROM tax_lots l JOIN accounts a ON a.id=l.account_id JOIN instruments i ON i.id=l.instrument_id WHERE l.instrument_id=:id AND l.qty_remaining>0 GROUP BY a.label,i.currency ORDER BY a.label""",
            {"id": parent["instrument_id"]},
        )
        currency = parent["currency"].strip()
        output.append(
            SplitPositionDTO(
                instrument=parent["name"],
                isin=parent["isin"].strip() if parent["isin"] else None,
                legs=[
                    SplitLegDTO(
                        broker=r["broker"],
                        quantity=decimal(r["quantity"]),
                        average_cost=money_of(r["average_cost"], r["currency"].strip()),
                    )
                    for r in legs
                ],
                blended_average_cost=money_of(parent["avg_cost"], currency),
                total_quantity=decimal(parent["quantity"]),
            )
        )
    return output


async def reconciliation(session: AsyncSession) -> list[ReconciliationDTO]:
    # The existing schema records import batches but has no legacy-sheet summary
    # table. Returning an empty comparison is honest; fabricating a baseline is not.
    return []


async def transactions(session: AsyncSession) -> list[TransactionDTO]:
    data = await rows(
        session,
        """SELECT t.*,i.name AS instrument_name,i.kind::text AS instrument_kind,i.country,a.label AS broker FROM transactions t JOIN accounts a ON a.id=t.account_id LEFT JOIN instruments i ON i.id=t.instrument_id ORDER BY t.trade_date DESC,t.created_at DESC""",
    )
    allowed = {
        "BUY": "buy",
        "SELL": "sell",
        "DIVIDEND": "dividend",
        "INTEREST": "interest",
        "DEPOSIT": "deposit",
        "WITHDRAWAL": "withdrawal",
        "FEE": "fee",
    }
    output = []
    for r in data:
        if r["txn_type"] not in allowed:
            continue
        output.append(
            TransactionDTO(
                id=str(r["id"]),
                date=r["trade_date"],
                kind=allowed[r["txn_type"]],
                instrument=r["instrument_name"],
                broker=r["broker"],
                quantity=abs(decimal(r["quantity"])) if r["instrument_id"] else None,
                amount=money_of(r["cash_delta"], r["currency"].strip()),
                note=r["note"] or "",
                category_key=category_for_instrument(r["instrument_kind"], r["country"])
                if r["instrument_kind"]
                else "savings",
            )
        )
    return output


async def calendar_events(session: AsyncSession) -> list[CalendarEventDTO]:
    data = await rows(session, "SELECT * FROM v_calendar WHERE due_on IS NOT NULL ORDER BY due_on")
    output = []
    for index, r in enumerate(data):
        direction = r["direction"].lower()
        event = r["event_kind"]
        category = (
            "tax"
            if event == "ADVANCE_TAX"
            else "insurance-life"
            if event == "INSURANCE"
            else "deposits"
            if event == "MATURITY"
            else "income"
        )
        output.append(
            CalendarEventDTO(
                id=f"{event.lower()}-{index}-{r['due_on']}",
                direction=direction,
                title=r["label"],
                subtitle=event.replace("_", " ").title(),
                date=r["due_on"],
                amount=money_of(r["amount"], (r["currency"] or "INR").strip()),
                category_key=category,
                terms=event.replace("_", " ").title(),
            )
        )
    return output


async def schedules(session: AsyncSession) -> list[ScheduleDTO]:
    data = await rows(
        session,
        """SELECT s.*,COALESCE(SUM(p.actual_amount) FILTER (WHERE p.status='POSTED' AND p.fy=indian_fy(CURRENT_DATE)),0) AS posted,MIN(p.due_on) FILTER (WHERE p.status='SCHEDULED') AS next_due,COUNT(*) FILTER (WHERE p.status='SCHEDULED' AND p.fy=indian_fy(CURRENT_DATE)) AS remaining,COALESCE((SELECT amount FROM schedule_payments sp WHERE sp.schedule_id=s.id ORDER BY due_on LIMIT 1),0) AS per_payment FROM income_schedules s LEFT JOIN schedule_payments p ON p.schedule_id=s.id GROUP BY s.id ORDER BY s.label""",
    )
    return [
        ScheduleDTO(
            id=str(r["id"]),
            instrument=r["label"],
            basis=money_of(r["basis_amount"], r["currency"].strip()),
            rate_pct=float(r["rate"]),
            frequency=r["frequency"].lower(),
            per_payment=money_of(r["per_payment"], r["currency"].strip()),
            posted_this_fy=money_of(r["posted"], r["currency"].strip()),
            next_due=r["next_due"],
            remaining_this_fy=r["remaining"],
            taxable=not r["is_exempt"],
        )
        for r in data
    ]


async def scheduled_payments(session: AsyncSession) -> list[ScheduledPaymentDTO]:
    data = await rows(
        session,
        """SELECT p.*,s.label,s.is_exempt FROM schedule_payments p JOIN income_schedules s ON s.id=p.schedule_id WHERE p.status='SCHEDULED' ORDER BY p.due_on""",
    )
    return [
        ScheduledPaymentDTO(
            id=str(r["id"]),
            schedule_id=str(r["schedule_id"]),
            instrument=r["label"],
            date=r["due_on"],
            amount=money_of(r["amount"], r["currency"].strip()),
            taxable=not r["is_exempt"],
        )
        for r in data
    ]


INCOME_KIND_MAP = {
    "SALARY": "salary",
    "PROFESSIONAL": "professional",
    "INTEREST": "interest",
    "DIVIDEND": "dividend",
    "CAPITAL_GAIN": "capital_gain",
    "REIMBURSEMENT": "reimbursement",
    "OTHER": "other",
    "RENT": "other",
}


async def income_log(session: AsyncSession, fy: str) -> list[IncomeEntryDTO]:
    data = await rows(
        session,
        """SELECT e.*,COALESCE(s.payer_name,e.payer_name) AS source_name,sm_decrypt(e.gross_ct)::numeric AS gross,COALESCE(sm_decrypt(e.tds_ct)::numeric,0) AS tds FROM income_entries e LEFT JOIN income_sources s ON s.id=e.source_id WHERE e.fy=:fy ORDER BY e.received_on DESC,e.created_at DESC""",
        {"fy": fy},
    )
    return [
        IncomeEntryDTO(
            id=str(r["id"]),
            date=r["received_on"],
            source=r["source_name"],
            kind=INCOME_KIND_MAP[r["kind"]],
            payer=r["payer_name"],
            origin="auto" if r["origin"] == "DERIVED" else "manual",
            gross=money_of(r["gross"], r["currency"].strip()),
            tds=money_of(r["tds"], r["currency"].strip()),
            net=money_of(decimal(r["gross"]) - decimal(r["tds"]), r["currency"].strip()),
            taxable=r["is_taxable"],
            tds_section=r["tds_section"],
            note=r["note"] or "",
        )
        for r in data
    ]


async def income_summary(session: AsyncSession, fy: str) -> IncomeSummaryDTO:
    entries = await income_log(session, fy)
    currency = "INR"
    gross = sum((decimal(e.gross.amount) for e in entries), ZERO)
    taxable = sum((decimal(e.gross.amount) for e in entries if e.taxable), ZERO)
    tds = sum((decimal(e.tds.amount) for e in entries), ZERO)
    auto = sum((decimal(e.gross.amount) for e in entries if e.origin == "auto"), ZERO)
    advance_rows = await rows(
        session,
        "SELECT COALESCE(SUM(sm_decrypt(amount_ct)::numeric),0) AS paid FROM advance_tax_payments WHERE fy=:fy",
        {"fy": fy},
    )
    advance = decimal(advance_rows[0]["paid"]) if advance_rows else ZERO
    projected_rows = await rows(
        session,
        """SELECT COALESCE(SUM(p.amount),0) AS projected FROM schedule_payments p JOIN income_schedules s ON s.id=p.schedule_id WHERE p.fy=:fy AND p.status='SCHEDULED' AND NOT s.is_exempt""",
        {"fy": fy},
    )
    projected = gross + decimal(projected_rows[0]["projected"] if projected_rows else 0)
    kind_values = []
    for kind in [
        "salary",
        "professional",
        "interest",
        "coupon",
        "dividend",
        "capital_gain",
        "reimbursement",
        "other",
    ]:
        amount = sum((decimal(e.gross.amount) for e in entries if e.kind == kind), ZERO)
        if amount:
            kind_values.append(
                KindAmountDTO(
                    kind=kind,
                    label=kind.replace("_", " ").title(),
                    amount=money_of(amount, currency),
                )
            )
    start, _ = financial_year_bounds(fy)
    months = []
    for offset in range(12):
        month = ((start.month - 1 + offset) % 12) + 1
        year = start.year + (start.month - 1 + offset) // 12
        key = f"{year:04d}-{month:02d}"
        amount = sum(
            (decimal(e.gross.amount) for e in entries if e.date.strftime("%Y-%m") == key), ZERO
        )
        months.append(
            MonthAmountDTO(
                month=key, label=month_calendar.month_abbr[month], amount=money_of(amount, currency)
            )
        )
    return IncomeSummaryDTO(
        fy=fy,
        gross_logged=money_of(gross, currency),
        taxable=money_of(taxable, currency),
        tds_deducted=money_of(tds, currency),
        auto_posted=money_of(auto, currency),
        advance_tax_paid=money_of(advance, currency),
        net_of_tds=money_of(gross - tds, currency),
        projected_landing=money_of(projected, currency),
        by_kind=kind_values,
        by_month=months,
    )


async def tax_sources(session: AsyncSession, fy: str) -> list[TaxSourceDTO]:
    data = await rows(
        session,
        """SELECT s.id,s.payer_name,s.tds_section,s.kind::text AS kind,COALESCE(SUM(sm_decrypt(e.gross_ct)::numeric),0) AS gross,COALESCE(SUM(CASE WHEN e.tds_ct IS NULL THEN 0 ELSE sm_decrypt(e.tds_ct)::numeric END),0) AS tds FROM income_sources s LEFT JOIN income_entries e ON e.source_id=s.id AND e.fy=:fy WHERE s.is_active GROUP BY s.id,s.payer_name,s.tds_section,s.kind ORDER BY s.payer_name""",
        {"fy": fy},
    )
    return [
        TaxSourceDTO(
            id=str(r["id"]),
            source=r["payer_name"],
            section=r["tds_section"] or "—",
            projected_fy=money_of(r["gross"]),
            treatment="Configured in tax_parameters",
            tds_threshold=None,
            tds_so_far=money_of(r["tds"]),
        )
        for r in data
    ]


async def advance_tax(session: AsyncSession, fy: str) -> list[AdvanceTaxRungDTO]:
    data = await rows(
        session,
        """SELECT s.*,COALESCE(sm_decrypt(p.amount_ct)::numeric,0) AS paid,COALESCE((SELECT value FROM tax_parameters WHERE fy=s.fy AND key='estimated_tax_due' ORDER BY regime='BOTH' DESC LIMIT 1),0) AS total_due FROM advance_tax_schedule s LEFT JOIN advance_tax_payments p ON p.fy=s.fy AND p.instalment_no=s.instalment_no WHERE s.fy=:fy ORDER BY s.instalment_no""",
        {"fy": fy},
    )
    output = []
    for r in data:
        due = decimal(r["total_due"]) * decimal(r["cumulative_pct"]) / Decimal(100)
        paid = decimal(r["paid"])
        status = (
            "paid"
            if paid >= due and due > 0
            else "missed"
            if r["due_on"] < date.today()
            else "due"
            if r["due_on"] <= date.today()
            else "upcoming"
        )
        output.append(
            AdvanceTaxRungDTO(
                label=r["due_on"].strftime("%-d %b"),
                date=r["due_on"],
                cumulative_pct=float(r["cumulative_pct"]),
                due=money_of(due),
                paid=money_of(paid),
                status=status,
            )
        )
    return output


async def foreign_assets(session: AsyncSession, cy: int) -> list[ForeignAssetDTO]:
    data = await rows(
        session,
        """SELECT f.*,a.label,COALESCE(i.name,'Unknown custodian') AS institution,a.opened_on FROM foreign_asset_snapshots f JOIN accounts a ON a.id=f.account_id LEFT JOIN institutions i ON i.id=a.institution_id WHERE f.calendar_year=:cy ORDER BY a.label""",
        {"cy": cy},
    )
    return [
        ForeignAssetDTO(
            id=f"{r['account_id']}:{cy}",
            asset=r["label"],
            country="United States"
            if r["currency"].strip() == "USD"
            else "United Arab Emirates"
            if r["currency"].strip() == "AED"
            else "India",
            custodian=r["institution"],
            acquired=r["opened_on"] or r["as_of"],
            peak_value=money_of(decimal(r["peak_value"]) * decimal(r["fx_rate_used"])),
            closing_value=money_of(r["inr_value"]),
            income_accrued=money_of(0),
            calendar_year=cy,
        )
        for r in data
    ]


DOC_LABELS = {
    "FORM16": "Form 16",
    "FORM26AS": "Form 26AS",
    "AIS": "AIS",
    "TIS": "TIS",
    "INTEREST_CERT": "Interest certificate",
    "BROKER_PNL": "Broker P&L statement",
    "FORM67": "Form 67",
    "SCHEDULE_FA": "Schedule FA",
    "ITR": "ITR",
    "CAS": "CAS",
}


async def tax_documents(session: AsyncSession, fy: str) -> list[TaxDocumentDTO]:
    data = await rows(
        session,
        "SELECT * FROM tax_documents WHERE period_label ILIKE :fy ORDER BY due_on NULLS LAST",
        {"fy": f"%{fy}%"},
    )

    def status_of(r):
        if r["status"] in {"RECEIVED", "LIVE"}:
            return "available"
        if r["status"] == "FILED":
            return "filed"
        if r["due_on"] and r["due_on"] < date.today():
            return "overdue"
        return "pending"

    return [
        TaxDocumentDTO(
            id=str(r["id"]),
            document=DOC_LABELS[r["doc_type"]],
            period=r["period_label"],
            source=r["source"],
            availability=r["due_on"].isoformat() if r["due_on"] else "Continuous",
            status=status_of(r),
            purpose=r["doc_type"].replace("_", " ").title(),
        )
        for r in data
    ]


async def provider_health(session: AsyncSession) -> list[ProviderHealthDTO]:
    data = await rows(
        session, "SELECT * FROM provider_health WHERE last_success_at IS NOT NULL ORDER BY provider"
    )
    source_map = {
        "COINGECKO": "LIVE",
        "YFINANCE": "DELAYED",
        "AMFI": "EOD",
        "MANUAL": "MANUAL",
        "RBI": "EOD",
        "ECB": "EOD",
        "IBJA": "EOD",
        "BROKER": "DELAYED",
        "DERIVED": "DERIVED",
    }
    labels = {
        "YFINANCE": "Yahoo Finance",
        "COINGECKO": "CoinGecko",
        "AMFI": "AMFI",
        "RBI": "FX reference rates",
        "ECB": "FX reference rates (ECB)",
        "IBJA": "IBJA gold",
        "BROKER": "Broker feed",
        "MANUAL": "Manual prices",
        "DERIVED": "Ledger",
    }
    return [
        ProviderHealthDTO(
            provider=r["provider"],
            label=labels.get(r["provider"], r["provider"].title()),
            source=source_map[r["provider"]],
            as_of=r["last_success_at"],
            failed_since=r["last_failure_at"] if r["consecutive_failures"] else None,
        )
        for r in data
    ]


async def fx_rates(session: AsyncSession) -> list[FxRateDTO]:
    data = await rows(
        session,
        """SELECT DISTINCT ON (base) trim(base::text) AS currency,rate,as_of FROM fx_rates WHERE quote='INR' ORDER BY base,as_of DESC""",
    )
    output = [FxRateDTO(currency="INR", inr_per_unit=1, as_of=date.today())]
    output.extend(
        FxRateDTO(currency=r["currency"], inr_per_unit=float(r["rate"]), as_of=r["as_of"])
        for r in data
        if r["currency"] != "INR"
    )
    return output
