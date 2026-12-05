import hashlib
import re
import uuid
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any, Dict, List, Optional, Tuple

from langgraph.graph import END, StateGraph

from app.agents.events import publish_run_event
from app.agents.state import (
    ResearchState,
    is_deadline_exceeded,
    is_iteration_limit_reached,
    is_tool_budget_exceeded,
    should_exit_early,
)
from app.core.config import settings
from app.core.logging import logger
from app.tools.research_tools import gather_research_bundle
from app.tools.sec_edgar import resolve_company_target


async def extract_ticker_from_question(question: str) -> str:
    """Async helper resolving ticker symbol from user prompt via SEC EDGAR + Yahoo Search."""
    res = await resolve_company_target(question)
    return res.get("ticker") or ""


def _fmt_num(val: Optional[float], prefix: str = "", suffix: str = "", decimals: int = 2) -> str:
    if val is None:
        return "N/A"
    return f"{prefix}{val:,.{decimals}f}{suffix}"


def _fmt_pct(val: Optional[float], decimals: int = 1) -> str:
    if val is None:
        return "N/A"
    return f"{val * 100:.{decimals}f}%"


# ---------------------------------------------------------------------------
# LangGraph Node Functions (§16)
# ---------------------------------------------------------------------------

async def load_context(state: ResearchState) -> ResearchState:
    """
    Resolves target company & SEC CIK accurately, sets execution deadline, and emits run_started.
    """
    run_id = state.get("run_id", str(uuid.uuid4()))
    question = state.get("question", "")
    resolved = await resolve_company_target(question)

    ticker = resolved.get("ticker")
    cik = resolved.get("cik")
    company_name = resolved.get("company_name") or ticker or "Unresolved Target"

    state["ticker"] = ticker
    state["cik"] = cik
    state["company_name"] = company_name
    state["resolution_method"] = resolved.get("resolution_method")
    state["research_iterations"] = state.get("research_iterations", 0)
    state["tool_calls_used"] = state.get("tool_calls_used", 0)
    state["status"] = "running"
    state["errors"] = list(state.get("errors", []))
    state["data_gaps"] = list(state.get("data_gaps", []))
    state["sources"] = []
    state["evidence"] = []
    state["claims"] = []

    if not ticker:
        state["data_gaps"].append("Could not resolve a publicly traded equity ticker from the research prompt.")

    if not state.get("run_deadline_at"):
        deadline = datetime.now(timezone.utc).timestamp() + settings.RUN_TIMEOUT_SECONDS
        state["run_deadline_at"] = datetime.fromtimestamp(deadline, tz=timezone.utc).isoformat()

    await publish_run_event(
        run_id=run_id,
        event_type="run_started",
        payload={
            "run_id": run_id,
            "ticker": ticker,
            "cik": cik,
            "company_name": company_name,
            "question": question,
            "deadline_at": state["run_deadline_at"],
        },
    )
    return state


async def generate_plan(state: ResearchState) -> ResearchState:
    """Generates structured research tasks aligned to workspace plan steps (§16)."""
    run_id = state["run_id"]
    label = state.get("ticker") or state.get("company_name") or "Target Equity"

    tasks = [
        {"id": f"task-fin-{run_id[:6]}", "task_type": "financial_analysis", "title": f"Retrieve {label} SEC XBRL statements & market pricing", "status": "pending"},
        {"id": f"task-mkt-{run_id[:6]}", "task_type": "market_analysis", "title": f"Analyze {label} SEC filings, 8-K events & industry context", "status": "pending"},
        {"id": f"task-nws-{run_id[:6]}", "task_type": "news_analysis", "title": f"Collect verified news, regulatory & governance catalysts", "status": "pending"},
        {"id": f"task-evd-{run_id[:6]}", "task_type": "evidence_validation", "title": "Build cited evidence graph & pgvector chunks", "status": "pending"},
        {"id": f"task-jev-{run_id[:6]}", "task_type": "jev_analysis", "title": "Execute Jev System One calibrated judgments", "status": "pending"},
        {"id": f"task-syn-{run_id[:6]}", "task_type": "synthesis", "title": "Synthesize period-grounded report & audit citations", "status": "pending"},
    ]
    state["tasks"] = tasks
    state["research_plan"] = tasks

    await publish_run_event(run_id=run_id, event_type="plan_generated", payload={"tasks": tasks})
    return state


async def gather_research(state: ResearchState) -> ResearchState:
    """
    Concurrently fetches SEC XBRL multi-period financials, Yahoo Chart pricing/volatility,
    SEC Submissions + 8-K disclosures, and Live News RSS feeds.
    Tracks data gaps transparently with zero silent mock fallbacks.
    """
    run_id = state["run_id"]
    ticker = state.get("ticker")
    cik = state.get("cik")
    company_name = state.get("company_name")

    should_exit, reason = should_exit_early(state)
    if should_exit:
        logger.warning(f"Skipping gather_research: {reason}")
        state["errors"].append(reason)
        return state

    await publish_run_event(run_id=run_id, event_type="task_started", payload={"task_type": "financial_analysis"})

    bundle = await gather_research_bundle(state, ticker=ticker, cik=cik, company_name=company_name)
    fin = bundle.get("financial", {})
    mkt = bundle.get("market", {})
    news = bundle.get("news", {})

    # Reconcile canonical company name from live SEC/market metadata
    canonical_name = (
        mkt.get("entity_name")
        or fin.get("market", {}).get("company_name")
        or company_name
        or ticker
        or "Target Equity"
    )
    state["company_name"] = canonical_name
    state["financial_analysis"] = fin
    state["market_analysis"] = mkt
    state["news_analysis"] = news

    # Audit missing retrieval pillars explicitly
    gaps: List[str] = []
    if not ticker:
        gaps.append("Unresolved equity ticker symbol")
    if not fin.get("has_xbrl_fundamentals"):
        gaps.append(fin.get("errors", ["SEC XBRL audited statements unavailable"])[0] if fin.get("errors") else "SEC XBRL audited statements unavailable")
    if not fin.get("has_market_quote"):
        gaps.append("Live market quote & 52-week trading data unavailable")
    if not mkt.get("has_sec_submissions"):
        gaps.append(mkt.get("error") or "SEC EDGAR filing index unavailable")
    if not news.get("items"):
        gaps.append(news.get("error") or "No recent matching articles returned by RSS news feeds")
    state["data_gaps"] = gaps

    await publish_run_event(
        run_id=run_id,
        event_type="task_completed",
        payload={
            "task_type": "news_analysis",
            "has_xbrl": bool(fin.get("has_xbrl_fundamentals")),
            "has_market": bool(fin.get("has_market_quote")),
            "has_sec_filings": bool(mkt.get("has_sec_submissions")),
            "news_count": len(news.get("items", [])),
        },
    )
    return state


