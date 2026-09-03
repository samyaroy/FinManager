from __future__ import annotations

from datetime import UTC, date, datetime

import httpx
from sqlalchemy import text

from app.core.config import get_settings
from app.db.session import raw_session, session_scope
from app.providers.amfi_provider import AmfiProvider
from app.providers.coingecko_provider import CoinGeckoProvider
from app.providers.fx_provider import FxProvider
from app.providers.market_hours import should_fetch
from app.providers.yfinance_provider import YahooFinanceProvider
from app.services.schedules import generate_schedule_payments, post_due_schedule_payments
from app.services.snapshots import refresh_networth_snapshot
from app.services.stream import QuoteBus

PROVIDER_CLASSES = {
    "YFINANCE": YahooFinanceProvider,
    "AMFI": AmfiProvider,
    "COINGECKO": CoinGeckoProvider,
}


async def fetch_prices(bus: QuoteBus) -> int:
    settings = get_settings()
    async with raw_session() as session:
        result = await session.execute(
            text(
                """SELECT ii.provider::text AS provider,ii.external_id,ii.instrument_id,
                          i.uid AS instrument_uid,i.exchange
                     FROM instrument_identifiers ii
                     JOIN instruments i ON i.id=ii.instrument_id
                    WHERE i.is_active
                      AND ii.provider IN ('YFINANCE','AMFI','COINGECKO')
                    ORDER BY ii.provider"""
            )
        )
        identifiers = result.mappings().all()
    total = 0
    now = datetime.now(UTC)
    async with httpx.AsyncClient(timeout=20, headers={"User-Agent": "SuperMoney/1.0"}) as client:
        for provider_name, provider_class in PROVIDER_CLASSES.items():
            selected = [
                row
                for row in identifiers
                if row["provider"] == provider_name
                and should_fetch(provider_name, row["exchange"], now)
            ]
            if not selected:
                continue
            provider = (
                provider_class(client, settings.coingecko_demo_key)
                if provider_name == "COINGECKO"
                else provider_class(client)
            )
            try:
                quotes = await provider.get_quotes([row["external_id"] for row in selected])
                async with raw_session() as session:
                    for row in selected:
                        quote = quotes.get(row["external_id"])
                        if quote is None:
                            continue
                        await session.execute(
                            text(
                                """INSERT INTO price_snapshots(instrument_id,ts,price,currency,source,staleness) VALUES(:iid,:ts,:price,:currency,CAST(:source AS price_source),CAST(:staleness AS freshness)) ON CONFLICT DO NOTHING"""
                            ),
                            {
                                "iid": row["instrument_id"],
                                "ts": quote.as_of,
                                "price": quote.price,
                                "currency": quote.currency,
                                "source": quote.source,
                                "staleness": quote.staleness,
                            },
                        )
                        await bus.publish(
                            {
                                "instrumentUid": row["instrument_uid"],
                                "price": format(quote.price, "f"),
                                "currency": quote.currency,
                                "asOf": quote.as_of.isoformat(),
                            }
                        )
                        total += 1
                    await session.execute(
                        text(
                            """INSERT INTO provider_health(provider,last_success_at,last_failure_at,consecutive_failures,last_error) VALUES(CAST(:provider AS price_source),now(),NULL,0,NULL) ON CONFLICT(provider) DO UPDATE SET last_success_at=now(),consecutive_failures=0,last_error=NULL"""
                        ),
                        {"provider": provider_name},
                    )
            except Exception as exc:
                async with raw_session() as session:
                    await session.execute(
                        text(
                            """INSERT INTO provider_health(provider,last_failure_at,consecutive_failures,last_error) VALUES(CAST(:provider AS price_source),now(),1,:error) ON CONFLICT(provider) DO UPDATE SET last_failure_at=now(),consecutive_failures=provider_health.consecutive_failures+1,last_error=:error"""
                        ),
                        {"provider": provider_name, "error": str(exc)[:500]},
                    )
    return total


async def generate_payments_job() -> int:
    async with raw_session() as session:
        users = (await session.execute(text("SELECT id FROM users"))).scalars().all()
    total = 0
    for user_id in users:
        async with session_scope(user_id) as session:
            total += await generate_schedule_payments(session, date(date.today().year + 1, 3, 31))
            await post_due_schedule_payments(session)
    return total


async def fetch_fx_rates() -> int:
    async with httpx.AsyncClient(timeout=20, headers={"User-Agent": "SuperMoney/1.0"}) as client:
        try:
            quotes = await FxProvider(client).get_quotes(["USD", "AED"])
            async with raw_session() as session:
                for currency, quote in quotes.items():
                    await session.execute(
                        text("""
                          INSERT INTO fx_rates(base,quote,as_of,rate,source)
                          VALUES(CAST(:base AS ccy),'INR',:as_of,:rate,'Frankfurter/ECB')
                          ON CONFLICT(base,quote,as_of) DO UPDATE
                            SET rate=EXCLUDED.rate,source=EXCLUDED.source
                        """),
                        {
                            "base": currency,
                            "as_of": quote.as_of.date(),
                            "rate": quote.price,
                        },
                    )
                await session.execute(
                    text("""
                      INSERT INTO provider_health(
                        provider,last_success_at,last_failure_at,
                        consecutive_failures,last_error
                      ) VALUES('RBI',now(),NULL,0,NULL)
                      ON CONFLICT(provider) DO UPDATE SET
                        last_success_at=now(),consecutive_failures=0,last_error=NULL
                    """)
                )
            return len(quotes)
        except Exception as exc:
            async with raw_session() as session:
                await session.execute(
                    text("""
                      INSERT INTO provider_health(
                        provider,last_failure_at,consecutive_failures,last_error
                      ) VALUES('RBI',now(),1,:error)
                      ON CONFLICT(provider) DO UPDATE SET
                        last_failure_at=now(),
                        consecutive_failures=provider_health.consecutive_failures+1,
                        last_error=:error
                    """),
                    {"error": str(exc)[:500]},
                )
            return 0


async def snapshot_networth_job() -> int:
    async with raw_session() as session:
        users = (await session.execute(text("SELECT id FROM users"))).scalars().all()
    for user_id in users:
        async with session_scope(user_id) as session:
            await refresh_networth_snapshot(session, user_id)
    return len(users)
