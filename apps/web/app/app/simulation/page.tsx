"use client";

import React, { useEffect, useId, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Briefcase,
  Calendar,
  DollarSign,
  FileSpreadsheet,
  History,
  Info,
  Percent,
  Play,
  RotateCcw,
  Sliders,
} from "lucide-react";
import { useAuth } from "@/components/auth-context";
import { AppShell } from "@/components/app-shell";
import {
  ErrorBanner,
  LoadingState,
  PageHeader,
  StatusBadge,
} from "@/components/ui/primitives";
import {
  Portfolio,
  getPortfolioAnalytics,
  listPortfolios,
} from "@/lib/portfolio";
import { getProfile } from "@/lib/profile";
import {
  SimulationRequest,
  SimulationResultJson,
  SimulationRun,
  createSimulation,
  listSimulations,
} from "@/lib/simulation";

export default function SimulationPage() {
  const router = useRouter();
  const { user, isLoading: authLoading } = useAuth();

  const [portfolios, setPortfolios] = useState<Portfolio[]>([]);
  const [selectedPortfolioId, setSelectedPortfolioId] = useState<string>("");
  const [initialCapital, setInitialCapital] = useState<number>(10000);
  const [monthlyContribution, setMonthlyContribution] = useState<number>(500);
  const [durationYears, setDurationYears] = useState<number>(20);
  const [annualReturnPct, setAnnualReturnPct] = useState<number>(7.0);
  const [annualInflationPct, setAnnualInflationPct] = useState<number>(2.5);
  const [annualFeePct, setAnnualFeePct] = useState<number>(0.25);
  const [annualWithdrawal, setAnnualWithdrawal] = useState<number>(0);

  const [isSimulating, setIsSimulating] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [currentRun, setCurrentRun] = useState<SimulationRun | null>(null);
  const [recentRuns, setRecentRuns] = useState<SimulationRun[]>([]);
  const [profileSeeded, setProfileSeeded] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<"base" | "bear" | "bull">("base");
  const [hoveredYear, setHoveredYear] = useState<number | null>(null);

  useEffect(() => {
    if (!authLoading && !user) {
      router.push("/login");
    }
  }, [user, authLoading, router]);

  useEffect(() => {
    if (!user) return;
    async function loadInitialData() {
      try {
        const [ports, runs, prof] = await Promise.all([
          listPortfolios().catch(() => []),
          listSimulations().catch(() => []),
          getProfile().catch(() => null),
        ]);
        setPortfolios(ports);
        setRecentRuns(runs);
        if (runs.length > 0) {
          setCurrentRun(runs[0]);
        }
        if (prof) {
          const cap = Number(prof.investable_capital);
          const contrib = Number(prof.monthly_contribution);
          if (!Number.isNaN(cap) && cap > 0) setInitialCapital(cap);
          if (!Number.isNaN(contrib) && contrib >= 0)
            setMonthlyContribution(contrib);
          if (prof.investment_horizon === "short") setDurationYears(3);
          else if (prof.investment_horizon === "medium") setDurationYears(7);
          else if (prof.investment_horizon === "long") setDurationYears(20);
          setProfileSeeded(true);
        }
      } catch (err) {
        console.error("Failed to load initial simulation data:", err);
      }
    }
    loadInitialData();
  }, [user]);

  const handlePortfolioSelect = async (portId: string) => {
    setSelectedPortfolioId(portId);
    if (!portId) return;

    try {
      const analytics = await getPortfolioAnalytics(portId);
      const totalVal = parseFloat(analytics.total_value);
      if (!isNaN(totalVal) && totalVal > 0) {
        setInitialCapital(Math.round(totalVal * 100) / 100);
      }
    } catch (err) {
      console.error("Failed to fetch portfolio analytics for seeding:", err);
    }
  };

  const handleRunSimulation = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setIsSimulating(true);
    setErrorMessage(null);

    const payload: SimulationRequest = {
      portfolio_id: selectedPortfolioId || null,
      initial_capital: Number(initialCapital),
      monthly_contribution: Number(monthlyContribution),
      duration_years: Number(durationYears),
      annual_return_pct: Number(annualReturnPct),
      annual_inflation_pct: Number(annualInflationPct),
      annual_fee_pct: Number(annualFeePct),
      annual_withdrawal: Number(annualWithdrawal),
    };

    try {
      const run = await createSimulation(payload);
      setCurrentRun(run);
      setRecentRuns((prev) => [run, ...prev.filter((r) => r.id !== run.id)]);
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to execute simulation."
      );
    } finally {
      setIsSimulating(false);
    }
  };

  const handleResetDefaults = () => {
    setSelectedPortfolioId("");
    setInitialCapital(10000);
    setMonthlyContribution(500);
    setDurationYears(20);
    setAnnualReturnPct(7.0);
    setAnnualInflationPct(2.5);
    setAnnualFeePct(0.25);
    setAnnualWithdrawal(0);
    setErrorMessage(null);
  };

  const formatCurrency = (val: number) =>
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: 0,
    }).format(val);

  useEffect(() => {
    if (user && !currentRun && !isSimulating && recentRuns.length === 0) {
      handleRunSimulation();
    }
  }, [user, currentRun, recentRuns.length]);

  if (authLoading || !user) {
    return (
      <AppShell>
        <LoadingState message="Loading simulation workspace..." />
      </AppShell>
    );
  }

  const scenarios = currentRun?.result_json?.scenarios;
  const activeScenario = scenarios ? scenarios[activeTab] : null;

  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          title="Simulation & Projections"
          description="Deterministic Bear, Base, and Bull compounding schedules incorporating monthly additions, management fees, withdrawals, and inflation."
          meta={<StatusBadge tone="brand">financial-engine-v1</StatusBadge>}
        />

        {/* Mandatory Model Disclosure */}
        <div className="rounded-xl border border-warning/30 bg-warning-tint p-4 flex items-start gap-3 text-xs">
          <AlertTriangle className="h-4 w-4 text-warning shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold text-ink-primary">
              Mathematical Illustration Disclosure
            </p>
            <p className="text-ink-secondary leading-relaxed">
              Projections illustrate fixed compound trajectories from your chosen
              rates, fees, and inflation inputs. They are not predictions,
              financial advice, or probability distributions.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Controls Panel */}
          <aside className="lg:col-span-4 rounded-xl border border-hairline bg-surface p-5 shadow-card space-y-5">
            <div className="flex items-center justify-between border-b border-hairline pb-3.5">
              <div className="flex items-center gap-2">
                <Sliders className="h-4 w-4 text-brand-ink" />
                <h2 className="text-sm font-bold text-ink-primary">
                  Parameters
                </h2>
              </div>
              <button
                type="button"
                onClick={handleResetDefaults}
                className="text-xs font-medium text-ink-muted hover:text-ink-primary inline-flex items-center gap-1 transition-colors"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset</span>
              </button>
            </div>

            <form onSubmit={handleRunSimulation} className="space-y-4">
              {profileSeeded && !selectedPortfolioId && (
                <div className="rounded-lg bg-positive-tint border border-positive/25 px-3 py-2 text-xs text-positive flex items-center justify-between gap-2">
                  <span>Pre-filled from Financial Profile</span>
                  <Link
                    href="/app/profile"
                    className="font-semibold underline hover:opacity-80 shrink-0"
                  >
                    Edit Profile
                  </Link>
                </div>
              )}

              <div>
                <label
                  htmlFor="sim-portfolio"
                  className="flex items-center justify-between text-xs font-semibold text-ink-secondary mb-1.5"
                >
                  <span>Seed from Portfolio</span>
                  <Briefcase className="h-3.5 w-3.5 text-ink-muted" />
                </label>
                <select
                  id="sim-portfolio"
                  value={selectedPortfolioId}
                  onChange={(e) => handlePortfolioSelect(e.target.value)}
                  className="w-full bg-subtle border border-hairline rounded-lg px-3 py-2 text-xs text-ink-primary focus:outline-none focus:border-brand"
                >
                  <option value="">Manual entry</option>
                  {portfolios.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.base_currency})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="sim-capital"
                  className="flex items-center justify-between text-xs font-semibold text-ink-secondary mb-1.5"
                >
                  <span>Starting Capital ($)</span>
                  <DollarSign className="h-3.5 w-3.5 text-ink-muted" />
                </label>
                <input
                  id="sim-capital"
                  type="number"
                  min="0"
                  step="100"
                  value={initialCapital}
                  onChange={(e) =>
                    setInitialCapital(Math.max(0, Number(e.target.value)))
                  }
                  className="w-full bg-subtle border border-hairline rounded-lg px-3 py-2 text-xs font-mono tabular-nums text-ink-primary focus:outline-none focus:border-brand"
                  required
                />
              </div>

              <div>
                <label
                  htmlFor="sim-contrib"
                  className="flex items-center justify-between text-xs font-semibold text-ink-secondary mb-1.5"
                >
                  <span>Monthly Contribution ($)</span>
                  <DollarSign className="h-3.5 w-3.5 text-ink-muted" />
                </label>
                <input
                  id="sim-contrib"
                  type="number"
                  min="0"
                  step="50"
                  value={monthlyContribution}
                  onChange={(e) =>
                    setMonthlyContribution(Math.max(0, Number(e.target.value)))
                  }
                  className="w-full bg-subtle border border-hairline rounded-lg px-3 py-2 text-xs font-mono tabular-nums text-ink-primary focus:outline-none focus:border-brand"
                  required
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5 text-xs">
                  <label
                    htmlFor="sim-years"
                    className="font-semibold text-ink-secondary"
                  >
                    Horizon (Years)
                  </label>
                  <span className="font-mono tabular-nums font-bold text-brand-ink">
                    {durationYears} yrs
                  </span>
                </div>
                <input
                  id="sim-years"
                  type="range"
                  min="1"
                  max="40"
                  step="1"
                  value={durationYears}
                  onChange={(e) => setDurationYears(Number(e.target.value))}
                  className="w-full accent-brand h-1.5 bg-subtle rounded-lg cursor-pointer"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5 text-xs">
                  <label
                    htmlFor="sim-return"
                    className="font-semibold text-ink-secondary"
                  >
                    Base Annual Return
                  </label>
                  <span className="font-mono tabular-nums font-bold text-positive">
                    {annualReturnPct}%
                  </span>
                </div>
                <input
                  id="sim-return"
                  type="range"
                  min="1"
                  max="20"
                  step="0.25"
                  value={annualReturnPct}
                  onChange={(e) => setAnnualReturnPct(Number(e.target.value))}
                  className="w-full accent-positive h-1.5 bg-subtle rounded-lg cursor-pointer"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5 text-xs">
                  <label
                    htmlFor="sim-inflation"
                    className="font-semibold text-ink-secondary"
                  >
                    Expected Inflation
                  </label>
                  <span className="font-mono tabular-nums font-bold text-warning">
                    {annualInflationPct}%
                  </span>
                </div>
                <input
                  id="sim-inflation"
                  type="range"
                  min="0"
                  max="10"
                  step="0.25"
                  value={annualInflationPct}
                  onChange={(e) =>
                    setAnnualInflationPct(Number(e.target.value))
                  }
                  className="w-full accent-warning h-1.5 bg-subtle rounded-lg cursor-pointer"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5 text-xs">
                  <label
                    htmlFor="sim-fee"
                    className="font-semibold text-ink-secondary"
                  >
                    Annual Fee Drag
                  </label>
                  <span className="font-mono tabular-nums font-bold text-danger">
                    {annualFeePct}%
                  </span>
                </div>
                <input
                  id="sim-fee"
                  type="range"
                  min="0"
                  max="3"
                  step="0.05"
                  value={annualFeePct}
                  onChange={(e) => setAnnualFeePct(Number(e.target.value))}
                  className="w-full accent-danger h-1.5 bg-subtle rounded-lg cursor-pointer"
                />
              </div>

              <div>
                <label
                  htmlFor="sim-withdrawal"
                  className="flex items-center justify-between text-xs font-semibold text-ink-secondary mb-1.5"
                >
                  <span>Annual Withdrawal ($)</span>
                  <Calendar className="h-3.5 w-3.5 text-ink-muted" />
                </label>
                <input
                  id="sim-withdrawal"
                  type="number"
                  min="0"
                  step="1000"
                  value={annualWithdrawal}
                  onChange={(e) =>
                    setAnnualWithdrawal(Math.max(0, Number(e.target.value)))
                  }
                  className="w-full bg-subtle border border-hairline rounded-lg px-3 py-2 text-xs font-mono tabular-nums text-ink-primary focus:outline-none focus:border-brand"
                />
              </div>

              {errorMessage && <ErrorBanner message={errorMessage} />}

              <button
                type="submit"
                disabled={isSimulating}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-brand hover:bg-brand-hover disabled:opacity-50 text-white font-semibold text-xs transition-colors"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>
                  {isSimulating ? "Computing..." : "Run Multi-Scenario Projection"}
                </span>
              </button>
            </form>

            {recentRuns.length > 1 && (
              <div className="pt-4 border-t border-hairline space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-ink-secondary">
                  <History className="h-3.5 w-3.5" />
                  <span>Recent Runs</span>
                </div>
                <div className="space-y-1.5 max-h-36 overflow-y-auto">
                  {recentRuns.slice(0, 5).map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setCurrentRun(r)}
                      className={`w-full text-left px-3 py-2 rounded-lg text-xs flex items-center justify-between border transition-colors ${
                        currentRun?.id === r.id
                          ? "bg-brand-tint border-brand/40 text-brand-ink font-semibold"
                          : "bg-subtle border-hairline text-ink-secondary hover:text-ink-primary"
                      }`}
                    >
                      <span className="font-mono tabular-nums">
                        ${r.input_json.initial_capital} &middot;{" "}
                        {r.input_json.duration_years}y @{" "}
                        {r.input_json.annual_return_pct}%
                      </span>
                      <span className="font-mono tabular-nums text-ink-muted">
                        {new Date(r.created_at).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </aside>

          {/* Chart, Comparison & Yearly Schedule */}
          <div className="lg:col-span-8 space-y-6">
            {scenarios ? (
              <>
                <section className="rounded-xl border border-hairline bg-surface p-5 sm:p-6 shadow-card space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-hairline pb-4">
                    <div>
                      <h2 className="text-base font-bold text-ink-primary">
                        Projected Trajectories
                      </h2>
                      <p className="text-xs text-ink-muted mt-0.5">
                        Three distinct deterministic growth paths net of annual
                        expenses
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 text-xs">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-3 h-1 bg-danger rounded-full" />
                        <span className="font-semibold text-ink-primary">
                          Bear
                        </span>
                        <span className="font-mono tabular-nums text-ink-muted">
                          ({scenarios.bear.assumptions.annual_return_pct}%)
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-3 h-1 bg-positive rounded-full" />
                        <span className="font-semibold text-ink-primary">
                          Base
                        </span>
                        <span className="font-mono tabular-nums text-ink-muted">
                          ({scenarios.base.assumptions.annual_return_pct}%)
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-3 h-1 bg-brand rounded-full" />
                        <span className="font-semibold text-ink-primary">
                          Bull
                        </span>
                        <span className="font-mono tabular-nums text-ink-muted">
                          ({scenarios.bull.assumptions.annual_return_pct}%)
                        </span>
                      </span>
                    </div>
                  </div>

                  <div className="relative w-full h-72 pt-2">
                    <SimulationChart
                      scenarios={scenarios}
                      durationYears={currentRun.input_json.duration_years}
                      hoveredYear={hoveredYear}
                      setHoveredYear={setHoveredYear}
                      formatCurrency={formatCurrency}
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted border-t border-hairline pt-3">
                    <div className="flex items-center gap-1.5">
                      <Info className="h-3.5 w-3.5 text-brand-ink" />
                      <span>
                        Hover over chart years to inspect nominal ending
                        balances across all three curves.
                      </span>
                    </div>
                    <span className="font-mono">{currentRun.engine_version}</span>
                  </div>
                </section>

                {/* Scenario Selector Cards */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {(
                    [
                      {
                        key: "bear",
                        title: "Bear Scenario",
                        data: scenarios.bear,
                        textClass: "text-danger",
                        ringClass: "border-danger bg-danger-tint",
                      },
                      {
                        key: "base",
                        title: "Base Scenario",
                        data: scenarios.base,
                        textClass: "text-positive",
                        ringClass: "border-positive bg-positive-tint",
                      },
                      {
                        key: "bull",
                        title: "Bull Scenario",
                        data: scenarios.bull,
                        textClass: "text-brand-ink",
                        ringClass: "border-brand bg-brand-tint",
                      },
                    ] as const
                  ).map((item) => {
                    const selected = activeTab === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => setActiveTab(item.key)}
                        className={`text-left rounded-xl p-4 border transition-colors shadow-card space-y-2 ${
                          selected
                            ? item.ringClass
                            : "bg-surface border-hairline hover:border-hairline-strong"
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className={`font-bold ${item.textClass}`}>
                            {item.title}
                          </span>
                          <span className="font-mono tabular-nums text-ink-muted">
                            {item.data.assumptions.annual_return_pct}% return
                          </span>
                        </div>
                        <div className="text-xl font-bold font-mono tabular-nums text-ink-primary">
                          {formatCurrency(
                            item.data.result.nominal_ending_value
                          )}
                        </div>
                        <div className="text-xs text-ink-muted">
                          Real (after inflation):{" "}
                          <strong
                            className={`font-mono tabular-nums ${item.textClass}`}
                          >
                            {formatCurrency(item.data.result.real_ending_value)}
                          </strong>
                        </div>
                        <div className="pt-2 border-t border-hairline flex items-center justify-between text-xs text-ink-muted">
                          <span>Invested</span>
                          <span className="font-mono tabular-nums font-semibold text-ink-secondary">
                            {formatCurrency(
                              item.data.result.total_contributions
                            )}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="rounded-xl border border-hairline bg-surface p-12 text-center space-y-2 shadow-card">
                <Percent className="h-7 w-7 text-ink-muted mx-auto" />
                <h2 className="text-base font-bold text-ink-primary">
                  Ready to compute trajectories
                </h2>
                <p className="text-xs text-ink-muted max-w-sm mx-auto">
                  Adjust inputs on the left and click &ldquo;Run Multi-Scenario
                  Projection&rdquo;.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Full-Width Yearly Schedule Table below the opening 2-column row */}
        {scenarios && activeScenario && (
          <section className="rounded-xl border border-hairline bg-surface shadow-card overflow-hidden">
            <div className="px-5 py-4 border-b border-hairline flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="h-4 w-4 text-brand-ink" />
                <h3 className="text-sm font-bold text-ink-primary">
                  Yearly Schedule &middot; {activeScenario.label}
                </h3>
              </div>

              <div className="inline-flex rounded-lg bg-subtle p-1 border border-hairline">
                {(["bear", "base", "bull"] as const).map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setActiveTab(key)}
                    className={`px-3 py-1 text-xs font-semibold rounded-md capitalize transition-colors ${
                      activeTab === key
                        ? "bg-surface text-ink-primary shadow-card"
                        : "text-ink-muted hover:text-ink-primary"
                    }`}
                  >
                    {key}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-subtle text-ink-secondary border-b border-hairline">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Year</th>
                    <th className="py-3 px-4 text-right font-semibold">Start</th>
                    <th className="py-3 px-4 text-right font-semibold">Added</th>
                    <th className="py-3 px-4 text-right font-semibold">
                      Withdrawn
                    </th>
                    <th className="py-3 px-4 text-right font-semibold">
                      Growth
                    </th>
                    <th className="py-3 px-4 text-right font-semibold">Fees</th>
                    <th className="py-3 px-4 text-right font-semibold">
                      Nominal End
                    </th>
                    <th className="py-3 px-4 text-right font-semibold text-brand-ink">
                      Real End
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline font-mono tabular-nums">
                  {activeScenario.result.yearly_snapshots.map((snap) => (
                    <tr
                      key={snap.year}
                      className={`transition-colors ${
                        hoveredYear === snap.year
                          ? "bg-brand-tint"
                          : "hover:bg-subtle/60"
                      }`}
                    >
                      <td className="py-2.5 px-4 font-sans font-semibold text-ink-primary">
                        Year {snap.year}
                      </td>
                      <td className="py-2.5 px-4 text-right text-ink-muted">
                        {formatCurrency(snap.starting_balance)}
                      </td>
                      <td className="py-2.5 px-4 text-right text-positive">
                        +{formatCurrency(snap.contributions)}
                      </td>
                      <td className="py-2.5 px-4 text-right text-warning">
                        {snap.withdrawals > 0
                          ? `-${formatCurrency(snap.withdrawals)}`
                          : "$0"}
                      </td>
                      <td className="py-2.5 px-4 text-right text-brand-ink">
                        +{formatCurrency(snap.investment_growth)}
                      </td>
                      <td className="py-2.5 px-4 text-right text-danger">
                        -{formatCurrency(snap.fees_paid)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-bold text-ink-primary">
                        {formatCurrency(snap.ending_nominal_value)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-bold text-brand-ink">
                        {formatCurrency(snap.ending_real_value)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </AppShell>
  );
}

interface SimulationChartProps {
  scenarios: SimulationResultJson["scenarios"];
  durationYears: number;
  hoveredYear: number | null;
  setHoveredYear: (yr: number | null) => void;
  formatCurrency: (val: number) => string;
}

function SimulationChart({
  scenarios,
  durationYears,
  hoveredYear,
  setHoveredYear,
  formatCurrency,
}: SimulationChartProps) {
  const chartId = useId();
  const bearSnaps = scenarios.bear.result.yearly_snapshots;
  const baseSnaps = scenarios.base.result.yearly_snapshots;
  const bullSnaps = scenarios.bull.result.yearly_snapshots;

  const width = 760;
  const height = 260;
  const padding = { top: 20, right: 28, bottom: 35, left: 75 };

  const innerWidth = width - padding.left - padding.right;
  const innerHeight = height - padding.top - padding.bottom;

  const maxVal = Math.max(
    ...bullSnaps.map((s) => Number(s.ending_nominal_value) || 0),
    ...baseSnaps.map((s) => Number(s.ending_nominal_value) || 0),
    ...bearSnaps.map((s) => Number(s.ending_nominal_value) || 0),
    1000
  );

  const getX = (year: number) =>
    padding.left + ((year - 1) / Math.max(1, durationYears - 1)) * innerWidth;

  const getY = (val: number) =>
    padding.top + innerHeight - (val / maxVal) * innerHeight;

  const generatePath = (snaps: typeof baseSnaps) =>
    snaps
      .map((s, idx) => {
        const x = getX(s.year);
        const y = getY(Number(s.ending_nominal_value) || 0);
        return `${idx === 0 ? "M" : "L"} ${x} ${y}`;
      })
      .join(" ");

  const bearPath = generatePath(bearSnaps);
  const basePath = generatePath(baseSnaps);
  const bullPath = generatePath(bullSnaps);

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((pct) => ({
    val: maxVal * pct,
    y: padding.top + innerHeight - pct * innerHeight,
  }));

  const step = Math.max(1, Math.floor(durationYears / 5));
  const xTicks: number[] = [];
  for (let yr = 1; yr <= durationYears; yr += step) {
    xTicks.push(yr);
  }
  if (!xTicks.includes(durationYears)) {
    xTicks.push(durationYears);
  }

  const hoverBear = hoveredYear
    ? bearSnaps.find((s) => s.year === hoveredYear)
    : null;
  const hoverBase = hoveredYear
    ? baseSnaps.find((s) => s.year === hoveredYear)
    : null;
  const hoverBull = hoveredYear
    ? bullSnaps.find((s) => s.year === hoveredYear)
    : null;

  return (
    <div className="relative w-full h-full select-none" id={chartId}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-full overflow-visible"
        onMouseLeave={() => setHoveredYear(null)}
        role="img"
        aria-label="Bear, Base, and Bull compound growth projection chart"
      >
        {yTicks.map((tick, i) => (
          <g key={i}>
            <line
              x1={padding.left}
              y1={tick.y}
              x2={width - padding.right}
              y2={tick.y}
              stroke="var(--border-subtle)"
              strokeDasharray="3 3"
              strokeWidth="1"
            />
            <text
              x={padding.left - 8}
              y={tick.y + 4}
              textAnchor="end"
              fill="var(--text-muted)"
              fontSize="12"
              className="font-mono"
            >
              {formatCurrency(tick.val)}
            </text>
          </g>
        ))}

        {xTicks.map((yr) => (
          <g key={yr}>
            <line
              x1={getX(yr)}
              y1={padding.top}
              x2={getX(yr)}
              y2={height - padding.bottom}
              stroke="var(--border-subtle)"
              strokeDasharray="2 4"
              strokeWidth="1"
            />
            <text
              x={getX(yr)}
              y={height - padding.bottom + 18}
              textAnchor="middle"
              fill="var(--text-muted)"
              fontSize="12"
              className="font-mono"
            >
              Yr {yr}
            </text>
          </g>
        ))}

        <path
          d={bearPath}
          fill="none"
          stroke="var(--danger)"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d={basePath}
          fill="none"
          stroke="var(--positive)"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d={bullPath}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {baseSnaps.map((s) => {
          const colX = getX(s.year);
          const colW = innerWidth / Math.max(1, durationYears);
          return (
            <rect
              key={s.year}
              x={colX - colW / 2}
              y={padding.top}
              width={colW}
              height={innerHeight}
              fill="transparent"
              className="cursor-pointer"
              onMouseEnter={() => setHoveredYear(s.year)}
            />
          );
        })}

        {hoveredYear && (
          <g>
            <line
              x1={getX(hoveredYear)}
              y1={padding.top}
              x2={getX(hoveredYear)}
              y2={height - padding.bottom}
              stroke="var(--accent)"
              strokeWidth="1.5"
              strokeDasharray="2 2"
            />
            {hoverBear && (
              <circle
                cx={getX(hoveredYear)}
                cy={getY(Number(hoverBear.ending_nominal_value) || 0)}
                r="4.5"
                fill="var(--danger)"
                stroke="var(--bg-surface)"
                strokeWidth="2"
              />
            )}
            {hoverBase && (
              <circle
                cx={getX(hoveredYear)}
                cy={getY(Number(hoverBase.ending_nominal_value) || 0)}
                r="5"
                fill="var(--positive)"
                stroke="var(--bg-surface)"
                strokeWidth="2"
              />
            )}
            {hoverBull && (
              <circle
                cx={getX(hoveredYear)}
                cy={getY(Number(hoverBull.ending_nominal_value) || 0)}
                r="4.5"
                fill="var(--accent)"
                stroke="var(--bg-surface)"
                strokeWidth="2"
              />
            )}
          </g>
        )}
      </svg>

      {hoveredYear && hoverBase && hoverBear && hoverBull && (
        <div
          className="absolute z-20 pointer-events-none bg-surface border border-hairline rounded-lg p-3 shadow-popover text-xs space-y-1.5"
          style={{
            left: Math.min(Math.max(getX(hoveredYear) - 70, 10), width - 190),
            top: 8,
          }}
        >
          <div className="font-bold text-ink-primary border-b border-hairline pb-1">
            Year {hoveredYear}
          </div>
          <div className="space-y-1 font-mono tabular-nums">
            <div className="flex items-center justify-between gap-4 text-brand-ink">
              <span>Bull:</span>
              <span className="font-bold">
                {formatCurrency(hoverBull.ending_nominal_value)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-4 text-positive">
              <span>Base:</span>
              <span className="font-bold">
                {formatCurrency(hoverBase.ending_nominal_value)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-4 text-danger">
              <span>Bear:</span>
              <span className="font-bold">
                {formatCurrency(hoverBear.ending_nominal_value)}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