async def evidence_extraction(state: ResearchState) -> ResearchState:
    """
    Extracts strictly traceable Sources, Evidence snippets, and Atomic Claims with
    explicit claim -> evidence_ids links for ClaimSource persistence.
    Zero fabricated URLs or ungrounded placeholder facts.
    """
    run_id = state["run_id"]
    await publish_run_event(run_id=run_id, event_type="task_started", payload={"task_type": "evidence_validation"})

    ticker = state.get("ticker") or "UNKNOWN"
    company_name = state.get("company_name") or ticker
    fin = state.get("financial_analysis", {})
    mkt = state.get("market_analysis", {})
    news_items = state.get("news_analysis", {}).get("items", [])

    xbrl = fin.get("xbrl", {})
    periods = xbrl.get("periods", {})
    fy = periods.get("latest_fy", {})
    q = periods.get("latest_quarter", {})
    ttm = periods.get("ttm", {})
    bs = xbrl.get("balance_sheet", {})
    market_quote = fin.get("market", {})
    valuation = fin.get("valuation", {})

    sources: List[Dict[str, Any]] = []
    evidence: List[Dict[str, Any]] = []
    claims: List[Dict[str, Any]] = []

    def _add_source(source_type: str, title: str, url: str, publisher: str, published_at: Optional[str] = None) -> str:
        src_id = str(uuid.uuid4())
        sources.append({
            "id": src_id,
            "source_type": source_type,
            "title": title,
            "url": url,
            "publisher": publisher,
            "published_at": published_at,
            "content_hash": hashlib.sha256(f"{url}:{title}".encode()).hexdigest()[:16],
        })
        return src_id

    def _add_evidence(source_id: str, claim_summary: str, passage: str, relevance: Decimal) -> str:
        ev_id = str(uuid.uuid4())
        evidence.append({
            "id": ev_id,
            "source_id": source_id,
            "claim": claim_summary,
            "evidence_text": passage,
            "relevance_score": relevance,
        })
        return ev_id

    # ------------------------------------------------------------------
    # Pillar 1: SEC EDGAR Periodic Filing + XBRL Multi-Period Financials
    # ------------------------------------------------------------------
    latest_periodic = mkt.get("latest_periodic_filing") or {}
    xbrl_src_url = latest_periodic.get("url") or fin.get("source_url")
    fin_ev_ids: List[str] = []

    if fin.get("has_xbrl_fundamentals") and xbrl_src_url:
        filing_title = (
            f"{company_name} SEC Form {latest_periodic.get('form')} "
            f"(Period Ended {latest_periodic.get('report_date')}, Filed {latest_periodic.get('filing_date')})"
            if latest_periodic.get("form")
            else f"{company_name} ({ticker}) SEC EDGAR XBRL Financial Statements"
        )
        fin_src_id = _add_source(
            source_type="sec_filing",
            title=filing_title,
            url=xbrl_src_url,
            publisher="SEC EDGAR",
            published_at=latest_periodic.get("filing_date"),
        )

        # Period-clear statement snippet
        q_label = f"{q.get('fp')} FY{q.get('fy')} (ended {q.get('end')})" if q.get("end") else "Latest Quarter"
        fy_label = f"FY{fy.get('fy')} (ended {fy.get('end')})" if fy.get("end") else "Latest FY"
        ttm_label = f"TTM through {ttm.get('end')}" if ttm.get("end") else "TTM"

        fin_passage = (
            f"SEC XBRL Statements — {ttm_label}: Revenue {_fmt_num(ttm.get('revenue_b'), '$', 'B')}, "
            f"Gross Margin {_fmt_pct(ttm.get('gross_margin_pct'))}, "
            f"Operating Income {_fmt_num(ttm.get('operating_income_b'), '$', 'B')} ({_fmt_pct(ttm.get('operating_margin_pct'))} margin), "
            f"Net Income {_fmt_num(ttm.get('net_income_b'), '$', 'B')}, "
            f"Free Cash Flow {_fmt_num(ttm.get('free_cash_flow_b'), '$', 'B')}. "
            f"{fy_label}: Revenue {_fmt_num(fy.get('revenue_b'), '$', 'B')} ({_fmt_pct(fy.get('revenue_growth_yoy'))} YoY). "
            f"{q_label}: Revenue {_fmt_num(q.get('revenue_b'), '$', 'B')} ({_fmt_pct(q.get('revenue_growth_yoy'))} YoY). "
            f"Balance Sheet ({bs.get('as_of')}): Cash & ST Investments {_fmt_num(bs.get('total_cash_and_st_investments_b'), '$', 'B')}, "
            f"Total Debt {_fmt_num(bs.get('total_debt_b'), '$', 'B')}, Debt/Equity {_fmt_num(bs.get('debt_to_equity'), '', 'x')}."
        )
        ev1 = _add_evidence(
            source_id=fin_src_id,
            claim_summary=f"{ticker} SEC XBRL multi-period revenue, margins, cash flow & balance sheet",
            passage=fin_passage,
            relevance=Decimal("0.980"),
        )
        fin_ev_ids.append(ev1)

        claims.append({
            "id": str(uuid.uuid4()),
            "claim_text": (
                f"[{ttm_label}] {company_name} generated {_fmt_num(ttm.get('revenue_b'), '$', 'B')} revenue "
                f"({_fmt_pct(ttm.get('gross_margin_pct'))} gross margin) and {_fmt_num(ttm.get('free_cash_flow_b'), '$', 'B')} free cash flow; "
                f"{q_label} revenue was {_fmt_num(q.get('revenue_b'), '$', 'B')} ({_fmt_pct(q.get('revenue_growth_yoy'))} YoY)."
            ),
            "claim_type": "fact",
            "relevance_score": Decimal("0.980"),
            "confidence": Decimal("0.960"),
            "evidence_ids": [ev1],
        })

    # ------------------------------------------------------------------
    # Pillar 2: SEC Submissions, Industry Classification & Recent 8-K
    # ------------------------------------------------------------------
    eight_ks = mkt.get("recent_8k_excerpts", [])
    sec_sub_url = (eight_ks[0].get("url") if eight_ks and eight_ks[0].get("url") else None) or mkt.get("source_url")
    sec_ev_ids: List[str] = []

    if mkt.get("has_sec_submissions") and sec_sub_url:
        latest_8k = eight_ks[0] if eight_ks else {}
        sec_title = (
            f"{company_name} Form 8-K Material Event (Filed {latest_8k.get('filing_date')}, Items {latest_8k.get('items') or 'General'})"
            if latest_8k.get("filing_date")
            else f"{company_name} SEC EDGAR Filing Index (SIC {mkt.get('sic')}: {mkt.get('sic_description')})"
        )
        sec_src_id = _add_source(
            source_type="sec_filing",
            title=sec_title,
            url=sec_sub_url,
            publisher="SEC EDGAR Filings",
            published_at=latest_8k.get("filing_date"),
        )
        excerpt_body = (latest_8k.get("excerpt") or "")[:450]
        timeliness_note = mkt.get("timeliness_warning") or (
            f"Latest periodic filing {latest_periodic.get('form')} filed {latest_periodic.get('filing_date')}."
            if latest_periodic.get("filing_date")
            else "No 10-K/10-Q periodic filing recorded."
        )
        sec_passage = (
            f"SEC Entity: {mkt.get('entity_name')} | SIC {mkt.get('sic')} ({mkt.get('sic_description')}) | "
            f"Exchanges: {', '.join(mkt.get('exchanges', [])) or 'N/A'}. "
            f"Filing Cadence: {timeliness_note}"
            + (f" Latest 8-K Excerpt: {excerpt_body}" if excerpt_body else "")
        )
        ev2 = _add_evidence(
            source_id=sec_src_id,
            claim_summary=f"{ticker} SEC filing cadence, industry taxonomy & Form 8-K disclosures",
            passage=sec_passage,
            relevance=Decimal("0.940"),
        )
        sec_ev_ids.append(ev2)

        if mkt.get("timeliness_warning"):
            claims.append({
                "id": str(uuid.uuid4()),
                "claim_text": f"Filing Timeliness Risk: {mkt['timeliness_warning']}",
                "claim_type": "uncertainty",
                "relevance_score": Decimal("0.950"),
                "confidence": Decimal("0.920"),
                "evidence_ids": [ev2],
            })
        elif latest_8k.get("filing_date"):
            claims.append({
                "id": str(uuid.uuid4()),
                "claim_text": (
                    f"{company_name} operates in {mkt.get('sic_description', 'its SEC-classified sector')} and filed Form 8-K "
                    f"on {latest_8k['filing_date']} (Items {latest_8k.get('items') or 'disclosed'}), with current periodic SEC reporting as of {latest_periodic.get('filing_date')}."
                ),
                "claim_type": "fact",
                "relevance_score": Decimal("0.930"),
                "confidence": Decimal("0.910"),
                "evidence_ids": [ev2],
            })

    # ------------------------------------------------------------------
    # Pillar 3: Live Market Pricing, Drawdown, Volatility & Valuation
    # ------------------------------------------------------------------
    mkt_ev_ids: List[str] = []
    if fin.get("has_market_quote") and market_quote.get("source_url"):
        mkt_src_id = _add_source(
            source_type="market_report",
            title=f"{ticker} Live Equity Quote & 1-Year Trading History ({market_quote.get('exchange') or 'Market'})",
            url=market_quote["source_url"],
            publisher="Yahoo Finance Market Data",
            published_at=market_quote.get("market_time_utc"),
        )
        mkt_passage = (
            f"Spot Price ({market_quote.get('market_time_utc', '')[:10]}): "
            f"${_fmt_num(market_quote.get('price'))} (Day {_fmt_pct(market_quote.get('day_change_pct'))}); "
            f"52W Range ${_fmt_num(market_quote.get('fifty_two_week_low'))}–${_fmt_num(market_quote.get('fifty_two_week_high'))} "
            f"({_fmt_pct(market_quote.get('dist_from_52w_high_pct'))} vs 52W High); "
            f"1Y Return {_fmt_pct(market_quote.get('return_1y_pct'))}; "
            f"Annualized Realized Volatility {_fmt_pct(market_quote.get('annualized_volatility_pct'))}. "
            f"Derived Valuation: Market Cap {_fmt_num(valuation.get('market_cap_b'), '$', 'B')}, "
            f"Enterprise Value {_fmt_num(valuation.get('enterprise_value_b'), '$', 'B')}, "
            f"P/E (TTM) {_fmt_num(valuation.get('pe_ttm'), '', 'x')}, "
            f"EV/EBIT (TTM) {_fmt_num(valuation.get('ev_to_ebit_ttm'), '', 'x')}, "
            f"P/FCF (TTM) {_fmt_num(valuation.get('price_to_fcf_ttm'), '', 'x')}."
        )
        ev3 = _add_evidence(
            source_id=mkt_src_id,
            claim_summary=f"{ticker} live market valuation, volatility & 52-week price action",
            passage=mkt_passage,
            relevance=Decimal("0.940"),
        )
        mkt_ev_ids.append(ev3)

        val_ev_refs = [ev3] + fin_ev_ids[:1]
        claims.append({
            "id": str(uuid.uuid4()),
            "claim_text": (
                f"At ${_fmt_num(market_quote.get('price'))} ({market_quote.get('market_time_utc', '')[:10]}), "
                f"{ticker} trades {_fmt_pct(market_quote.get('dist_from_52w_high_pct'))} from its 52-week high "
                f"(${_fmt_num(market_quote.get('fifty_two_week_high'))}) with {_fmt_pct(market_quote.get('annualized_volatility_pct'))} annualized volatility, "
                f"implying {_fmt_num(valuation.get('market_cap_b'), '$', 'B')} market cap and "
                f"{_fmt_num(valuation.get('pe_ttm'), '', 'x')} trailing P/E."
            ),
            "claim_type": "analysis",
            "relevance_score": Decimal("0.930"),
            "confidence": Decimal("0.910"),
            "evidence_ids": val_ev_refs,
        })

    # ------------------------------------------------------------------
    # Pillar 4: Verified News, Governance & Regulatory Catalysts
    # Prioritize risk/governance headlines alongside top catalysts
    # ------------------------------------------------------------------
    prioritized_news = sorted(
        news_items,
        key=lambda x: (
            0 if x.get("category") in ("filing_governance_risk", "regulatory_risk") else 1,
            -(int(x.get("date", "1970-01-01").replace("-", "")[:8]) if x.get("date", "")[:4].isdigit() else 0),
        ),
    )

    news_ev_ids: List[str] = []
    for idx, item in enumerate(prioritized_news[:4]):
        if not item.get("url"):
            continue
        cat = item.get("category", "market_catalyst")
        src_id = _add_source(
            source_type="news_wire",
            title=item.get("headline", "News Article"),
            url=item["url"],
            publisher=item.get("source", "Financial News"),
            published_at=item.get("date"),
        )
        summary = item.get("summary") or item.get("headline", "")
        ev_id = _add_evidence(
            source_id=src_id,
            claim_summary=f"[{item.get('date', 'Recent')}] {item.get('headline', '')}",
            passage=f"{item.get('headline')} — {item.get('source')} ({item.get('date')}): {summary}",
            relevance=Decimal("0.890"),
        )
        news_ev_ids.append(ev_id)

        if idx < 2:
            c_type = "uncertainty" if cat in ("filing_governance_risk", "regulatory_risk", "competitive_dynamics") else "scenario"
            claims.append({
                "id": str(uuid.uuid4()),
                "claim_text": f"[{item.get('date')}, {item.get('source')}] {item.get('headline')}",
                "claim_type": c_type,
                "relevance_score": Decimal("0.870"),
                "confidence": Decimal("0.850"),
                "evidence_ids": [ev_id],
            })

    # ------------------------------------------------------------------
    # Competitive Positioning Analytical Claim (grounded in retrieved metrics)
    # ------------------------------------------------------------------
    if fin_ev_ids or sec_ev_ids:
        op_m = fin.get("operating_margin_pct")
        gm_m = fin.get("gross_margin_pct")
        claims.append({
            "id": str(uuid.uuid4()),
            "claim_text": (
                f"{company_name} ({mkt.get('sic_description') or 'SEC issuer'}) sustains {_fmt_pct(gm_m)} TTM gross margin and "
                f"{_fmt_pct(op_m)} operating margin, though external catalysts and regulatory developments warrant ongoing monitoring."
            ),
            "claim_type": "analysis",
            "relevance_score": Decimal("0.860"),
            "confidence": Decimal("0.840"),
            "evidence_ids": (fin_ev_ids[:1] + sec_ev_ids[:1] + news_ev_ids[:1]),
        })

    state["sources"] = sources
    state["evidence"] = evidence
    state["claims"] = claims

    await publish_run_event(
        run_id=run_id,
        event_type="evidence_collected",
        payload={
            "sources_count": len(sources),
            "evidence_count": len(evidence),
            "claims_count": len(claims),
            "data_gaps": state.get("data_gaps", []),
        },
    )
    await publish_run_event(
        run_id=run_id,
        event_type="task_completed",
        payload={"task_type": "evidence_validation", "sources_count": len(sources), "evidence_count": len(evidence)},
    )
    return state


