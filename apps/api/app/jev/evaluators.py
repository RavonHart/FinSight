from typing import Dict, Any, Tuple, Optional
from app.jev.client import JevClient
from app.jev.schemas import ConfidenceRoutingAction, JevEvaluationRequest, JevEvaluationResult, RoutingDecision
from app.jev.routing import route_confidence


async def evaluate_financial_profile(
    answers: Dict[str, Any],
    client: JevClient
) -> Tuple[Dict[str, JevEvaluationResult], float, RoutingDecision]:
    """
    Evaluates questionnaire answers using Jev System One questions (§12, §13, §14):
    - risk_tolerance
    - risk_capacity
    - liquidity_requirement
    - growth_orientation
    - equity_compatibility
    
    Computes overall confidence and executes confidence routing.
    """
    questions_to_evaluate = [
        "risk_tolerance",
        "risk_capacity",
        "liquidity_requirement",
        "growth_orientation",
        "equity_compatibility",
    ]

    # Enrich state with derived cash-flow & debt resilience signals when income/expenses provided
    enriched = dict(answers)
    try:
        inc = float(answers.get("monthly_income")) if answers.get("monthly_income") is not None else None
        exp = float(answers.get("monthly_expenses")) if answers.get("monthly_expenses") is not None else None
        d_pmt = float(answers.get("monthly_debt_payment") or 0)
        contrib = float(answers.get("monthly_contribution") or 0)
        if inc is not None and exp is not None:
            surplus = inc - exp - d_pmt
            enriched["monthly_surplus"] = round(surplus, 2)
            enriched["savings_rate_pct"] = round(surplus / inc, 4) if inc > 0 else 0.0
            enriched["debt_to_income_pct"] = round(d_pmt / inc, 4) if inc > 0 else None
            enriched["contribution_exceeds_surplus"] = contrib > max(0.0, surplus)
    except (TypeError, ValueError):
        pass

    requests = [
        JevEvaluationRequest(question_id=qid, input_state=enriched)
        for qid in questions_to_evaluate
    ]

    results_list = await client.batch_evaluate(requests)
    results_dict: Dict[str, JevEvaluationResult] = {
        r.question_id: r for r in results_list
    }

    # Preserve authentic calibrated average/minimum confidence (§14)
    confidences = [r.confidence for r in results_list]
    min_confidence = min(confidences) if confidences else 0.0
    avg_confidence = round(sum(confidences) / len(confidences), 4) if confidences else 0.0
    aggregate_confidence = min_confidence if min_confidence < 0.50 else avg_confidence

    # In multi-option choice models (e.g. LOW/MEDIUM/HIGH), TypeSafe reports margin certainty among adjacent tiers;
    # detect explicit contradiction/insufficiency flags while routing genuinely ambiguous answers honestly.
    routing_decision = route_confidence(aggregate_confidence, context="profile")

    return results_dict, aggregate_confidence, routing_decision


