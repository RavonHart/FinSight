import asyncio
import html
import math
import re
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from typing import Any, Dict, List, Optional
from urllib.parse import quote_plus

import httpx

from app.core.cache import cache_get_json, cache_set_json
from app.core.logging import logger

BROWSER_HDR = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
    "Accept": "application/json, application/xml, text/xml, */*",
}


async def fetch_live_market_chart(ticker: str, timeout: float = 10.0, bypass_cache: bool = False) -> Dict[str, Any]:
    """
    Retrieves 1-year daily OHLCV chart & spot quote from Yahoo Finance v8 chart API.
    Computes realized 1Y return, 3M return, drawdown from 52W high, and annualized volatility.
    """
    sym = ticker.upper().strip()
    cache_key = f"mkt:chart1y:{sym}:v2"
    if not bypass_cache:
        cached = await cache_get_json(cache_key)
        if cached:
            return cached

    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{quote_plus(sym)}"
    try:
        async with httpx.AsyncClient(timeout=timeout, follow_redirects=True) as client:
            resp = await client.get(url, params={"range": "1y", "interval": "1d"}, headers=BROWSER_HDR)
        if resp.status_code != 200:
            logger.warning(f"Yahoo chart returned HTTP {resp.status_code} for {sym}")
            return {"error": f"Market chart HTTP {resp.status_code}", "ticker": sym}

        payload = resp.json()
        results = payload.get("chart", {}).get("result") or []
        if not results:
            return {"error": f"No market chart data for {sym}", "ticker": sym}

        node = results[0]
        meta = node.get("meta", {})
        closes_raw = (node.get("indicators", {}).get("quote") or [{}])[0].get("close") or []
        closes = [float(c) for c in closes_raw if isinstance(c, (int, float)) and c > 0]

        price = meta.get("regularMarketPrice") or (closes[-1] if closes else None)
        if price is None:
            return {"error": f"Missing market price for {sym}", "ticker": sym}
        price = float(price)

        prev_close = meta.get("chartPreviousClose") or meta.get("previousClose")
        high_52w = meta.get("fiftyTwoWeekHigh") or (max(closes) if closes else None)
        low_52w = meta.get("fiftyTwoWeekLow") or (min(closes) if closes else None)

        dist_52w_high_pct = (
            round((price - float(high_52w)) / float(high_52w), 4)
            if high_52w and float(high_52w) > 0
            else None
        )
        return_1y_pct = (
            round((price - closes[0]) / closes[0], 4)
            if len(closes) >= 20 and closes[0] > 0
            else None
        )
        return_3m_pct = (
            round((price - closes[-63]) / closes[-63], 4)
            if len(closes) >= 64 and closes[-63] > 0
            else None
        )

        # Annualized realized volatility from daily log returns (sqrt(252))
        ann_vol = None
        if len(closes) >= 30:
            log_rets = [math.log(closes[i] / closes[i - 1]) for i in range(1, len(closes)) if closes[i - 1] > 0]
            if len(log_rets) >= 20:
                mean_r = sum(log_rets) / len(log_rets)
                var = sum((r - mean_r) ** 2 for r in log_rets) / (len(log_rets) - 1)
                ann_vol = round(math.sqrt(var * 252), 4)

        market_ts = meta.get("regularMarketTime")
        market_time_utc = (
            datetime.fromtimestamp(int(market_ts), tz=timezone.utc).isoformat()
            if market_ts
            else datetime.now(timezone.utc).isoformat()
        )

        out = {
            "ticker": sym,
            "company_name": meta.get("longName") or meta.get("shortName") or sym,
            "exchange": meta.get("fullExchangeName") or meta.get("exchangeName"),
            "currency": meta.get("currency", "USD"),
            "price": round(price, 2),
            "day_change_pct": round(float(meta["regularMarketChangePercent"]) / 100.0, 4)
            if meta.get("regularMarketChangePercent") is not None
            else (
                round((price - float(prev_close)) / float(prev_close), 4)
                if prev_close and float(prev_close) > 0
                else None
            ),
            "fifty_two_week_high": round(float(high_52w), 2) if high_52w else None,
            "fifty_two_week_low": round(float(low_52w), 2) if low_52w else None,
            "dist_from_52w_high_pct": dist_52w_high_pct,
            "return_1y_pct": return_1y_pct,
            "return_3m_pct": return_3m_pct,
            "annualized_volatility_pct": ann_vol,
            "regular_market_volume": meta.get("regularMarketVolume"),
            "market_time_utc": market_time_utc,
            "source_url": f"https://finance.yahoo.com/quote/{quote_plus(sym)}",
            "data_source": "Yahoo Finance Chart v8",
            "retrieved_at": datetime.now(timezone.utc).isoformat(),
        }
        await cache_set_json(cache_key, out, ttl_seconds=300)
        return out
    except Exception as exc:
        logger.warning(f"Yahoo chart fetch exception for {sym}: {exc}")
        return {"error": str(exc), "ticker": sym}


