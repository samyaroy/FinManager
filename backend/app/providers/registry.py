from __future__ import annotations

from collections.abc import Sequence

from app.providers.base import PriceProvider, Quote


class ProviderRegistry:
    def __init__(self, chains: dict[str, Sequence[PriceProvider]]) -> None:
        self.chains = chains

    async def quotes(self, asset_class: str, symbols: Sequence[str]) -> dict[str, Quote]:
        missing = set(symbols)
        output: dict[str, Quote] = {}
        last_error: Exception | None = None
        for provider in self.chains.get(asset_class, ()):
            if not missing:
                break
            try:
                fetched = await provider.get_quotes(sorted(missing))
            except Exception as exc:
                last_error = exc
                continue
            output.update(fetched)
            missing.difference_update(fetched)
        if not output and last_error:
            raise last_error
        return output
