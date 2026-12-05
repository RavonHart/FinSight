import uuid
from decimal import Decimal
from datetime import datetime
from typing import Dict, List, Optional, Any
from pydantic import BaseModel, Field, ConfigDict, field_validator


class QuestionnaireOption(BaseModel):
    value: str
    label: str
    description: Optional[str] = None


class QuestionnaireItem(BaseModel):
    id: str
    title: str
    category: str
    step_group: int = 1
    description: str
    why_it_matters: str
    example: Optional[str] = None
    question_type: str  # numeric, select
    options: Optional[List[QuestionnaireOption]] = None
    default_value: Optional[Any] = None
    min_value: Optional[float] = None
    max_value: Optional[float] = None
    unit: Optional[str] = None
    required: bool = True


_PROFILE_OPTION_CHOICES = {
    "investment_horizon": ["short", "medium", "long"],
    "primary_goal": ["wealth_growth", "retirement", "capital_preservation", "major_purchase"],
    "experience_level": ["beginner", "intermediate", "advanced"],
    "liquidity_requirement": ["immediate", "moderate", "low"],
    "reaction_to_market_drop": ["panic_sell", "hold_steady", "buy_more"],
    "emergency_fund_coverage": ["less_than_3_months", "3_to_6_months", "more_than_6_months"],
    "income_stability": ["unstable", "moderate", "very_stable"],
    "risk_tolerance": ["CONSERVATIVE", "MODERATE", "AGGRESSIVE"],
    "risk_capacity": ["LOW", "MEDIUM", "HIGH"],
}


def _coerce_choice_value(v: Any, field_name: str, preserve_case: bool = False) -> Any:
    if v is None:
        return None
    valid_opts = _PROFILE_OPTION_CHOICES.get(field_name, [])
    lookup = {o.lower(): o for o in valid_opts}

    if isinstance(v, str):
        v_clean = v.strip().lower()
        if v_clean in lookup:
            return lookup[v_clean] if preserve_case else v_clean
        if v_clean.isdigit():
            idx = int(v_clean)
            if 1 <= idx <= len(valid_opts):
                return valid_opts[idx - 1]
            if 0 <= idx < len(valid_opts):
                return valid_opts[idx]
        raise ValueError(f"Invalid option '{v}' for {field_name}. Allowed: {valid_opts}")

    if isinstance(v, (int, float)):
        idx = int(v)
        if 1 <= idx <= len(valid_opts):
            return valid_opts[idx - 1]
        if 0 <= idx < len(valid_opts):
            return valid_opts[idx]
        raise ValueError(f"Index '{v}' out of range for {field_name}. Allowed: {valid_opts}")

    raise ValueError(f"Invalid type for {field_name}")


class ProfileAnswersSubmission(BaseModel):
    investable_capital: Decimal = Field(..., ge=0, le=Decimal("100000000"), description="Available capital to invest (USD)")
    monthly_contribution: Decimal = Field(..., ge=0, le=Decimal("5000000"), description="Anticipated monthly additions (USD)")
    monthly_income: Optional[Decimal] = Field(None, ge=0, le=Decimal("10000000"), description="Estimated monthly take-home income (USD)")
    monthly_expenses: Optional[Decimal] = Field(None, ge=0, le=Decimal("10000000"), description="Essential monthly living expenses (USD)")
    total_debt: Optional[Decimal] = Field(None, ge=0, le=Decimal("50000000"), description="Non-mortgage / personal debt balances (USD)")
    monthly_debt_payment: Optional[Decimal] = Field(None, ge=0, le=Decimal("1000000"), description="Monthly debt payments (USD)")
    investment_horizon: str = Field(..., description="'short' (<2y), 'medium' (3-7y), or 'long' (>7y)")
    primary_goal: str = Field(..., description="wealth_growth, retirement, capital_preservation, major_purchase")
    experience_level: str = Field(..., description="'beginner', 'intermediate', or 'advanced'")
    liquidity_requirement: str = Field(..., description="'immediate', 'moderate', or 'low'")
    reaction_to_market_drop: str = Field(..., description="'panic_sell', 'hold_steady', or 'buy_more'")
    emergency_fund_coverage: str = Field(..., description="'less_than_3_months', '3_to_6_months', or 'more_than_6_months'")
    income_stability: str = Field(..., description="'unstable', 'moderate', or 'very_stable'")
    clarification_response: Optional[str] = None
    is_conflicting_test: Optional[bool] = False

    @field_validator(
        "investment_horizon",
        "primary_goal",
        "experience_level",
        "liquidity_requirement",
        "reaction_to_market_drop",
        "emergency_fund_coverage",
        "income_stability",
        mode="before",
    )
    @classmethod
    def coerce_choice_fields(cls, v: Any, info) -> str:
        if v is None or str(v).strip() == "":
            raise ValueError(f"{info.field_name} is required")
        return str(_coerce_choice_value(v, info.field_name))