async def jev_analysis(state: ResearchState) -> ResearchState:
    """Executes Jev System One calibrated assessments against empirical findings (§13, §14)."""
    run_id = state["run_id"]
    await publish_run_event(run_id=run_id, event_type="task_started", payload={"task_type": "jev_analysis"})

    from app.jev.client import JevClient
    from app.jev.evaluators import evaluate_research_state

    client = JevClient()
    results_dict, aggregate_confidence, routing_decision, updated_claims = await evaluate_research_state(state, client)

    eval_list = [
        {
            "question_id": r.question_id,
            "result_type": r.result_type.value,
            "choice_value": r.choice_value,
            "score_value": float(r.score_value) if r.score_value is not None else None,
            "probabilities": r.probabilities,
            "confidence": float(r.confidence),
            "model_version": r.model_version,
        }
        for r in results_dict.values()
    ]

    state["jev_evaluations"] = eval_list
    state["claims"] = updated_claims
    state["jev_confidence"] = aggregate_confidence
    state["jev_routing_action"] = routing_decision.action.value
    state["jev_routing_reason"] = routing_decision.reason

    await publish_run_event(
        run_id=run_id,
        event_type="jev_analysis_completed",
        payload={
            "evaluations_count": len(eval_list),
            "aggregate_confidence": aggregate_confidence,
            "routing_action": routing_decision.action.value,
        },
    )
    await publish_run_event(
        run_id=run_id,
        event_type="task_completed",
        payload={"task_type": "jev_analysis", "evaluations_count": len(eval_list)},
    )
    return state


