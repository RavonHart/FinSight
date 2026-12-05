import uuid
from decimal import Decimal
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.db.base import Base
from app.db.models.users import User
from app.domains.portfolios.schemas import PortfolioCreate, TransactionCreate
from app.domains.portfolios.service import (
    create_portfolio,
    get_portfolio_analytics,
    record_transaction,
)
from app.domains.profiles.schemas import ProfileAnswersSubmission, ProfileUpdateRequest
from app.domains.profiles.service import (
    QUESTIONNAIRE,
    compute_financial_health_and_warnings,
    get_latest_profile_assessment,
    get_user_profile,
    submit_profile_assessment,
    update_user_profile,
)
from app.jev.client import JevClient


def test_questionnaire_grouping_and_zero_handling():
    """Verifies questionnaire covers 4 plain-English step groups and handles $0 inputs cleanly."""
    groups = {item.step_group for item in QUESTIONNAIRE}
    assert groups == {1, 2, 3, 4}

    sub = ProfileAnswersSubmission(
        investable_capital=Decimal("0"),
        monthly_contribution=Decimal("0"),
        monthly_income=Decimal("5000"),
        monthly_expenses=Decimal("3000"),
        total_debt=Decimal("0"),
        monthly_debt_payment=Decimal("0"),
        investment_horizon="short",
        primary_goal="capital_preservation",
        experience_level="beginner",
        liquidity_requirement="immediate",
        reaction_to_market_drop="panic_sell",
        emergency_fund_coverage="more_than_6_months",
        income_stability="very_stable",
    )
    assert sub.investable_capital == Decimal("0")
    assert sub.monthly_contribution == Decimal("0")
    assert sub.investment_horizon == "short"


def test_profile_validation_rejects_negative_and_invalid_enums():
    """Ensures both assessment submission and PUT profile updates reject invalid enums and negatives."""
    with pytest.raises(ValidationError):
        ProfileAnswersSubmission(
            investable_capital=Decimal("-100"),
            monthly_contribution=Decimal("500"),
            investment_horizon="long",
            primary_goal="wealth_growth",
            experience_level="beginner",
            liquidity_requirement="low",
            reaction_to_market_drop="hold_steady",
            emergency_fund_coverage="3_to_6_months",
            income_stability="moderate",
        )

    with pytest.raises(ValidationError):
        ProfileUpdateRequest(investment_horizon="decade")

    with pytest.raises(ValidationError):
        ProfileUpdateRequest(primary_goal="crypto_moonshot")

    # Numeric 1-based choice coercion still works as intended
    coerced = ProfileUpdateRequest(investment_horizon="1", experience_level="2")
    assert coerced.investment_horizon == "short"
    assert coerced.experience_level == "intermediate"


def test_financial_health_surplus_and_contradiction_warnings():
    """Checks cash-flow surplus/DTI percentages and multi-dimensional contradiction warnings."""
    health, warnings = compute_financial_health_and_warnings(
        {
            "investable_capital": "25000",
            "monthly_contribution": "2000",
            "monthly_income": "6000",
            "monthly_expenses": "3500",
            "monthly_debt_payment": "1500",  # Surplus = 1000 (< 2000 contrib) & DTI = 25%
            "investment_horizon": "long",
            "primary_goal": "capital_preservation",
            "liquidity_requirement": "immediate",
            "reaction_to_market_drop": "buy_more",
            "emergency_fund_coverage": "less_than_3_months",
        }
    )
    assert health.monthly_surplus == Decimal("1000.00")
    assert health.savings_rate_pct == pytest.approx(16.67, rel=1e-2)
    assert health.debt_to_income_pct == pytest.approx(25.0, rel=1e-2)
    assert health.target_emergency_fund == Decimal("21000.00")
    assert any("exceeds estimated monthly cash surplus" in w for w in warnings)
    assert any("immediate cash-access need" in w for w in warnings)
    assert any("protecting savings" in w for w in warnings)
    assert any("Emergency savings are under 3 months" in w for w in warnings)


@pytest.mark.asyncio
async def test_high_debt_and_deficit_lowers_jev_risk_capacity():
    """Verifies debt strain / negative monthly surplus forces LOW risk_capacity in offline Jev evaluator."""
    client = JevClient(api_key=None)
    from app.jev.evaluators import evaluate_financial_profile

    results, _, _ = await evaluate_financial_profile(
        {
            "investable_capital": 15000,
            "monthly_contribution": 500,
            "monthly_income": 4000,
            "monthly_expenses": 3000,
            "monthly_debt_payment": 1800,  # DTI = 45%, Surplus = -800
            "investment_horizon": "long",
            "primary_goal": "wealth_growth",
            "experience_level": "intermediate",
            "liquidity_requirement": "low",
            "reaction_to_market_drop": "buy_more",
            "emergency_fund_coverage": "more_than_6_months",
            "income_stability": "very_stable",
        },
        client,
    )
    assert results["risk_capacity"].choice_value == "LOW"


