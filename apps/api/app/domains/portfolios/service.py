import uuid
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any, Dict, List, Optional

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.logging import logger
from app.db.models.portfolios import Asset, Holding, Portfolio, Transaction
from app.domains.portfolios.market_sync import (
    classify_price_freshness,
    fetch_benchmark_snapshot,
    resolve_asset_profile,
    sync_holdings_live_prices,
)
from app.domains.portfolios.schemas import (
    AllocationItem,
    AssetClassExposureItem,
    BenchmarkComparison,
    ConcentrationMetrics,
    HoldingCreate,
    HoldingResponse,
    HoldingUpdate,
    PortfolioAnalyticsResponse,
    PortfolioCreate,
    PortfolioResponse,
    PortfolioUpdate,
    PriceFreshnessSummary,
    PriceRefreshResponse,
    ProfileAlignmentSummary,
    SectorExposureItem,
    TransactionCreate,
    TransactionResponse,
)
from app.db.models.profiles import FinancialProfile
from app.finance.engine import (
    calculate_absolute_return,
    calculate_allocation,
    calculate_asset_class_breakdown,
    calculate_concentration,
    calculate_modified_dietz_return,
    calculate_portfolio_value,
    calculate_sector_exposure,
    calculate_total_cost,
    calculate_xirr,
    replay_transaction_ledger,
)
from app.tools.market_news import fetch_live_market_chart

# Offline-only classification fallback (no hardcoded mock prices)
OFFLINE_ASSET_CLASSIFICATION = {
    "AAPL": {"name": "Apple Inc.", "sector": "Technology", "industry": "Consumer Electronics", "asset_type": "stock"},
    "MSFT": {"name": "Microsoft Corporation", "sector": "Technology", "industry": "Software", "asset_type": "stock"},
    "NVDA": {"name": "NVIDIA Corporation", "sector": "Technology", "industry": "Semiconductors", "asset_type": "stock"},
    "AMZN": {"name": "Amazon.com Inc.", "sector": "Consumer Cyclical", "industry": "Internet Retail", "asset_type": "stock"},
    "GOOGL": {"name": "Alphabet Inc.", "sector": "Communication Services", "industry": "Internet Content", "asset_type": "stock"},
    "JNJ": {"name": "Johnson & Johnson", "sector": "Healthcare", "industry": "Pharmaceuticals", "asset_type": "stock"},
    "JPM": {"name": "JPMorgan Chase & Co.", "sector": "Financial Services", "industry": "Diversified Banking", "asset_type": "stock"},
    "VTI": {"name": "Vanguard Total Stock Market ETF", "sector": "Broad Market ETF", "industry": "Blend ETF", "asset_type": "etf"},
    "BND": {"name": "Vanguard Total Bond Market ETF", "sector": "Fixed Income", "industry": "Bond ETF", "asset_type": "bond"},
    "SPY": {"name": "SPDR S&P 500 ETF Trust", "sector": "Broad Market ETF", "industry": "Index ETF", "asset_type": "etf"},
    "QQQ": {"name": "Invesco QQQ Trust", "sector": "Broad Market ETF", "industry": "Tech ETF", "asset_type": "etf"},
}

ALLOWED_TX_TYPES = {"buy", "sell", "dividend", "split", "fee_adjustment"}


async def get_or_create_asset(
    db: AsyncSession,
    symbol: str,
    name: Optional[str] = None,
    asset_type: str = "stock",
    sector: Optional[str] = None,
) -> Asset:
    """Retrieves an existing asset or creates one enriched via live Yahoo Search metadata."""
    sym = symbol.strip().upper()
    result = await db.execute(select(Asset).where(Asset.symbol == sym))
    asset = result.scalar_one_or_none()
    if asset:
        # Backfill sector/name if previously stored as generic placeholder
        if asset.sector in (None, "", "Unassigned"):
            live_prof = await resolve_asset_profile(sym)
            fallback = OFFLINE_ASSET_CLASSIFICATION.get(sym, {})
            new_sector = sector or live_prof.get("sector") or fallback.get("sector")
            if new_sector:
                asset.sector = new_sector
            if live_prof.get("industry") and not asset.industry:
                asset.industry = live_prof["industry"]
            if live_prof.get("name") and asset.name.endswith(" Corporation"):
                asset.name = live_prof["name"]
            if live_prof.get("asset_type"):
                asset.asset_type = live_prof["asset_type"]
            if live_prof.get("exchange"):
                asset.exchange = live_prof["exchange"]
        return asset

    live_prof = await resolve_asset_profile(sym)
    fallback = OFFLINE_ASSET_CLASSIFICATION.get(sym, {})

    asset_name = name or live_prof.get("name") or fallback.get("name") or sym
    final_sector = sector or live_prof.get("sector") or fallback.get("sector") or "Unassigned"
    final_type = live_prof.get("asset_type") or fallback.get("asset_type") or asset_type
    industry = live_prof.get("industry") or fallback.get("industry")
    exchange = live_prof.get("exchange") or "US Equity"

    new_asset = Asset(
        id=uuid.uuid4(),
        symbol=sym,
        name=asset_name,
        asset_type=final_type,
        exchange=exchange,
        currency="USD",
        sector=final_sector,
        industry=industry,
        metadata_json={},
    )
    db.add(new_asset)
    await db.flush()
    return new_asset