async def quality_check(state: ResearchState) -> ResearchState:
    """
    Validates empirical retrieval completeness, Jev sufficiency routing, and run guardrails (§14, §17).
    Increments research_iterations inside this graph node so LangGraph persists iteration count.
    """
    run_id = state["run_id"]
    evidence_count = len(state.get("evidence", []))
    sources_count = len(state.get("sources", []))
    iterations = state.get("research_iterations", 0) + 1
    state["research_iterations"] = iterations

    deadline_hit = is_deadline_exceeded(state)
    budget_hit = is_tool_budget_exceeded(state)

    fin = state.get("financial_analysis", {})
    has_xbrl = bool(fin.get("has_xbrl_fundamentals"))
    has_market = bool(fin.get("has_market_quote"))
    gaps = state.get("data_gaps", [])

    jev_evals = state.get("jev_evaluations", [])
    jev_conf = float(state.get("jev_confidence") or 0.0)
    jev_action = state.get("jev_routing_action", "continue")

    # Pipeline quality gate:
    # Requires resolved ticker, real primary financial statements OR partial disclosure, live market quote,
    # >= 2 verified sources/evidence, and Jev CONTINUE routing.
    has_sufficient_signal = (
        bool(state.get("ticker"))
        and has_xbrl
        and has_market
        and evidence_count >= 2
        and sources_count >= 2
        and len(jev_evals) > 0
        and jev_action == "continue"
    )

    iteration_exhausted = (not has_sufficient_signal) and (iterations >= settings.MAX_RESEARCH_ITERATIONS)
    passed_guards = not (deadline_hit or budget_hit or iteration_exhausted)

    if not passed_guards or not has_sufficient_signal:
        if budget_hit:
            reason = "Tool call ceiling reached"
        elif deadline_hit:
            reason = "Run wall-clock deadline elapsed"
        elif not state.get("ticker"):
            reason = "Could not resolve target equity ticker"
        elif gaps and (not has_xbrl or not has_market):
            reason = f"Missing primary data pillar: {'; '.join(gaps[:2])}"
        elif iteration_exhausted:
            reason = f"Bounded iteration limit ({settings.MAX_RESEARCH_ITERATIONS}) reached with unresolved gaps"
        elif jev_action in ("gather_more_evidence", "mark_insufficient"):
            reason = state.get("jev_routing_reason", f"Low Jev confidence ({jev_conf:.2f})")
        else:
            reason = "Insufficient empirical evidence coverage"

        state["status"] = "completed_partial"
        state["quality_checks"] = {
            "passed": False,
            "status": "completed_partial",
            "reason": reason,
            "evidence_count": evidence_count,
            "sources_count": sources_count,
            "has_xbrl_fundamentals": has_xbrl,
            "has_market_quote": has_market,
            "data_gaps": gaps,
            "jev_confidence": jev_conf,
            "iterations": iterations,
        }
    else:
        state["status"] = "completed"
        state["quality_checks"] = {
            "passed": True,
            "status": "completed",
            "evidence_count": evidence_count,
            "sources_count": sources_count,
            "has_xbrl_fundamentals": has_xbrl,
            "has_market_quote": has_market,
            "data_gaps": gaps,
            "jev_confidence": jev_conf,
            "iterations": iterations,
        }

    await publish_run_event(run_id=run_id, event_type="quality_check_completed", payload=state["quality_checks"])
    return state


