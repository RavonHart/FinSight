import asyncio
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any, Dict, List, Optional, Tuple

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.cache import cache_get_json, cache_set_json
from app.core.logging import logger
from app.db.models.portfolios import Asset, Holding
from app.tools.market_news import BROWSER_HDR, fetch_live_market_chart

LIVE_FRESH_SECONDS = 900       # <= 15 min
CACHE_VALID_SECONDS = 86400    # <= 24 hours
BENCHMARK_SYMBOL = "SPY"


async def resolve_asset_profile(symbol: str, timeout: float = 6.0) -> Dict[str, Optional[str]]:
    """
    Resolves real company/fund name, exchange, sector, industry, and asset_type
    via Yahoo Finance search, cached 24h in Redis. Returns empty fields gracefully on error.
    """
    sym = symbol.strip().upper()
    cache_key = f"asset:profile:{sym}:v1"
    cached = await cache_get_json(cache_key)
    if cached:
        return cached

    profile: Dict[str, Optional[str]] = {
        "symbol": sym,
        "name": None,
        "exchange": None,
        "asset_type": None,
        "sector": None,
        "industry": None,
    }

    try:
        async with httpx.AsyncClient(timeout=timeout, follow_redirects=True) as client:
            resp = await client.get(
                "https://query1.finance.yahoo.com/v1/finance/search",
                params={"q": sym, "quotesCount": 6, "newsCount": 0},
                headers=BROWSER_HDR,
            )
        if resp.status_code == 200:
            quotes = resp.json().get("quotes", [])
            exact = next((q for q in quotes if str(q.get("symbol", "")).upper() == sym), None)
            if exact:
                longname = exact.get("longname") or exact.get("shortname")
                qtype = str(exact.get("quoteType", "")).upper()
                sector = exact.get("sectorDisp") or exact.get("sector")
                industry = exact.get("industryDisp") or exact.get("industry")
                exch = exact.get("exchDisp") or exact.get("exchange")

                asset_type = "stock"
                if qtype == "ETF":
                    low_name = (longname or "").lower()
                    if any(k in low_name for k in ("bond", "treasury", "fixed income", "aggregate", "tips")):
                        asset_type = "bond"
                        sector = sector or "Fixed Income"
                    else:
                        asset_type = "etf"
                        sector = sector or "Broad Market ETF"
                elif qtype == "MUTUALFUND":
                    asset_type = "mutual_fund"
                    sector = sector or "Mutual Fund"

                profile = {
                    "symbol": sym,
                    "name": longname,
                    "exchange": exch,
                    "asset_type": asset_type,
                    "sector": sector,
                    "industry": industry,
                }
                await cache_set_json(cache_key, profile, ttl_seconds=86400)
    except Exception as exc:
        logger.debug(f"Asset profile search fallback failed for {sym}: {exc}")

    return profile


def classify_price_freshness(
    holding: Holding,
    asset: Asset,
    now: Optional[datetime] = None,
) -> Tuple[str, Optional[int]]:
    """
    Distinguishes price status cleanly:
    - 'unavailable': no current_price present
    - 'manual': current_price present without live provider stamp
    - 'stale': provider error on last refresh OR price age > 24h OR missing timestamp
    - 'live': live market price fetched <= 15m ago without errors
    - 'cached': live market price fetched between 15m and 24h ago
    """
    if holding.current_price is None:
        return "unavailable", None

    now = now or datetime.now(timezone.utc)
    as_of = holding.current_price_as_of
    age_seconds: Optional[int] = None
    if as_of is not None:
        if as_of.tzinfo is None:
            as_of = as_of.replace(tzinfo=timezone.utc)
        age_seconds = max(0, int((now - as_of).total_seconds()))

    meta = asset.metadata_json or {}
    has_live_provider = bool(meta.get("provider"))
    if not has_live_provider:
        return ("manual" if age_seconds is None or age_seconds <= CACHE_VALID_SECONDS else "stale"), age_seconds

    if meta.get("last_error"):
        return "stale", age_seconds

    if age_seconds is None or age_seconds > CACHE_VALID_SECONDS:
        return "stale", age_seconds
    if age_seconds <= LIVE_FRESH_SECONDS:
        return "live", age_seconds
    return "cached", age_seconds


