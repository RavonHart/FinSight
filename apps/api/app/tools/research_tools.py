import asyncio
from typing import Any, Dict, List, Optional

from app.agents.state import ResearchState, get_remaining_seconds, should_exit_early
from app.core.logging import logger
from app.tools.market_news import (
    compute_valuation_metrics,
    fetch_live_market_chart,
    fetch_live_news_catalysts,
)
from app.tools.sec_edgar import (
    fetch_sec_company_profile_and_filings,
    fetch_sec_xbrl_financials,
    resolve_company_target,
)


async def fetch_financial_metrics(
    state: ResearchState,
    ticker: Optional[str],
    cik: Optional[str] = None,
    timeout: float = 15.0,
) -> Dict[str, Any]:
    """
    Retrieves authoritative multi-period financials (SEC EDGAR XBRL) + live market pricing
    and computed valuation multiples (Yahoo Finance v8). Never fabricates numbers on failure.
    """
    should_exit, reason = should_exit_early(state)
    if should_exit:
        logger.warning(f"Aborting tool call fetch_financial_metrics: {reason}")
        return {"error": reason, "status": "aborted"}

    rem_seconds = get_remaining_seconds(state)
    effective_timeout = min(timeout, rem_seconds)
    if effective_timeout <= 0.05:
        return {"error": "Wall-clock run deadline elapsed", "status": "aborted"}

    if not ticker:
        return {"error": "Unresolved ticker symbol", "status": "missing"}

    state["tool_calls_used"] = state.get("tool_calls_used", 0) + 1
    sym = ticker.upper()

    async def _do_fetch() -> Dict[str, Any]:
        tasks = [fetch_live_market_chart(sym, timeout=min(10.0, effective_timeout))]
        if cik:
            tasks.append(fetch_sec_xbrl_financials(cik, sym, timeout=effective_timeout))
        results = await asyncio.gather(*tasks, return_exceptions=True)

        market_data = results[0] if not isinstance(results[0], Exception) else {"error": str(results[0])}
        xbrl_data = (
            results[1]
            if (len(results) > 1 and not isinstance(results[1], Exception))
            else ({"error": str(results[1])} if len(results) > 1 else {"error": "No SEC CIK available (non-US or private issuer)"})
        )

        valuation = compute_valuation_metrics(
            market_data if not market_data.get("error") else {},
            xbrl_data if not xbrl_data.get("error") else {},
        )

        periods = xbrl_data.get("periods", {}) if isinstance(xbrl_data, dict) else {}
        latest_fy = periods.get("latest_fy", {})
        latest_q = periods.get("latest_quarter", {})
        ttm = periods.get("ttm", {})
        bs = xbrl_data.get("balance_sheet", {}) if isinstance(xbrl_data, dict) else {}

        has_xbrl = bool(isinstance(xbrl_data, dict) and xbrl_data.get("has_core_fundamentals"))
        has_market = bool(isinstance(market_data, dict) and not market_data.get("error") and market_data.get("price"))

        errors = []
        if not has_xbrl:
            errors.append(xbrl_data.get("error") or "SEC XBRL core financial facts unavailable")
        if not has_market:
            errors.append(market_data.get("error") or "Live market quote unavailable")

        return {
            "ticker": sym,
            "cik": cik,
            "company_name": state.get("company_name") or market_data.get("company_name") or sym,
            "has_xbrl_fundamentals": has_xbrl,
            "has_market_quote": has_market,
            "errors": errors,
            # Normalized headline metrics (strictly period-tagged; None if missing, never fabricated)
            "fiscal_year": f"FY{latest_fy['fy']}" if latest_fy.get("fy") else None,
            "latest_fy_end": latest_fy.get("end"),
            "latest_quarter_label": f"{latest_q.get('fp', 'Q')} FY{latest_q.get('fy')}" if latest_q.get("fy") else None,
            "latest_quarter_end": latest_q.get("end"),
            "ttm_end": ttm.get("end"),
            "revenue_usd_b": ttm.get("revenue_b") if ttm.get("revenue_b") is not None else latest_fy.get("revenue_b"),
            "fy_revenue_usd_b": latest_fy.get("revenue_b"),
            "revenue_growth_yoy": latest_q.get("revenue_growth_yoy")
            if latest_q.get("revenue_growth_yoy") is not None
            else latest_fy.get("revenue_growth_yoy"),
            "fy_revenue_growth_yoy": latest_fy.get("revenue_growth_yoy"),
            "gross_margin_pct": ttm.get("gross_margin_pct")
            if ttm.get("gross_margin_pct") is not None
            else latest_fy.get("gross_margin_pct"),
            "operating_margin_pct": ttm.get("operating_margin_pct")
            if ttm.get("operating_margin_pct") is not None
            else latest_fy.get("operating_margin_pct"),
            "net_income_usd_b": ttm.get("net_income_b")
            if ttm.get("net_income_b") is not None
            else latest_fy.get("net_income_b"),
            "free_cash_flow_b": ttm.get("free_cash_flow_b")
            if ttm.get("free_cash_flow_b") is not None
            else latest_fy.get("free_cash_flow_b"),
            "cash_and_equivalents_b": bs.get("total_cash_and_st_investments_b"),
            "total_debt_b": bs.get("total_debt_b"),
            "net_cash_b": bs.get("net_cash_b"),
            "debt_to_equity": bs.get("debt_to_equity"),
            "pe_ratio": valuation.get("pe_ttm") if valuation.get("pe_ttm") is not None else valuation.get("pe_fy"),
            "market_cap_b": valuation.get("market_cap_b"),
            "enterprise_value_b": valuation.get("enterprise_value_b"),
            "price": market_data.get("price") if has_market else None,
            "source_filing": f"SEC EDGAR XBRL ({latest_q.get('form') or latest_fy.get('form') or 'CompanyFacts'})"
            if has_xbrl
            else None,
            "source_url": xbrl_data.get("source_url") if has_xbrl else None,
            "market_source_url": market_data.get("source_url") if has_market else None,
            "xbrl": xbrl_data if isinstance(xbrl_data, dict) else {},
            "market": market_data if isinstance(market_data, dict) else {},
            "valuation": valuation,
        }

    try:
        return await asyncio.wait_for(_do_fetch(), timeout=effective_timeout)
    except asyncio.TimeoutError:
        logger.error(f"fetch_financial_metrics timed out after {effective_timeout:.2f}s for {sym}")
        return {"error": f"Financial/market fetch timed out after {effective_timeout:.2f}s", "ticker": sym}