def route_after_quality_check(state: ResearchState) -> str:
    """
    Pure routing function (§14, §17). Never mutates state inside edge function.
    """
    if state.get("quality_checks", {}).get("passed", False):
        return "synthesize_report"

    # If unresolved ticker, deterministic permanent gap won't resolve by looping
    if not state.get("ticker"):
        return "synthesize_report"

    if is_deadline_exceeded(state) or is_tool_budget_exceeded(state) or is_iteration_limit_reached(state):
        return "synthesize_report"

    return "gather_research"


def _audit_report_citations(markdown: str, sources_count: int) -> Tuple[str, Dict[str, Any]]:
    """
    Audits all inline [n] citations in synthesized Markdown against actual retrieved source count.
    Flags or strips invalid phantom citation indices so reports remain strictly traceable.
    """
    found = [int(m.group(1)) for m in re.finditer(r"\[(\d+)\](?!\()", markdown)]
    valid = sorted({n for n in found if 1 <= n <= sources_count})
    invalid = sorted({n for n in found if n < 1 or n > sources_count})

    cleaned = markdown
    for bad_idx in invalid:
        cleaned = re.sub(rf"\[{bad_idx}\](?!\()", "", cleaned)

    return cleaned, {
        "sources_available": sources_count,
        "valid_citations_used": valid,
        "invalid_citations_removed": invalid,
        "passed": len(invalid) == 0,
    }


