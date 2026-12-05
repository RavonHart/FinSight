from typing import List, Optional
import httpx

from app.core.config import settings
from app.core.logging import logger

EMBEDDING_DIMENSIONS = 1536
DEFAULT_EMBEDDING_MODEL = "text-embedding-3-small"


async def generate_embeddings_batch(
    texts: List[str],
    model: str = DEFAULT_EMBEDDING_MODEL,
    timeout: float = 15.0,
) -> Optional[List[List[float]]]:
    """
    Generates batched 1536-dimensional embeddings using OpenAI's embeddings API.
    Returns None when offline/mock mode or on transient API errors so callers never store fake zero-vectors.
    """
    cleaned = [t.strip()[:8000] for t in texts if t and t.strip()]
    if not cleaned:
        return None

    api_key = settings.effective_llm_api_key
    if not api_key or api_key.startswith("mock"):
        return None

    provider = (settings.LLM_PROVIDER or "openai").lower()
    if provider != "openai" and not api_key.startswith("sk-"):
        return None

    url = f"{settings.OPENAI_BASE_URL.rstrip('/')}/embeddings"
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    payload = {
        "model": model,
        "input": cleaned,
    }

    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            resp = await client.post(url, headers=headers, json=payload)
            if resp.status_code == 200:
                data = resp.json().get("data", [])
                ordered = sorted(data, key=lambda item: item.get("index", 0))
                vectors = [item.get("embedding") for item in ordered if item.get("embedding")]
                if len(vectors) == len(cleaned):
                    return vectors
            else:
                logger.warning(f"OpenAI embeddings returned HTTP {resp.status_code}: {resp.text[:200]}")
    except Exception as exc:
        logger.warning(f"Embeddings batch generation failed: {exc}")

    return None
