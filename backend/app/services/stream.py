from __future__ import annotations

import asyncio
import json
from contextlib import asynccontextmanager
from typing import AsyncIterator


class QuoteBus:
    def __init__(self) -> None:
        self._subscribers: set[asyncio.Queue[dict[str, str]]] = set()

    @asynccontextmanager
    async def subscribe(self) -> AsyncIterator[asyncio.Queue[dict[str, str]]]:
        queue: asyncio.Queue[dict[str, str]] = asyncio.Queue(maxsize=100)
        self._subscribers.add(queue)
        try:
            yield queue
        finally:
            self._subscribers.discard(queue)

    async def publish(self, event: dict[str, str]) -> None:
        for queue in tuple(self._subscribers):
            if queue.full():
                queue.get_nowait()
            queue.put_nowait(event)


def sse_quote(payload: dict[str, str]) -> str:
    return f"event: quote\ndata: {json.dumps(payload, separators=(',', ':'))}\n\n"