def _build_verified_fact_packet(state: ResearchState) -> str:
    """Constructs a strictly period-attributed factual briefing for LLM synthesis."""
    ticker = state.get("ticker") or "N/A"
    company_name = state.get("company_name") or ticker
    fin = state.get("financial_analysis", {})
    mkt = state.get("market_analysis", {})
    news_items = state.get("news_analysis", {}).get("items", [])
    sources = state.get("sources", [])
    jev_evals = state.get("jev_evaluations", [])
    gaps = state.get("data_gaps", [])

    xbrl = fin.get("xbrl", {})
    periods = xbrl.get("periods", {})
    fy = periods.get("latest_fy", {})
    q = periods.get("latest_quarter", {})
    ttm = periods.get("ttm", {})
    bs = xbrl.get("balance_sheet", {})
    mq = fin.get("market", {})
    val = fin.get("valuation", {})

    lines = [
        f"TARGET: {company_name} ({ticker}) | SEC CIK: {state.get('cik') or 'N/A'} | SIC {mkt.get('sic', 'N/A')}: {mkt.get('sic_description', 'N/A')}",
        f"INQUIRY: {state.get('question')}",
        f"RUN DATE (UTC): {datetime.now(timezone.utc).strftime('%Y-%m-%d')}",
        "",
        "=== AUDITED & QUARTERLY FINANCIALS (SEC EDGAR XBRL) ===",
        f"Latest Full Fiscal Year (FY{fy.get('fy')}, ended {fy.get('end')}, {fy.get('form')}, filed {fy.get('filed')}): "
        f"Revenue={_fmt_num(fy.get('revenue_b'), '$', 'B')} (Prior FY={_fmt_num(fy.get('prior_fy_revenue_b'), '$', 'B')}, YoY={_fmt_pct(fy.get('revenue_growth_yoy'))}), "
        f"GrossMargin={_fmt_pct(fy.get('gross_margin_pct'))}, OpMargin={_fmt_pct(fy.get('operating_margin_pct'))}, "
        f"NetIncome={_fmt_num(fy.get('net_income_b'), '$', 'B')}, OCF={_fmt_num(fy.get('operating_cash_flow_b'), '$', 'B')}, "
        f"CapEx={_fmt_num(fy.get('capex_b'), '$', 'B')}, FCF={_fmt_num(fy.get('free_cash_flow_b'), '$', 'B')}, DilutedEPS={_fmt_num(fy.get('eps_diluted'), '$')}",
        f"Latest Quarter ({q.get('fp')} FY{q.get('fy')}, {q.get('start')} to {q.get('end')}, {q.get('form')}, filed {q.get('filed')}): "
        f"Revenue={_fmt_num(q.get('revenue_b'), '$', 'B')} (PriorYrQ={_fmt_num(q.get('prior_year_q_revenue_b'), '$', 'B')}, YoY={_fmt_pct(q.get('revenue_growth_yoy'))}), "
        f"GrossMargin={_fmt_pct(q.get('gross_margin_pct'))}, OpIncome={_fmt_num(q.get('operating_income_b'), '$', 'B')} ({_fmt_pct(q.get('operating_margin_pct'))}), "
        f"NetIncome={_fmt_num(q.get('net_income_b'), '$', 'B')}, R&D={_fmt_num(q.get('rd_expense_b'), '$', 'B')}, DilutedEPS={_fmt_num(q.get('eps_diluted'), '$')}",
        f"Trailing Twelve Months ({ttm.get('label')}, through {ttm.get('end')}): "
        f"Revenue={_fmt_num(ttm.get('revenue_b'), '$', 'B')}, GrossMargin={_fmt_pct(ttm.get('gross_margin_pct'))}, "
        f"OpIncome={_fmt_num(ttm.get('operating_income_b'), '$', 'B')} ({_fmt_pct(ttm.get('operating_margin_pct'))}), "
        f"EBITDA={_fmt_num(ttm.get('ebitda_b'), '$', 'B')}, NetIncome={_fmt_num(ttm.get('net_income_b'), '$', 'B')}, "
        f"OCF={_fmt_num(ttm.get('operating_cash_flow_b'), '$', 'B')}, CapEx={_fmt_num(ttm.get('capex_b'), '$', 'B')}, "
        f"FCF={_fmt_num(ttm.get('free_cash_flow_b'), '$', 'B')} ({_fmt_pct(ttm.get('fcf_margin_pct'))} margin), "
        f"Buybacks={_fmt_num(ttm.get('buybacks_b'), '$', 'B')}, DilutedEPS={_fmt_num(ttm.get('eps_diluted'), '$')}",
        f"Balance Sheet (as of {bs.get('as_of')}): Cash&ST={_fmt_num(bs.get('total_cash_and_st_investments_b'), '$', 'B')} ({bs.get('cash_note')}), "
        f"TotalDebt={_fmt_num(bs.get('total_debt_b'), '$', 'B')}, NetCash={_fmt_num(bs.get('net_cash_b'), '$', 'B')}, "
        f"Equity={_fmt_num(bs.get('stockholders_equity_b'), '$', 'B')}, Debt/Equity={_fmt_num(bs.get('debt_to_equity'), '', 'x')}, "
        f"Shares={_fmt_num(bs.get('shares_outstanding_b'), '', 'B')} (as of {bs.get('shares_as_of')})",
        "",
        "=== LIVE MARKET QUOTE & DERIVED VALUATION ===",
        f"Spot Price ({mq.get('market_time_utc', '')[:10]}, {mq.get('exchange')}): {_fmt_num(mq.get('price'), '$')} | Day {_fmt_pct(mq.get('day_change_pct'))} | "
        f"52W Range {_fmt_num(mq.get('fifty_two_week_low'), '$')}–{_fmt_num(mq.get('fifty_two_week_high'), '$')} ({_fmt_pct(mq.get('dist_from_52w_high_pct'))} vs 52W High) | "
        f"1Y Return {_fmt_pct(mq.get('return_1y_pct'))} | 3M Return {_fmt_pct(mq.get('return_3m_pct'))} | Annualized Volatility {_fmt_pct(mq.get('annualized_volatility_pct'))}",
        f"Valuation Multiples (Derived from Spot Price + SEC XBRL): MarketCap={_fmt_num(val.get('market_cap_b'), '$', 'B')}, "
        f"EV={_fmt_num(val.get('enterprise_value_b'), '$', 'B')}, P/E(TTM)={_fmt_num(val.get('pe_ttm'), '', 'x')}, P/E(FY)={_fmt_num(val.get('pe_fy'), '', 'x')}, "
        f"P/FCF(TTM)={_fmt_num(val.get('price_to_fcf_ttm'), '', 'x')}, FCF Yield={_fmt_pct(val.get('fcf_yield_ttm_pct'))}, "
        f"EV/Rev(TTM)={_fmt_num(val.get('ev_to_revenue_ttm'), '', 'x')}, EV/EBIT(TTM)={_fmt_num(val.get('ev_to_ebit_ttm'), '', 'x')}, EV/EBITDA(TTM)={_fmt_num(val.get('ev_to_ebitda_ttm'), '', 'x')}",
        "",
        "=== SEC FILINGS, TIMELINESS & 8-K DISCLOSURES ===",
        f"Timeliness Check: {mkt.get('timeliness_warning') or 'Normal periodic reporting cadence observed.'}",
    ]

    for ex in mkt.get("recent_8k_excerpts", [])[:2]:
        lines.append(f"- Form 8-K ({ex.get('filing_date')}, Items {ex.get('items')}): {ex.get('excerpt', '')[:450]}")

    lines.append("")
    lines.append("=== VERIFIED LIVE NEWS & MATERIAL CATALYSTS ===")
    for item in news_items[:6]:
        lines.append(f"- [{item.get('date')}] ({item.get('category')}) {item.get('headline')} — {item.get('source')}")

    lines.append("")
    lines.append("=== JEV SYSTEM ONE STRUCTURED ASSESSMENTS ===")
    for je in jev_evals:
        lines.append(f"- {je.get('question_id')}: {je.get('choice_value')} (Confidence={je.get('confidence', 0):.2f}, Probs={je.get('probabilities')})")

    lines.append("")
    lines.append("=== VERIFIED SOURCES (USE ONLY THESE CITATION NUMBERS) ===")
    for idx, src in enumerate(sources, 1):
        lines.append(f"[{idx}] {src.get('title')} | {src.get('publisher')} | {src.get('url')}")

    if gaps:
        lines.append("")
        lines.append("=== EXPLICIT DATA GAPS ===\n" + "; ".join(gaps))

    uprof = state.get("user_profile") or {}
    if uprof:
        lines.append("")
        lines.append(
            f"=== READER CONTEXT (EDUCATIONAL FRAMING ONLY; NO PERSONALIZED BUY/SELL ADVICE) ===\n"
            f"ExperienceLevel={uprof.get('experience_level', 'intermediate')} | "
            f"Horizon={uprof.get('investment_horizon', 'medium')} | RiskTolerance={uprof.get('risk_tolerance', 'MODERATE')}"
        )

    return "\n".join(lines)


