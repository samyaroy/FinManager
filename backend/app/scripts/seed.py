from __future__ import annotations

import argparse
from datetime import date, timedelta
from decimal import Decimal
from uuid import NAMESPACE_URL, UUID, uuid5

from sqlalchemy import text

from app.core.config import get_settings
from app.core.deps import CurrentUser
from app.core.security import hash_password
from app.db.session import app_sessions, raw_session, session_scope
from app.schemas.api import LogIncomeInput, NewTransactionInput
from app.services.ledger import post_transaction
from app.services.schedules import generate_schedule_payments, post_due_schedule_payments
from app.services.snapshots import rebuild_networth_snapshots, series_start
from app.services.writes import log_income


def sid(name: str) -> UUID:
    return uuid5(NAMESPACE_URL, f"https://supermoney.local/demo/{name}")


async def seed_demo() -> None:
    settings = get_settings()
    user_id = sid("user")
    async with raw_session() as session:
        await session.execute(
            text("""
                INSERT INTO users(id,email,password_hash,base_currency)
                VALUES(:id,:email,:password,'INR')
                ON CONFLICT(email) DO UPDATE SET password_hash=EXCLUDED.password_hash
            """),
            {
                "id": user_id,
                "email": settings.demo_user_email,
                "password": hash_password("demo-change-me"),
            },
        )
        existing = await session.execute(
            text("SELECT id FROM users WHERE email=:email"), {"email": settings.demo_user_email}
        )
        user_id = existing.scalar_one()
    user = CurrentUser(user_id, settings.demo_user_email, "INR")
    async with session_scope(user_id) as session:
        institutions = {
            "upstox": ("Upstox", "DEMAT_BROKER", "IN"),
            "indmoney": ("INDmoney", "DEMAT_BROKER", "IN"),
            "vested": ("Vested", "US_BROKER", "US"),
            "coindcx": ("CoinDCX", "EXCHANGE_WALLET", "IN"),
            "efg": ("EFG Hermes", "DEMAT_BROKER", "AE"),
            "hdfc": ("HDFC Bank", "BANK", "IN"),
            "sbi": ("State Bank of India", "BANK", "IN"),
            "post": ("India Post", "POST_OFFICE", "IN"),
            "icici": ("ICICI Bank", "CARD_ISSUER", "IN"),
        }
        for key, (name, kind, country) in institutions.items():
            await session.execute(
                text(
                    """INSERT INTO institutions(id,name,platform_kind,country) VALUES(:id,:name,CAST(:kind AS platform_kind),:country) ON CONFLICT(name) DO NOTHING"""
                ),
                {"id": sid(f"institution-{key}"), "name": name, "kind": kind, "country": country},
            )
        institution_ids = {
            key: (
                await session.execute(
                    text("SELECT id FROM institutions WHERE name=:name"), {"name": value[0]}
                )
            ).scalar_one()
            for key, value in institutions.items()
        }
        accounts = [
            (
                "upstox",
                "Upstox",
                "DEMAT",
                "INR",
                "1111",
                "CDSL",
                "ACTIVE",
                "NONE",
                None,
                None,
                None,
                None,
                None,
                None,
            ),
            (
                "indmoney",
                "INDmoney",
                "DEMAT",
                "INR",
                "2222",
                "CDSL",
                "ACTIVE",
                "NONE",
                None,
                None,
                None,
                None,
                None,
                None,
            ),
            (
                "vested",
                "Vested",
                "DEMAT",
                "USD",
                "2210",
                "NSDL",
                "ACTIVE",
                "NONE",
                None,
                None,
                None,
                None,
                None,
                None,
            ),
            (
                "coindcx",
                "CoinDCX",
                "EXCHANGE_WALLET",
                "INR",
                "0938",
                None,
                "ACTIVE",
                "NONE",
                None,
                None,
                None,
                None,
                None,
                None,
            ),
            (
                "efg",
                "EFG Hermes",
                "DEMAT",
                "AED",
                "0084",
                "CDSL",
                "ACTIVE",
                "NONE",
                None,
                None,
                None,
                None,
                None,
                None,
            ),
            (
                "hdfc-savings",
                "Salary account",
                "SAVINGS",
                "INR",
                "4417",
                None,
                "ACTIVE",
                "OPERATING",
                Decimal("100000"),
                None,
                None,
                None,
                None,
                None,
            ),
            (
                "hdfc-fd",
                "HDFC FD",
                "FIXED_DEPOSIT",
                "INR",
                "5507",
                None,
                "ACTIVE",
                "NONE",
                None,
                None,
                date.today() - timedelta(days=700),
                date.today() + timedelta(days=34),
                Decimal("400000"),
                Decimal("7.1"),
            ),
            (
                "hdfc-matured",
                "Matured HDFC FD",
                "FIXED_DEPOSIT",
                "INR",
                "7712",
                None,
                "MATURED",
                "NONE",
                None,
                None,
                date.today() - timedelta(days=800),
                date.today() - timedelta(days=30),
                Decimal("300000"),
                Decimal("6.5"),
            ),
            (
                "post-mis",
                "Post Office MIS",
                "POST_OFFICE_MIS",
                "INR",
                "1108",
                None,
                "ACTIVE",
                "NONE",
                None,
                None,
                date.today() - timedelta(days=500),
                date.today() + timedelta(days=512),
                Decimal("900000"),
                Decimal("7.4"),
            ),
            (
                "sbi-ppf",
                "PPF — SBI",
                "PPF",
                "INR",
                "4417",
                None,
                "ACTIVE",
                "ACCUMULATING",
                None,
                Decimal("1500000"),
                date(2016, 7, 22),
                date(2031, 3, 31),
                None,
                None,
            ),
            (
                "icici-card",
                "ICICI Amazon Pay",
                "CREDIT_CARD",
                "INR",
                "9021",
                None,
                "ACTIVE",
                "NONE",
                None,
                None,
                date(2022, 1, 1),
                None,
                None,
                None,
            ),
        ]
        account_ids = {}
        for (
            key,
            label,
            kind,
            currency,
            last4,
            depository,
            status,
            purpose_type,
            floor,
            target,
            opened,
            matures,
            principal,
            rate,
        ) in accounts:
            institution_key = key.split("-")[0]
            account_id = sid(f"account-{key}")
            account_ids[key] = account_id
            await session.execute(
                text("""
              INSERT INTO accounts(id,user_id,institution_id,kind,label,currency,number_last4,branch,depository,holder,status,purpose,purpose_type,balance_floor,balance_target,opened_on,matures_on,principal,interest_rate,payout_frequency,maturity_value,credit_limit)
              VALUES(:id,:uid,:institution,CAST(:kind AS account_kind),:label,:currency,:last4,'Demo branch',CAST(:depository AS depository),'FIRST',CAST(:status AS account_status),'Demo account',CAST(:purpose_type AS purpose_type),:floor,:target,:opened,:matures,:principal,:rate,CASE WHEN :kind='POST_OFFICE_MIS' THEN 'MONTHLY'::schedule_frequency WHEN :kind='FIXED_DEPOSIT' THEN 'ON_MATURITY'::schedule_frequency END,CASE WHEN :kind='FIXED_DEPOSIT' THEN 462800 WHEN :kind='POST_OFFICE_MIS' THEN :principal END,CASE WHEN :kind='CREDIT_CARD' THEN 200000 END)
              ON CONFLICT(id) DO NOTHING
            """),
                {
                    "id": account_id,
                    "uid": user_id,
                    "institution": institution_ids[institution_key],
                    "kind": kind,
                    "label": label,
                    "currency": currency,
                    "last4": last4,
                    "depository": depository,
                    "status": status,
                    "purpose_type": purpose_type,
                    "floor": floor,
                    "target": target,
                    "opened": opened,
                    "matures": matures,
                    "principal": principal,
                    "rate": rate,
                },
            )
        instruments = [
            (
                "lt",
                "ISIN:INE018A01030",
                "EQUITY",
                "COMPANY_SHARE",
                "Larsen & Toubro",
                "INE018A01030",
                "INR",
                "NSE",
                "IN",
            ),
            (
                "nvda",
                "ISIN:US67066G1040",
                "EQUITY",
                "COMPANY_SHARE",
                "NVIDIA",
                "US67066G1040",
                "USD",
                "NASDAQ",
                "US",
            ),
            (
                "btc",
                "CG:bitcoin",
                "CRYPTO",
                "VIRTUAL_DIGITAL_ASSET",
                "Bitcoin",
                None,
                "INR",
                "OTC",
                None,
            ),
            (
                "emaar",
                "INTERNAL:EMAAR-AE",
                "EQUITY",
                "COMPANY_SHARE",
                "Emaar Properties",
                None,
                "AED",
                "DFM",
                "AE",
            ),
        ]
        instrument_ids = {}
        for key, uid, kind, legal, name, isin, currency, exchange, country in instruments:
            iid = sid(f"instrument-{key}")
            instrument_ids[key] = iid
            await session.execute(
                text(
                    """INSERT INTO instruments(id,uid,kind,legal_form,name,isin,currency,exchange,country) VALUES(:id,:uid,CAST(:kind AS instrument_kind),CAST(:legal AS legal_form),:name,:isin,:currency,:exchange,:country) ON CONFLICT(uid) DO NOTHING"""
                ),
                {
                    "id": iid,
                    "uid": uid,
                    "kind": kind,
                    "legal": legal,
                    "name": name,
                    "isin": isin,
                    "currency": currency,
                    "exchange": exchange,
                    "country": country,
                },
            )
        identifiers = [
            ("lt", "YFINANCE", "LT.NS"),
            ("nvda", "YFINANCE", "NVDA"),
            ("btc", "COINGECKO", "bitcoin"),
        ]
        for key, provider, external in identifiers:
            await session.execute(
                text(
                    """INSERT INTO instrument_identifiers(instrument_id,provider,external_id) VALUES(:id,CAST(:provider AS price_source),:external) ON CONFLICT DO NOTHING"""
                ),
                {"id": instrument_ids[key], "provider": provider, "external": external},
            )
        trades = [
            (
                "seed-lt-upstox",
                date(2024, 1, 10),
                "buy",
                "Larsen & Toubro",
                "Upstox",
                Decimal("3"),
                Decimal("10921.89"),
                "equity-indian",
            ),
            (
                "seed-lt-indmoney",
                date(2024, 2, 10),
                "buy",
                "Larsen & Toubro",
                "INDmoney",
                Decimal("10"),
                Decimal("33955.30"),
                "equity-indian",
            ),
            (
                "seed-nvda",
                date(2024, 3, 10),
                "buy",
                "NVIDIA",
                "Vested",
                Decimal("1.18918002"),
                Decimal("950"),
                "equity-us",
            ),
            (
                "seed-btc",
                date(2024, 4, 10),
                "buy",
                "Bitcoin",
                "CoinDCX",
                Decimal("0.0000938"),
                Decimal("500"),
                "crypto",
            ),
            (
                "seed-emaar",
                date(2024, 5, 10),
                "buy",
                "Emaar Properties",
                "EFG Hermes",
                Decimal("1200"),
                Decimal("7704"),
                "equity-dubai",
            ),
        ]
        for ref, day, kind, instrument, broker, quantity, amount, category in trades:
            exists = await session.execute(
                text(
                    "SELECT 1 FROM transactions WHERE account_id=(SELECT id FROM accounts WHERE label=:broker LIMIT 1) AND source_ref=:ref"
                ),
                {"broker": broker, "ref": ref},
            )
            if exists.scalar_one_or_none() is None:
                await post_transaction(
                    session,
                    user,
                    NewTransactionInput(
                        date=day,
                        kind=kind,
                        instrument=instrument,
                        broker=broker,
                        quantity=quantity,
                        amount=amount,
                        note="Demo seed",
                        category_key=category,
                    ),
                    source_ref=ref,
                )
        # One demo rate at the start of the demo history and one today, so
        # every rebuilt date has a rate on or before it (fx_rate_at carries back).
        for base, rate in [("USD", Decimal("88.42")), ("AED", Decimal("24.07"))]:
            for as_of in (date(2024, 1, 1), date.today()):
                await session.execute(
                    text(
                        "INSERT INTO fx_rates(base,quote,as_of,rate,source) VALUES(:base,'INR',:as_of,:rate,'demo') ON CONFLICT DO NOTHING"
                    ),
                    {"base": base, "rate": rate, "as_of": as_of},
                )
        prices = [
            ("lt", Decimal("3650"), "INR", "YFINANCE", "DELAYED"),
            ("nvda", Decimal("180"), "USD", "YFINANCE", "DELAYED"),
            ("btc", Decimal("9000000"), "INR", "COINGECKO", "LIVE"),
            ("emaar", Decimal("7.28"), "AED", "MANUAL", "MANUAL"),
        ]
        for key, price, currency, source, freshness in prices:
            if source != "MANUAL":
                # A demo close for yesterday, so the rebuilt series has one.
                await session.execute(
                    text(
                        """INSERT INTO price_daily(instrument_id,trade_date,close,currency,source,staleness) VALUES(:id,CURRENT_DATE-1,:price,:currency,CAST(:source AS price_source),'EOD') ON CONFLICT DO NOTHING"""
                    ),
                    {"id": instrument_ids[key], "price": price, "currency": currency, "source": source},
                )
            await session.execute(
                text(
                    """INSERT INTO price_snapshots(instrument_id,ts,price,currency,source,staleness) VALUES(:id,date_trunc('second',now()),:price,:currency,CAST(:source AS price_source),CAST(:freshness AS freshness)) ON CONFLICT DO NOTHING"""
                ),
                {
                    "id": instrument_ids[key],
                    "price": price,
                    "currency": currency,
                    "source": source,
                    "freshness": freshness,
                },
            )
        snapshots = [
            ("hdfc-savings", Decimal("245000")),
            ("hdfc-fd", Decimal("400000")),
            ("hdfc-matured", Decimal("300000")),
            ("post-mis", Decimal("900000")),
            ("sbi-ppf", Decimal("1243800")),
            ("icici-card", Decimal("18400")),
        ]
        for key, balance in snapshots:
            await session.execute(
                text(
                    "INSERT INTO account_snapshots(account_id,as_of,balance,currency) SELECT id,CURRENT_DATE,:balance,currency FROM accounts WHERE id=:id ON CONFLICT(account_id,as_of) DO UPDATE SET balance=EXCLUDED.balance"
                ),
                {"id": account_ids[key], "balance": balance},
            )
        schedule_id = sid("schedule-mis")
        await session.execute(
            text(
                """INSERT INTO income_schedules(id,user_id,account_id,label,basis_amount,rate,frequency,currency,first_due_on,last_due_on,is_exempt) VALUES(:id,:uid,:account,'Post Office MIS',900000,7.4,'MONTHLY','INR',:first,:last,false) ON CONFLICT(id) DO NOTHING"""
            ),
            {
                "id": schedule_id,
                "uid": user_id,
                "account": account_ids["post-mis"],
                "first": (date.today().replace(day=5) - timedelta(days=62)).replace(day=5),
                "last": date.today() + timedelta(days=365),
            },
        )
        await generate_schedule_payments(session, date.today() + timedelta(days=365))
        await post_due_schedule_payments(session)
        income_exists = await session.execute(
            text("SELECT 1 FROM income_entries WHERE user_id=:uid AND note='Demo salary'"),
            {"uid": user_id},
        )
        if income_exists.scalar_one_or_none() is None:
            await log_income(
                session,
                user,
                LogIncomeInput(
                    date=date.today(),
                    kind="salary",
                    payer="Demo Employer",
                    gross=Decimal("246000"),
                    tds_section="192",
                    tds=Decimal("48200"),
                    taxable=True,
                    note="Demo salary",
                ),
            )
        await session.execute(
            text(
                """INSERT INTO foreign_asset_snapshots(user_id,calendar_year,account_id,as_of,closing_value,peak_value,currency,inr_value,fx_rate_used) VALUES(:uid,:cy,:account,:asof,214.05,220,'USD',18925.10,88.42) ON CONFLICT DO NOTHING"""
            ),
            {
                "uid": user_id,
                "cy": date.today().year - 1,
                "account": account_ids["vested"],
                "asof": date(date.today().year - 1, 12, 31),
            },
        )
        vehicle = sid("asset-vehicle")
        await session.execute(
            text(
                """INSERT INTO physical_assets(id,user_id,kind,name,acquired_on,acquisition_cost,currency,method) VALUES(:id,:uid,'VEHICLE','Demo car',:day,842000,'INR','MANUAL') ON CONFLICT(id) DO NOTHING"""
            ),
            {"id": vehicle, "uid": user_id, "day": date.today() - timedelta(days=900)},
        )
        await session.execute(
            text(
                """INSERT INTO vehicle_details(asset_id,registration_no,make,model,manufacture_year,ex_showroom_price,first_registered,rc_valid_till) VALUES(:id,'KA 00 DEMO 1','Demo','Car',2023,842000,:registered,:valid) ON CONFLICT(asset_id) DO NOTHING"""
            ),
            {"id": vehicle, "registered": date(2023, 1, 1), "valid": date(2037, 12, 31)},
        )
        await session.execute(
            text(
                "INSERT INTO asset_valuations(asset_id,as_of,value,currency,method,source_ref) VALUES(:id,CURRENT_DATE,468000,'INR','MANUAL','demo') ON CONFLICT DO NOTHING"
            ),
            {"id": vehicle},
        )
        categories = [
            ("SAVINGS", 8),
            ("DEPOSITS", 15),
            ("BONDS", 9),
            ("PPF", 10),
            ("MUTUAL_FUNDS", 28),
            ("EQUITY_IN", 12),
            ("EQUITY_US", 8),
            ("EQUITY_AE", 2),
            ("CRYPTO", 6),
            ("OTHER", 2),
        ]
        for category, target in categories:
            await session.execute(
                text(
                    """INSERT INTO target_allocations(id,user_id,category,target_pct,valid) VALUES(:id,:uid,CAST(:category AS asset_class),:target,daterange(CURRENT_DATE,NULL,'[)')) ON CONFLICT(id) DO UPDATE SET target_pct=EXCLUDED.target_pct"""
                ),
                {
                    "id": sid(f"target-{category}"),
                    "uid": user_id,
                    "category": category,
                    "target": target,
                },
            )
        await session.execute(
            text("""
              INSERT INTO goals(id,user_id,name,target_amount,target_date,currency)
              VALUES(:id,:uid,'Portfolio target',20000000,:target_date,'INR')
              ON CONFLICT(user_id,name) DO UPDATE SET
                target_amount=EXCLUDED.target_amount,
                target_date=EXCLUDED.target_date
            """),
            {
                "id": sid("goal-portfolio"),
                "uid": user_id,
                "target_date": date.today() + timedelta(days=365 * 5),
            },
        )
    # The trend is a series of completed days: rebuild it through the same
    # path the 08:30 job uses. Days before a demo close are valued at cost.
    async with session_scope(user_id) as session:
        start = await series_start(session, user_id)
    if start is not None:
        rebuilt = await rebuild_networth_snapshots(
            app_sessions(), user_id, start, date.today() - timedelta(days=1)
        )
        print(f"Rebuilt {len(rebuilt.written)} net-worth snapshot(s)")
    print(f"Seeded {settings.demo_user_email}; password: demo-change-me")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--demo", action="store_true", required=True)
    parser.parse_args()
    import asyncio

    asyncio.run(seed_demo())


if __name__ == "__main__":
    main()
