import json
from datetime import UTC, datetime
from decimal import Decimal

import httpx

from app.providers.amfi_provider import AmfiProvider
from app.providers.base import Quote
from app.providers.coingecko_provider import CoinGeckoProvider
from app.providers.fx_provider import FxProvider
from app.providers.registry import ProviderRegistry
from app.providers.yfinance_provider import YahooFinanceProvider


async def client_for(body: object, content_type: str = "application/json"):
    async def handler(_request: httpx.Request) -> httpx.Response:
        content = body if isinstance(body, str) else json.dumps(body)
        return httpx.Response(200, content=content, headers={"content-type": content_type})

    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


async def test_yahoo_recorded_payload() -> None:
    client = await client_for(
        {
            "quoteResponse": {
                "result": [
                    {
                        "symbol": "LT.NS",
                        "regularMarketPrice": 3640.63,
                        "currency": "INR",
                        "regularMarketTime": 1725321600,
                    }
                ]
            }
        }
    )
    async with client:
        quote = (await YahooFinanceProvider(client).get_quotes(["LT.NS"]))["LT.NS"]
    assert quote.price == Decimal("3640.63")
    assert quote.staleness == "DELAYED"


async def test_coingecko_recorded_payload() -> None:
    client = await client_for({"bitcoin": {"inr": 9000000, "last_updated_at": 1725321600}})
    async with client:
        quote = (await CoinGeckoProvider(client).get_quotes(["bitcoin"]))["bitcoin"]
    assert quote.price == Decimal("9000000")
    assert quote.staleness == "LIVE"


async def test_amfi_recorded_payload() -> None:
    client = await client_for(
        "120503;INF000000001;INF000000002;Demo Fund;57.1600;02-Sep-2026\n", "text/plain"
    )
    async with client:
        quote = (await AmfiProvider(client).get_quotes(["120503"]))["120503"]
    assert quote.price == Decimal("57.1600")
    assert quote.staleness == "EOD"


async def test_fx_recorded_payload_is_inr_per_foreign_unit() -> None:
    client = await client_for({"date": "2026-09-03", "rates": {"USD": 0.01131}})
    async with client:
        quote = (await FxProvider(client).get_quotes(["USD"]))["USD"]
    assert quote.price.quantize(Decimal("0.01")) == Decimal("88.42")
    assert quote.currency == "INR"


async def test_registry_uses_ordered_fallback() -> None:
    class Broken:
        async def get_quotes(self, _symbols):
            raise RuntimeError("primary unavailable")

    class Fallback:
        async def get_quotes(self, symbols):
            return {
                symbol: Quote(
                    symbol=symbol,
                    price=Decimal("42"),
                    currency="INR",
                    as_of=datetime(2026, 9, 3, tzinfo=UTC),
                    source="YFINANCE",
                    staleness="DELAYED",
                )
                for symbol in symbols
            }

    registry = ProviderRegistry({"equity": [Broken(), Fallback()]})
    quotes = await registry.quotes("equity", ["LT.NS"])
    assert quotes["LT.NS"].price == Decimal("42")
