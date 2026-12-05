"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Compass,
  Download,
  Edit2,
  Loader2,
  Plus,
  Printer,
  RefreshCw,
  Save,
  ShieldAlert,
  Target,
  Trash2,
  Wallet,
  X,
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
  FinancialGoal,
  FinancialProfile,
  ProfileAssessment,
  ProfileUpdatePayload,
  createGoal,
  deleteGoal,
  getGoals,
  getLatestAssessment,
  getProfile,
  updateProfile,
} from "@/lib/profile";
import {
  downloadComplianceAuditJson,
  openComplianceAuditHtmlWindow,
} from "@/lib/compliance";

function formatLabel(raw?: string | null): string {
  if (!raw) return "—";
  return raw
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

const HORIZON_OPTIONS = [
  { value: "short", label: "Under 2 Years (Short Term)" },
  { value: "medium", label: "3 to 7 Years (Medium Term)" },
  { value: "long", label: "More than 7 Years (Long Term)" },
];

const GOAL_OPTIONS = [
  { value: "wealth_growth", label: "Grow Wealth Over Time" },
  { value: "retirement", label: "Build Retirement Nest Egg" },
  { value: "capital_preservation", label: "Protect My Savings" },
  { value: "major_purchase", label: "Save for a Major Purchase" },
];

const LIQUIDITY_OPTIONS = [
  { value: "immediate", label: "Might Need Cash Anytime" },
  { value: "moderate", label: "Occasionally / Planned Dates" },
  { value: "low", label: "Untouched for Years" },
];

const EXPERIENCE_OPTIONS = [
  { value: "beginner", label: "Just Getting Started" },
  { value: "intermediate", label: "Know the Basics" },
  { value: "advanced", label: "Experienced Investor" },
];

export default function ProfilePage() {
  const router = useRouter();
  const { user, isLoading: isAuthLoading } = useAuth();

  const [profile, setProfile] = useState<FinancialProfile | null>(null);
  const [assessment, setAssessment] = useState<ProfileAssessment | null>(null);
  const [goals, setGoals] = useState<FinancialGoal[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [showHowDetermined, setShowHowDetermined] = useState<boolean>(false);

  const [isEditingProfile, setIsEditingProfile] = useState<boolean>(false);
  const [isSavingProfile, setIsSavingProfile] = useState<boolean>(false);
  const [editError, setEditError] = useState<string | null>(null);

  const [editCapital, setEditCapital] = useState<string>("0");
  const [editContribution, setEditContribution] = useState<string>("0");
  const [editIncome, setEditIncome] = useState<string>("");
  const [editExpenses, setEditExpenses] = useState<string>("");
  const [editDebt, setEditDebt] = useState<string>("");
  const [editDebtPayment, setEditDebtPayment] = useState<string>("");
  const [editHorizon, setEditHorizon] = useState<string>("long");
  const [editGoal, setEditGoal] = useState<string>("wealth_growth");
  const [editLiquidity, setEditLiquidity] = useState<string>("low");
  const [editExperience, setEditExperience] = useState<string>("beginner");

  const [showAddGoal, setShowAddGoal] = useState<boolean>(false);
  const [goalName, setGoalName] = useState<string>("");
  const [goalType, setGoalType] = useState<string>("retirement");
  const [goalTarget, setGoalTarget] = useState<string>("");
  const [goalDate, setGoalDate] = useState<string>("");
  const [goalPriority, setGoalPriority] = useState<number>(1);
  const [isSavingGoal, setIsSavingGoal] = useState<boolean>(false);
  const [goalError, setGoalError] = useState<string | null>(null);

  useEffect(() => {
    if (!isAuthLoading && !user) {
      router.push("/login");
    }
  }, [isAuthLoading, user, router]);

  const hydrateEditForm = (prof: FinancialProfile) => {
    setEditCapital(String(prof.investable_capital ?? "0"));
    setEditContribution(String(prof.monthly_contribution ?? "0"));
    const fh = prof.financial_health;
    setEditIncome(fh?.monthly_income != null ? String(fh.monthly_income) : "");
    setEditExpenses(
      fh?.monthly_expenses != null ? String(fh.monthly_expenses) : ""
    );
    setEditDebt(fh?.total_debt != null ? String(fh.total_debt) : "");
    setEditDebtPayment(
      fh?.monthly_debt_payment != null ? String(fh.monthly_debt_payment) : ""
    );
    setEditHorizon(prof.investment_horizon || "long");
    setEditGoal(prof.primary_goal || "wealth_growth");
    setEditLiquidity(prof.liquidity_requirement || "low");
    setEditExperience(prof.experience_level || "beginner");
  };

  const loadAll = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [prof, assess, userGoals] = await Promise.all([
        getProfile().catch(() => null),
        getLatestAssessment().catch(() => null),
        getGoals().catch(() => []),
      ]);
      setProfile(prof);
      setAssessment(assess);
      setGoals(userGoals);
      if (prof) {
        hydrateEditForm(prof);
      }
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Failed to load profile data."
      );
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (user) {
      loadAll();
    }
  }, [user]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setEditError(null);

    const parseOpt = (raw: string): number | undefined => {
      const trimmed = raw.trim();
      if (!trimmed) return undefined;
      const n = Number(trimmed);
      return Number.isFinite(n) ? n : NaN;
    };

    const cap = Number(editCapital);
    const contrib = Number(editContribution);
    const inc = parseOpt(editIncome);
    const exp = parseOpt(editExpenses);
    const debt = parseOpt(editDebt);
    const debtPay = parseOpt(editDebtPayment);

    if (
      !Number.isFinite(cap) ||
      cap < 0 ||
      !Number.isFinite(contrib) ||
      contrib < 0
    ) {
      setEditError("Capital and monthly contribution must be $0 or higher.");
      return;
    }

    for (const [label, val] of [
      ["Monthly income", inc],
      ["Monthly expenses", exp],
      ["Personal debt", debt],
      ["Monthly debt payment", debtPay],
    ] as const) {
      if (val !== undefined && (!Number.isFinite(val) || val < 0)) {
        setEditError(`${label} must be a valid non-negative number.`);
        return;
      }
    }

    setIsSavingProfile(true);
    try {
      const payload: ProfileUpdatePayload = {
        investable_capital: cap,
        monthly_contribution: contrib,
        investment_horizon: editHorizon,
        primary_goal: editGoal,
        liquidity_requirement: editLiquidity,
        experience_level: editExperience,
      };
      if (inc !== undefined) payload.monthly_income = inc;
      if (exp !== undefined) payload.monthly_expenses = exp;
      if (debt !== undefined) payload.total_debt = debt;
      if (debtPay !== undefined) payload.monthly_debt_payment = debtPay;

      const updated = await updateProfile(payload);
      setProfile(updated);
      hydrateEditForm(updated);
      setIsEditingProfile(false);
      const latestAssess = await getLatestAssessment().catch(() => null);
      if (latestAssess) setAssessment(latestAssess);
    } catch (err: unknown) {
      setEditError(
        err instanceof Error ? err.message : "Could not save profile updates."
      );
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleAddGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    setGoalError(null);
    if (!goalName.trim() || !goalTarget || !goalDate) {
      setGoalError("Please provide a goal name, target amount, and date.");
      return;
    }
    setIsSavingGoal(true);
    try {
      const created = await createGoal({
        name: goalName.trim(),
        type: goalType,
        target_amount: goalTarget,
        target_date: goalDate,
        priority: goalPriority,
      });
      setGoals((prev) => [...prev, created]);
      setGoalName("");
      setGoalTarget("");
      setGoalDate("");
      setGoalPriority(1);
      setShowAddGoal(false);
    } catch (err: unknown) {
      setGoalError(
        err instanceof Error ? err.message : "Failed to save financial goal."
      );
    } finally {
      setIsSavingGoal(false);
    }
  };

  const handleDeleteGoal = async (id: string) => {
    try {
      await deleteGoal(id);
      setGoals((prev) => prev.filter((g) => g.id !== id));
    } catch {
      setError("Could not remove goal.");
    }
  };

  if (isAuthLoading || isLoading) {
    return (
      <AppShell>
        <LoadingState message="Loading your Financial Profile..." />
      </AppShell>
    );
  }

  if (!profile) {
    return (
      <AppShell>
        <EmptyState
          icon={Compass}
          title="Complete your Financial Profile"
          description="Take 2 minutes to set your starting capital, timeline, cash-flow buffer, and comfort with market swings. FinSight uses this to check portfolio alignment and explain research clearly."
          action={
            <Link
              href="/app/onboarding"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-brand hover:bg-brand-hover text-white font-semibold text-sm transition-colors"
            >
              <span>Start Guided Setup</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          }
        />
      </AppShell>
    );
  }

  const warnings =
    profile.consistency_warnings || assessment?.consistency_warnings || [];
  const fh = profile.financial_health;

  return (
    <AppShell>
      <div className="space-y-8">
        <PageHeader
          title="Financial Profile & Goals"
          description="Separates emotional comfort with market swings (Tolerance) from real cash-flow cushion (Capacity)."
          meta={
            <StatusBadge tone="brand">
              v{profile.profile_version}
            </StatusBadge>
          }
          actions={
            <>
              <button
                type="button"
                onClick={() => {
                  setEditError(null);
                  hydrateEditForm(profile);
                  setIsEditingProfile((v) => !v);
                }}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-hairline bg-surface hover:bg-subtle text-xs font-semibold text-ink-primary transition-colors"
              >
                {isEditingProfile ? (
                  <>
                    <X className="h-3.5 w-3.5" />
                    <span>Cancel Edit</span>
                  </>
                ) : (
                  <>
                    <Edit2 className="h-3.5 w-3.5 text-brand-ink" />
                    <span>Edit Inputs</span>
                  </>
                )}
              </button>

              <Link
                href="/app/onboarding"
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-brand hover:bg-brand-hover text-white text-xs font-semibold transition-colors"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Recalibrate Assessment</span>
              </Link>
            </>
          }
        />

        {error && <ErrorBanner message={error} onRetry={loadAll} />}

        {/* Consistency / Suitability Warnings */}
        {warnings.length > 0 && (
          <div className="rounded-xl border border-warning/30 bg-warning-tint p-5 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-warning">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>Financial Consistency Notes</span>
            </div>
            <ul className="list-disc pl-5 space-y-1 text-xs text-ink-primary leading-relaxed">
              {warnings.map((w, idx) => (
                <li key={idx}>{w}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Inline Edit Form */}
        {isEditingProfile && (
          <form
            onSubmit={handleSaveProfile}
            className="rounded-xl border border-brand/40 bg-surface p-6 shadow-card space-y-5"
          >
            <div className="border-b border-hairline pb-4">
              <h2 className="text-base font-bold text-ink-primary">
                Update Profile &amp; Budget Figures
              </h2>
              <p className="text-xs text-ink-muted mt-1">
                Updates targets and cash-flow diagnostics immediately. Use{" "}
                <strong>Recalibrate Assessment</strong> to revisit your
                market-drop reaction.
              </p>
            </div>

            {editError && (
              <div
                role="alert"
                className="rounded-lg bg-danger-tint border border-danger/30 p-3 text-xs text-danger flex items-center gap-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{editError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label
                  htmlFor="edit-cap"
                  className="block text-xs font-semibold text-ink-secondary mb-1.5"
                >
                  Investable Capital ($)
                </label>
                <input
                  id="edit-cap"
                  type="number"
                  min="0"
                  step="any"
                  value={editCapital}
                  onChange={(e) => setEditCapital(e.target.value)}
                  className="w-full bg-subtle border border-hairline rounded-lg px-3 py-2 text-xs font-mono tabular-nums text-ink-primary focus:outline-none focus:border-brand"
                  required
                />
              </div>

              <div>
                <label
                  htmlFor="edit-contrib"
                  className="block text-xs font-semibold text-ink-secondary mb-1.5"
                >
                  Monthly Contribution ($)
                </label>
                <input
                  id="edit-contrib"
                  type="number"
                  min="0"
                  step="any"
                  value={editContribution}
                  onChange={(e) => setEditContribution(e.target.value)}
                  className="w-full bg-subtle border border-hairline rounded-lg px-3 py-2 text-xs font-mono tabular-nums text-ink-primary focus:outline-none focus:border-brand"
                  required
                />
              </div>

              <div>
                <label
                  htmlFor="edit-income"
                  className="block text-xs font-semibold text-ink-secondary mb-1.5"
                >
                  Monthly Income ($ optional)
                </label>
                <input
                  id="edit-income"
                  type="number"
                  min="0"
                  step="any"
                  placeholder="Optional"
                  value={editIncome}
                  onChange={(e) => setEditIncome(e.target.value)}
                  className="w-full bg-subtle border border-hairline rounded-lg px-3 py-2 text-xs font-mono tabular-nums text-ink-primary placeholder:text-ink-muted focus:outline-none focus:border-brand"
                />
              </div>

              <div>
                <label
                  htmlFor="edit-expenses"
                  className="block text-xs font-semibold text-ink-secondary mb-1.5"
                >
                  Monthly Expenses ($ optional)
                </label>
                <input
                  id="edit-expenses"
                  type="number"
                  min="0"
                  step="any"
                  placeholder="Optional"
                  value={editExpenses}
                  onChange={(e) => setEditExpenses(e.target.value)}
                  className="w-full bg-subtle border border-hairline rounded-lg px-3 py-2 text-xs font-mono tabular-nums text-ink-primary placeholder:text-ink-muted focus:outline-none focus:border-brand"
                />
              </div>

              <div>
                <label
                  htmlFor="edit-debt"
                  className="block text-xs font-semibold text-ink-secondary mb-1.5"
                >
                  Personal Debt ($ optional)
                </label>
                <input
                  id="edit-debt"
                  type="number"
                  min="0"
                  step="any"
                  placeholder="Optional"
                  value={editDebt}
                  onChange={(e) => setEditDebt(e.target.value)}
                  className="w-full bg-subtle border border-hairline rounded-lg px-3 py-2 text-xs font-mono tabular-nums text-ink-primary placeholder:text-ink-muted focus:outline-none focus:border-brand"
                />
              </div>

              <div>
                <label
                  htmlFor="edit-debt-pmt"
                  className="block text-xs font-semibold text-ink-secondary mb-1.5"
                >
                  Monthly Debt Payment ($ optional)
                </label>
                <input
                  id="edit-debt-pmt"
                  type="number"
                  min="0"
                  step="any"
                  placeholder="Optional"
                  value={editDebtPayment}
                  onChange={(e) => setEditDebtPayment(e.target.value)}
                  className="w-full bg-subtle border border-hairline rounded-lg px-3 py-2 text-xs font-mono tabular-nums text-ink-primary placeholder:text-ink-muted focus:outline-none focus:border-brand"
                />
              </div>

              <div>
                <label
                  htmlFor="edit-horizon"
                  className="block text-xs font-semibold text-ink-secondary mb-1.5"
                >
                  Investment Horizon
                </label>
                <select
                  id="edit-horizon"
                  value={editHorizon}
                  onChange={(e) => setEditHorizon(e.target.value)}
                  className="w-full bg-subtle border border-hairline rounded-lg px-3 py-2 text-xs text-ink-primary focus:outline-none focus:border-brand"
                >
                  {HORIZON_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="edit-goal"
                  className="block text-xs font-semibold text-ink-secondary mb-1.5"
                >
                  Primary Goal
                </label>
                <select
                  id="edit-goal"
                  value={editGoal}
                  onChange={(e) => setEditGoal(e.target.value)}
                  className="w-full bg-subtle border border-hairline rounded-lg px-3 py-2 text-xs text-ink-primary focus:outline-none focus:border-brand"
                >
                  {GOAL_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="edit-liquidity"
                  className="block text-xs font-semibold text-ink-secondary mb-1.5"
                >
                  Cash Access / Liquidity Need
                </label>
                <select
                  id="edit-liquidity"
                  value={editLiquidity}
                  onChange={(e) => setEditLiquidity(e.target.value)}
                  className="w-full bg-subtle border border-hairline rounded-lg px-3 py-2 text-xs text-ink-primary focus:outline-none focus:border-brand"
                >
                  {LIQUIDITY_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="edit-experience"
                  className="block text-xs font-semibold text-ink-secondary mb-1.5"
                >
                  Investing Experience
                </label>
                <select
                  id="edit-experience"
                  value={editExperience}
                  onChange={(e) => setEditExperience(e.target.value)}
                  className="w-full bg-subtle border border-hairline rounded-lg px-3 py-2 text-xs text-ink-primary focus:outline-none focus:border-brand"
                >
                  {EXPERIENCE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-3 border-t border-hairline">
              <button
                type="button"
                onClick={() => setIsEditingProfile(false)}
                className="px-4 py-2 rounded-lg border border-hairline text-xs font-semibold text-ink-secondary hover:bg-subtle"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingProfile}
                className="px-5 py-2 rounded-lg bg-brand hover:bg-brand-hover text-white font-semibold text-xs flex items-center gap-1.5"
              >
                {isSavingProfile ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                <span>Save Changes</span>
              </button>
            </div>
          </form>
        )}

        {/* Primary Metrics Strip */}
        <div className="rounded-xl border border-hairline bg-surface shadow-card overflow-hidden grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-hairline">
          <MetricCell
            label="Risk Tolerance"
            value={formatLabel(profile.risk_tolerance)}
            sublabel="Comfort with temporary swings"
          />
          <MetricCell
            label="Risk Capacity"
            value={formatLabel(profile.risk_capacity)}
            sublabel="Objective cash & job buffer"
            tone="brand"
          />
          <MetricCell
            label="Investable Capital"
            value={`$${Number(profile.investable_capital).toLocaleString()}`}
            sublabel={`+$${Number(profile.monthly_contribution).toLocaleString()}/month`}
            tone="positive"
          />
          <MetricCell
            label="Timeframe & Focus"
            value={`${formatLabel(profile.investment_horizon)}`}
            sublabel={`${formatLabel(profile.primary_goal)} · ${formatLabel(profile.experience_level)}`}
          />
        </div>

        {/* Cash Flow & Emergency Cushion */}
        <section className="rounded-xl border border-hairline bg-surface shadow-card overflow-hidden">
          <div className="px-5 py-4 border-b border-hairline flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Wallet className="h-4 w-4 text-brand-ink" />
              <h2 className="text-base font-bold text-ink-primary">
                Cash Flow &amp; Safety Cushion
              </h2>
            </div>
            {(!fh ||
              (fh.monthly_income == null && fh.monthly_expenses == null)) && (
              <button
                type="button"
                onClick={() => {
                  hydrateEditForm(profile);
                  setIsEditingProfile(true);
                }}
                className="text-xs font-semibold text-brand-ink hover:text-brand-ink-hover"
              >
                + Add monthly income &amp; expenses
              </button>
            )}
          </div>

          {fh &&
          (fh.monthly_income != null ||
            fh.monthly_expenses != null ||
            fh.total_debt != null ||
            fh.monthly_surplus != null) ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-hairline">
              <MetricCell
                label="Monthly Surplus"
                value={
                  fh.monthly_surplus != null
                    ? `$${Number(fh.monthly_surplus).toLocaleString()}/mo`
                    : "—"
                }
                tone={
                  fh.monthly_surplus != null && Number(fh.monthly_surplus) < 0
                    ? "danger"
                    : "positive"
                }
              />
              <MetricCell
                label="Free Cash-Flow Rate"
                value={
                  fh.savings_rate_pct != null
                    ? `${Number(fh.savings_rate_pct).toFixed(1)}%`
                    : "—"
                }
              />
              <MetricCell
                label="6-Mo Emergency Target"
                value={
                  fh.target_emergency_fund != null
                    ? `$${Number(fh.target_emergency_fund).toLocaleString()}`
                    : "—"
                }
                tone="brand"
              />
              <MetricCell
                label="Debt-to-Income"
                value={
                  fh.debt_to_income_pct != null
                    ? `${Number(fh.debt_to_income_pct).toFixed(1)}%`
                    : fh.total_debt != null
                      ? `$${Number(fh.total_debt).toLocaleString()} debt`
                      : "—"
                }
              />
            </div>
          ) : (
            <div className="p-5 text-xs text-ink-muted">
              Add your optional monthly income, bills, and debt payments via{" "}
              <strong className="text-ink-primary">Edit Inputs</strong> to see
              monthly surplus, 6-month emergency targets, and debt strain.
            </div>
          )}
        </section>

        {/* How Was This Determined? */}
        {assessment && (
          <section className="rounded-xl border border-hairline bg-surface shadow-card overflow-hidden">
            <button
              type="button"
              onClick={() => setShowHowDetermined((v) => !v)}
              aria-expanded={showHowDetermined}
              className="w-full px-5 py-4 flex items-center justify-between text-left hover:bg-subtle transition-colors"
            >
              <div>
                <h2 className="text-sm font-bold text-ink-primary">
                  How was this determined? (Jev Uncertainty Breakdown)
                </h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  Confidence:{" "}
                  <span className="font-mono tabular-nums text-positive font-semibold">
                    {(Number(assessment.confidence) * 100).toFixed(0)}%
                  </span>{" "}
                  &middot; Routing: {assessment.routing_action}
                </p>
              </div>
              {showHowDetermined ? (
                <ChevronUp className="h-4 w-4 text-ink-muted" />
              ) : (
                <ChevronDown className="h-4 w-4 text-ink-muted" />
              )}
            </button>

            {showHowDetermined && (
              <div className="border-t border-hairline px-5 py-4 space-y-4">
                {assessment.routing_reason && (
                  <p className="text-xs text-ink-secondary bg-subtle rounded-lg p-3 leading-relaxed">
                    {assessment.routing_reason}
                  </p>
                )}
                <div className="divide-y divide-hairline">
                  {assessment.jev_dimensions.map((dim) => (
                    <div
                      key={dim.question_id}
                      className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <span className="text-xs font-bold text-ink-primary">
                        {formatLabel(dim.dimension_name)}
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge tone="positive">
                          {dim.judgment} (
                          {(Number(dim.confidence) * 100).toFixed(0)}%)
                        </StatusBadge>
                        {Object.entries(dim.probabilities || {}).map(
                          ([label, prob]) => (
                            <span
                              key={label}
                              className="text-xs font-mono tabular-nums text-ink-muted"
                            >
                              {formatLabel(label)}:{" "}
                              {(Number(prob) * 100).toFixed(0)}%
                            </span>
                          )
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {/* Downstream Integration Summary */}
        <section className="rounded-xl border border-hairline bg-surface shadow-card overflow-hidden">
          <div className="px-5 py-4 border-b border-hairline">
            <h2 className="text-base font-bold text-ink-primary">
              Where Your Profile Applies
            </h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-hairline">
            <Link
              href="/app/portfolio"
              className="group p-5 space-y-1.5 hover:bg-subtle transition-colors"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-ink-primary group-hover:text-brand-ink">
                  Portfolio Alignment
                </span>
                <ArrowRight className="h-4 w-4 text-ink-muted group-hover:text-brand-ink" />
              </div>
              <p className="text-xs text-ink-muted leading-relaxed">
                Compares equity vs defensive mix against{" "}
                <strong>{formatLabel(profile.risk_tolerance)}</strong> tolerance
                and <strong>{formatLabel(profile.investment_horizon)}</strong>{" "}
                horizon.
              </p>
            </Link>

            <Link
              href="/app/research"
              className="group p-5 space-y-1.5 hover:bg-subtle transition-colors"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-ink-primary group-hover:text-brand-ink">
                  Research Framing
                </span>
                <ArrowRight className="h-4 w-4 text-ink-muted group-hover:text-brand-ink" />
              </div>
              <p className="text-xs text-ink-muted leading-relaxed">
                Tunes financial jargon explanations to your{" "}
                <strong>{formatLabel(profile.experience_level)}</strong>{" "}
                background.
              </p>
            </Link>

            <Link
              href="/app/simulation"
              className="group p-5 space-y-1.5 hover:bg-subtle transition-colors"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-ink-primary group-hover:text-brand-ink">
                  Growth Simulation Seed
                </span>
                <ArrowRight className="h-4 w-4 text-ink-muted group-hover:text-brand-ink" />
              </div>
              <p className="text-xs text-ink-muted leading-relaxed">
                Pre-fills projections with{" "}
                <strong>
                  ${Number(profile.investable_capital).toLocaleString()}
                </strong>{" "}
                and{" "}
                <strong>
                  ${Number(profile.monthly_contribution).toLocaleString()}/mo
                </strong>
                .
              </p>
            </Link>
          </div>
        </section>

        {/* Financial Goals */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-ink-primary">
              Saved Financial Goals
            </h2>
            <button
              type="button"
              onClick={() => setShowAddGoal((v) => !v)}
              className="px-3.5 py-2 rounded-lg bg-brand hover:bg-brand-hover text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Goal</span>
            </button>
          </div>

          {showAddGoal && (
            <form
              onSubmit={handleAddGoal}
              className="rounded-xl border border-brand/40 bg-surface p-5 shadow-card space-y-4"
            >
              {goalError && (
                <div
                  role="alert"
                  className="text-xs text-danger bg-danger-tint border border-danger/30 rounded-lg p-2.5"
                >
                  {goalError}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div className="lg:col-span-2">
                  <label
                    htmlFor="goal-name"
                    className="block text-xs font-semibold text-ink-secondary mb-1"
                  >
                    Goal Name
                  </label>
                  <input
                    id="goal-name"
                    type="text"
                    placeholder="e.g. Home Down Payment"
                    value={goalName}
                    onChange={(e) => setGoalName(e.target.value)}
                    className="w-full bg-subtle border border-hairline rounded-lg px-3 py-2 text-xs text-ink-primary placeholder:text-ink-muted"
                    required
                  />
                </div>
                <div>
                  <label
                    htmlFor="goal-type"
                    className="block text-xs font-semibold text-ink-secondary mb-1"
                  >
                    Category
                  </label>
                  <select
                    id="goal-type"
                    value={goalType}
                    onChange={(e) => setGoalType(e.target.value)}
                    className="w-full bg-subtle border border-hairline rounded-lg px-3 py-2 text-xs text-ink-primary"
                  >
                    <option value="retirement">Retirement</option>
                    <option value="major_purchase">Major Purchase</option>
                    <option value="wealth_growth">Wealth Growth</option>
                    <option value="emergency_fund">Emergency Fund</option>
                    <option value="education">Education</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="goal-amount"
                    className="block text-xs font-semibold text-ink-secondary mb-1"
                  >
                    Target Amount ($)
                  </label>
                  <input
                    id="goal-amount"
                    type="number"
                    min="1"
                    step="any"
                    placeholder="50000"
                    value={goalTarget}
                    onChange={(e) => setGoalTarget(e.target.value)}
                    className="w-full bg-subtle border border-hairline rounded-lg px-3 py-2 text-xs font-mono tabular-nums text-ink-primary placeholder:text-ink-muted"
                    required
                  />
                </div>
                <div>
                  <label
                    htmlFor="goal-date"
                    className="block text-xs font-semibold text-ink-secondary mb-1"
                  >
                    Target Date
                  </label>
                  <input
                    id="goal-date"
                    type="date"
                    value={goalDate}
                    onChange={(e) => setGoalDate(e.target.value)}
                    className="w-full bg-subtle border border-hairline rounded-lg px-3 py-2 text-xs text-ink-primary"
                    required
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddGoal(false)}
                  className="px-4 py-2 rounded-lg border border-hairline text-xs font-semibold text-ink-secondary hover:bg-subtle"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingGoal}
                  className="px-5 py-2 rounded-lg bg-brand hover:bg-brand-hover text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  {isSavingGoal ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  <span>Save Goal</span>
                </button>
              </div>
            </form>
          )}

          {goals.length === 0 ? (
            <EmptyState
              icon={Target}
              title="No financial goals defined yet"
              description="Add a concrete target amount and timeline (such as a home down payment or retirement milestone) to track alongside your profile."
            />
          ) : (
            <div className="rounded-xl border border-hairline bg-surface shadow-card divide-y divide-hairline">
              {goals.map((g) => (
                <div
                  key={g.id}
                  className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="text-sm font-bold text-ink-primary">
                        {g.name}
                      </span>
                      <StatusBadge>
                        {g.type.replace(/_/g, " ")}
                      </StatusBadge>
                    </div>
                    <div className="text-xs text-ink-muted flex flex-wrap gap-3 font-mono tabular-nums">
                      <span>
                        Target:{" "}
                        {g.target_amount != null
                          ? `$${Number(g.target_amount).toLocaleString()}`
                          : "Flexible"}
                      </span>
                      <span>
                        By:{" "}
                        {g.target_date
                          ? new Date(g.target_date).toLocaleDateString()
                          : "Flexible timeline"}
                      </span>
                      <span>Priority {g.priority}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteGoal(g.id)}
                    aria-label={`Delete goal ${g.name}`}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-hairline bg-subtle hover:border-danger/40 text-xs font-medium text-ink-muted hover:text-danger transition-colors self-start sm:self-auto"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Remove</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Compliance & Audit Export */}
        <section className="rounded-xl border border-hairline bg-surface p-5 shadow-card flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <h2 className="text-sm font-bold text-ink-primary">
              Compliance &amp; Audit Export
            </h2>
            <p className="text-xs text-ink-muted leading-relaxed">
              Export your calibrated risk profile, pinned deterministic
              simulations, research citation trails, and non-advisory logs.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => downloadComplianceAuditJson()}
              className="px-3.5 py-2 rounded-lg border border-hairline bg-subtle hover:border-hairline-strong text-ink-primary text-xs font-semibold flex items-center gap-2 transition-colors"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export JSON</span>
            </button>
            <button
              type="button"
              onClick={() => openComplianceAuditHtmlWindow()}
              className="px-3.5 py-2 rounded-lg bg-brand hover:bg-brand-hover text-white text-xs font-semibold flex items-center gap-2 transition-colors"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Printable Report</span>
            </button>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
