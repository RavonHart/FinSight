import uuid
from decimal import Decimal
from typing import Any, Dict, List, Optional

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.logging import logger
from app.db.models.audit import AuditLog
from app.db.models.jev import JevEvaluation
from app.db.models.profiles import FinancialProfile, FinancialProfileAssessment
from app.domains.profiles.schemas import (
    FinancialHealthSummary,
    FinancialProfileResponse,
    JevDimensionBreakdown,
    ProfileAnswersSubmission,
    ProfileAssessmentResponse,
    ProfileUpdateRequest,
    ProfileWithAssessmentResponse,
    QuestionnaireItem,
    QuestionnaireOption,
)
from app.jev.client import JevClient
from app.jev.evaluators import evaluate_financial_profile
from app.jev.routing import route_confidence

# Grouped plain-English onboarding questionnaire (4 intuitive chapters)
QUESTIONNAIRE: List[QuestionnaireItem] = [
    # Step 1: Cash Flow & Starting Capital
    QuestionnaireItem(
        id="investable_capital",
        title="How much money do you have ready to invest today?",
        category="Cash Flow & Starting Capital",
        step_group=1,
        description="Total cash you plan to invest now (excluding your day-to-day checking or emergency savings).",
        why_it_matters="Helps size initial portfolio positions and diversification sensibly.",
        example="For example, $10,000 sitting in a brokerage or high-yield account ready for long-term investing.",
        question_type="numeric",
        default_value=25000,
        min_value=0,
        max_value=100000000,
        unit="USD",
        required=True,
    ),
    QuestionnaireItem(
        id="monthly_contribution",
        title="How much can you add each month?",
        category="Cash Flow & Starting Capital",
        step_group=1,
        description="Estimated amount you expect to add regularly from future savings (enter 0 if none).",
        why_it_matters="Steady monthly additions reduce market-timing risk and drive projections.",
        example="For example, $500/month automatic transfer after payday (or $0 for lump-sum investing).",
        question_type="numeric",
        default_value=500,
        min_value=0,
        max_value=5000000,
        unit="USD/month",
        required=True,
    ),
    QuestionnaireItem(
        id="monthly_income",
        title="What is your monthly take-home income? (Optional)",
        category="Cash Flow & Starting Capital",
        step_group=1,
        description="Approximate net household pay per month after taxes.",
        why_it_matters="Used to check whether your savings plan and debt load leave comfortable breathing room.",
        example="For example, $6,000/month across salaries or regular self-employment.",
        question_type="numeric",
        default_value=6000,
        min_value=0,
        max_value=10000000,
        unit="USD/month",
        required=False,
    ),
    QuestionnaireItem(
        id="monthly_expenses",
        title="What are your essential monthly living expenses? (Optional)",
        category="Cash Flow & Starting Capital",
        step_group=1,
        description="Rent/mortgage, utilities, groceries, insurance, and core bills.",
        why_it_matters="Lets FinSight estimate how large a 3–6 month emergency cash cushion you need before taking risk.",
        example="For example, $3,200/month means a 6-month safety cushion is ~$19,200.",
        question_type="numeric",
        default_value=3200,
        min_value=0,
        max_value=10000000,
        unit="USD/month",
        required=False,
    ),
    QuestionnaireItem(
        id="total_debt",
        title="Any personal or high-interest debt? (Optional)",
        category="Cash Flow & Starting Capital",
        step_group=1,
        description="Total credit cards, auto loans, or student debt (leave $0 if debt-free or mortgage-only).",
        why_it_matters="High-interest debt lowers real risk capacity because debt interest is a guaranteed cost.",
        example="For example, $8,000 remaining on a car loan or credit card balance.",
        question_type="numeric",
        default_value=0,
        min_value=0,
        max_value=50000000,
        unit="USD",
        required=False,
    ),
    QuestionnaireItem(
        id="monthly_debt_payment",
        title="Monthly debt payments (Optional)",
        category="Cash Flow & Starting Capital",
        step_group=1,
        description="Total required monthly minimum payments across non-mortgage loans or credit lines.",
        why_it_matters="Calculates debt-to-income strain alongside your investment plan.",
        example="For example, $250/month toward student or auto loans (enter $0 if none).",
        question_type="numeric",
        default_value=0,
        min_value=0,
        max_value=1000000,
        unit="USD/month",
        required=False,
    ),
    # Step 2: Goals & Timeframe
    QuestionnaireItem(
        id="investment_horizon",
        title="When will you first need most of this money?",
        category="Goals & Timeframe",
        step_group=2,
        description="Think about when you plan to start spending or withdrawing a large share of these investments.",
        why_it_matters="Stocks recover better over 7+ years, while short timelines need safer cash or bond buffers.",
        example="Buying a home next year = Short; saving for retirement 15 years away = Long.",
        question_type="select",
        options=[
            QuestionnaireOption(value="short", label="Under 2 Years (Short Term)", description="Needed soon; keeping value steady matters most."),
            QuestionnaireOption(value="medium", label="3 to 7 Years (Medium Term)", description="Room to ride out minor dips with balanced investments."),
            QuestionnaireOption(value="long", label="More than 7 Years (Long Term)", description="Time to recover from market downturns and compound."),
        ],
    ),
    QuestionnaireItem(
        id="primary_goal",
        title="What is your main reason for investing?",
        category="Goals & Timeframe",
        step_group=2,
        description="Pick the single outcome that matters most for this money right now.",
        why_it_matters="Clarifies whether FinSight should highlight steady income/safety or long-term growth.",
        example="Choose 'Protect My Savings' if losing 15% would derail a near-term plan.",
        question_type="select",
        options=[
            QuestionnaireOption(value="wealth_growth", label="Grow Wealth Over Time", description="Aim for strong long-term growth across market cycles."),
            QuestionnaireOption(value="retirement", label="Build Retirement Nest Egg", description="Steady, decades-long accumulation for financial freedom."),
            QuestionnaireOption(value="capital_preservation", label="Protect My Savings", description="Prioritize stability and keeping pace with inflation."),
            QuestionnaireOption(value="major_purchase", label="Save for a Major Purchase", description="Target a milestone like a home down payment or tuition."),
        ],
    ),
    # Step 3: Safety Cushion & Cash Needs (Risk Capacity)
    QuestionnaireItem(
        id="liquidity_requirement",
        title="How quickly might you need to cash out?",
        category="Safety & Cash Access",
        step_group=3,
        description="Aside from your emergency fund, how likely are unexpected cash withdrawals from this portfolio?",
        why_it_matters="Frequent surprise withdrawals can force selling investments while prices are temporarily down.",
        example="Select 'Rarely / Untouched' if bills and surprises are already covered elsewhere.",
        question_type="select",
        options=[
            QuestionnaireOption(value="immediate", label="Might Need Cash Anytime", description="Could need money within days or weeks without warning."),
            QuestionnaireOption(value="moderate", label="Occasionally / Planned Dates", description="Mostly untouched, with occasional planned withdrawals."),
            QuestionnaireOption(value="low", label="Untouched for Years", description="No expected withdrawals needed anytime soon."),
        ],
    ),
    QuestionnaireItem(
        id="emergency_fund_coverage",
        title="How many months of bills are covered in cash?",
        category="Safety & Cash Access",
        step_group=3,
        description="Count checking/savings cash kept separate from investments for rent, food, and emergencies.",
        why_it_matters="A 3–6+ month safety net is the foundation that lets you hold investments calmly in recessions.",
        example="If bills are $3,000/mo and you hold $15,000 in savings, choose '3 to 6 Months'.",
        question_type="select",
        options=[
            QuestionnaireOption(value="less_than_3_months", label="Under 3 Months", description="Thin safety buffer; focus on liquidity first."),
            QuestionnaireOption(value="3_to_6_months", label="3 to 6 Months", description="Healthy standard cushion against unexpected shocks."),
            QuestionnaireOption(value="more_than_6_months", label="More than 6 Months", description="Strong cash reserve giving high financial resilience."),
        ],
    ),
    QuestionnaireItem(
        id="income_stability",
        title="How steady is your monthly income?",
        category="Safety & Cash Access",
        step_group=3,
        description="Consider job security, fixed paychecks vs freelance/commission swings, or household dual incomes.",
        why_it_matters="Stable paychecks absorb investment risk better than unpredictable income.",
        example="Steady salaried job = Very Predictable; seasonal/commission work = Variable.",
        question_type="select",
        options=[
            QuestionnaireOption(value="unstable", label="Variable or Freelance", description="Pay varies noticeably month to month."),
            QuestionnaireOption(value="moderate", label="Mostly Steady", description="Reliable base income with occasional bonuses or shifts."),
            QuestionnaireOption(value="very_stable", label="Very Predictable Paycheck", description="Consistent, dependable monthly income stream."),
        ],
    ),
    # Step 4: Comfort with Ups & Downs (Risk Tolerance & Experience)
    QuestionnaireItem(
        id="experience_level",
        title="How comfortable are you with investing?",
        category="Experience & Comfort",
        step_group=4,
        description="Pick the statement that best matches your current familiarity with stocks, ETFs, and market swings.",
        why_it_matters="Tailors the plain-English clarity vs technical depth in FinSight research reports and lessons.",
        example="Pick 'Just Getting Started' if terms like P/E ratio or HHI are still new to you.",
        question_type="select",
        options=[
            QuestionnaireOption(value="beginner", label="Just Getting Started", description="New to investing; prefer clear, jargon-free explanations."),
            QuestionnaireOption(value="intermediate", label="Know the Basics", description="Understand stocks, ETFs, diversification, and normal drops."),
            QuestionnaireOption(value="advanced", label="Experienced Investor", description="Comfortable reading financial filings, multiples, and drawdowns."),
        ],
    ),
    QuestionnaireItem(
        id="reaction_to_market_drop",
        title="If your investments dropped 20% in a month, what would you do?",
        category="Experience & Comfort",
        step_group=4,
        description="Imagine investing $10,000 and seeing a market downturn temporarily bring it to $8,000.",
        why_it_matters="Helps ensure your portfolio volatility stays inside your personal sleep-well comfort zone.",
        example="No 'right' answer—being honest stops panic-selling at the worst moment.",
        question_type="select",
        options=[
            QuestionnaireOption(value="panic_sell", label="Sell to Stop Further Losses", description="Prefer avoiding big drops even if growth is slower."),
            QuestionnaireOption(value="hold_steady", label="Wait It Out Calmly", description="Stay invested and wait for the market to recover."),
            QuestionnaireOption(value="buy_more", label="Invest More While Prices Are Lower", description="Comfortable buying dips for long-term upside."),
        ],
    ),
]