async def sync_holdings_live_prices(
    db: AsyncSession,
    portfolio_id: Optional[Any] = None,
    bypass_cache: bool = False,
    concurrency: int = 4,
) -> Dict[str, Any]:
    """
    Refreshes market prices for holdings (scoped to a portfolio or across all portfolios).
    Uses rate-limited concurrency, preserves prior prices on upstream failure, persists timestamps
    and market stats in Asset.metadata_json, and returns explicit success/failure counts.
    """
    stmt = select(Holding, Asset).join(Asset, Holding.asset_id == Asset.id)
    if portfolio_id is not None:
        stmt = stmt.where(Holding.portfolio_id == portfolio_id)

    rows = (await db.execute(stmt)).all()
    if not rows:
        return {
            "refreshed_count": 0,
            "failed_count": 0,
            "total_holdings": 0,
            "symbols_ok": [],
            "symbols_failed": {},
            "as_of": datetime.now(timezone.utc).isoformat(),
        }

    # Group holdings by unique symbol so each ticker is fetched only once
    assets_by_symbol: Dict[str, Asset] = {}
    holdings_by_symbol: Dict[str, List[Holding]] = {}
    for h, a in rows:
        sym = a.symbol.upper()
        assets_by_symbol[sym] = a
        holdings_by_symbol.setdefault(sym, []).append(h)

    sem = asyncio.Semaphore(concurrency)

    async def _fetch_symbol(sym: str) -> Tuple[str, Dict[str, Any]]:
        async with sem:
            data = await fetch_live_market_chart(sym, timeout=10.0, bypass_cache=bypass_cache)
            # Small inter-request stagger only when bypassing cache across many tickers
            if bypass_cache:
                await asyncio.sleep(0.08)
            return sym, data

    fetched = await asyncio.gather(*[_fetch_symbol(s) for s in assets_by_symbol.keys()])

    now = datetime.now(timezone.utc)
    now_iso = now.isoformat()
    refreshed_count = 0
    failed_count = 0
    symbols_ok: List[str] = []
    symbols_failed: Dict[str, str] = {}

    for sym, quote in fetched:
        asset = assets_by_symbol[sym]
        meta = dict(asset.metadata_json or {})
        meta["last_refresh_attempt_at"] = now_iso

        price_val = quote.get("price") if isinstance(quote, dict) and not quote.get("error") else None
        if price_val is not None:
            dec_price = Decimal(str(price_val))
            market_ts_raw = quote.get("market_time_utc")
            try:
                price_ts = datetime.fromisoformat(market_ts_raw.replace("Z", "+00:00")) if market_ts_raw else now
            except ValueError:
                price_ts = now

            meta.update({
                "last_live_price": float(price_val),
                "last_live_at": price_ts.isoformat(),
                "synced_at": now_iso,
                "provider": quote.get("data_source", "Yahoo Finance Chart v8"),
                "price_status": "live",
                "day_change_pct": quote.get("day_change_pct"),
                "return_1y_pct": quote.get("return_1y_pct"),
                "return_3m_pct": quote.get("return_3m_pct"),
                "annualized_volatility_pct": quote.get("annualized_volatility_pct"),
                "fifty_two_week_high": quote.get("fifty_two_week_high"),
                "fifty_two_week_low": quote.get("fifty_two_week_low"),
                "last_error": None,
            })
            asset.metadata_json = meta

            if asset.name.endswith(" Corporation") and quote.get("company_name"):
                asset.name = quote["company_name"]
            if (not asset.exchange or asset.exchange == "NASDAQ/NYSE") and quote.get("exchange"):
                asset.exchange = quote["exchange"]

            # Use fetch completion timestamp as current_price_as_of so freshness reflects retrieval recency,
            # while market_time_utc inside metadata tracks the underlying exchange print timestamp.
            for h in holdings_by_symbol[sym]:
                h.current_price = dec_price
                h.current_price_as_of = now
                h.current_value = (h.quantity * dec_price).quantize(Decimal("0.0001"))
                refreshed_count += 1
            symbols_ok.append(sym)
        else:
            err_msg = quote.get("error") if isinstance(quote, dict) else "Unknown quote error"
            meta["last_error"] = str(err_msg)
            meta["price_status"] = "stale" if any(h.current_price is not None for h in holdings_by_symbol[sym]) else "unavailable"
            asset.metadata_json = meta
            symbols_failed[sym] = str(err_msg)
            failed_count += len(holdings_by_symbol[sym])
            logger.warning(f"Live price refresh failed for {sym}: {err_msg}")

    await db.commit()
    return {
        "refreshed_count": refreshed_count,
        "failed_count": failed_count,
        "total_holdings": len(rows),
        "symbols_ok": symbols_ok,
        "symbols_failed": symbols_failed,
        "as_of": now_iso,
    }


async def fetch_benchmark_snapshot(symbol: str = BENCHMARK_SYMBOL) -> Optional[Dict[str, Any]]:
    """Fetches cached 1Y/3M/Day benchmark stats for SPY so analytics can compare portfolio returns."""
    data = await fetch_live_market_chart(symbol, timeout=8.0)
    if not isinstance(data, dict) or data.get("error"):
        return None
    return {
        "symbol": symbol,
        "name": data.get("company_name") or "SPDR S&P 500 ETF Trust",
        "price": data.get("price"),
        "day_change_pct": data.get("day_change_pct"),
        "return_3m_pct": data.get("return_3m_pct"),
        "return_1y_pct": data.get("return_1y_pct"),
        "annualized_volatility_pct": data.get("annualized_volatility_pct"),
        "as_of": data.get("market_time_utc"),
    }