def _build_holding_response(h: Holding, asset: Asset, now: Optional[datetime] = None) -> HoldingResponse:
    price = h.current_price
    val = (h.quantity * price) if price is not None else None
    cost = h.quantity * h.average_cost
    gain = (val - cost) if val is not None else None
    gain_pct = (gain / cost) if (gain is not None and cost > Decimal("0")) else None

    price_status, age_sec = classify_price_freshness(h, asset, now)
    meta = asset.metadata_json or {}
    day_chg = Decimal(str(meta["day_change_pct"])) if meta.get("day_change_pct") is not None else None
    ret_1y = Decimal(str(meta["return_1y_pct"])) if meta.get("return_1y_pct") is not None else None

    return HoldingResponse(
        id=h.id,
        portfolio_id=h.portfolio_id,
        asset_id=h.asset_id,
        symbol=asset.symbol,
        name=asset.name,
        asset_type=asset.asset_type,
        sector=asset.sector,
        quantity=h.quantity,
        average_cost=h.average_cost,
        current_price=h.current_price,
        current_price_as_of=h.current_price_as_of,
        current_value=val,
        unrealized_gain_loss=gain,
        unrealized_gain_loss_pct=gain_pct,
        price_status=price_status,
        price_age_seconds=age_sec,
        price_source=meta.get("provider") or ("Manual Entry" if price is not None else None),
        day_change_pct=day_chg,
        return_1y_pct=ret_1y,
        created_at=h.created_at,
        updated_at=h.updated_at,
    )


async def _apply_live_quote_to_asset(asset: Asset, sym: str) -> Optional[Decimal]:
    """Fetches a live market quote and stamps Asset.metadata_json without failing holding creation."""
    quote = await fetch_live_market_chart(sym, timeout=8.0)
    now_iso = datetime.now(timezone.utc).isoformat()
    meta = dict(asset.metadata_json or {})
    meta["last_refresh_attempt_at"] = now_iso

    if isinstance(quote, dict) and not quote.get("error") and quote.get("price") is not None:
        live_price = Decimal(str(quote["price"]))
        meta.update({
            "last_live_price": float(quote["price"]),
            "last_live_at": quote.get("market_time_utc") or now_iso,
            "synced_at": now_iso,
            "provider": quote.get("data_source", "Yahoo Finance Chart v8"),
            "price_status": "live",
            "day_change_pct": quote.get("day_change_pct"),
            "return_1y_pct": quote.get("return_1y_pct"),
            "return_3m_pct": quote.get("return_3m_pct"),
            "annualized_volatility_pct": quote.get("annualized_volatility_pct"),
            "fifty_two_week_high": quote.get("fifty_two_week_high"),
            "fifty_two_week_low": quote.get("fifty_two_week_low"),
            "last_error": None,
        })
        asset.metadata_json = meta
        if asset.name == asset.symbol and quote.get("company_name"):
            asset.name = quote["company_name"]
        if quote.get("exchange"):
            asset.exchange = quote["exchange"]
        return live_price

    if isinstance(quote, dict) and quote.get("error"):
        meta["last_error"] = str(quote["error"])
        asset.metadata_json = meta
    return None


# ---------------------------------------------------------------------------
# Portfolio CRUD
# ---------------------------------------------------------------------------

async def create_portfolio(
    db: AsyncSession, user_id: uuid.UUID, data: PortfolioCreate
) -> PortfolioResponse:
    """Creates a new manual or virtual portfolio (§20)."""
    p_type = data.portfolio_type.lower()
    is_virt = data.is_virtual or (p_type == "virtual")

    portfolio = Portfolio(
        id=uuid.uuid4(),
        user_id=user_id,
        name=data.name.strip(),
        base_currency=data.base_currency.upper(),
        portfolio_type=p_type,
        is_virtual=is_virt,
    )
    db.add(portfolio)
    await db.commit()
    await db.refresh(portfolio)

    return PortfolioResponse.model_validate(portfolio)