async def fetch_market_analysis(
    state: ResearchState,
    ticker: Optional[str],
    cik: Optional[str] = None,
    timeout: float = 12.0,
) -> Dict[str, Any]:
    """
    Retrieves authoritative SEC EDGAR company profile (SIC sector, exchange, filings,
    8-K disclosures, filing timeliness flags). Never invents fake third-party report URLs.
    """
    should_exit, reason = should_exit_early(state)
    if should_exit:
        logger.warning(f"Aborting tool call fetch_market_analysis: {reason}")
        return {"error": reason, "status": "aborted"}

    rem_seconds = get_remaining_seconds(state)
    effective_timeout = min(timeout, rem_seconds)
    if effective_timeout <= 0.05:
        return {"error": "Wall-clock run deadline elapsed", "status": "aborted"}

    if not ticker:
        return {"error": "Unresolved ticker symbol", "status": "missing"}

    state["tool_calls_used"] = state.get("tool_calls_used", 0) + 1
    sym = ticker.upper()

    if not cik:
        return {
            "ticker": sym,
            "has_sec_submissions": False,
            "error": "No SEC CIK available for EDGAR submissions lookup",
            "source_url": None,
        }

    try:
        profile = await asyncio.wait_for(
            fetch_sec_company_profile_and_filings(cik, sym, timeout=effective_timeout),
            timeout=effective_timeout,
        )
        if profile.get("error"):
            return {"ticker": sym, "has_sec_submissions": False, "error": profile["error"]}

        return {
            "ticker": sym,
            "cik": cik,
            "has_sec_submissions": True,
            "entity_name": profile.get("entity_name"),
            "sic": profile.get("sic"),
            "sic_description": profile.get("sic_description"),
            "fiscal_year_end": profile.get("fiscal_year_end"),
            "exchanges": profile.get("exchanges", []),
            "source_url": profile.get("submissions_url"),
            "latest_periodic_filing": profile.get("latest_periodic_filing"),
            "timeliness_warning": profile.get("timeliness_warning"),
            "nt_notices": profile.get("nt_notices", []),
            "recent_filings": profile.get("recent_filings", []),
            "recent_8k_excerpts": profile.get("recent_8k_excerpts", []),
            "retrieved_at": profile.get("retrieved_at"),
        }
    except asyncio.TimeoutError:
        logger.error(f"fetch_market_analysis timed out after {effective_timeout:.2f}s for {sym}")
        return {"error": f"SEC filings fetch timed out after {effective_timeout:.2f}s", "ticker": sym}


async def fetch_news_and_catalysts(
    state: ResearchState,
    ticker: Optional[str],
    company_name: Optional[str] = None,
    timeout: float = 10.0,
) -> Dict[str, Any]:
    """
    Retrieves live verified news headlines and regulatory/governance catalysts from
    Yahoo Finance RSS and Google News RSS.
    """
    should_exit, reason = should_exit_early(state)
    if should_exit:
        return {"items": [], "feeds_ok": False, "error": reason}

    rem_seconds = get_remaining_seconds(state)
    effective_timeout = min(timeout, rem_seconds)
    if effective_timeout <= 0.05:
        return {"items": [], "feeds_ok": False, "error": "Wall-clock run deadline elapsed"}

    if not ticker:
        return {"items": [], "feeds_ok": False, "error": "Unresolved ticker symbol"}

    state["tool_calls_used"] = state.get("tool_calls_used", 0) + 1
    sym = ticker.upper()

    try:
        return await asyncio.wait_for(
            fetch_live_news_catalysts(sym, company_name=company_name, timeout=effective_timeout),
            timeout=effective_timeout,
        )
    except asyncio.TimeoutError:
        logger.error(f"fetch_news_and_catalysts timed out after {effective_timeout:.2f}s for {sym}")
        return {"items": [], "feeds_ok": False, "error": f"News RSS timed out after {effective_timeout:.2f}s"}


async def gather_research_bundle(
    state: ResearchState,
    ticker: Optional[str],
    cik: Optional[str],
    company_name: Optional[str],
) -> Dict[str, Any]:
    """
    Executes Financial/Market, SEC Filings/8-K, and Live News fetches concurrently
    to cut end-to-end retrieval latency while preserving individual tool accounting.
    """
    fin_res, mkt_res, news_res = await asyncio.gather(
        fetch_financial_metrics(state, ticker, cik=cik),
        fetch_market_analysis(state, ticker, cik=cik),
        fetch_news_and_catalysts(state, ticker, company_name=company_name),
        return_exceptions=True,
    )
    return {
        "financial": fin_res if not isinstance(fin_res, Exception) else {"error": str(fin_res)},
        "market": mkt_res if not isinstance(mkt_res, Exception) else {"error": str(mkt_res)},
        "news": news_res if not isinstance(news_res, Exception) else {"items": [], "feeds_ok": False, "error": str(news_res)},
    }