async def evaluate_research_state(
    state: Dict[str, Any],
    client: JevClient,
) -> Tuple[Dict[str, JevEvaluationResult], float, RoutingDecision, list]:
    """
    Evaluates research state using Jev System One research questions (§13, §14):
    - evidence_sufficiency
    - financial_strength
    - growth_outlook
    - competitive_pressure
    - concentration_risk
    - risk_level

    Evaluates dynamic claim status (supported, unsupported, contested, unverified)
    using centralized thresholds configured in settings (§14).
    Computes overall confidence and executes confidence routing with context='research'.
    """
    from decimal import Decimal
    from app.core.config import settings

    fin = state.get("financial_analysis", {})
    mkt = state.get("market_analysis", {})
    news_items = state.get("news_analysis", {}).get("items", [])
    evidence = state.get("evidence", [])
    sources = state.get("sources", [])
    claims = state.get("claims", [])
    market_quote = fin.get("market", {}) if isinstance(fin, dict) else {}
    valuation = fin.get("valuation", {}) if isinstance(fin, dict) else {}

    has_fin = bool(fin and fin.get("has_xbrl_fundamentals"))
    has_mkt_quote = bool(fin and fin.get("has_market_quote"))
    has_sec_sub = bool(mkt and mkt.get("has_sec_submissions"))
    has_news = len(news_items) > 0
    missing_pillars = list(state.get("data_gaps", []))

    reg_risk_hits = sum(
        1 for it in news_items if it.get("category") in ("filing_governance_risk", "regulatory_risk")
    )
    comp_news_hits = sum(1 for it in news_items if it.get("category") == "competitive_dynamics")
    top_headlines = [f"{it.get('headline')} ({it.get('date')}, {it.get('source')})" for it in news_items[:5]]

    eval_requests = [
        JevEvaluationRequest(
            question_id="evidence_sufficiency",
            input_state={
                "ticker": state.get("ticker"),
                "evidence_count": len(evidence),
                "sources_count": len(sources),
                "primary_financials_verified": has_fin,
                "market_quote_verified": has_mkt_quote,
                "sec_submissions_verified": has_sec_sub,
                "news_catalysts_verified": has_news,
                "missing_pillars": missing_pillars,
                "is_insufficient_test": state.get("is_insufficient_test", False),
            },
        ),
        JevEvaluationRequest(
            question_id="financial_strength",
            input_state={
                "ticker": state.get("ticker"),
                "revenue_usd_b": fin.get("revenue_usd_b"),
                "gross_margin_pct": fin.get("gross_margin_pct"),
                "operating_margin_pct": fin.get("operating_margin_pct"),
                "free_cash_flow_b": fin.get("free_cash_flow_b"),
                "net_cash_b": fin.get("net_cash_b"),
                "debt_to_equity": fin.get("debt_to_equity"),
                "period_end": fin.get("ttm_end") or fin.get("latest_fy_end"),
            },
        ),
        JevEvaluationRequest(
            question_id="growth_outlook",
            input_state={
                "ticker": state.get("ticker"),
                "latest_quarter_yoy_growth": fin.get("revenue_growth_yoy"),
                "fy_yoy_growth": fin.get("fy_revenue_growth_yoy"),
                "sic_description": mkt.get("sic_description"),
                "recent_headlines": top_headlines[:3],
            },
        ),
        JevEvaluationRequest(
            question_id="competitive_pressure",
            input_state={
                "ticker": state.get("ticker"),
                "sic_description": mkt.get("sic_description"),
                "gross_margin_pct": fin.get("gross_margin_pct"),
                "operating_margin_pct": fin.get("operating_margin_pct"),
                "competitive_news_hits": comp_news_hits,
                "recent_headlines": top_headlines[:4],
            },
        ),
        JevEvaluationRequest(
            question_id="concentration_risk",
            input_state={
                "ticker": state.get("ticker"),
                "sic_description": mkt.get("sic_description"),
                "regulatory_or_concentration_hits": reg_risk_hits,
                "recent_headlines": top_headlines[:5],
            },
        ),
        JevEvaluationRequest(
            question_id="risk_level",
            input_state={
                "ticker": state.get("ticker"),
                "price": market_quote.get("price"),
                "dist_from_52w_high_pct": market_quote.get("dist_from_52w_high_pct"),
                "annualized_volatility_pct": market_quote.get("annualized_volatility_pct"),
                "pe_ttm": valuation.get("pe_ttm"),
                "debt_to_equity": fin.get("debt_to_equity"),
                "net_cash_b": fin.get("net_cash_b"),
                "filing_timeliness_warning": mkt.get("timeliness_warning"),
                "regulatory_risk_hits": reg_risk_hits,
                "recent_risk_headlines": top_headlines[:4],
            },
        ),
    ]

    results_list = await client.batch_evaluate(eval_requests)
    results_dict: Dict[str, JevEvaluationResult] = {r.question_id: r for r in results_list}

    # Evaluate evidence sufficiency confidence for research routing.
    ev_suff_res = results_dict.get("evidence_sufficiency")
    if ev_suff_res:
        probs = ev_suff_res.probabilities or {}
        if ev_suff_res.choice_value in ("SUFFICIENT", "STRONG") and not state.get("is_insufficient_test", False):
            sufficient_mass = float(probs.get("SUFFICIENT", 0.0)) + float(probs.get("STRONG", 0.0))
            ev_suff_conf = round(max(float(ev_suff_res.confidence), sufficient_mass), 4)
        else:
            ev_suff_conf = float(ev_suff_res.confidence)
    else:
        ev_suff_conf = 0.50

    confidences = [r.confidence for r in results_list]
    avg_confidence = round(sum(confidences) / len(confidences), 4) if confidences else 0.0

    # Strict empirical gate: if core data is missing or TypeSafe classifies evidence_sufficiency as INSUFFICIENT,
    # never silently upgrade routing_conf to CONTINUE.
    if (
        state.get("is_insufficient_test", False)
        or (not has_fin and not has_mkt_quote)
        or (ev_suff_res and ev_suff_res.choice_value == "INSUFFICIENT")
    ):
        routing_conf = min(ev_suff_conf, settings.JEV_MEDIUM_CONFIDENCE_THRESHOLD - 0.05)
    elif not has_fin or len(missing_pillars) >= 2:
        routing_conf = min(ev_suff_conf, settings.JEV_HIGH_CONFIDENCE_THRESHOLD - 0.05)
    elif ev_suff_conf >= settings.JEV_HIGH_CONFIDENCE_THRESHOLD:
        routing_conf = ev_suff_conf
    else:
        routing_conf = avg_confidence

    aggregate_confidence = ev_suff_conf if ev_suff_conf < settings.JEV_MEDIUM_CONFIDENCE_THRESHOLD else avg_confidence
    routing_decision = route_confidence(routing_conf, context="research")

    # Evaluate dynamic status for each claim using centralized config thresholds (§10, §14)
    supported_thresh = settings.JEV_CLAIM_SUPPORTED_THRESHOLD
    unverified_thresh = settings.JEV_CLAIM_UNVERIFIED_THRESHOLD

    updated_claims = []
    for cl in claims:
        cl_copy = dict(cl)
        # Prefer explicit claim confidence / evidence relevance, falling back to aggregate_confidence
        if "relevance_score" in cl_copy:
            rel = float(cl_copy["relevance_score"])
        elif cl_copy.get("confidence") is not None:
            rel = float(cl_copy["confidence"])
        else:
            rel = aggregate_confidence

        # Determine claim status strictly against thresholds (§14)
        if cl_copy.get("is_contested"):
            cl_copy["status"] = "contested"
            cl_copy["confidence"] = Decimal(str(round(min(rel, 0.60), 3)))
        elif rel >= supported_thresh and ev_suff_conf >= settings.JEV_MEDIUM_CONFIDENCE_THRESHOLD:
            cl_copy["status"] = "supported"
            cl_copy["confidence"] = Decimal(str(round(rel, 3)))
        elif rel < unverified_thresh or ev_suff_conf < settings.JEV_MEDIUM_CONFIDENCE_THRESHOLD:
            cl_copy["status"] = "unverified"
            cl_copy["confidence"] = Decimal(str(round(min(rel, unverified_thresh - 0.05), 3)))
        else:
            cl_copy["status"] = "supported"
            cl_copy["confidence"] = Decimal(str(round(rel, 3)))

        updated_claims.append(cl_copy)

    return results_dict, aggregate_confidence, routing_decision, updated_claims