async def list_portfolios(
    db: AsyncSession, user_id: uuid.UUID
) -> List[PortfolioResponse]:
    """Lists all portfolios owned by the authenticated user."""
    result = await db.execute(
        select(Portfolio)
        .where(Portfolio.user_id == user_id)
        .order_by(Portfolio.created_at.desc())
    )
    return [PortfolioResponse.model_validate(p) for p in result.scalars().all()]


async def get_portfolio_entity(
    db: AsyncSession, user_id: uuid.UUID, portfolio_id: uuid.UUID
) -> Portfolio:
    """Internal helper to retrieve and verify ownership of a portfolio."""
    result = await db.execute(
        select(Portfolio).where(
            Portfolio.id == portfolio_id, Portfolio.user_id == user_id
        )
    )
    portfolio = result.scalar_one_or_none()
    if not portfolio:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Portfolio not found or access denied",
        )
    return portfolio


async def get_portfolio(
    db: AsyncSession, user_id: uuid.UUID, portfolio_id: uuid.UUID
) -> PortfolioResponse:
    portfolio = await get_portfolio_entity(db, user_id, portfolio_id)
    return PortfolioResponse.model_validate(portfolio)


async def update_portfolio(
    db: AsyncSession, user_id: uuid.UUID, portfolio_id: uuid.UUID, data: PortfolioUpdate
) -> PortfolioResponse:
    portfolio = await get_portfolio_entity(db, user_id, portfolio_id)
    if data.name is not None:
        portfolio.name = data.name.strip()
    if data.base_currency is not None:
        portfolio.base_currency = data.base_currency.upper()

    await db.commit()
    await db.refresh(portfolio)
    return PortfolioResponse.model_validate(portfolio)


async def delete_portfolio(
    db: AsyncSession, user_id: uuid.UUID, portfolio_id: uuid.UUID
) -> None:
    portfolio = await get_portfolio_entity(db, user_id, portfolio_id)
    await db.delete(portfolio)
    await db.commit()


# ---------------------------------------------------------------------------
# Holdings CRUD + Live Price Resolution
# ---------------------------------------------------------------------------

async def list_holdings(
    db: AsyncSession, user_id: uuid.UUID, portfolio_id: uuid.UUID
) -> List[HoldingResponse]:
    """Lists all holdings for a portfolio with live price freshness metadata."""
    await get_portfolio_entity(db, user_id, portfolio_id)

    query = (
        select(Holding, Asset)
        .join(Asset, Holding.asset_id == Asset.id)
        .where(Holding.portfolio_id == portfolio_id)
        .order_by(Asset.symbol.asc())
    )
    results = (await db.execute(query)).all()
    now = datetime.now(timezone.utc)
    return [_build_holding_response(h, asset, now) for h, asset in results]


async def create_or_update_holding(
    db: AsyncSession, user_id: uuid.UUID, portfolio_id: uuid.UUID, data: HoldingCreate
) -> HoldingResponse:
    """
    Adds or updates a holding. If current_price is omitted, retrieves live market price
    from Yahoo Finance instead of falling back to hardcoded mock prices.
    """
    await get_portfolio_entity(db, user_id, portfolio_id)
    sym = data.symbol.strip().upper()

    asset = await get_or_create_asset(
        db,
        symbol=sym,
        name=data.name,
        asset_type=data.asset_type or "stock",
        sector=data.sector,
    )

    live_price: Optional[Decimal] = None
    if data.current_price is not None:
        price = data.current_price
    else:
        live_price = await _apply_live_quote_to_asset(asset, sym)
        price = live_price  # None if unavailable (honestly preserved)

    res = await db.execute(
        select(Holding).where(
            Holding.portfolio_id == portfolio_id, Holding.asset_id == asset.id
        )
    )
    holding = res.scalar_one_or_none()
    now = datetime.now(timezone.utc)

    if holding:
        holding.quantity = data.quantity
        holding.average_cost = data.average_cost
        if price is not None:
            holding.current_price = price
            holding.current_price_as_of = now
            holding.current_value = data.quantity * price
        elif data.current_price is None and holding.current_price is not None:
            # Recompute value from existing stored price if live fetch temporarily failed
            holding.current_value = data.quantity * holding.current_price
    else:
        holding = Holding(
            id=uuid.uuid4(),
            portfolio_id=portfolio_id,
            asset_id=asset.id,
            quantity=data.quantity,
            average_cost=data.average_cost,
            current_price=price,
            current_price_as_of=now if price is not None else None,
            current_value=(data.quantity * price) if price is not None else None,
        )
        db.add(holding)

    await db.commit()
    await db.refresh(holding)
    await db.refresh(asset)
    return _build_holding_response(holding, asset, now)