def get_questionnaire() -> List[QuestionnaireItem]:
    return QUESTIONNAIRE


def _to_dec(val: Any) -> Optional[Decimal]:
    if val is None or val == "":
        return None
    try:
        return Decimal(str(val))
    except Exception:
        return None


def compute_financial_health_and_warnings(
    answers_or_profile: Dict[str, Any],
) -> tuple[FinancialHealthSummary, List[str]]:
    """
    Computes household cash-flow headroom, savings rate, debt strain, target emergency cushion,
    and checks for financial/preference contradictions.
    """
    capital = _to_dec(answers_or_profile.get("investable_capital")) or Decimal("0")
    contrib = _to_dec(answers_or_profile.get("monthly_contribution")) or Decimal("0")
    inc = _to_dec(answers_or_profile.get("monthly_income"))
    exp = _to_dec(answers_or_profile.get("monthly_expenses"))
    debt = _to_dec(answers_or_profile.get("total_debt"))
    debt_pmt = _to_dec(answers_or_profile.get("monthly_debt_payment"))

    warnings: List[str] = []

    surplus: Optional[Decimal] = None
    savings_rate: Optional[float] = None
    dti: Optional[float] = None
    target_ef: Optional[Decimal] = None

    if inc is not None and exp is not None:
        pmt = debt_pmt or Decimal("0")
        surplus = (inc - exp - pmt).quantize(Decimal("0.01"))
        if inc > Decimal("0"):
            savings_rate = round(float(surplus / inc) * 100, 2)
            if debt_pmt is not None:
                dti = round(float(pmt / inc) * 100, 2)
        if surplus < Decimal("0"):
            warnings.append(
                f"Estimated monthly bills and debt payments exceed take-home income by ${abs(surplus):,.0f}/month."
            )
        elif contrib > surplus and contrib > Decimal("0"):
            warnings.append(
                f"Planned monthly investment (${contrib:,.0f}) exceeds estimated monthly cash surplus (${surplus:,.0f})."
            )
        if dti is not None and dti > 35.0:
            warnings.append(
                f"Monthly debt payments consume {dti:.0f}% of take-home income, reducing financial risk capacity."
            )

    if exp is not None and exp > Decimal("0"):
        target_ef = (exp * Decimal("6")).quantize(Decimal("0.01"))

    horizon = str(answers_or_profile.get("investment_horizon") or "").lower()
    goal = str(answers_or_profile.get("primary_goal") or "").lower()
    liquidity = str(answers_or_profile.get("liquidity_requirement") or "").lower()
    reaction = str(answers_or_profile.get("reaction_to_market_drop") or "").lower()
    ef = str(answers_or_profile.get("emergency_fund_coverage") or "").lower()

    if liquidity == "immediate" and horizon == "long":
        warnings.append(
            "You selected a long (>7 year) horizon alongside an immediate cash-access need; prioritize liquidity first."
        )
    if goal == "capital_preservation" and reaction == "buy_more":
        warnings.append(
            "Goal is protecting savings (low risk), while market-drop reaction favors buying dips (aggressive)."
        )
    if ef == "less_than_3_months" and capital > Decimal("0") and reaction == "buy_more":
        warnings.append(
            "Emergency savings are under 3 months; building cash reserves before aggressive investing reduces forced-selling risk."
        )

    health = FinancialHealthSummary(
        monthly_income=inc,
        monthly_expenses=exp,
        total_debt=debt,
        monthly_debt_payment=debt_pmt,
        monthly_surplus=surplus,
        savings_rate_pct=savings_rate,
        debt_to_income_pct=dti,
        target_emergency_fund=target_ef,
        consistency_warnings=warnings,
    )
    return health, warnings


