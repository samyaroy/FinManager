from __future__ import annotations

from typing import Protocol

from redis.asyncio import Redis


class RefreshTokenStore(Protocol):
    async def create(self, family: str, jti: str, ttl_seconds: int) -> None: ...
    async def rotate(self, family: str, old_jti: str, new_jti: str, ttl_seconds: int) -> bool: ...
    async def revoke(self, family: str) -> None: ...
    async def close(self) -> None: ...


class RedisRefreshTokenStore:
    _ROTATE = """
    if redis.call('GET', KEYS[1]) == ARGV[1] then
      redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
      return 1
    end
    return 0
    """

    def __init__(self, url: str) -> None:
        self.redis = Redis.from_url(url, decode_responses=True)

    @staticmethod
    def _key(family: str) -> str:
        return f"auth:refresh:{family}"

    async def create(self, family: str, jti: str, ttl_seconds: int) -> None:
        await self.redis.set(self._key(family), jti, ex=ttl_seconds)

    async def rotate(self, family: str, old_jti: str, new_jti: str, ttl_seconds: int) -> bool:
        result = await self.redis.eval(
            self._ROTATE, 1, self._key(family), old_jti, new_jti, ttl_seconds
        )
        return result == 1

    async def revoke(self, family: str) -> None:
        await self.redis.delete(self._key(family))

    async def close(self) -> None:
        await self.redis.aclose()


class MemoryRefreshTokenStore:
    """Deterministic test store; production uses Redis."""

    def __init__(self) -> None:
        self.tokens: dict[str, str] = {}

    async def create(self, family: str, jti: str, ttl_seconds: int) -> None:
        self.tokens[family] = jti

    async def rotate(self, family: str, old_jti: str, new_jti: str, ttl_seconds: int) -> bool:
        if self.tokens.get(family) != old_jti:
            return False
        self.tokens[family] = new_jti
        return True

    async def revoke(self, family: str) -> None:
        self.tokens.pop(family, None)

    async def close(self) -> None:
        return None
