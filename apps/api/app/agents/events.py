import json
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from app.core.cache import get_redis_client
from app.core.logging import logger


async def publish_run_event(
    run_id: str,
    event_type: str,
    payload: Dict[str, Any],
    redis_url: Optional[str] = None,
) -> None:
    """
    Publishes an atomic research event to Redis Pub/Sub channel 'research_run:{run_id}' (§18, §23).
    Reuses the pooled async Redis client to avoid per-event connection churn.
    """
    channel = f"research_run:{run_id}"
    event_message = {
        "event": event_type,
        "run_id": run_id,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "data": payload,
    }

    try:
        client = get_redis_client()
        await client.publish(channel, json.dumps(event_message, default=str))
    except Exception as e:
        logger.warning(f"Failed to publish event to Redis channel {channel}: {e}")