async def update_holding(
    db: AsyncSession,
    user_id: uuid.UUID,
    portfolio_id: uuid.UUID,
    holding_id: uuid.UUID,
    data: HoldingUpdate,
) -> HoldingResponse:
    await get_portfolio_entity(db, user_id, portfolio_id)

    res = await db.execute(
        select(Holding, Asset)
        .join(Asset, Holding.asset_id == Asset.id)
        .where(Holding.id == holding_id, Holding.portfolio_id == portfolio_id)
    )
    item = res.first()
    if not item:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Holding not found"
        )

    holding, asset = item
    if data.quantity is not None:
        holding.quantity = data.quantity
    if data.average_cost is not None:
        holding.average_cost = data.average_cost
    if data.current_price is not None:
        holding.current_price = data.current_price
        holding.current_price_as_of = datetime.now(timezone.utc)
        # Clear live provider claim if overridden manually
        meta = dict(asset.metadata_json or {})
        meta.pop("provider", None)
        asset.metadata_json = meta
    if holding.current_price is not None:
        holding.current_value = holding.quantity * holding.current_price

    await db.commit()
    await db.refresh(holding)
    await db.refresh(asset)
    return _build_holding_response(holding, asset)


async def delete_holding(
    db: AsyncSession,
    user_id: uuid.UUID,
    portfolio_id: uuid.UUID,
    holding_id: uuid.UUID,
) -> None:
    await get_portfolio_entity(db, user_id, portfolio_id)
    res = await db.execute(
        select(Holding).where(
            Holding.id == holding_id, Holding.portfolio_id == portfolio_id
        )
    )
    holding = res.scalar_one_or_none()
    if not holding:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Holding not found"
        )
    await db.delete(holding)
    await db.commit()


# ---------------------------------------------------------------------------
# Transactions & Ledger Consistency
# ---------------------------------------------------------------------------

async def record_transaction(
    db: AsyncSession,
    user_id: uuid.UUID,
    portfolio_id: uuid.UUID,
    data: TransactionCreate,
) -> TransactionResponse:
    """
    Records a validated buy/sell/dividend/split/fee_adjustment transaction with idempotency (§45).
    Rejects oversells, incorporates buy fees into cost basis, and preserves live prices on sells.
    """
    await get_portfolio_entity(db, user_id, portfolio_id)

    tx_type = data.transaction_type.lower().strip()
    if tx_type not in ALLOWED_TX_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported transaction_type '{data.transaction_type}'. Allowed: {sorted(ALLOWED_TX_TYPES)}",
        )

    # Idempotency check (§45)
    if data.idempotency_key:
        existing_tx = await db.execute(
            select(Transaction, Asset)
            .join(Asset, Transaction.asset_id == Asset.id)
            .where(Transaction.idempotency_key == data.idempotency_key)
        )
        existing = existing_tx.first()
        if existing:
            tx, asset = existing
            return TransactionResponse(
                id=tx.id,
                portfolio_id=tx.portfolio_id,
                asset_id=tx.asset_id,
                symbol=asset.symbol,
                transaction_type=tx.transaction_type,
                quantity=tx.quantity,
                price=tx.price,
                fees=tx.fees,
                transaction_date=tx.transaction_date,
                idempotency_key=tx.idempotency_key,
                created_at=tx.created_at,
            )

    sym = data.symbol.strip().upper()
    asset = await get_or_create_asset(db, symbol=sym)
    tx_date = data.transaction_date or datetime.now(timezone.utc)

    holding_res = await db.execute(
        select(Holding).where(
            Holding.portfolio_id == portfolio_id, Holding.asset_id == asset.id
        )
    )
    holding = holding_res.scalar_one_or_none()

    # Validate before persisting transaction row so failed sells/splits never corrupt ledger
    if tx_type == "sell":
        if not holding or holding.quantity < data.quantity:
            held_qty = holding.quantity if holding else Decimal("0")
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Cannot sell {data.quantity} shares of {sym}; only {held_qty} currently held.",
            )
    elif tx_type == "split":
        if not holding or holding.quantity <= Decimal("0") or data.quantity <= Decimal("0"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Cannot apply stock split to {sym} with no active shares held.",
            )

    transaction = Transaction(
        id=uuid.uuid4(),
        portfolio_id=portfolio_id,
        asset_id=asset.id,
        transaction_type=tx_type,
        quantity=data.quantity,
        price=data.price,
        fees=data.fees,
        transaction_date=tx_date,
        idempotency_key=data.idempotency_key,
    )
    db.add(transaction)

    if tx_type == "buy":
        if holding:
            old_qty = holding.quantity
            old_cost = holding.average_cost
            new_qty = old_qty + data.quantity
            new_avg_cost = ((old_qty * old_cost) + (data.quantity * data.price) + data.fees) / new_qty
            holding.quantity = new_qty
            holding.average_cost = new_avg_cost
            if holding.current_price is not None:
                holding.current_value = new_qty * holding.current_price
        else:
            live_price = await _apply_live_quote_to_asset(asset, sym)
            mark_price = live_price if live_price is not None else data.price
            mark_as_of = datetime.now(timezone.utc) if live_price is not None else tx_date
            unit_cost = ((data.quantity * data.price) + data.fees) / data.quantity
            holding = Holding(
                id=uuid.uuid4(),
                portfolio_id=portfolio_id,
                asset_id=asset.id,
                quantity=data.quantity,
                average_cost=unit_cost,
                current_price=mark_price,
                current_price_as_of=mark_as_of,
                current_value=data.quantity * mark_price,
            )
            db.add(holding)

    elif tx_type == "sell" and holding:
        new_qty = holding.quantity - data.quantity
        if new_qty <= Decimal("0"):
            await db.delete(holding)
        else:
            holding.quantity = new_qty
            # Preserve existing live market mark if present rather than overwriting with sell price
            if holding.current_price is not None:
                holding.current_value = new_qty * holding.current_price

    elif tx_type == "split" and holding:
        ratio = data.quantity
        holding.quantity = holding.quantity * ratio
        holding.average_cost = holding.average_cost / ratio
        if holding.current_price is not None:
            holding.current_price = holding.current_price / ratio
            holding.current_value = holding.quantity * holding.current_price

    await db.commit()
    await db.refresh(transaction)

    return TransactionResponse(
        id=transaction.id,
        portfolio_id=transaction.portfolio_id,
        asset_id=asset.id,
        symbol=asset.symbol,
        transaction_type=transaction.transaction_type,
        quantity=transaction.quantity,
        price=transaction.price,
        fees=transaction.fees,
        transaction_date=transaction.transaction_date,
        idempotency_key=transaction.idempotency_key,
        created_at=transaction.created_at,
    )