@pytest.mark.asyncio
async def test_profile_lifecycle_rls_and_downstream_portfolio_alignment():
    """
    Integration test (in-memory SQLite):
    1. Submit profile assessment & persist cash-flow health + Jev breakdown list
    2. Retrieve latest assessment & preserve normalized liquidity enum ('immediate')
    3. Update profile & sync cash-flow snapshot to version 2
    4. Enforce per-user isolation (another user gets None / 404 on update)
    5. Verify Portfolio Analytics reads profile & surfaces 'mismatch_warning' for immediate-liquidity equity portfolio
    """
    engine = create_async_engine("sqlite+aiosqlite:///:memory:", echo=False)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    session_maker = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    async with session_maker() as db:
        u1 = uuid.uuid4()
        u2 = uuid.uuid4()
        db.add(User(id=u1, email="prof-u1@example.com", hashed_password="x", name="Alice"))
        db.add(User(id=u2, email="prof-u2@example.com", hashed_password="x", name="Bob"))
        await db.flush()

        submission = ProfileAnswersSubmission(
            investable_capital=Decimal("50000"),
            monthly_contribution=Decimal("1000"),
            monthly_income=Decimal("7000"),
            monthly_expenses=Decimal("3500"),
            total_debt=Decimal("4000"),
            monthly_debt_payment=Decimal("200"),
            investment_horizon="short",
            primary_goal="capital_preservation",
            experience_level="beginner",
            liquidity_requirement="immediate",
            reaction_to_market_drop="panic_sell",
            emergency_fund_coverage="3_to_6_months",
            income_stability="moderate",
        )

        client = JevClient(api_key=None)
        res = await submit_profile_assessment(db, u1, submission, client)
        assert res.profile.profile_version == 1
        assert res.profile.liquidity_requirement == "immediate"
        assert res.profile.financial_health is not None
        assert res.profile.financial_health.monthly_surplus == Decimal("3300.00")
        assert len(res.assessment.jev_dimensions) == 5

        latest = await get_latest_profile_assessment(db, u1)
        assert latest is not None
        assert latest.answers_summary["monthly_income"] == 7000.0 or float(latest.answers_summary["monthly_income"]) == 7000.0

        # Update capital, expenses, and horizon
        updated = await update_user_profile(
            db,
            u1,
            ProfileUpdateRequest(
                investable_capital=Decimal("65000"),
                monthly_expenses=Decimal("4000"),
                investment_horizon="medium",
            ),
        )
        assert updated.profile_version == 2
        assert updated.investable_capital == Decimal("65000")
        assert updated.investment_horizon == "medium"
        assert updated.financial_health is not None
        assert updated.financial_health.monthly_surplus == Decimal("2800.00")
        assert updated.financial_health.target_emergency_fund == Decimal("24000.00")

        # User 2 cannot read or overwrite User 1's profile
        assert await get_user_profile(db, u2) is None
        with pytest.raises(HTTPException) as exc:
            await update_user_profile(db, u2, ProfileUpdateRequest(investable_capital=Decimal("1")))
        assert exc.value.status_code == 404

        # Downstream Portfolio Alignment picks up immediate liquidity vs 100% equity mismatch
        p = await create_portfolio(db, u1, PortfolioCreate(name="All Equity Test", is_virtual=True))
        with patch(
            "app.domains.portfolios.market_sync.resolve_asset_profile",
            new=AsyncMock(return_value={"name": "NVIDIA Corp", "sector": "Technology", "asset_type": "stock"}),
        ), patch(
            "app.domains.portfolios.service.fetch_live_market_chart",
            new=AsyncMock(
                return_value={
                    "price": 120.0,
                    "day_change_pct": 0.01,
                    "return_1y_pct": 0.4,
                    "annualized_volatility_pct": 0.35,
                    "data_source": "Yahoo Finance Chart v8",
                }
            ),
        ):
            await record_transaction(
                db,
                u1,
                p.id,
                TransactionCreate(
                    symbol="NVDA",
                    transaction_type="buy",
                    quantity=Decimal("10"),
                    price=Decimal("120"),
                ),
            )

        with patch("app.domains.portfolios.service.fetch_benchmark_snapshot", new=AsyncMock(return_value=None)):
            analytics = await get_portfolio_analytics(db, u1, p.id)

        assert analytics.profile_alignment is not None
        assert analytics.profile_alignment.has_profile is True
        assert analytics.profile_alignment.alignment_status == "mismatch_warning"
        assert analytics.profile_alignment.equity_weight_pct == Decimal("100.0")
        assert any("drawdown risk" in msg for msg in analytics.profile_alignment.insights)

    await engine.dispose()