async def _enrich_profile_response(
    db: AsyncSession, profile: FinancialProfile
) -> FinancialProfileResponse:
    assess_res = await db.execute(
        select(FinancialProfileAssessment)
        .where(FinancialProfileAssessment.financial_profile_id == profile.id)
        .order_by(FinancialProfileAssessment.assessment_version.desc())
        .limit(1)
    )
    latest_assess = assess_res.scalar_one_or_none()
    answers_json = dict(latest_assess.answers_json or {}) if latest_assess else {}
    merged = {
        **answers_json,
        "investable_capital": profile.investable_capital,
        "monthly_contribution": profile.monthly_contribution,
        "investment_horizon": profile.investment_horizon,
        "primary_goal": profile.primary_goal,
        "experience_level": profile.experience_level,
        "liquidity_requirement": profile.liquidity_requirement,
    }
    health, warnings = compute_financial_health_and_warnings(merged)
    base = FinancialProfileResponse.model_validate(profile)
    base.financial_health = health
    base.consistency_warnings = warnings
    return base


async def submit_profile_assessment(
    db: AsyncSession,
    user_id: uuid.UUID,
    answers: ProfileAnswersSubmission,
    client: JevClient,
) -> ProfileWithAssessmentResponse:
    """
    Submits questionnaire answers, evaluates Jev System One dimensions (§12, §13, §14),
    computes cash-flow & consistency checks, and stores versioned assessment history.
    """
    answers_dict = answers.model_dump(mode="json")

    jev_results, aggregate_confidence, routing_decision = await evaluate_financial_profile(
        answers_dict, client
    )

    health, consistency_warnings = compute_financial_health_and_warnings(answers_dict)

    risk_tol_res = jev_results.get("risk_tolerance")
    risk_cap_res = jev_results.get("risk_capacity")
    liq_res = jev_results.get("liquidity_requirement")

    risk_tolerance_val = risk_tol_res.choice_value if risk_tol_res else "MODERATE"
    risk_capacity_val = risk_cap_res.choice_value if risk_cap_res else "MEDIUM"
    liquidity_val = answers.liquidity_requirement

    result = await db.execute(
        select(FinancialProfile).where(FinancialProfile.user_id == user_id)
    )
    profile = result.scalar_one_or_none()

    if profile:
        profile.investable_capital = answers.investable_capital
        profile.monthly_contribution = answers.monthly_contribution
        profile.investment_horizon = answers.investment_horizon
        profile.primary_goal = answers.primary_goal
        profile.experience_level = answers.experience_level
        profile.liquidity_requirement = liquidity_val
        profile.risk_tolerance = risk_tolerance_val
        profile.risk_capacity = risk_capacity_val
        profile.profile_version += 1
    else:
        profile = FinancialProfile(
            id=uuid.uuid4(),
            user_id=user_id,
            investable_capital=answers.investable_capital,
            monthly_contribution=answers.monthly_contribution,
            investment_horizon=answers.investment_horizon,
            primary_goal=answers.primary_goal,
            experience_level=answers.experience_level,
            liquidity_requirement=liquidity_val,
            risk_tolerance=risk_tolerance_val,
            risk_capacity=risk_capacity_val,
            profile_version=1,
        )
        db.add(profile)

    await db.flush()

    jev_dimensions: List[JevDimensionBreakdown] = []
    dimension_names = {
        "risk_tolerance": "Psychological Risk Tolerance",
        "risk_capacity": "Financial Risk Capacity",
        "liquidity_requirement": "Liquidity Demand",
        "growth_orientation": "Growth vs Preservation Bias",
        "equity_compatibility": "Equity Allocation Compatibility",
    }

    serialized_jev_results: Dict[str, Any] = {}
    for qid, res in jev_results.items():
        dim = JevDimensionBreakdown(
            question_id=qid,
            dimension_name=dimension_names.get(qid, qid),
            judgment=res.choice_value or "UNKNOWN",
            probabilities=res.probabilities or {},
            confidence=res.confidence,
            description=f"Jev confidence-weighted categorical judgment ({res.confidence * 100:.1f}%)",
        )
        jev_dimensions.append(dim)

        serialized_jev_results[qid] = {
            "judgment": res.choice_value,
            "probabilities": res.probabilities,
            "confidence": res.confidence,
            "model_version": res.model_version,
        }

        eval_record = JevEvaluation(
            id=uuid.uuid4(),
            financial_profile_id=profile.id,
            question_id=qid,
            input_state_json=answers_dict,
            result_type=res.result_type.value,
            choice_value=res.choice_value,
            score_value=Decimal(str(res.score_value)) if res.score_value is not None else None,
            probabilities_json=res.probabilities,
            confidence=Decimal(str(res.confidence)),
            model_version=res.model_version,
        )
        db.add(eval_record)

    assessment = FinancialProfileAssessment(
        id=uuid.uuid4(),
        financial_profile_id=profile.id,
        assessment_version=profile.profile_version,
        questions_json={"total_questions": len(QUESTIONNAIRE)},
        answers_json=answers_dict,
        jev_results_json=serialized_jev_results,
        confidence=Decimal(str(aggregate_confidence)),
    )
    db.add(assessment)

    audit = AuditLog(
        id=uuid.uuid4(),
        user_id=user_id,
        action="financial_profile_assessed",
        resource_type="financial_profile",
        resource_id=profile.id,
        metadata_json={
            "profile_version": profile.profile_version,
            "confidence": aggregate_confidence,
            "routing_action": routing_decision.action.value,
            "consistency_warnings": consistency_warnings,
        },
    )
    db.add(audit)

    await db.commit()
    await db.refresh(profile)
    await db.refresh(assessment)

    prof_resp = FinancialProfileResponse.model_validate(profile)
    prof_resp.financial_health = health
    prof_resp.consistency_warnings = consistency_warnings

    assessment_resp = ProfileAssessmentResponse(
        id=assessment.id,
        financial_profile_id=profile.id,
        assessment_version=assessment.assessment_version,
        confidence=float(assessment.confidence),
        routing_action=routing_decision.action.value,
        routing_reason=routing_decision.reason,
        follow_up_prompt=routing_decision.follow_up_prompt,
        jev_dimensions=jev_dimensions,
        answers_summary=answers_dict,
        consistency_warnings=consistency_warnings,
        created_at=assessment.created_at,
    )

    return ProfileWithAssessmentResponse(profile=prof_resp, assessment=assessment_resp)