async def list_transactions(
    db: AsyncSession, user_id: uuid.UUID, portfolio_id: uuid.UUID
) -> List[TransactionResponse]:
    """Retrieves all transaction history for a portfolio."""
    await get_portfolio_entity(db, user_id, portfolio_id)

    query = (
        select(Transaction, Asset)
        .join(Asset, Transaction.asset_id == Asset.id)
        .where(Transaction.portfolio_id == portfolio_id)
        .order_by(Transaction.transaction_date.desc(), Transaction.created_at.desc())
    )
    results = (await db.execute(query)).all()

    return [
        TransactionResponse(
            id=tx.id,
            portfolio_id=tx.portfolio_id,
            asset_id=asset.id,
            symbol=asset.symbol,
            transaction_type=tx.transaction_type,
            quantity=tx.quantity,
            price=tx.price,
            fees=tx.fees,
            transaction_date=tx.transaction_date,
            idempotency_key=tx.idempotency_key,
            created_at=tx.created_at,
        )
        for tx, asset in results
    ]


# ---------------------------------------------------------------------------
# On-Demand Live Price Sync & Portfolio Analytics (§19, §20)
# ---------------------------------------------------------------------------

async def refresh_portfolio_prices(
    db: AsyncSession, user_id: uuid.UUID, portfolio_id: uuid.UUID
) -> PriceRefreshResponse:
    """Explicitly syncs live market prices for all holdings in the user's portfolio."""
    await get_portfolio_entity(db, user_id, portfolio_id)
    summary = await sync_holdings_live_prices(db, portfolio_id=portfolio_id, bypass_cache=True)
    return PriceRefreshResponse(portfolio_id=portfolio_id, **summary)