def compute_valuation_metrics(
    market_data: Dict[str, Any],
    xbrl_summary: Dict[str, Any],
) -> Dict[str, Any]:
    """
    Computes market cap, enterprise value, P/E, EV/Revenue, EV/EBIT, EV/EBITDA, P/FCF, and FCF yield
    from live spot price and verified SEC XBRL statements with full provenance notes.
    """
    price = market_data.get("price")
    bs = xbrl_summary.get("balance_sheet", {}) if xbrl_summary else {}
    periods = xbrl_summary.get("periods", {}) if xbrl_summary else {}
    ttm = periods.get("ttm", {})
    fy = periods.get("latest_fy", {})

    shares_b = bs.get("shares_outstanding_b")
    cash_b = bs.get("total_cash_and_st_investments_b")
    debt_b = bs.get("total_debt_b")

    market_cap_b = round(float(price) * float(shares_b), 2) if (price and shares_b) else None
    ev_b = None
    if market_cap_b is not None:
        ev_val = market_cap_b + (float(debt_b) if debt_b is not None else 0.0) - (float(cash_b) if cash_b is not None else 0.0)
        ev_b = round(ev_val, 2)

    def _safe_multiple(num: Optional[float], den: Optional[float]) -> Optional[float]:
        if num is None or den is None or den <= 0:
            return None
        return round(num / den, 2)

    # Prefer diluted EPS when valid positive, else Market Cap / Net Income TTM
    eps_ttm = ttm.get("eps_diluted")
    ni_ttm_b = ttm.get("net_income_b")
    if price and eps_ttm and eps_ttm > 0:
        pe_ttm = round(float(price) / float(eps_ttm), 2)
    else:
        pe_ttm = _safe_multiple(market_cap_b, ni_ttm_b)

    eps_fy = fy.get("eps_diluted")
    ni_fy_b = fy.get("net_income_b")
    if price and eps_fy and eps_fy > 0:
        pe_fy = round(float(price) / float(eps_fy), 2)
    else:
        pe_fy = _safe_multiple(market_cap_b, ni_fy_b)

    fcf_ttm_b = ttm.get("free_cash_flow_b")
    p_fcf_ttm = _safe_multiple(market_cap_b, fcf_ttm_b)
    fcf_yield_pct = (
        round(float(fcf_ttm_b) / float(market_cap_b), 4)
        if (fcf_ttm_b is not None and market_cap_b and market_cap_b > 0)
        else None
    )

    return {
        "market_cap_b": market_cap_b,
        "enterprise_value_b": ev_b,
        "pe_ttm": pe_ttm,
        "pe_fy": pe_fy,
        "price_to_fcf_ttm": p_fcf_ttm,
        "fcf_yield_ttm_pct": fcf_yield_pct,
        "ev_to_revenue_ttm": _safe_multiple(ev_b, ttm.get("revenue_b")),
        "ev_to_ebit_ttm": _safe_multiple(ev_b, ttm.get("operating_income_b")),
        "ev_to_ebitda_ttm": _safe_multiple(ev_b, ttm.get("ebitda_b")),
        "shares_basis_as_of": bs.get("shares_as_of"),
        "currency": market_data.get("currency", "USD"),
    }


def _classify_news_category(text: str) -> str:
    low = text.lower()
    if any(k in low for k in ("delay", "10-q", "10-k", "restat", "accounting", "governance", "audit")):
        return "filing_governance_risk"
    if any(k in low for k in ("antitrust", "doj", "ftc", "export", "tariff", "breakup", "breaking up", "regulator", "sec ", "probe", "lawsuit")):
        return "regulatory_risk"
    if any(k in low for k in ("earnings", "revenue", "guidance", "quarter", "margin", "profit", "beat", "miss")):
        return "earnings_financials"
    if any(k in low for k in ("compet", "amd", "custom chip", "asic", "tpu", "market share")):
        return "competitive_dynamics"
    return "market_catalyst"


def _parse_pubdate_iso(raw_dt: Optional[str]) -> str:
    if not raw_dt:
        return datetime.now(timezone.utc).strftime("%Y-%m-%d")
    try:
        dt = parsedate_to_datetime(raw_dt)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc).strftime("%Y-%m-%d")
    except Exception:
        return raw_dt[:10]


