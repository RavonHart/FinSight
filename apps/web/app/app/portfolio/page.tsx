"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Briefcase,
  CheckCircle2,
  ChevronRight,
  Clock,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useAuth } from "@/components/auth-context";
import { AppShell } from "@/components/app-shell";
import {
  EmptyState,
  ErrorBanner,
  LoadingState,
  MetricCell,
  PageHeader,
  StatusBadge,
} from "@/components/ui/primitives";
import {
  Holding,
  Portfolio,
  PortfolioAnalytics,
  Transaction,
  createHolding,
  createPortfolio,
  deleteHolding,
  getPortfolioAnalytics,
  listHoldings,
  listPortfolios,
  listTransactions,
  recordTransaction,
  refreshPortfolioPrices,
} from "@/lib/portfolio";

export default function PortfolioPage() {
  const router = useRouter();
  const { user, isLoading: isAuthLoading } = useAuth();

  const [portfolios, setPortfolios] = useState<Portfolio[]>([]);
  const [selectedPortfolio, setSelectedPortfolio] = useState<Portfolio | null>(
    null
  );
  const [holdings, setHoldings] = useState<Holding[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [analytics, setAnalytics] = useState<PortfolioAnalytics | null>(null);
  const [refreshNotice, setRefreshNotice] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [showCreateModal, setShowCreateModal] = useState<boolean>(false);
  const [showAddHoldingModal, setShowAddHoldingModal] =
    useState<boolean>(false);
  const [showAddTxModal, setShowAddTxModal] = useState<boolean>(false);

  const [newPortfolioName, setNewPortfolioName] = useState("");
  const [isVirtual, setIsVirtual] = useState(true);

  const [holdingSymbol, setHoldingSymbol] = useState("AAPL");
  const [holdingQty, setHoldingQty] = useState("10");
  const [holdingCost, setHoldingCost] = useState("200");
  const [holdingPrice, setHoldingPrice] = useState("");
  const [holdingSector, setHoldingSector] = useState("");

  const [txSymbol, setTxSymbol] = useState("MSFT");
  const [txType, setTxType] = useState<
    "buy" | "sell" | "dividend" | "split" | "fee_adjustment"
  >("buy");
  const [txQty, setTxQty] = useState("5");
  const [txPrice, setTxPrice] = useState("410");
  const [txFees, setTxFees] = useState("0");

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  useEffect(() => {
    if (!isAuthLoading && !user) {
      router.push("/login");
      return;
    }

    if (user) {
      loadInitialData();
    }
  }, [user, isAuthLoading, router]);

  async function loadPortfolioDetails(portfolioId: string) {
    setIsRefreshing(true);
    try {
      const [hList, aData, txList] = await Promise.all([
        listHoldings(portfolioId),
        getPortfolioAnalytics(portfolioId),
        listTransactions(portfolioId).catch(() => []),
      ]);
      setHoldings(hList);
      setAnalytics(aData);
      setTransactions(txList);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Failed to load portfolio details"
      );
    } finally {
      setIsRefreshing(false);
    }
  }

  async function loadInitialData() {
    setIsLoading(true);
    setError(null);
    try {
      const pList = await listPortfolios();
      setPortfolios(pList);
      if (pList.length > 0) {
        setSelectedPortfolio(pList[0]);
        await loadPortfolioDetails(pList[0].id);
      }
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Failed to load portfolios"
      );
    } finally {
      setIsLoading(false);
    }
  }

  async function handleRefreshLivePrices() {
    if (!selectedPortfolio) return;
    setIsRefreshing(true);
    setError(null);
    setRefreshNotice(null);
    try {
      const res = await refreshPortfolioPrices(selectedPortfolio.id);
      await loadPortfolioDetails(selectedPortfolio.id);
      if (res.failed_count > 0) {
        setRefreshNotice(
          `Refreshed ${res.refreshed_count} quote(s); ${res.failed_count} failed (${Object.keys(res.symbols_failed).join(", ")}).`
        );
      } else {
        setRefreshNotice(
          `Synced ${res.refreshed_count} live quote(s) at ${new Date(
            res.as_of
          ).toLocaleTimeString()}.`
        );
      }
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Failed to refresh market prices"
      );
    } finally {
      setIsRefreshing(false);
    }
  }

  const handleSelectPortfolio = async (p: Portfolio) => {
    setSelectedPortfolio(p);
    await loadPortfolioDetails(p.id);
  };

  const handleCreatePortfolio = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPortfolioName.trim()) return;

    setIsSubmitting(true);
    setError(null);
    try {
      const created = await createPortfolio({
        name: newPortfolioName.trim(),
        portfolio_type: isVirtual ? "virtual" : "manual",
        is_virtual: isVirtual,
      });
      setPortfolios((prev) => [created, ...prev]);
      setSelectedPortfolio(created);
      setShowCreateModal(false);
      setNewPortfolioName("");
      await loadPortfolioDetails(created.id);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Failed to create portfolio"
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAddHolding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPortfolio) return;

    setIsSubmitting(true);
    setError(null);
    try {
      await createHolding(selectedPortfolio.id, {
        symbol: holdingSymbol.trim().toUpperCase(),
        quantity: parseFloat(holdingQty) || 1,
        average_cost: parseFloat(holdingCost) || 0,
        current_price: holdingPrice.trim()
          ? parseFloat(holdingPrice)
          : undefined,
        sector: holdingSector.trim() || undefined,
      });
      setShowAddHoldingModal(false);
      setHoldingPrice("");
      setHoldingSector("");
      await loadPortfolioDetails(selectedPortfolio.id);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to add holding");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteHolding = async (holdingId: string) => {
    if (!selectedPortfolio) return;
    try {
      await deleteHolding(selectedPortfolio.id, holdingId);
      await loadPortfolioDetails(selectedPortfolio.id);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Failed to delete holding"
      );
    }
  };

  const handleRecordTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPortfolio) return;

    setIsSubmitting(true);
    setError(null);
    try {
      const idempotencyKey = `tx-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 9)}`;
      await recordTransaction(selectedPortfolio.id, {
        symbol: txSymbol.trim().toUpperCase(),
        transaction_type: txType,
        quantity: parseFloat(txQty) || 1,
        price: parseFloat(txPrice) || 0,
        fees: parseFloat(txFees) || 0,
        idempotency_key: idempotencyKey,
      });
      setShowAddTxModal(false);
      setTxFees("0");
      await loadPortfolioDetails(selectedPortfolio.id);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Failed to record transaction"
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLoadVirtualStarterKit = async () => {
    setIsSubmitting(true);
    setError(null);
    try {
      const created = await createPortfolio({
        name: "Balanced Core Portfolio",
        portfolio_type: "virtual",
        is_virtual: true,
      });

      await Promise.all([
        createHolding(created.id, {
          symbol: "VTI",
          quantity: 25,
          average_cost: 290,
          sector: "Broad Market ETF",
        }),
        createHolding(created.id, {
          symbol: "AAPL",
          quantity: 15,
          average_cost: 245,
          sector: "Technology",
        }),
        createHolding(created.id, {
          symbol: "MSFT",
          quantity: 10,
          average_cost: 420,
          sector: "Technology",
        }),
        createHolding(created.id, {
          symbol: "JNJ",
          quantity: 15,
          average_cost: 155,
          sector: "Healthcare",
        }),
        createHolding(created.id, {
          symbol: "BND",
          quantity: 40,
          average_cost: 72,
          sector: "Fixed Income",
        }),
      ]);

      setPortfolios((prev) => [created, ...prev]);
      setSelectedPortfolio(created);
      await loadPortfolioDetails(created.id);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to create starter portfolio"
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isAuthLoading || isLoading) {
    return (
      <AppShell>
        <LoadingState message="Loading portfolio ledger and live quotes..." />
      </AppShell>
    );
  }

  const totalValue = analytics ? Number(analytics.total_value) : 0;
  const totalCost = analytics ? Number(analytics.total_cost) : 0;
  const gainLoss = analytics ? Number(analytics.unrealized_gain_loss) : 0;
  const gainLossPct = analytics?.unrealized_gain_loss_pct
    ? Number(analytics.unrealized_gain_loss_pct) * 100
    : 0;
  const totRet =
    analytics?.total_return != null ? Number(analytics.total_return) : gainLoss;
  const totRetPct =
    analytics?.total_return_pct != null
      ? Number(analytics.total_return_pct) * 100
      : gainLossPct;

  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          title="Portfolio Analysis"
          description="Exact Decimal valuations, weighted-average cost basis, realized and unrealized P&L, XIRR, concentration, and profile suitability."
          meta={
            analytics?.price_freshness ? (
              <StatusBadge
                tone={
                  analytics.price_freshness.overall_status === "live"
                    ? "positive"
                    : analytics.price_freshness.overall_status === "cached"
                      ? "brand"
                      : analytics.price_freshness.overall_status === "manual"
                        ? "neutral"
                        : "warning"
                }
              >
                Prices:{" "}
                {analytics.price_freshness.overall_status.replace(/_/g, " ")}
              </StatusBadge>
            ) : undefined
          }
          actions={
            <>
              <button
                type="button"
                onClick={() => setShowCreateModal(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-brand hover:bg-brand-hover text-white text-xs font-semibold transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>New Portfolio</span>
              </button>

              {selectedPortfolio && (
                <>
                  <button
                    type="button"
                    onClick={() => setShowAddTxModal(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-hairline bg-surface hover:bg-subtle text-ink-primary text-xs font-semibold transition-colors"
                  >
                    <Sliders className="h-3.5 w-3.5" />
                    <span>Log Transaction</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleRefreshLivePrices}
                    disabled={isRefreshing}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-hairline bg-surface hover:bg-subtle text-ink-secondary hover:text-ink-primary text-xs font-semibold transition-colors"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${
                        isRefreshing ? "animate-spin text-brand-ink" : ""
                      }`}
                    />
                    <span>Refresh Quotes</span>
                  </button>
                </>
              )}
            </>
          }
        />

        {error && <ErrorBanner message={error} onRetry={loadInitialData} />}

        {/* Portfolio Switcher Tabs */}
        {portfolios.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {portfolios.map((p) => {
              const active = selectedPortfolio?.id === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleSelectPortfolio(p)}
                  className={`whitespace-nowrap px-3.5 py-2 rounded-lg border text-xs font-semibold transition-colors ${
                    active
                      ? "bg-brand text-white border-brand"
                      : "bg-surface border-hairline text-ink-secondary hover:text-ink-primary hover:bg-subtle"
                  }`}
                >
                  {p.name}
                  {p.is_virtual ? " (Sandbox)" : ""}
                </button>
              );
            })}
          </div>
        )}

        {/* Refresh Notice */}
        {refreshNotice && (
          <div className="rounded-xl border border-positive/30 bg-positive-tint px-4 py-3 text-xs text-positive flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{refreshNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setRefreshNotice(null)}
              className="font-semibold underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {portfolios.length === 0 ? (
          <EmptyState
            icon={Briefcase}
            title="No portfolios yet"
            description="Create a virtual sandbox or manual portfolio to calculate exact cost basis, XIRR, TWR, benchmark comparison, and risk alignment."
            action={
              <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(true)}
                  className="px-4 py-2.5 rounded-lg bg-brand hover:bg-brand-hover text-white text-xs font-semibold transition-colors"
                >
                  Create Portfolio
                </button>
                <button
                  type="button"
                  onClick={handleLoadVirtualStarterKit}
                  disabled={isSubmitting}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-hairline bg-subtle hover:border-hairline-strong text-ink-primary text-xs font-semibold transition-colors"
                >
                  <Sparkles className="h-3.5 w-3.5 text-brand-ink" />
                  <span>Load Balanced Starter Portfolio</span>
                </button>
              </div>
            }
          />
        ) : (
          <div className="space-y-6">
            {/* Quote Freshness Bar */}
            {analytics?.price_freshness && (
              <div className="rounded-xl border border-hairline bg-surface px-5 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-2 text-xs">
                <span className="text-ink-secondary font-mono tabular-nums">
                  {analytics.price_freshness.live_count} live &middot;{" "}
                  {analytics.price_freshness.cached_count} cached &middot;{" "}
                  {analytics.price_freshness.stale_count} stale &middot;{" "}
                  {analytics.price_freshness.manual_count} manual &middot;{" "}
                  {analytics.price_freshness.unavailable_count} unavailable
                </span>
                <span className="inline-flex items-center gap-1.5 text-ink-muted font-mono tabular-nums">
                  <Clock className="h-3.5 w-3.5" />
                  <span>
                    Last Sync:{" "}
                    {analytics.price_freshness.last_refreshed_at
                      ? new Date(
                          analytics.price_freshness.last_refreshed_at
                        ).toLocaleString()
                      : "Not synced"}
                  </span>
                </span>
              </div>
            )}

            {/* Unified KPI Strip */}
            <div className="rounded-xl border border-hairline bg-surface shadow-card overflow-hidden grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-hairline">
              <MetricCell
                label="Total Valuation"
                value={`$${totalValue.toLocaleString(undefined, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}`}
                sublabel={
                  analytics?.weighted_day_change_pct != null
                    ? `${holdings.length} positions · ${
                        Number(analytics.weighted_day_change_pct) >= 0
                          ? "+"
                          : ""
                      }${(
                        Number(analytics.weighted_day_change_pct) * 100
                      ).toFixed(2)}% 1D`
                    : `${holdings.length} position${
                        holdings.length === 1 ? "" : "s"
                      }`
                }
              />

              <MetricCell
                label="Cost Basis & Income"
                value={`$${totalCost.toLocaleString(undefined, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}`}
                sublabel={`Realized: $${Number(
                  analytics?.realized_gain_loss || 0
                ).toFixed(2)} · Divs: $${Number(
                  analytics?.dividends_received || 0
                ).toFixed(2)}`}
              />

              <MetricCell
                label="Total Return (Unrl + Rlz + Div)"
                value={`${totRet >= 0 ? "+" : ""}$${totRet.toLocaleString(
                  undefined,
                  {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  }
                )}`}
                sublabel={`${totRet >= 0 ? "+" : ""}${totRetPct.toFixed(2)}%${
                  analytics?.annualized_return_xirr != null
                    ? ` · XIRR ${(
                        Number(analytics.annualized_return_xirr) * 100
                      ).toFixed(1)}%`
                    : ""
                }${
                  analytics?.twr_return != null
                    ? ` · TWR ${(Number(analytics.twr_return) * 100).toFixed(
                        1
                      )}%`
                    : ""
                }`}
                tone={totRet >= 0 ? "positive" : "danger"}
              />

              <MetricCell
                label="Concentration & Balance"
                value={
                  analytics?.concentration.concentration_level
                    ? analytics.concentration.concentration_level
                        .replace(/_/g, " ")
                        .replace(/\b\w/g, (c) => c.toUpperCase())
                    : "Diversified"
                }
                sublabel={`HHI: ${
                  analytics ? Math.round(Number(analytics.concentration.hhi)) : 0
                } · Top 1: ${
                  analytics
                    ? (Number(analytics.concentration.top_1_weight) * 100).toFixed(
                        1
                      )
                    : 0
                }%`}
                tone="brand"
              />
            </div>

            {/* 1Y Pro-Forma Benchmark Comparison */}
            {analytics?.benchmark_comparison && (
              <section className="rounded-xl border border-hairline bg-surface shadow-card overflow-hidden">
                <div className="px-5 py-4 border-b border-hairline flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-ink-primary">
                      1Y Pro-Forma Benchmark Comparison vs{" "}
                      {analytics.benchmark_comparison.benchmark_symbol} (S&amp;P
                      500)
                    </h2>
                    <p className="text-xs text-ink-muted mt-0.5 max-w-[70ch]">
                      {analytics.benchmark_comparison.methodology_note}
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-hairline">
                  <MetricCell
                    label="Portfolio 1Y (Pro-Forma)"
                    value={
                      analytics.benchmark_comparison
                        .portfolio_proforma_return_1y_pct != null
                        ? `${(
                            Number(
                              analytics.benchmark_comparison
                                .portfolio_proforma_return_1y_pct
                            ) * 100
                          ).toFixed(2)}%`
                        : "N/A"
                    }
                    tone={
                      Number(
                        analytics.benchmark_comparison
                          .portfolio_proforma_return_1y_pct || 0
                      ) >= 0
                        ? "positive"
                        : "danger"
                    }
                  />
                  <MetricCell
                    label="SPY 1Y Return"
                    value={
                      analytics.benchmark_comparison.benchmark_return_1y_pct !=
                      null
                        ? `${(
                            Number(
                              analytics.benchmark_comparison
                                .benchmark_return_1y_pct
                            ) * 100
                          ).toFixed(2)}%`
                        : "N/A"
                    }
                  />
                  <MetricCell
                    label="Excess vs SPY"
                    value={
                      analytics.benchmark_comparison.excess_return_1y_pct !=
                      null
                        ? `${
                            Number(
                              analytics.benchmark_comparison
                                .excess_return_1y_pct
                            ) >= 0
                              ? "+"
                              : ""
                          }${(
                            Number(
                              analytics.benchmark_comparison
                                .excess_return_1y_pct
                            ) * 100
                          ).toFixed(2)}%`
                        : "N/A"
                    }
                    tone={
                      Number(
                        analytics.benchmark_comparison.excess_return_1y_pct || 0
                      ) >= 0
                        ? "positive"
                        : "danger"
                    }
                  />
                  <MetricCell
                    label="Volatility (Port / SPY)"
                    value={`${
                      analytics.benchmark_comparison
                        .portfolio_weighted_volatility_pct != null
                        ? `${(
                            Number(
                              analytics.benchmark_comparison
                                .portfolio_weighted_volatility_pct
                            ) * 100
                          ).toFixed(1)}%`
                        : "N/A"
                    } / ${
                      analytics.benchmark_comparison.benchmark_volatility_pct !=
                      null
                        ? `${(
                            Number(
                              analytics.benchmark_comparison
                                .benchmark_volatility_pct
                            ) * 100
                          ).toFixed(1)}%`
                        : "N/A"
                    }`}
                  />
                </div>
              </section>
            )}

            {/* Financial Profile Alignment Banner */}
            {analytics?.profile_alignment && (
              <div
                className={`rounded-xl border p-5 space-y-2.5 ${
                  analytics.profile_alignment.alignment_status === "aligned"
                    ? "border-positive/30 bg-positive-tint"
                    : analytics.profile_alignment.alignment_status ===
                        "mismatch_warning"
                      ? "border-danger/30 bg-danger-tint"
                      : analytics.profile_alignment.alignment_status ===
                          "review_recommended"
                        ? "border-warning/30 bg-warning-tint"
                        : "border-hairline bg-surface"
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    {analytics.profile_alignment.alignment_status ===
                    "aligned" ? (
                      <ShieldCheck className="h-5 w-5 text-positive shrink-0" />
                    ) : analytics.profile_alignment.alignment_status ===
                      "no_profile" ? (
                      <Sliders className="h-5 w-5 text-ink-muted shrink-0" />
                    ) : (
                      <ShieldAlert
                        className={`h-5 w-5 shrink-0 ${
                          analytics.profile_alignment.alignment_status ===
                          "mismatch_warning"
                            ? "text-danger"
                            : "text-warning"
                        }`}
                      />
                    )}
                    <div>
                      <h2 className="text-sm font-bold text-ink-primary capitalize">
                        Profile Suitability:{" "}
                        {analytics.profile_alignment.alignment_status.replace(
                          /_/g,
                          " "
                        )}
                      </h2>
                      {analytics.profile_alignment.has_profile && (
                        <p className="text-xs text-ink-secondary">
                          Tolerance: {analytics.profile_alignment.risk_tolerance}{" "}
                          &middot; Capacity:{" "}
                          {analytics.profile_alignment.risk_capacity} &middot;
                          Equity{" "}
                          {Number(
                            analytics.profile_alignment.equity_weight_pct
                          ).toFixed(0)}
                          % / Defensive{" "}
                          {Number(
                            analytics.profile_alignment.defensive_weight_pct
                          ).toFixed(0)}
                          %
                        </p>
                      )}
                    </div>
                  </div>
                  <Link
                    href={
                      analytics.profile_alignment.has_profile
                        ? "/app/profile"
                        : "/app/onboarding"
                    }
                    className="inline-flex items-center gap-1 text-xs font-semibold text-brand-ink hover:underline"
                  >
                    <span>
                      {analytics.profile_alignment.has_profile
                        ? "Review Profile"
                        : "Complete Profile"}
                    </span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Link>
                </div>

                {analytics.profile_alignment.insights &&
                  analytics.profile_alignment.insights.length > 0 && (
                    <ul className="list-disc pl-6 space-y-1 text-xs text-ink-primary">
                      {analytics.profile_alignment.insights.map((note, idx) => (
                        <li key={idx}>{note}</li>
                      ))}
                    </ul>
                  )}
              </div>
            )}

            {/* Data Limitations */}
            {analytics?.data_limitations &&
              analytics.data_limitations.length > 0 && (
                <div className="rounded-xl border border-warning/30 bg-warning-tint p-4 space-y-1.5 text-xs">
                  <div className="font-bold text-warning flex items-center gap-2">
                    <ShieldAlert className="h-4 w-4 shrink-0" />
                    <span>Methodological Notes &amp; Limitations</span>
                  </div>
                  <ul className="list-disc pl-6 space-y-1 text-ink-primary">
                    {analytics.data_limitations.map((msg, i) => (
                      <li key={i}>{msg}</li>
                    ))}
                  </ul>
                </div>
              )}

            {/* Asset Allocation & Sector Exposure Bars */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <section className="rounded-xl border border-hairline bg-surface p-6 shadow-card space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-ink-primary">
                    Asset Allocation Weights
                  </h2>
                  <span className="text-xs font-mono text-ink-muted">100%</span>
                </div>

                {analytics && analytics.allocations.length > 0 ? (
                  <div className="space-y-3">
                    {analytics.allocations.map((a, idx) => {
                      const pct = Number(a.weight_pct);
                      return (
                        <div key={idx} className="space-y-1">
                          <div className="flex justify-between text-xs gap-2">
                            <span className="font-semibold text-ink-primary truncate">
                              {a.symbol}{" "}
                              <span className="font-normal text-ink-muted">
                                ({a.name})
                              </span>
                            </span>
                            <span className="font-mono tabular-nums font-semibold text-positive shrink-0">
                              {pct.toFixed(1)}%
                            </span>
                          </div>
                          <div className="h-2 w-full bg-subtle rounded-full overflow-hidden">
                            <div
                              className="h-full bg-positive rounded-full transition-all duration-300"
                              style={{
                                width: `${Math.min(100, Math.max(2, pct))}%`,
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-ink-muted py-6 text-center">
                    Add positions to view asset allocations.
                  </p>
                )}
              </section>

              <section className="rounded-xl border border-hairline bg-surface p-6 shadow-card space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-ink-primary">
                    Sector Exposures
                  </h2>
                  <span className="text-xs font-mono text-ink-muted">
                    Weighted
                  </span>
                </div>

                {analytics && analytics.sector_exposures.length > 0 ? (
                  <div className="space-y-3">
                    {analytics.sector_exposures.map((s, idx) => {
                      const pct = Number(s.weight_pct);
                      return (
                        <div key={idx} className="space-y-1">
                          <div className="flex justify-between text-xs gap-2">
                            <span className="font-medium text-ink-primary truncate">
                              {s.sector}
                            </span>
                            <span className="font-mono tabular-nums font-semibold text-brand-ink shrink-0">
                              {pct.toFixed(1)}%
                            </span>
                          </div>
                          <div className="h-2 w-full bg-subtle rounded-full overflow-hidden">
                            <div
                              className="h-full bg-brand rounded-full transition-all duration-300"
                              style={{
                                width: `${Math.min(100, Math.max(2, pct))}%`,
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-ink-muted py-6 text-center">
                    No sector exposures computed yet.
                  </p>
                )}
              </section>
            </div>

            {/* Holdings Table */}
            <section className="rounded-xl border border-hairline bg-surface shadow-card overflow-hidden">
              <div className="px-5 py-4 border-b border-hairline flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-ink-primary">
                    Portfolio Holdings
                  </h2>
                  <p className="text-xs text-ink-muted mt-0.5">
                    Pure Python Decimal ledger valuation with live quote status
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAddHoldingModal(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-brand hover:bg-brand-hover text-white text-xs font-semibold transition-colors self-start sm:self-auto"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Position</span>
                </button>
              </div>

              {holdings.length === 0 ? (
                <div className="p-10 text-center text-xs text-ink-muted">
                  No positions yet. Click &ldquo;Add Position&rdquo; to add a
                  holding.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-subtle text-ink-secondary border-b border-hairline">
                      <tr>
                        <th className="py-3 px-4 font-semibold">Asset</th>
                        <th className="py-3 px-4 font-semibold">Sector</th>
                        <th className="py-3 px-4 text-right font-semibold">
                          Shares
                        </th>
                        <th className="py-3 px-4 text-right font-semibold">
                          Avg Cost
                        </th>
                        <th className="py-3 px-4 text-right font-semibold">
                          Quote
                        </th>
                        <th className="py-3 px-4 text-right font-semibold">
                          Market Value
                        </th>
                        <th className="py-3 px-4 text-right font-semibold">
                          Unrealized P&amp;L
                        </th>
                        <th className="py-3 px-4 text-center font-semibold">
                          Remove
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline">
                      {holdings.map((h) => {
                        const val = h.current_value
                          ? Number(h.current_value)
                          : 0;
                        const gain = h.unrealized_gain_loss
                          ? Number(h.unrealized_gain_loss)
                          : 0;
                        const gainPct = h.unrealized_gain_loss_pct
                          ? Number(h.unrealized_gain_loss_pct) * 100
                          : 0;
                        const priceTone =
                          h.price_status === "live"
                            ? "positive"
                            : h.price_status === "cached"
                              ? "brand"
                              : h.price_status === "manual"
                                ? "neutral"
                                : "warning";

                        return (
                          <tr
                            key={h.id}
                            className="hover:bg-subtle/60 transition-colors"
                          >
                            <td className="py-3.5 px-4">
                              <div className="font-mono font-bold text-ink-primary">
                                {h.symbol}
                              </div>
                              <div className="text-xs text-ink-muted">
                                {h.name}
                              </div>
                            </td>
                            <td className="py-3.5 px-4">
                              <StatusBadge>
                                {h.sector || h.asset_type}
                              </StatusBadge>
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono tabular-nums text-ink-primary">
                              {Number(h.quantity).toLocaleString()}
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono tabular-nums text-ink-muted">
                              ${Number(h.average_cost).toFixed(2)}
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                              <div className="font-semibold text-ink-primary">
                                $
                                {h.current_price
                                  ? Number(h.current_price).toFixed(2)
                                  : "---"}
                              </div>
                              <div className="flex items-center justify-end gap-1.5 mt-1 font-sans">
                                <StatusBadge tone={priceTone}>
                                  {h.price_status || "manual"}
                                </StatusBadge>
                                {h.day_change_pct != null && (
                                  <span
                                    className={`text-xs font-mono tabular-nums font-semibold ${
                                      Number(h.day_change_pct) >= 0
                                        ? "text-positive"
                                        : "text-danger"
                                    }`}
                                  >
                                    {Number(h.day_change_pct) >= 0 ? "+" : ""}
                                    {(
                                      Number(h.day_change_pct) * 100
                                    ).toFixed(1)}
                                    %
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono tabular-nums font-bold text-ink-primary">
                              $
                              {val.toLocaleString(undefined, {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold">
                              <span
                                className={
                                  gain >= 0 ? "text-positive" : "text-danger"
                                }
                              >
                                {h.current_price
                                  ? `${gain >= 0 ? "+" : ""}$${gain.toFixed(
                                      2
                                    )} (${
                                      gain >= 0 ? "+" : ""
                                    }${gainPct.toFixed(1)}%)`
                                  : "N/A"}
                              </span>
                            </td>
                            <td className="py-3.5 px-4 text-center">
                              <button
                                type="button"
                                onClick={() => handleDeleteHolding(h.id)}
                                aria-label={`Remove ${h.symbol}`}
                                className="p-1.5 rounded-lg text-ink-muted hover:text-danger hover:bg-danger-tint transition-colors"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Transaction Ledger */}
            {transactions.length > 0 && (
              <section className="rounded-xl border border-hairline bg-surface shadow-card overflow-hidden">
                <div className="px-5 py-4 border-b border-hairline flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-ink-primary">
                      Recent Transaction Ledger
                    </h2>
                    <p className="text-xs text-ink-muted mt-0.5">
                      Immutable buys, sells, dividends, splits, and fees used for
                      Realized P&amp;L, TWR, and XIRR
                    </p>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-ink-muted">
                    {transactions.length} entries
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-subtle text-ink-secondary border-b border-hairline">
                      <tr>
                        <th className="py-3 px-4 font-semibold">Date</th>
                        <th className="py-3 px-4 font-semibold">Ticker</th>
                        <th className="py-3 px-4 font-semibold">Type</th>
                        <th className="py-3 px-4 text-right font-semibold">
                          Qty / Ratio
                        </th>
                        <th className="py-3 px-4 text-right font-semibold">
                          Unit Price
                        </th>
                        <th className="py-3 px-4 text-right font-semibold">
                          Fees
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline font-mono tabular-nums">
                      {transactions.slice(0, 12).map((tx) => (
                        <tr key={tx.id} className="hover:bg-subtle/60">
                          <td className="py-3 px-4 text-ink-muted">
                            {new Date(tx.transaction_date).toLocaleDateString()}
                          </td>
                          <td className="py-3 px-4 font-bold text-ink-primary">
                            {tx.symbol}
                          </td>
                          <td className="py-3 px-4 uppercase text-ink-secondary">
                            {tx.transaction_type}
                          </td>
                          <td className="py-3 px-4 text-right text-ink-primary">
                            {Number(tx.quantity).toLocaleString()}
                          </td>
                          <td className="py-3 px-4 text-right text-ink-primary">
                            ${Number(tx.price).toFixed(2)}
                          </td>
                          <td className="py-3 px-4 text-right text-ink-muted">
                            ${Number(tx.fees).toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </div>
        )}
      </div>

      {/* Modal: Create Portfolio */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Create portfolio"
        >
          <div className="bg-surface border border-hairline rounded-xl p-6 max-w-md w-full shadow-popover space-y-4">
            <h2 className="text-base font-bold text-ink-primary">
              Create New Portfolio
            </h2>
            <form onSubmit={handleCreatePortfolio} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="port-name"
                  className="text-xs font-semibold text-ink-secondary block"
                >
                  Portfolio Name
                </label>
                <input
                  id="port-name"
                  type="text"
                  required
                  placeholder="e.g. Core Equity Growth"
                  value={newPortfolioName}
                  onChange={(e) => setNewPortfolioName(e.target.value)}
                  className="w-full px-3 py-2 bg-subtle border border-hairline rounded-lg text-ink-primary text-xs placeholder:text-ink-muted focus:outline-none focus:border-brand"
                />
              </div>

              <div className="flex items-center gap-2.5">
                <input
                  type="checkbox"
                  id="isVirtual"
                  checked={isVirtual}
                  onChange={(e) => setIsVirtual(e.target.checked)}
                  className="rounded border-hairline accent-brand"
                />
                <label htmlFor="isVirtual" className="text-xs text-ink-secondary">
                  Virtual sandbox portfolio
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-lg border border-hairline text-xs font-semibold text-ink-secondary hover:bg-subtle"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 rounded-lg bg-brand hover:bg-brand-hover text-white text-xs font-semibold"
                >
                  {isSubmitting ? "Creating..." : "Create Portfolio"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Add Position */}
      {showAddHoldingModal && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Add position"
        >
          <div className="bg-surface border border-hairline rounded-xl p-6 max-w-md w-full shadow-popover space-y-4">
            <h2 className="text-base font-bold text-ink-primary">
              Add Position
            </h2>
            <form onSubmit={handleAddHolding} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="hold-sym"
                    className="text-xs font-semibold text-ink-secondary block mb-1"
                  >
                    Ticker
                  </label>
                  <input
                    id="hold-sym"
                    type="text"
                    required
                    value={holdingSymbol}
                    onChange={(e) => setHoldingSymbol(e.target.value)}
                    className="w-full px-3 py-2 bg-subtle border border-hairline rounded-lg text-ink-primary text-xs font-mono uppercase focus:outline-none focus:border-brand"
                  />
                </div>
                <div>
                  <label
                    htmlFor="hold-sector"
                    className="text-xs font-semibold text-ink-secondary block mb-1"
                  >
                    Sector (optional)
                  </label>
                  <input
                    id="hold-sector"
                    type="text"
                    placeholder="Technology"
                    value={holdingSector}
                    onChange={(e) => setHoldingSector(e.target.value)}
                    className="w-full px-3 py-2 bg-subtle border border-hairline rounded-lg text-ink-primary text-xs placeholder:text-ink-muted focus:outline-none focus:border-brand"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label
                    htmlFor="hold-qty"
                    className="text-xs font-semibold text-ink-secondary block mb-1"
                  >
                    Shares
                  </label>
                  <input
                    id="hold-qty"
                    type="number"
                    step="any"
                    required
                    value={holdingQty}
                    onChange={(e) => setHoldingQty(e.target.value)}
                    className="w-full px-3 py-2 bg-subtle border border-hairline rounded-lg text-ink-primary text-xs font-mono focus:outline-none focus:border-brand"
                  />
                </div>
                <div>
                  <label
                    htmlFor="hold-cost"
                    className="text-xs font-semibold text-ink-secondary block mb-1"
                  >
                    Avg Cost ($)
                  </label>
                  <input
                    id="hold-cost"
                    type="number"
                    step="any"
                    required
                    value={holdingCost}
                    onChange={(e) => setHoldingCost(e.target.value)}
                    className="w-full px-3 py-2 bg-subtle border border-hairline rounded-lg text-ink-primary text-xs font-mono focus:outline-none focus:border-brand"
                  />
                </div>
                <div>
                  <label
                    htmlFor="hold-price"
                    className="text-xs font-semibold text-ink-secondary block mb-1"
                  >
                    Price (opt.)
                  </label>
                  <input
                    id="hold-price"
                    type="number"
                    step="any"
                    placeholder="Live quote"
                    value={holdingPrice}
                    onChange={(e) => setHoldingPrice(e.target.value)}
                    className="w-full px-3 py-2 bg-subtle border border-hairline rounded-lg text-ink-primary text-xs font-mono placeholder:text-ink-muted focus:outline-none focus:border-brand"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddHoldingModal(false)}
                  className="px-4 py-2 rounded-lg border border-hairline text-xs font-semibold text-ink-secondary hover:bg-subtle"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 rounded-lg bg-brand hover:bg-brand-hover text-white text-xs font-semibold"
                >
                  {isSubmitting ? "Adding..." : "Add Position"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Log Transaction */}
      {showAddTxModal && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Log transaction"
        >
          <div className="bg-surface border border-hairline rounded-xl p-6 max-w-md w-full shadow-popover space-y-4">
            <h2 className="text-base font-bold text-ink-primary">
              Log Transaction
            </h2>
            <form onSubmit={handleRecordTransaction} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="tx-sym"
                    className="text-xs font-semibold text-ink-secondary block mb-1"
                  >
                    Ticker
                  </label>
                  <input
                    id="tx-sym"
                    type="text"
                    required
                    value={txSymbol}
                    onChange={(e) => setTxSymbol(e.target.value)}
                    className="w-full px-3 py-2 bg-subtle border border-hairline rounded-lg text-ink-primary text-xs font-mono uppercase focus:outline-none focus:border-brand"
                  />
                </div>
                <div>
                  <label
                    htmlFor="tx-type"
                    className="text-xs font-semibold text-ink-secondary block mb-1"
                  >
                    Type
                  </label>
                  <select
                    id="tx-type"
                    value={txType}
                    onChange={(e) =>
                      setTxType(
                        e.target.value as
                          | "buy"
                          | "sell"
                          | "dividend"
                          | "split"
                          | "fee_adjustment"
                      )
                    }
                    className="w-full px-3 py-2 bg-subtle border border-hairline rounded-lg text-ink-primary text-xs focus:outline-none focus:border-brand"
                  >
                    <option value="buy">Buy</option>
                    <option value="sell">Sell</option>
                    <option value="dividend">Dividend</option>
                    <option value="split">Split</option>
                    <option value="fee_adjustment">Fee Adjustment</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label
                    htmlFor="tx-qty"
                    className="text-xs font-semibold text-ink-secondary block mb-1"
                  >
                    Quantity
                  </label>
                  <input
                    id="tx-qty"
                    type="number"
                    step="any"
                    required
                    value={txQty}
                    onChange={(e) => setTxQty(e.target.value)}
                    className="w-full px-3 py-2 bg-subtle border border-hairline rounded-lg text-ink-primary text-xs font-mono focus:outline-none focus:border-brand"
                  />
                </div>
                <div>
                  <label
                    htmlFor="tx-price"
                    className="text-xs font-semibold text-ink-secondary block mb-1"
                  >
                    Unit Price ($)
                  </label>
                  <input
                    id="tx-price"
                    type="number"
                    step="any"
                    required
                    value={txPrice}
                    onChange={(e) => setTxPrice(e.target.value)}
                    className="w-full px-3 py-2 bg-subtle border border-hairline rounded-lg text-ink-primary text-xs font-mono focus:outline-none focus:border-brand"
                  />
                </div>
                <div>
                  <label
                    htmlFor="tx-fees"
                    className="text-xs font-semibold text-ink-secondary block mb-1"
                  >
                    Fees ($)
                  </label>
                  <input
                    id="tx-fees"
                    type="number"
                    step="any"
                    value={txFees}
                    onChange={(e) => setTxFees(e.target.value)}
                    className="w-full px-3 py-2 bg-subtle border border-hairline rounded-lg text-ink-primary text-xs font-mono focus:outline-none focus:border-brand"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddTxModal(false)}
                  className="px-4 py-2 rounded-lg border border-hairline text-xs font-semibold text-ink-secondary hover:bg-subtle"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 rounded-lg bg-brand hover:bg-brand-hover text-white text-xs font-semibold"
                >
                  {isSubmitting ? "Saving..." : "Record Transaction"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
