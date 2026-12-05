import uuid
from datetime import datetime, timezone
from decimal import Decimal
from unittest.mock import AsyncMock, patch

import pytest

from app.agents.graph import _audit_report_citations, create_research_graph
from app.core.config import settings
from app.jev.client import JevClient
from app.jev.evaluators import evaluate_research_state
from app.jev.schemas import ConfidenceRoutingAction
from app.tools.market_news import compute_valuation_metrics
from app.tools.sec_edgar import _extract_flow_series, resolve_company_target


def test_xbrl_ttm_and_period_separation():
    """Verifies TTM = Latest FY + Latest YTD - Prior matching YTD and quarterly YoY math."""
    rev_obs = [
        {"tag": "Revenues", "priority": 0, "form": "10-K", "fy": 2025, "fp": "FY", "start": "2024-01-29", "end": "2025-01-26", "days": 363, "filed": "2025-02-26", "val": 130_000_000_000.0},
        {"tag": "Revenues", "priority": 0, "form": "10-K", "fy": 2026, "fp": "FY", "start": "2025-01-27", "end": "2026-01-25", "days": 363, "filed": "2026-02-25", "val": 215_000_000_000.0},
        {"tag": "Revenues", "priority": 0, "form": "10-Q", "fy": 2026, "fp": "Q2", "start": "2025-01-27", "end": "2025-07-27", "days": 181, "filed": "2025-08-27", "val": 90_000_000_000.0},
        {"tag": "Revenues", "priority": 0, "form": "10-Q", "fy": 2026, "fp": "Q2", "start": "2025-04-28", "end": "2025-07-27", "days": 90, "filed": "2025-08-27", "val": 46_000_000_000.0},
        {"tag": "Revenues", "priority": 0, "form": "10-Q", "fy": 2027, "fp": "Q2", "start": "2026-01-26", "end": "2026-07-26", "days": 181, "filed": "2026-08-26", "val": 178_000_000_000.0},
        {"tag": "Revenues", "priority": 0, "form": "10-Q", "fy": 2027, "fp": "Q2", "start": "2026-04-27", "end": "2026-07-26", "days": 90, "filed": "2026-08-26", "val": 96_000_000_000.0},
    ]
    series = _extract_flow_series(rev_obs)
    assert series["latest_fy"]["val"] == 215_000_000_000.0
    assert series["latest_q"]["val"] == 96_000_000_000.0
    assert series["ttm"]["val"] == (215_000_000_000.0 + 178_000_000_000.0 - 90_000_000_000.0)
    assert pytest.approx(series["q_yoy"], rel=1e-4) == (96.0 - 46.0) / 46.0


def test_valuation_metrics_guard_negative_earnings():
    """Ensures negative FCF/NI yield None multiples instead of nonsense negative ratios."""
    mkt = {"price": 100.0, "currency": "USD"}
    xbrl = {
        "balance_sheet": {
            "shares_outstanding_b": 2.0,
            "total_cash_and_st_investments_b": 10.0,
            "total_debt_b": 25.0,
        },
        "periods": {
            "ttm": {"revenue_b": 50.0, "operating_income_b": 5.0, "net_income_b": -2.0, "free_cash_flow_b": -1.5, "eps_diluted": -1.0},
            "latest_fy": {"net_income_b": -3.0, "eps_diluted": -1.5},
        },
    }
    val = compute_valuation_metrics(mkt, xbrl)
    assert val["market_cap_b"] == 200.0
    assert val["enterprise_value_b"] == 215.0  # 200 + 25 - 10
    assert val["pe_ttm"] is None
    assert val["price_to_fcf_ttm"] is None
    assert val["ev_to_revenue_ttm"] == 4.3


def test_citation_audit_strips_phantom_citations():
    md = "Revenue grew strongly [1]. Margins held [2]. Phantom claim [9]. Valid [Link](https://sec.gov)."
    cleaned, audit = _audit_report_citations(md, sources_count=2)
    assert "[1]" in cleaned
    assert "[2]" in cleaned
    assert "[9]" not in cleaned
    assert "[Link](https://sec.gov)" in cleaned
    assert audit["invalid_citations_removed"] == [9]
    assert audit["passed"] is False


@pytest.mark.asyncio
async def test_ticker_resolution_ignores_acronyms():
    fake_sym_map = {
        "TSLA": {"ticker": "TSLA", "cik": "0001318605", "title": "Tesla, Inc."},
        "MSFT": {"ticker": "MSFT", "cik": "0000789019", "title": "MICROSOFT CORP"},
        "NVDA": {"ticker": "NVDA", "cik": "0001045810", "title": "NVIDIA CORP"},
    }
    fake_names = [
        ("microsoft", "MSFT", "MICROSOFT CORP"),
        ("nvidia", "NVDA", "NVIDIA CORP"),
        ("tesla", "TSLA", "Tesla, Inc."),
    ]
    with patch("app.tools.sec_edgar.load_sec_company_index", new=AsyncMock(return_value=(fake_sym_map, fake_names))):
        r1 = await resolve_company_target("Analyze AI and US growth risks for Tesla")
        assert r1["ticker"] == "TSLA"
        r2 = await resolve_company_target("Evaluate $MSFT Azure CapEx")
        assert r2["ticker"] == "MSFT"


@pytest.mark.asyncio
async def test_jev_routing_and_bounded_insufficiency():
    """Verifies insufficient evidence routes honestly to completed_partial within MAX_RESEARCH_ITERATIONS."""
    mock_bundle = {
        "financial": {
            "ticker": "NVDA",
            "has_xbrl_fundamentals": False,
            "has_market_quote": False,
            "errors": ["Simulated retrieval gap"],
            "xbrl": {"periods": {}, "balance_sheet": {}},
            "market": {},
            "valuation": {},
        },
        "market": {"ticker": "NVDA", "has_sec_submissions": False, "error": "Simulated SEC outage"},
        "news": {"items": [], "feeds_ok": False, "error": "Simulated RSS outage"},
    }
    deadline = datetime.fromtimestamp(datetime.now(timezone.utc).timestamp() + 60, tz=timezone.utc).isoformat()
    with patch("app.agents.graph.resolve_company_target", new=AsyncMock(return_value={"ticker": "NVDA", "cik": "0001045810", "company_name": "NVIDIA CORP", "resolution_method": "mock"})), \
         patch("app.agents.graph.gather_research_bundle", new=AsyncMock(return_value=mock_bundle)), \
         patch("app.agents.graph.publish_run_event", new=AsyncMock()), \
         patch.object(settings, "LLM_API_KEY", "mock-key"), \
         patch.object(settings, "JEV_API_KEY", "mock-jev-key"):
        graph = create_research_graph()
        out = await graph.ainvoke({
            "user_id": str(uuid.uuid4()),
            "project_id": str(uuid.uuid4()),
            "run_id": str(uuid.uuid4()),
            "question": "Research NVIDIA",
            "is_insufficient_test": True,
            "research_iterations": 0,
            "tool_calls_used": 0,
            "run_deadline_at": deadline,
            "status": "running",
            "errors": [],
            "data_gaps": [],
            "sources": [],
            "evidence": [],
            "claims": [],
            "tasks": [],
        })
        assert out["status"] == "completed_partial"
        assert out["research_iterations"] == settings.MAX_RESEARCH_ITERATIONS
        assert out["jev_routing_action"] in (
            ConfidenceRoutingAction.MARK_INSUFFICIENT.value,
            ConfidenceRoutingAction.GATHER_MORE_EVIDENCE.value,
        )