async def fetch_live_news_catalysts(
    ticker: str,
    company_name: Optional[str] = None,
    timeout: float = 10.0,
) -> Dict[str, Any]:
    """
    Fetches live company news from Yahoo Finance RSS and Google News RSS concurrently.
    Deduplicates headlines, classifies risk/catalyst categories, and preserves real publisher links.
    """
    sym = ticker.upper().strip()
    cache_key = f"news:rss:{sym}:v2"
    cached = await cache_get_json(cache_key)
    if cached:
        return cached

    short_name = ""
    if company_name:
        short_name = re.sub(
            r"\b(inc\.?|corp\.?|corporation|co\.?|ltd\.?|plc|group|holdings|,|\.)\b",
            "",
            company_name,
            flags=re.IGNORECASE,
        ).strip()
    g_query = f'"{short_name}" OR {sym} stock' if short_name and short_name.upper() != sym else f"{sym} stock earnings"

    yahoo_url = f"https://feeds.finance.yahoo.com/rss/2.0/headline?s={quote_plus(sym)}&region=US&lang=en-US"
    gnews_url = f"https://news.google.com/rss/search?q={quote_plus(g_query)}&hl=en-US&gl=US&ceid=US:en"

    async def _fetch_xml(client: httpx.AsyncClient, url: str) -> Optional[str]:
        try:
            r = await client.get(url, headers=BROWSER_HDR)
            if r.status_code == 200 and r.text:
                return r.text
        except Exception as exc:
            logger.debug(f"RSS fetch failed ({url}): {exc}")
        return None

    async with httpx.AsyncClient(timeout=timeout, follow_redirects=True) as client:
        y_xml, g_xml = await asyncio.gather(_fetch_xml(client, yahoo_url), _fetch_xml(client, gnews_url))

    raw_items: List[Dict[str, str]] = []
    match_terms = {sym.lower()}
    if short_name and len(short_name) >= 3:
        match_terms.add(short_name.lower().split()[0])

    def _clean_desc(text: Optional[str]) -> str:
        if not text:
            return ""
        no_tags = re.sub(r"<[^>]+>", " ", html.unescape(text))
        return re.sub(r"\s+", " ", no_tags).strip()[:320]

    # Parse Google News RSS first (tends to have richer company-specific news & real publisher tags)
    if g_xml:
        try:
            groot = ET.fromstring(g_xml)
            for it in groot.findall(".//item")[:15]:
                title = (it.findtext("title") or "").strip()
                link = (it.findtext("link") or "").strip()
                src_el = it.find("source")
                publisher = (src_el.text or "News Publisher").strip() if src_el is not None else "Google News RSS"
                # Remove trailing " - Publisher" from Google News titles cleanly
                if publisher and title.endswith(f" - {publisher}"):
                    title = title[: -len(f" - {publisher}")].strip()
                pub_iso = _parse_pubdate_iso(it.findtext("pubDate"))
                desc = _clean_desc(it.findtext("description"))
                if not title or not link:
                    continue
                if any(t in title.lower() for t in match_terms):
                    raw_items.append({
                        "headline": title,
                        "date": pub_iso,
                        "source": publisher,
                        "summary": desc if desc and desc.lower() != title.lower() else f"Reported by {publisher} on {pub_iso}.",
                        "url": link,
                        "category": _classify_news_category(title + " " + desc),
                    })
        except Exception as exc:
            logger.warning(f"Failed parsing Google News RSS for {sym}: {exc}")

    # Parse Yahoo Finance RSS
    if y_xml:
        try:
            yroot = ET.fromstring(y_xml)
            for it in yroot.findall(".//item")[:15]:
                title = (it.findtext("title") or "").strip()
                link = (it.findtext("link") or "").strip()
                pub_iso = _parse_pubdate_iso(it.findtext("pubDate"))
                desc = _clean_desc(it.findtext("description"))
                if not title or not link:
                    continue
                # Yahoo headline RSS occasionally injects unrelated sponsored ticker articles; filter strictly
                if any(t in (title + " " + desc).lower() for t in match_terms):
                    raw_items.append({
                        "headline": title,
                        "date": pub_iso,
                        "source": "Yahoo Finance",
                        "summary": desc or f"Published via Yahoo Finance on {pub_iso}.",
                        "url": link,
                        "category": _classify_news_category(title + " " + desc),
                    })
        except Exception as exc:
            logger.warning(f"Failed parsing Yahoo RSS for {sym}: {exc}")

    # Deduplicate by normalized headline prefix and sort newest first, prioritizing risk signals too
    seen_prefixes = set()
    deduped: List[Dict[str, str]] = []
    for item in sorted(raw_items, key=lambda x: x["date"], reverse=True):
        prefix = re.sub(r"[^a-z0-9]", "", item["headline"].lower())[:36]
        if prefix in seen_prefixes:
            continue
        seen_prefixes.add(prefix)
        deduped.append(item)
        if len(deduped) >= 8:
            break

    result = {
        "ticker": sym,
        "items": deduped,
        "feeds_ok": bool(g_xml or y_xml),
        "retrieved_at": datetime.now(timezone.utc).isoformat(),
    }
    if deduped:
        await cache_set_json(cache_key, result, ttl_seconds=600)
    return result