class JevDimensionBreakdown(BaseModel):
    question_id: str
    dimension_name: str
    judgment: str
    probabilities: Dict[str, float]
    confidence: float
    description: str


class FinancialHealthSummary(BaseModel):
    monthly_income: Optional[Decimal] = None
    monthly_expenses: Optional[Decimal] = None
    total_debt: Optional[Decimal] = None
    monthly_debt_payment: Optional[Decimal] = None
    monthly_surplus: Optional[Decimal] = None
    savings_rate_pct: Optional[float] = None
    debt_to_income_pct: Optional[float] = None
    target_emergency_fund: Optional[Decimal] = None
    consistency_warnings: List[str] = []


class FinancialProfileResponse(BaseModel):
    id: uuid.UUID
    user_id: uuid.UUID
    investable_capital: Decimal
    monthly_contribution: Decimal
    investment_horizon: str
    primary_goal: str
    experience_level: str
    liquidity_requirement: str
    risk_tolerance: Optional[str] = None
    risk_capacity: Optional[str] = None
    profile_version: int
    financial_health: Optional[FinancialHealthSummary] = None
    consistency_warnings: List[str] = []
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ProfileAssessmentResponse(BaseModel):
    id: uuid.UUID
    financial_profile_id: uuid.UUID
    assessment_version: int
    confidence: float
    routing_action: str
    routing_reason: str
    follow_up_prompt: Optional[str] = None
    jev_dimensions: List[JevDimensionBreakdown]
    answers_summary: Dict[str, Any]
    consistency_warnings: List[str] = []
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ProfileWithAssessmentResponse(BaseModel):
    profile: FinancialProfileResponse
    assessment: ProfileAssessmentResponse


class ProfileUpdateRequest(BaseModel):
    investable_capital: Optional[Decimal] = Field(None, ge=0, le=Decimal("100000000"))
    monthly_contribution: Optional[Decimal] = Field(None, ge=0, le=Decimal("5000000"))
    monthly_income: Optional[Decimal] = Field(None, ge=0, le=Decimal("10000000"))
    monthly_expenses: Optional[Decimal] = Field(None, ge=0, le=Decimal("10000000"))
    total_debt: Optional[Decimal] = Field(None, ge=0, le=Decimal("50000000"))
    monthly_debt_payment: Optional[Decimal] = Field(None, ge=0, le=Decimal("1000000"))
    investment_horizon: Optional[str] = None
    primary_goal: Optional[str] = None
    experience_level: Optional[str] = None
    liquidity_requirement: Optional[str] = None
    risk_tolerance: Optional[str] = None
    risk_capacity: Optional[str] = None

    @field_validator(
        "investment_horizon",
        "primary_goal",
        "experience_level",
        "liquidity_requirement",
        "risk_tolerance",
        "risk_capacity",
        mode="before",
    )
    @classmethod
    def validate_optional_choices(cls, v: Any, info) -> Optional[str]:
        if v is None or str(v).strip() == "":
            return None
        preserve = info.field_name in ("risk_tolerance", "risk_capacity")
        return _coerce_choice_value(v, info.field_name, preserve_case=preserve)