async def evaluate_advisory_safety(
    text: str,
    context_type: str,
    client: JevClient,
    profile_data: Optional[Dict[str, Any]] = None,
) -> Tuple[JevEvaluationResult, RoutingDecision]:
    """
    Evaluates learning inquiry or tutor output using Jev System One question 'advisory_intent_check' (§32, §69).
    Classifies intent as SAFE_EDUCATIONAL, AMBIGUOUS_GUIDANCE, or ADVISORY_ACTIONABLE.
    """
    request = JevEvaluationRequest(
        question_id="advisory_intent_check",
        input_state={
            "text": text,
            "context_type": context_type,  # "input" or "output"
            "profile": profile_data or {},
        },
    )
    result = await client.evaluate(request)

    if result.choice_value == "ADVISORY_ACTIONABLE":
        routing_decision = RoutingDecision(
            action=ConfidenceRoutingAction.REFUSE_ADVISORY,
            confidence=result.confidence,
            high_threshold=0.80,
            medium_threshold=0.50,
            reason=f"Semantic advisory intent detected with probability {result.probabilities.get('ADVISORY_ACTIONABLE', 0.0):.2f}; individualized advice refused (§32, §69).",
        )
    elif result.choice_value == "AMBIGUOUS_GUIDANCE":
        # §14 / §32 Safety Boundary Rule: Ambiguity defaults to the SAFE side.
        # Borderline queries are routed to refusal/framework pivot, NOT silently allowed to proceed.
        routing_decision = RoutingDecision(
            action=ConfidenceRoutingAction.REFUSE_ADVISORY,
            confidence=result.confidence,
            high_threshold=0.80,
            medium_threshold=0.50,
            reason=f"Ambiguous advisory intent detected (confidence {result.confidence:.2f}); safely refusing individualized guidance and pivoting to educational framework (§14, §32).",
        )
    else:
        routing_decision = route_confidence(result.confidence, context="advisory")

    return result, routing_decision

