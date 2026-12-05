import json
from typing import Any, Optional
import redis.asyncio as aioredis

from app.core.config import settings
from app.core.logging import logger

_redis_pool: Optional[aioredis.Redis] = None


def get_redis_client() -> aioredis.Redis:
    """Returns a shared async Redis client backed by connection pooling."""
    global _redis_pool
    if _redis_pool is None:
        _redis_pool = aioredis.from_url(
            settings.REDIS_URL,
            encoding="utf-8",
            decode_responses=True,
            max_connections=32,
        )
    return _redis_pool


async def cache_get_json(key: str) -> Optional[Any]:
    """Reads a JSON-encoded entry from Redis; returns None silently on miss or error."""
    try:
        raw = await get_redis_client().get(key)
        if raw:
            return json.loads(raw)
    except Exception as exc:
        logger.debug(f"Redis cache_get_json miss/error for {key}: {exc}")
    return None


async def cache_set_json(key: str, value: Any, ttl_seconds: int) -> None:
    """Writes a JSON-serializable object to Redis with explicit TTL."""
    try:
        payload = json.dumps(value, default=str)
        await get_redis_client().setex(key, ttl_seconds, payload)
    except Exception as exc:
        logger.debug(f"Redis cache_set_json skipped for {key}: {exc}")
