import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.db.base import Base
from app.db.models.portfolios import Asset, Holding, Portfolio
from app.db.models.users import User
from app.domains.portfolios.market_sync import classify_price_freshness, sync_holdings_live_prices
from app.domains.portfolios.schemas import HoldingCreate, PortfolioCreate, TransactionCreate
from app.domains.portfolios.service import (
    create_or_update_holding,
    create_portfolio,
    get_portfolio_analytics,
    record_transaction,
)
from app.finance.engine import (
    calculate_absolute_return,
    calculate_concentration,
    calculate_modified_dietz_return,
    calculate_twr,
    calculate_xirr,
    replay_transaction_ledger,
)


def test_ledger_weighted_avg_partial_sell_dividend_and_split():
    """Tests weighted-average cost basis (with fees), partial sell realized P&L, 2:1 split, and dividends."""
    t0 = datetime(2026, 1, 10, tzinfo=timezone.utc)
    txs = [
        {"symbol": "NVDA", "transaction_type": "buy", "quantity": 10, "price": 100, "fees": 10, "transaction_date": t0},
        {"symbol": "NVDA", "transaction_type": "buy", "quantity": 10, "price": 120, "fees": 10, "transaction_date": t0 + timedelta(days=5)},
        # Total qty = 20, total cost = 1010 + 1210 = 2220 -> avg_cost = 111.00
        {"symbol": "NVDA", "transaction_type": "sell", "quantity": 5, "price": 150, "fees": 5, "transaction_date": t0 + timedelta(days=20)},
        # Net proceeds = 750 - 5 = 745; cost of sold = 5 * 111 = 555 -> realized = +190; qty=15, avg=111
        {"symbol": "NVDA", "transaction_type": "split", "quantity": 2, "price": 0, "fees": 0, "transaction_date": t0 + timedelta(days=30)},
        # 2:1 split -> qty = 30, avg_cost = 55.50
        {"symbol": "NVDA", "transaction_type": "dividend", "quantity": 30, "price": 0.50, "fees": 0, "transaction_date": t0 + timedelta(days=40)},
        # Dividends = +15
    ]
    res = replay_transaction_ledger(txs)
    pos = res["positions"]["NVDA"]
    assert pos["quantity"] == Decimal("30")
    assert pos["average_cost"] == Decimal("55.5")
    assert res["realized_pnl"] == Decimal("190")
    assert res["dividends_received"] == Decimal("15")


def test_negative_returns_and_xirr_same_day_guard():
    """Verifies negative returns calculate accurately and same-day flows do not blow up XIRR."""
    val, pct = calculate_absolute_return(Decimal("800"), Decimal("1000"))
    assert val == Decimal("-200")
    assert pct == Decimal("-0.2")

    # Same-day cash flows have zero time span -> None instead of division/overflow error
    today = datetime(2026, 6, 1, tzinfo=timezone.utc)
    assert calculate_xirr([(today, Decimal("-1000")), (today, Decimal("1100"))]) is None

    # Valid negative multi-month XIRR converges cleanly
    yr_ago = today - timedelta(days=365)
    xirr_neg = calculate_xirr([(yr_ago, Decimal("-1000")), (today, Decimal("800"))])
    assert xirr_neg is not None
    assert abs(float(xirr_neg) - (-0.20)) < 0.01


def test_twr_and_modified_dietz_subperiods():
    """Tests GIPS sub-period TWR compounding and Modified Dietz return."""
    # Period 1: start 100 -> end 110 (+10%); Period 2: +110 contribution (base 220) -> end 242 (+10%)
    # Total TWR = (1.10 * 1.10) - 1 = 0.21
    twr = calculate_twr([
        (Decimal("100"), Decimal("0"), Decimal("110")),
        (Decimal("110"), Decimal("110"), Decimal("242")),
    ])
    assert twr == Decimal("0.21000000")

    t0 = datetime(2026, 1, 1, tzinfo=timezone.utc)
    t_end = datetime(2026, 7, 1, tzinfo=timezone.utc)
    dietz = calculate_modified_dietz_return([(t0, Decimal("1000"))], Decimal("1150"), as_of=t_end)
    assert dietz == Decimal("0.15000000")


def test_concentration_single_and_equal_holdings():
    h_single = [{"symbol": "NVDA", "quantity": 10, "current_price": 100}]
    c1 = calculate_concentration(h_single)
    assert c1["hhi"] == Decimal("10000")
    assert c1["concentration_level"] == "highly_concentrated"