async def get_portfolio_analytics(
    db: AsyncSession, user_id: uuid.UUID, portfolio_id: uuid.UUID
) -> PortfolioAnalyticsResponse:
    """
    Computes deterministic portfolio analytics including realized/unrealized/dividend return,
    TWR, XIRR, diversification HHI/Effective-N, price freshness status, and SPY benchmark comparison.
    """
    portfolio = await get_portfolio_entity(db, user_id, portfolio_id)
    now = datetime.now(timezone.utc)

    query = (
        select(Holding, Asset)
        .join(Asset, Holding.asset_id == Asset.id)
        .where(Holding.portfolio_id == portfolio_id)
    )
    results = (await db.execute(query)).all()

    holdings_data: List[Dict[str, Any]] = []
    freshness_counts = {"live": 0, "cached": 0, "stale": 0, "manual": 0, "unavailable": 0}
    last_refreshed_at: Optional[datetime] = None
    unavailable_syms: List[str] = []
    stale_syms: List[str] = []
    manual_syms: List[str] = []

    weighted_day_num = Decimal("0")
    day_cov_val = Decimal("0")
    weighted_1y_num = Decimal("0")
    weighted_vol_num = Decimal("0")
    ret_1y_cov_val = Decimal("0")
    vol_cov_val = Decimal("0")

    for h, a in results:
        status_str, _ = classify_price_freshness(h, a, now)
        freshness_counts[status_str] = freshness_counts.get(status_str, 0) + 1
        if status_str == "unavailable":
            unavailable_syms.append(a.symbol)
        elif status_str == "stale":
            stale_syms.append(a.symbol)
        elif status_str == "manual":
            manual_syms.append(a.symbol)

        if h.current_price_as_of:
            ts = h.current_price_as_of
            if ts.tzinfo is None:
                ts = ts.replace(tzinfo=timezone.utc)
            if last_refreshed_at is None or ts > last_refreshed_at:
                last_refreshed_at = ts

        effective_price = h.current_price if h.current_price is not None else h.average_cost
        pos_val = h.quantity * effective_price
        meta = a.metadata_json or {}

        if h.current_price is not None and meta.get("day_change_pct") is not None:
            weighted_day_num += pos_val * Decimal(str(meta["day_change_pct"]))
            day_cov_val += pos_val
        if h.current_price is not None and meta.get("return_1y_pct") is not None:
            weighted_1y_num += pos_val * Decimal(str(meta["return_1y_pct"]))
            ret_1y_cov_val += pos_val
        if h.current_price is not None and meta.get("annualized_volatility_pct") is not None:
            weighted_vol_num += pos_val * Decimal(str(meta["annualized_volatility_pct"]))
            vol_cov_val += pos_val

        holdings_data.append({
            "asset_id": h.asset_id,
            "symbol": a.symbol,
            "name": a.name,
            "asset_type": a.asset_type,
            "sector": a.sector,
            "quantity": h.quantity,
            "average_cost": h.average_cost,
            "current_price": effective_price,
        })

    # Overall freshness verdict
    if not results:
        overall_status = "empty"
    elif freshness_counts["unavailable"] > 0 and freshness_counts["live"] == 0 and freshness_counts["cached"] == 0:
        overall_status = "unavailable"
    elif freshness_counts["stale"] > 0 or freshness_counts["unavailable"] > 0:
        overall_status = "partial_stale"
    elif freshness_counts["manual"] > 0 and freshness_counts["live"] == 0 and freshness_counts["cached"] == 0:
        overall_status = "manual"
    elif freshness_counts["cached"] > 0:
        overall_status = "cached"
    else:
        overall_status = "live"

    price_freshness = PriceFreshnessSummary(
        overall_status=overall_status,
        live_count=freshness_counts["live"],
        cached_count=freshness_counts["cached"],
        stale_count=freshness_counts["stale"],
        manual_count=freshness_counts["manual"],
        unavailable_count=freshness_counts["unavailable"],
        last_refreshed_at=last_refreshed_at,
    )

    # Pure Financial Engine calculations (§19)
    total_value = calculate_portfolio_value(holdings_data)
    total_cost = calculate_total_cost(holdings_data)
    unrealized_gl, unrealized_pct = calculate_absolute_return(total_value, total_cost)

    alloc_list = calculate_allocation(holdings_data, total_value)
    allocations = [
        AllocationItem(
            asset_id=a["asset_id"],
            symbol=a["symbol"],
            name=a["name"],
            asset_type=a["asset_type"],
            value=a["value"],
            weight=a["weight"],
            weight_pct=a["weight_pct"],
        )
        for a in alloc_list
    ]

    sector_list = calculate_sector_exposure(holdings_data, total_value)
    sector_exposures = [
        SectorExposureItem(
            sector=s["sector"],
            value=s["value"],
            weight=s["weight"],
            weight_pct=s["weight_pct"],
        )
        for s in sector_list
    ]

    asset_class_list = calculate_asset_class_breakdown(holdings_data, total_value)
    asset_class_exposures = [
        AssetClassExposureItem(
            asset_type=c["asset_type"],
            value=c["value"],
            weight=c["weight"],
            weight_pct=c["weight_pct"],
        )
        for c in asset_class_list
    ]

    conc_dict = calculate_concentration(holdings_data, total_value)
    hhi_val = conc_dict["hhi"]
    effective_n = (Decimal("10000") / hhi_val).quantize(Decimal("0.01")) if hhi_val > Decimal("0") else None
    concentration = ConcentrationMetrics(
        top_1_weight=conc_dict["top_1_weight"],
        top_3_weight=conc_dict["top_3_weight"],
        top_5_weight=conc_dict["top_5_weight"],
        hhi=hhi_val,
        concentration_level=conc_dict["concentration_level"],
        effective_n=effective_n,
    )

    # Transaction ledger replay for realized P&L, dividends, Modified Dietz TWR, and XIRR
    tx_query = (
        select(Transaction, Asset)
        .join(Asset, Transaction.asset_id == Asset.id)
        .where(Transaction.portfolio_id == portfolio_id)
        .order_by(Transaction.transaction_date.asc(), Transaction.created_at.asc())
    )
    tx_rows = (await db.execute(tx_query)).all()

    realized_gl = Decimal("0")
    dividends_total = Decimal("0")
    xirr_rate = None
    twr_rate = None
    untracked_holding_syms: List[str] = []

    if tx_rows:
        tracked_syms = {a.symbol.upper() for _tx, a in tx_rows}
        untracked_holding_syms = [
            h["symbol"] for h in holdings_data if str(h["symbol"]).upper() not in tracked_syms
        ]
        ledger_terminal_value = sum(
            (Decimal(str(h["quantity"])) * Decimal(str(h["current_price"]))
             for h in holdings_data if str(h["symbol"]).upper() in tracked_syms),
            Decimal("0"),
        )

        ledger_inputs = [
            {
                "symbol": a.symbol,
                "transaction_type": tx.transaction_type,
                "quantity": tx.quantity,
                "price": tx.price,
                "fees": tx.fees,
                "transaction_date": tx.transaction_date,
                "created_at": tx.created_at,
            }
            for tx, a in tx_rows
        ]
        try:
            ledger = replay_transaction_ledger(ledger_inputs)
            realized_gl = ledger["realized_pnl"]
            dividends_total = ledger["dividends_received"]
        except ValueError as exc:
            logger.warning(f"Transaction ledger replay anomaly in portfolio {portfolio_id}: {exc}")

        xirr_flows = []
        dietz_flows = []
        for tx, _a in tx_rows:
            t_type = tx.transaction_type.lower()
            if t_type == "buy":
                amt = (tx.quantity * tx.price) + tx.fees
                xirr_flows.append((tx.transaction_date, -amt))
                dietz_flows.append((tx.transaction_date, amt))
            elif t_type == "sell":
                amt = (tx.quantity * tx.price) - tx.fees
                xirr_flows.append((tx.transaction_date, amt))
                dietz_flows.append((tx.transaction_date, -amt))
            elif t_type == "dividend":
                amt = (tx.quantity * tx.price) - tx.fees
                xirr_flows.append((tx.transaction_date, amt))
                dietz_flows.append((tx.transaction_date, -amt))

        if xirr_flows and ledger_terminal_value >= Decimal("0"):
            if ledger_terminal_value > Decimal("0"):
                xirr_flows.append((now, ledger_terminal_value))
            xirr_rate = calculate_xirr(xirr_flows)
            twr_rate = calculate_modified_dietz_return(dietz_flows, ledger_terminal_value, now)

    total_ret = unrealized_gl + realized_gl + dividends_total
    total_ret_pct = (total_ret / total_cost) if total_cost > Decimal("0") else None

    weighted_day_chg = (weighted_day_num / day_cov_val).quantize(Decimal("0.0001")) if day_cov_val > Decimal("0") else None
    port_1y_ret = (weighted_1y_num / ret_1y_cov_val).quantize(Decimal("0.0001")) if ret_1y_cov_val > Decimal("0") else None
    port_vol = (weighted_vol_num / vol_cov_val).quantize(Decimal("0.0001")) if vol_cov_val > Decimal("0") else None
    cov_weight_pct = ((ret_1y_cov_val / total_value) * Decimal("100")).quantize(Decimal("0.1")) if total_value > Decimal("0") else Decimal("0")

    spy = await fetch_benchmark_snapshot("SPY") if results else None
    benchmark_comp: Optional[BenchmarkComparison] = None
    if spy:
        spy_1y = Decimal(str(spy["return_1y_pct"])) if spy.get("return_1y_pct") is not None else None
        spy_vol = Decimal(str(spy["annualized_volatility_pct"])) if spy.get("annualized_volatility_pct") is not None else None
        excess_1y = (port_1y_ret - spy_1y) if (port_1y_ret is not None and spy_1y is not None) else None
        benchmark_comp = BenchmarkComparison(
            benchmark_symbol="SPY",
            benchmark_name=spy["name"],
            benchmark_return_1y_pct=spy_1y,
            portfolio_proforma_return_1y_pct=port_1y_ret,
            excess_return_1y_pct=excess_1y,
            benchmark_volatility_pct=spy_vol,
            portfolio_weighted_volatility_pct=port_vol,
            coverage_weight_pct=cov_weight_pct,
            methodology_note="Current-weights 1Y pro-forma return & standalone weighted volatility across holdings with live Yahoo history (not correlation-adjusted portfolio variance).",
        )

    # Explicit data limitations disclosure
    limitations: List[str] = []
    if unavailable_syms:
        limitations.append(
            f"Live market prices unavailable for {', '.join(unavailable_syms)}; valued using average cost basis fallback."
        )
    if stale_syms:
        limitations.append(
            f"Prices older than 24h or last refresh failed for {', '.join(stale_syms)}; click Refresh Prices to resync."
        )
    if manual_syms:
        limitations.append(
            f"{', '.join(manual_syms)} priced from manual entry rather than verified live exchange quotes."
        )
    if untracked_holding_syms:
        limitations.append(
            f"XIRR/TWR exclude balance-only holdings without logged transactions ({', '.join(untracked_holding_syms)})."
        )
    if results and xirr_rate is None:
        limitations.append(
            "XIRR/TWR require dated buy/sell transactions spanning at least 1 calendar day."
        )
    if benchmark_comp:
        limitations.append(benchmark_comp.methodology_note)

    # Downstream Financial Profile Alignment check (educational risk fit insights, non-prescriptive)
    prof_res = await db.execute(select(FinancialProfile).where(FinancialProfile.user_id == user_id))
    user_prof = prof_res.scalar_one_or_none()
    profile_alignment: Optional[ProfileAlignmentSummary] = None

    equity_pct = sum(
        (c.weight_pct for c in asset_class_exposures if c.asset_type in ("stock", "etf")),
        Decimal("0"),
    ).quantize(Decimal("0.1"))
    defensive_pct = sum(
        (c.weight_pct for c in asset_class_exposures if c.asset_type in ("bond", "cash", "mutual_fund")),
        Decimal("0"),
    ).quantize(Decimal("0.1"))

    if user_prof:
        align_insights: List[str] = []
        align_status = "aligned"
        tol = (user_prof.risk_tolerance or "MODERATE").upper()
        cap = (user_prof.risk_capacity or "MEDIUM").upper()
        hor = (user_prof.investment_horizon or "medium").lower()
        liq = (user_prof.liquidity_requirement or "moderate").lower()

        if results:
            if (tol == "CONSERVATIVE" or hor == "short") and equity_pct > Decimal("65"):
                align_status = "mismatch_warning"
                align_insights.append(
                    f"Equity exposure is {equity_pct}% while your profile indicates {tol} tolerance and '{hor}' timeframe."
                )
            if liq == "immediate" and equity_pct > Decimal("50"):
                align_status = "mismatch_warning"
                align_insights.append(
                    f"{equity_pct}% in market equities may face drawdown risk if cash is needed immediately."
                )
            if conc_dict["concentration_level"] == "highly_concentrated" and (cap == "LOW" or user_prof.experience_level == "beginner"):
                if align_status == "aligned":
                    align_status = "review_recommended"
                align_insights.append(
                    f"Single-position concentration (HHI {int(hhi_val)}) is elevated relative to your {cap} risk capacity."
                )
            if not align_insights:
                align_insights.append(
                    f"Portfolio equity/defensive mix ({equity_pct}% / {defensive_pct}%) aligns cleanly with your {tol} tolerance and {hor}-term horizon."
                )
        else:
            align_insights.append("Add holdings to evaluate alignment against your saved Financial Profile.")

        profile_alignment = ProfileAlignmentSummary(
            has_profile=True,
            alignment_status=align_status,
            risk_tolerance=tol,
            risk_capacity=cap,
            investment_horizon=hor,
            primary_goal=user_prof.primary_goal,
            liquidity_requirement=liq,
            equity_weight_pct=equity_pct,
            defensive_weight_pct=defensive_pct,
            insights=align_insights,
        )

    return PortfolioAnalyticsResponse(
        portfolio_id=portfolio.id,
        portfolio_name=portfolio.name,
        is_virtual=portfolio.is_virtual,
        base_currency=portfolio.base_currency,
        total_value=total_value,
        total_cost=total_cost,
        unrealized_gain_loss=unrealized_gl,
        unrealized_gain_loss_pct=unrealized_pct,
        realized_gain_loss=realized_gl,
        dividends_received=dividends_total,
        total_return=total_ret,
        total_return_pct=total_ret_pct,
        holdings_count=len(holdings_data),
        allocations=allocations,
        sector_exposures=sector_exposures,
        asset_class_exposures=asset_class_exposures,
        concentration=concentration,
        annualized_return_xirr=xirr_rate,
        twr_return=twr_rate,
        weighted_day_change_pct=weighted_day_chg,
        price_freshness=price_freshness,
        benchmark_comparison=benchmark_comp,
        profile_alignment=profile_alignment,
        data_limitations=limitations,
    )
