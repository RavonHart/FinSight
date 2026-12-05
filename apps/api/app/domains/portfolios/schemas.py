import uuid
from decimal import Decimal
from datetime import datetime
from typing import Dict, List, Optional, Any
from pydantic import BaseModel, Field, ConfigDict


class AssetBase(BaseModel):
    symbol: str = Field(..., min_length=1, max_length=30)
    name: str = Field(..., min_length=1, max_length=255)
    asset_type: str = Field("stock", description="stock, etf, bond, mutual_fund, cash")
    exchange: Optional[str] = None
    currency: str = "USD"
    sector: Optional[str] = None
    industry: Optional[str] = None
    metadata_json: Optional[Dict[str, Any]] = None


class AssetCreate(AssetBase):
    pass


class AssetResponse(AssetBase):
    id: uuid.UUID
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class PortfolioCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=150)
    base_currency: str = Field("USD", min_length=3, max_length=10)
    portfolio_type: str = Field("manual", description="'manual' or 'virtual'")
    is_virtual: bool = False


class PortfolioUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=150)
    base_currency: Optional[str] = Field(None, min_length=3, max_length=10)


class PortfolioResponse(BaseModel):
    id: uuid.UUID
    user_id: uuid.UUID
    name: str
    base_currency: str
    portfolio_type: str
    is_virtual: bool
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class HoldingCreate(BaseModel):
    symbol: str = Field(..., description="Asset ticker symbol, e.g. AAPL, VTI")
    name: Optional[str] = None
    asset_type: Optional[str] = "stock"
    sector: Optional[str] = None
    quantity: Decimal = Field(..., gt=0, description="Share quantity held")
    average_cost: Decimal = Field(..., ge=0, description="Cost basis per share (USD)")
    current_price: Optional[Decimal] = Field(None, ge=0, description="Current market price per share")


class HoldingUpdate(BaseModel):
    quantity: Optional[Decimal] = Field(None, gt=0)
    average_cost: Optional[Decimal] = Field(None, ge=0)
    current_price: Optional[Decimal] = Field(None, ge=0)


class HoldingResponse(BaseModel):
    id: uuid.UUID
    portfolio_id: uuid.UUID
    asset_id: uuid.UUID
    symbol: str
    name: str
    asset_type: str
    sector: Optional[str] = None
    quantity: Decimal
    average_cost: Decimal
    current_price: Optional[Decimal] = None
    current_price_as_of: Optional[datetime] = None
    current_value: Optional[Decimal] = None
    unrealized_gain_loss: Optional[Decimal] = None
    unrealized_gain_loss_pct: Optional[Decimal] = None
    price_status: str = "manual"
    price_age_seconds: Optional[int] = None
    price_source: Optional[str] = None
    day_change_pct: Optional[Decimal] = None
    return_1y_pct: Optional[Decimal] = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class TransactionCreate(BaseModel):
    symbol: str = Field(..., description="Asset ticker symbol, e.g. AAPL")
    transaction_type: str = Field(..., description="'buy', 'sell', 'dividend', 'split', 'fee_adjustment'")
    quantity: Decimal = Field(..., gt=0, description="Transaction quantity")
    price: Decimal = Field(..., ge=0, description="Transaction unit price")
    fees: Decimal = Field(Decimal("0.00"), ge=0, description="Commission / transaction fees")
    transaction_date: Optional[datetime] = None
    idempotency_key: Optional[str] = Field(None, max_length=128, description="Client idempotency key (§45)")


class TransactionResponse(BaseModel):
    id: uuid.UUID
    portfolio_id: uuid.UUID
    asset_id: uuid.UUID
    symbol: str
    transaction_type: str
    quantity: Decimal
    price: Decimal
    fees: Decimal
    transaction_date: datetime
    idempotency_key: Optional[str] = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class AllocationItem(BaseModel):
    asset_id: Optional[uuid.UUID] = None
    symbol: str
    name: str
    asset_type: str
    value: Decimal
    weight: Decimal
    weight_pct: Decimal


class SectorExposureItem(BaseModel):
    sector: str
    value: Decimal
    weight: Decimal
    weight_pct: Decimal


class AssetClassExposureItem(BaseModel):
    asset_type: str
    value: Decimal
    weight: Decimal
    weight_pct: Decimal


class ConcentrationMetrics(BaseModel):
    top_1_weight: Decimal
    top_3_weight: Decimal
    top_5_weight: Decimal
    hhi: Decimal
    concentration_level: str
    effective_n: Optional[Decimal] = None


class PriceFreshnessSummary(BaseModel):
    overall_status: str
    live_count: int = 0
    cached_count: int = 0
    stale_count: int = 0
    manual_count: int = 0
    unavailable_count: int = 0
    last_refreshed_at: Optional[datetime] = None


class BenchmarkComparison(BaseModel):
    benchmark_symbol: str = "SPY"
    benchmark_name: str = "SPDR S&P 500 ETF Trust"
    benchmark_return_1y_pct: Optional[Decimal] = None
    portfolio_proforma_return_1y_pct: Optional[Decimal] = None
    excess_return_1y_pct: Optional[Decimal] = None
    benchmark_volatility_pct: Optional[Decimal] = None
    portfolio_weighted_volatility_pct: Optional[Decimal] = None
    coverage_weight_pct: Optional[Decimal] = None
    methodology_note: str


class PriceRefreshResponse(BaseModel):
    portfolio_id: uuid.UUID
    refreshed_count: int
    failed_count: int
    total_holdings: int
    symbols_ok: List[str] = []
    symbols_failed: Dict[str, str] = {}
    as_of: str


class ProfileAlignmentSummary(BaseModel):
    has_profile: bool = False
    alignment_status: str = "no_profile"  # aligned, review_recommended, mismatch_warning, no_profile
    risk_tolerance: Optional[str] = None
    risk_capacity: Optional[str] = None
    investment_horizon: Optional[str] = None
    primary_goal: Optional[str] = None
    liquidity_requirement: Optional[str] = None
    equity_weight_pct: Decimal = Decimal("0")
    defensive_weight_pct: Decimal = Decimal("0")
    insights: List[str] = []


class PortfolioAnalyticsResponse(BaseModel):
    portfolio_id: uuid.UUID
    portfolio_name: str
    is_virtual: bool
    base_currency: str
    total_value: Decimal
    total_cost: Decimal
    unrealized_gain_loss: Decimal
    unrealized_gain_loss_pct: Optional[Decimal] = None
    realized_gain_loss: Decimal = Decimal("0")
    dividends_received: Decimal = Decimal("0")
    total_return: Decimal = Decimal("0")
    total_return_pct: Optional[Decimal] = None
    holdings_count: int
    allocations: List[AllocationItem]
    sector_exposures: List[SectorExposureItem]
    asset_class_exposures: List[AssetClassExposureItem] = []
    concentration: ConcentrationMetrics
    annualized_return_xirr: Optional[Decimal] = None
    twr_return: Optional[Decimal] = None
    weighted_day_change_pct: Optional[Decimal] = None
    price_freshness: PriceFreshnessSummary
    benchmark_comparison: Optional[BenchmarkComparison] = None
    profile_alignment: Optional[ProfileAlignmentSummary] = None
    data_limitations: List[str] = []