async def synthesize_report(state: ResearchState) -> ResearchState:
    """
    Synthesizes the verified, period-accurate report and audits citations programmatically (§16, §17).
    """
    run_id = state["run_id"]
    await publish_run_event(run_id=run_id, event_type="task_started", payload={"task_type": "synthesis"})

    ticker = state.get("ticker") or "UNKNOWN"
    company_name = state.get("company_name") or ticker
    fin = state.get("financial_analysis", {})
    mkt = state.get("market_analysis", {})
    news_items = state.get("news_analysis", {}).get("items", [])
    evidence = state.get("evidence", [])
    sources = state.get("sources", [])
    jev_evals = state.get("jev_evaluations", [])
    status = state.get("status", "completed")
    gaps = state.get("data_gaps", [])

    full_markdown = None
    synthesis_engine = "Deterministic Grounded Synthesis"
    fact_packet = _build_verified_fact_packet(state)

    if settings.is_live_llm and sources:
        from app.core.llm import generate_llm_completion

        sys_prompt = (
            "You are an institutional equity research analyst for FinSight.\n"
            "STRICT GROUNDING & TRACEABILITY RULES:\n"
            "1. Use ONLY financial metrics, dates, filings, and news explicitly present in the VERIFIED FACT PACKET. Copy exact rounded values verbatim.\n"
            "2. Distinguish reporting periods explicitly on EVERY metric (e.g., 'TTM through 2026-07-26', 'Q2 FY2027', 'FY2026').\n"
            "3. NEVER invent or extrapolate unverified events: do NOT guess executive departures, reinstatements, product specs, competitor revenues, analyst targets, or reasons behind an 8-K unless explicitly stated word-for-word in the excerpt or headline.\n"
            "4. Cite facts strictly by matching citation numbers [n] from VERIFIED SOURCES (e.g., SEC XBRL metrics -> [1], SEC Filings/8-K/NT notices -> [2], Live Market Quote/Multiples -> [3], News articles -> their exact numbered index [4..N]). NEVER attach an unrelated news citation index to Jev System One verdicts or XBRL numbers.\n"
            "5. If Timeliness Check shows SEC late filing notices (NT 10-Q/10-K) or news highlights regulatory/governance scrutiny or steep drawdown/volatility, surface those exact facts in Sections 1, 5, and 6.\n"
            "6. If READER CONTEXT sets ExperienceLevel=beginner, briefly explain technical multiples (e.g. P/E, EV/EBITDA, FCF) in plain English; ALWAYS maintain neutral institutional objectivity without personalized buy/sell recommendations.\n"
            "7. Do NOT output a top-level '# ' H1 heading; start directly with '## 1. Executive Summary'."
        )
        user_prompt = (
            f"{fact_packet}\n\n"
            "Produce a concise, institutional-grade equity research report with clean Markdown headings:\n"
            "## 1. Executive Summary (state TTM revenue, YoY growth, spot price, 52W drawdown, TTM P/E, and primary governance/filing risk with exact citations)\n"
            "## 2. Financial Performance & Multi-Period Trends (Markdown table comparing Latest FY, Latest Quarter, and TTM including Diluted EPS)\n"
            "## 3. Valuation & Capital Structure Analysis (Market Cap, EV, P/E TTM vs FY, EV/EBITDA, P/FCF, Net Cash/Debt)\n"
            "## 4. Competitive Positioning & Industry Dynamics (strictly grounded in SEC SIC sector, margins, and cited catalysts)\n"
            "## 5. Material Developments, Governance & Catalysts (cite exact Form 8-K filing dates/items, any NT filing delay, and dated news headlines without inventing unverified causes)\n"
            "## 6. Risk Matrix & Jev System One Assessments (state each Jev verdict & probability/confidence alongside underlying primary evidence citations)\n"
            "## 7. Methodological Limitations & Uncertainty Disclosure\n"
            "## 8. Sources & Provenance (numbered list: 1. [Title](URL) — *Publisher*)"
        )
        live_content = await generate_llm_completion(
            prompt=user_prompt,
            system_prompt=sys_prompt,
            temperature=0.2,
            max_tokens=3000,
        )
        if live_content:
            # Strip accidental H1 if model emitted one anyway
            cleaned_lines = live_content.splitlines()
            if cleaned_lines and cleaned_lines[0].startswith("# "):
                cleaned_lines = cleaned_lines[1:]
                live_content = "\n".join(cleaned_lines).lstrip()

            meta_header = (
                f"# Equity Research Report: {company_name} ({ticker})\n\n"
                f"> **Synthesis Engine:** Live LLM (`{settings.LLM_PROVIDER}/{settings.LLM_MODEL}`) | "
                f"**Jev Engine:** `{settings.JEV_MODEL}` | **Status:** `{status.upper()}`\n\n"
            )
            full_markdown = meta_header + live_content
            synthesis_engine = f"Live LLM ({settings.LLM_PROVIDER}/{settings.LLM_MODEL})"

    if not full_markdown:
        # Deterministic period-accurate fallback builder
        xbrl = fin.get("xbrl", {})
        periods = xbrl.get("periods", {})
        fy = periods.get("latest_fy", {})
        q = periods.get("latest_quarter", {})
        ttm = periods.get("ttm", {})
        bs = xbrl.get("balance_sheet", {})
        mq = fin.get("market", {})
        val = fin.get("valuation", {})

        sections = [
            f"# Equity Research Report: {company_name} ({ticker})",
            f"> **Status:** `{status.upper()}` | **Tool Invocations:** {state.get('tool_calls_used', 0)} | **Iterations:** {state.get('research_iterations', 0)}",
        ]
        if status == "completed_partial":
            sections.append(
                f"> [!WARNING]\n> **Partial Research Coverage**: {state.get('quality_checks', {}).get('reason', 'Retrieval or confidence boundary reached.')}"
            )

        sections.append("## 1. Executive Summary")
        sections.append(
            f"{company_name} ({ticker}) trades at **{_fmt_num(mq.get('price'), '$')}** as of {mq.get('market_time_utc', '')[:10] or 'latest quote'} "
            f"({_fmt_pct(mq.get('dist_from_52w_high_pct'))} vs 52-week high of {_fmt_num(mq.get('fifty_two_week_high'), '$')}) [3]. "
            f"Across trailing twelve months ended {ttm.get('end') or 'N/A'}, SEC XBRL disclosures show revenue of **{_fmt_num(ttm.get('revenue_b'), '$', 'B')}**, "
            f"gross margin **{_fmt_pct(ttm.get('gross_margin_pct'))}**, and free cash flow **{_fmt_num(ttm.get('free_cash_flow_b'), '$', 'B')}** [1]."
        )

        sections.append("## 2. Financial Performance & Multi-Period Trends")
        sections.append(
            f"| Metric | Latest FY (FY{fy.get('fy') or 'N/A'}) | Latest Quarter ({q.get('fp') or ''} FY{q.get('fy') or ''}) | TTM ({ttm.get('end') or 'N/A'}) |\n"
            f"| :--- | :--- | :--- | :--- |\n"
            f"| **Revenue** | {_fmt_num(fy.get('revenue_b'), '$', 'B')} ({_fmt_pct(fy.get('revenue_growth_yoy'))} YoY) | {_fmt_num(q.get('revenue_b'), '$', 'B')} ({_fmt_pct(q.get('revenue_growth_yoy'))} YoY) | {_fmt_num(ttm.get('revenue_b'), '$', 'B')} |\n"
            f"| **Gross Margin** | {_fmt_pct(fy.get('gross_margin_pct'))} | {_fmt_pct(q.get('gross_margin_pct'))} | {_fmt_pct(ttm.get('gross_margin_pct'))} |\n"
            f"| **Operating Margin** | {_fmt_pct(fy.get('operating_margin_pct'))} | {_fmt_pct(q.get('operating_margin_pct'))} | {_fmt_pct(ttm.get('operating_margin_pct'))} |\n"
            f"| **Net Income** | {_fmt_num(fy.get('net_income_b'), '$', 'B')} | {_fmt_num(q.get('net_income_b'), '$', 'B')} | {_fmt_num(ttm.get('net_income_b'), '$', 'B')} |\n"
            f"| **Free Cash Flow** | {_fmt_num(fy.get('free_cash_flow_b'), '$', 'B')} | N/A (YTD cash flow basis) | {_fmt_num(ttm.get('free_cash_flow_b'), '$', 'B')} |"
        )

        sections.append("## 3. Valuation & Capital Structure Analysis")
        sections.append(
            f"- **Market Cap / EV**: {_fmt_num(val.get('market_cap_b'), '$', 'B')} Market Cap | {_fmt_num(val.get('enterprise_value_b'), '$', 'B')} Enterprise Value [1], [3]\n"
            f"- **Multiples**: P/E (TTM) **{_fmt_num(val.get('pe_ttm'), '', 'x')}** | P/FCF (TTM) **{_fmt_num(val.get('price_to_fcf_ttm'), '', 'x')}** | EV/EBIT (TTM) **{_fmt_num(val.get('ev_to_ebit_ttm'), '', 'x')}**\n"
            f"- **Liquidity & Leverage ({bs.get('as_of') or 'N/A'})**: Cash & ST Investments **{_fmt_num(bs.get('total_cash_and_st_investments_b'), '$', 'B')}**, Total Debt **{_fmt_num(bs.get('total_debt_b'), '$', 'B')}**, Net Cash **{_fmt_num(bs.get('net_cash_b'), '$', 'B')}**"
        )

        sections.append("## 4. Material Developments, Governance & Catalysts")
        if mkt.get("timeliness_warning"):
            sections.append(f"- **SEC Filing Cadence Notice**: {mkt['timeliness_warning']} [2]")
        for item in news_items[:4]:
            sections.append(f"- **{item.get('headline')}** ({item.get('date')} — *{item.get('source')}*): {item.get('summary')}")

        sections.append("## 5. Jev System One Calibrated Assessments")
        for ev in jev_evals:
            sections.append(f"- **{ev.get('question_id', '').replace('_', ' ').title()}**: `{ev.get('choice_value')}` (Confidence: {ev.get('confidence', 0):.1%})")

        sections.append("## 6. Methodological Limitations & Uncertainty Disclosure")
        if gaps:
            for g in gaps:
                sections.append(f"- **Data Gap**: {g}")
        else:
            sections.append("- Valuation multiples combine XBRL balance-sheet share counts with live Yahoo market chart pricing; consensus analyst estimates are not included.")

        sections.append("## 7. Sources & Provenance")
        for idx, src in enumerate(sources, 1):
            sections.append(f"{idx}. [{src.get('title')}]({src.get('url') or '#'}) — *{src.get('publisher')}*")

        full_markdown = "\n\n".join(sections)

    # Programmatic Citation Integrity Audit
    audited_markdown, citation_audit = _audit_report_citations(full_markdown, len(sources))
    state["citation_audit"] = citation_audit

    report_data = {
        "title": f"Investment Research: {company_name} ({ticker})",
        "summary": f"{company_name} ({ticker}) institutional research grounded in SEC EDGAR XBRL, live market data, verified news, and Jev System One judgments.",
        "content_markdown": audited_markdown,
        "ticker": ticker,
        "cik": state.get("cik"),
        "status": status,
        "evidence_count": len(evidence),
        "sources_count": len(sources),
        "jev_evaluations_count": len(jev_evals),
        "citation_audit": citation_audit,
        "data_gaps": gaps,
        "synthesis_engine": synthesis_engine,
        "completed_at": datetime.now(timezone.utc).isoformat(),
    }
    state["report"] = report_data

    await publish_run_event(run_id=run_id, event_type="task_completed", payload={"task_type": "synthesis"})
    await publish_run_event(
        run_id=run_id,
        event_type="run_completed" if status == "completed" else "run_completed_partial",
        payload=report_data,
    )
    return state