async def get_user_profile(
    db: AsyncSession,
    user_id: uuid.UUID,
) -> Optional[FinancialProfileResponse]:
    """Retrieves current user's profile enriched with cash-flow health & warnings."""
    result = await db.execute(
        select(FinancialProfile).where(FinancialProfile.user_id == user_id)
    )
    profile = result.scalar_one_or_none()
    if not profile:
        return None
    return await _enrich_profile_response(db, profile)


async def get_latest_profile_assessment(
    db: AsyncSession,
    user_id: uuid.UUID,
) -> Optional[ProfileAssessmentResponse]:
    """Retrieves the most recent assessment and full Jev dimension breakdown."""
    result = await db.execute(
        select(FinancialProfile).where(FinancialProfile.user_id == user_id)
    )
    profile = result.scalar_one_or_none()
    if not profile:
        return None

    assess_result = await db.execute(
        select(FinancialProfileAssessment)
        .where(FinancialProfileAssessment.financial_profile_id == profile.id)
        .order_by(FinancialProfileAssessment.assessment_version.desc())
        .limit(1)
    )
    assessment = assess_result.scalar_one_or_none()
    if not assessment:
        return None

    jev_dimensions: List[JevDimensionBreakdown] = []
    dimension_names = {
        "risk_tolerance": "Psychological Risk Tolerance",
        "risk_capacity": "Financial Risk Capacity",
        "liquidity_requirement": "Liquidity Demand",
        "growth_orientation": "Growth vs Preservation Bias",
        "equity_compatibility": "Equity Allocation Compatibility",
    }

    for qid, res in assessment.jev_results_json.items():
        jev_dimensions.append(
            JevDimensionBreakdown(
                question_id=qid,
                dimension_name=dimension_names.get(qid, qid),
                judgment=res.get("judgment", "UNKNOWN"),
                probabilities=res.get("probabilities", {}),
                confidence=float(res.get("confidence", 0.8)),
                description=f"Jev confidence-weighted categorical judgment ({float(res.get('confidence', 0.8)) * 100:.1f}%)",
            )
        )

    conf = float(assessment.confidence)
    routing = route_confidence(conf, context="profile")
    answers_json = dict(assessment.answers_json or {})
    _, consistency_warnings = compute_financial_health_and_warnings(answers_json)

    return ProfileAssessmentResponse(
        id=assessment.id,
        financial_profile_id=profile.id,
        assessment_version=assessment.assessment_version,
        confidence=conf,
        routing_action=routing.action.value,
        routing_reason=routing.reason,
        follow_up_prompt=routing.follow_up_prompt,
        jev_dimensions=jev_dimensions,
        answers_summary=answers_json,
        consistency_warnings=consistency_warnings,
        created_at=assessment.created_at,
    )