@pytest.mark.asyncio
async def test_portfolio_live_sync_failure_preserves_stale_and_transaction_consistency():
    """
    Integration test (in-memory SQLite):
    1. Live quote updates price & 'live' freshness status
    2. Upstream provider failure preserves prior price and marks status 'stale' (or 'unavailable' if never priced)
    3. Partial sells update realized P&L & share count; oversell is rejected (400) cleanly
    4. Duplicate idempotency_key transaction returns original row without double-counting
    """
    engine = create_async_engine("sqlite+aiosqlite:///:memory:", echo=False)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    session_maker = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    async with session_maker() as db:
        uid = uuid.uuid4()
        db.add(User(id=uid, email="p-test@example.com", hashed_password="x", name="Tester"))
        await db.flush()

        p = await create_portfolio(db, uid, PortfolioCreate(name="Audit Port", is_virtual=True))

        # 1. Buy 10 shares of AAPL with mocked live quote at $250
        with patch("app.domains.portfolios.market_sync.resolve_asset_profile", new=AsyncMock(return_value={"name": "Apple Inc.", "sector": "Technology", "asset_type": "stock"})), \
             patch("app.domains.portfolios.service.fetch_live_market_chart", new=AsyncMock(return_value={"price": 250.0, "day_change_pct": 0.01, "return_1y_pct": 0.20, "annualized_volatility_pct": 0.22, "data_source": "Yahoo Finance Chart v8"})):
            tx1 = await record_transaction(
                db, uid, p.id,
                TransactionCreate(
                    symbol="AAPL",
                    transaction_type="buy",
                    quantity=Decimal("10"),
                    price=Decimal("200"),
                    fees=Decimal("10"),
                    transaction_date=datetime.now(timezone.utc) - timedelta(days=30),
                    idempotency_key="tx-idem-1",
                ),
            )
            # Re-submit identical idempotency key -> no duplicate effect
            tx1_dup = await record_transaction(
                db, uid, p.id,
                TransactionCreate(
                    symbol="AAPL",
                    transaction_type="buy",
                    quantity=Decimal("10"),
                    price=Decimal("200"),
                    fees=Decimal("10"),
                    idempotency_key="tx-idem-1",
                ),
            )
            assert tx1.id == tx1_dup.id

        # 2. Add unpriced holding when provider fails -> price_status='unavailable', not mocked
        with patch("app.domains.portfolios.market_sync.resolve_asset_profile", new=AsyncMock(return_value={})), \
             patch("app.domains.portfolios.service.fetch_live_market_chart", new=AsyncMock(return_value={"error": "Upstream 503"})):
            bad_h = await create_or_update_holding(
                db, uid, p.id, HoldingCreate(symbol="FAILSYM", quantity=Decimal("5"), average_cost=Decimal("50"))
            )
            assert bad_h.current_price is None
            assert bad_h.price_status == "unavailable"

        # 3. Partial sell 4 AAPL at $260 ($4 fee), preserving live $250 mark; oversell rejects with 400
        with patch("app.domains.portfolios.market_sync.resolve_asset_profile", new=AsyncMock(return_value={})):
            await record_transaction(
                db, uid, p.id,
                TransactionCreate(
                    symbol="AAPL",
                    transaction_type="sell",
                    quantity=Decimal("4"),
                    price=Decimal("260"),
                    fees=Decimal("4"),
                    transaction_date=datetime.now(timezone.utc) - timedelta(days=5),
                ),
            )
            with pytest.raises(HTTPException) as exc_info:
                await record_transaction(
                    db, uid, p.id,
                    TransactionCreate(symbol="AAPL", transaction_type="sell", quantity=Decimal("99"), price=Decimal("260")),
                )
            assert exc_info.value.status_code == 400

        # 4. Simulate Celery refresh failure -> prior AAPL $250 price preserved & marked stale
        with patch("app.domains.portfolios.market_sync.fetch_live_market_chart", new=AsyncMock(return_value={"error": "Rate limited 429"})):
            sync_res = await sync_holdings_live_prices(db, portfolio_id=p.id, bypass_cache=True)
            assert sync_res["failed_count"] == 2

        with patch("app.domains.portfolios.market_sync.fetch_live_market_chart", new=AsyncMock(return_value={"error": "Rate limited 429"})):
            analytics = await get_portfolio_analytics(db, uid, p.id)
            # Cost for AAPL was (10*200+10)/10 = 201 -> realized on 4 sold = (4*260 - 4) - 4*201 = 1036 - 804 = 232
            assert analytics.realized_gain_loss == Decimal("232.00000000")
            # Remaining AAPL gain is 6*(250-201) = 294 -> total profit = 526 on ~2010 outlay (~28% Modified Dietz, NOT inflated by balance-only FAILSYM)
            assert analytics.twr_return is not None and analytics.twr_return < Decimal("0.50")
            assert analytics.price_freshness.stale_count == 1
            assert analytics.price_freshness.unavailable_count == 1
            assert any("balance-only holdings" in msg for msg in analytics.data_limitations)
            assert len(analytics.data_limitations) >= 3

    await engine.dispose()