# ---------------------------------------------------------------------------
# Construct StateGraph (§15)
# ---------------------------------------------------------------------------

def create_research_graph() -> StateGraph:
    """Builds and compiles the bounded, concurrent LangGraph research workflow (§15, §17)."""
    workflow = StateGraph(ResearchState)

    workflow.add_node("load_context", load_context)
    workflow.add_node("generate_plan", generate_plan)
    workflow.add_node("gather_research", gather_research)
    workflow.add_node("evidence_extraction", evidence_extraction)
    workflow.add_node("jev_analysis", jev_analysis)
    workflow.add_node("quality_check", quality_check)
    workflow.add_node("synthesize_report", synthesize_report)

    workflow.set_entry_point("load_context")
    workflow.add_edge("load_context", "generate_plan")
    workflow.add_edge("generate_plan", "gather_research")
    workflow.add_edge("gather_research", "evidence_extraction")
    workflow.add_edge("evidence_extraction", "jev_analysis")
    workflow.add_edge("jev_analysis", "quality_check")

    workflow.add_conditional_edges(
        "quality_check",
        route_after_quality_check,
        {
            "gather_research": "gather_research",
            "synthesize_report": "synthesize_report",
        },
    )
    workflow.add_edge("synthesize_report", END)

    return workflow.compile()