async def update_user_profile(
    db: AsyncSession,
    user_id: uuid.UUID,
    update_data: ProfileUpdateRequest,
) -> FinancialProfileResponse:
    """
    Updates profile attributes atomically, persists cash-flow fields on the latest assessment
    snapshot when supplied, and increments profile_version.
    """
    result = await db.execute(
        select(FinancialProfile).where(FinancialProfile.user_id == user_id)
    )
    profile = result.scalar_one_or_none()
    if not profile:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Financial profile does not exist. Complete questionnaire first.",
        )

    payload = update_data.model_dump(exclude_unset=True)
    cashflow_fields = {"monthly_income", "monthly_expenses", "total_debt", "monthly_debt_payment"}
    core_fields = {
        "investable_capital",
        "monthly_contribution",
        "investment_horizon",
        "primary_goal",
        "experience_level",
        "liquidity_requirement",
        "risk_tolerance",
        "risk_capacity",
    }

    for field in core_fields:
        if field in payload and payload[field] is not None:
            setattr(profile, field, payload[field])

    profile.profile_version += 1

    # Sync updated fields onto latest assessment snapshot so financial_health & retake stay consistent
    assess_res = await db.execute(
        select(FinancialProfileAssessment)
        .where(FinancialProfileAssessment.financial_profile_id == profile.id)
        .order_by(FinancialProfileAssessment.assessment_version.desc())
        .limit(1)
    )
    latest_assess = assess_res.scalar_one_or_none()
    if latest_assess:
        updated_answers = dict(latest_assess.answers_json or {})
        for f in (core_fields | cashflow_fields):
            if f in payload and payload[f] is not None:
                v = payload[f]
                updated_answers[f] = float(v) if isinstance(v, Decimal) else v
        latest_assess.answers_json = updated_answers

    await db.commit()
    await db.refresh(profile)
    return await _enrich_profile_response(db, profile)
