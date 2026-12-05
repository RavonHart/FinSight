"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  DollarSign,
  HelpCircle,
  Info,
  Loader2,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { ThemeToggleButton } from "@/components/app-shell";
import { LoadingState, StatusBadge } from "@/components/ui/primitives";
import {
  FinancialProfile,
  JevDimensionBreakdown,
  ProfileAssessment,
  ProfileWithAssessment,
  QuestionnaireItem,
  getLatestAssessment,
  getProfile,
  getQuestionnaire,
  submitAssessment,
} from "@/lib/profile";

const STEP_META: Record<
  number,
  { title: string; subtitle: string; shortLabel: string }
> = {
  1: {
    title: "Cash Flow & Starting Capital",
    subtitle:
      "Share what you have ready to invest today and your monthly budget headroom. Optional fields help catch cash-flow strain.",
    shortLabel: "Cash Flow",
  },
  2: {
    title: "Goals & Timeframe",
    subtitle:
      "When you plan to use most of this money determines how much market volatility your plan can safely absorb.",
    shortLabel: "Timeframe",
  },
  3: {
    title: "Safety Cushion & Cash Access",
    subtitle:
      "Your emergency savings and paycheck stability govern financial risk capacity—separate from emotions.",
    shortLabel: "Safety Net",
  },
  4: {
    title: "Experience & Market Comfort",
    subtitle:
      "Adjusts research explanation depth and helps keep portfolio drawdowns inside your personal comfort zone.",
    shortLabel: "Comfort",
  },
};

const QUICK_PRESETS: Record<string, number[]> = {
  investable_capital: [0, 5000, 25000, 100000],
  monthly_contribution: [0, 250, 500, 1500],
  monthly_income: [3000, 6000, 10000, 15000],
  monthly_expenses: [2000, 3500, 5500, 8000],
  total_debt: [0, 5000, 15000, 40000],
  monthly_debt_payment: [0, 200, 500, 1000],
};

function formatPreset(val: number): string {
  if (val === 0) return "$0";
  if (val >= 1000) return `$${val / 1000}k`;
  return `$${val}`;
}

function formatEnumLabel(raw?: string | null): string {
  if (!raw) return "—";
  return raw
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export default function OnboardingPage() {
  const router = useRouter();
  const [questions, setQuestions] = useState<QuestionnaireItem[]>([]);
  const [answers, setAnswers] = useState<Record<string, string | number>>({});
  const [existingProfile, setExistingProfile] =
    useState<FinancialProfile | null>(null);
  const [currentStep, setCurrentStep] = useState<number>(1);
  const [expandedWhy, setExpandedWhy] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [result, setResult] = useState<ProfileWithAssessment | null>(null);
  const [showReasoning, setShowReasoning] = useState<boolean>(false);
  const [clarificationText, setClarificationText] = useState<string>("");

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [qs, prof, assess] = await Promise.all([
          getQuestionnaire(),
          getProfile().catch(() => null),
          getLatestAssessment().catch(() => null),
        ]);
        if (!active) return;

        setQuestions(qs);
        setExistingProfile(prof);

        const initial: Record<string, string | number> = {};
        for (const q of qs) {
          if (q.default_value !== undefined && q.default_value !== null) {
            initial[q.id] = q.default_value;
          }
        }

        const priorSummary = (assess as ProfileAssessment | null)
          ?.answers_summary as Record<string, unknown> | undefined;
        if (priorSummary) {
          for (const q of qs) {
            const val = priorSummary[q.id];
            if (val !== undefined && val !== null && val !== "") {
              initial[q.id] =
                q.question_type === "numeric" ? Number(val) : String(val);
            }
          }
        }

        if (prof) {
          if (prof.investable_capital != null)
            initial.investable_capital = Number(prof.investable_capital);
          if (prof.monthly_contribution != null)
            initial.monthly_contribution = Number(prof.monthly_contribution);
          if (prof.investment_horizon)
            initial.investment_horizon = prof.investment_horizon;
          if (prof.primary_goal) initial.primary_goal = prof.primary_goal;
          if (prof.experience_level)
            initial.experience_level = prof.experience_level;
          if (prof.liquidity_requirement)
            initial.liquidity_requirement = prof.liquidity_requirement;
          const fh = prof.financial_health;
          if (fh?.monthly_income != null)
            initial.monthly_income = Number(fh.monthly_income);
          if (fh?.monthly_expenses != null)
            initial.monthly_expenses = Number(fh.monthly_expenses);
          if (fh?.total_debt != null)
            initial.total_debt = Number(fh.total_debt);
          if (fh?.monthly_debt_payment != null)
            initial.monthly_debt_payment = Number(fh.monthly_debt_payment);
        }

        setAnswers(initial);
      } catch (err: unknown) {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Failed to load onboarding questionnaire."
        );
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  const stepNumbers = useMemo(() => {
    const groups = Array.from(
      new Set(questions.map((q) => q.step_group || 1))
    ).sort((a, b) => a - b);
    return groups.length > 0 ? groups : [1, 2, 3, 4];
  }, [questions]);

  const currentQuestions = useMemo(
    () => questions.filter((q) => (q.step_group || 1) === currentStep),
    [questions, currentStep]
  );

  const cashFlowPreview = useMemo(() => {
    const num = (k: string): number | null => {
      const v = answers[k];
      if (v === undefined || v === "") return null;
      const parsed = Number(v);
      return Number.isFinite(parsed) ? parsed : null;
    };
    const income = num("monthly_income");
    const expenses = num("monthly_expenses");
    const debtPay = num("monthly_debt_payment") ?? 0;
    const contrib = num("monthly_contribution") ?? 0;

    const surplus =
      income !== null && expenses !== null
        ? income - expenses - debtPay
        : null;
    const savingsRate =
      income !== null && income > 0 && surplus !== null
        ? (Math.max(0, surplus) / income) * 100
        : null;
    const emergencyTarget = expenses !== null ? expenses * 6 : null;
    const exceedsSurplus = surplus !== null && contrib > Math.max(0, surplus);

    return {
      contrib,
      surplus,
      savingsRate,
      emergencyTarget,
      exceedsSurplus,
    };
  }, [answers]);

  const validateStep = (step: number): boolean => {
    const stepQs = questions.filter((q) => (q.step_group || 1) === step);
    const errs: Record<string, string> = {};

    for (const q of stepQs) {
      const val = answers[q.id];
      const isRequired = q.required !== false;

      if (q.question_type === "numeric") {
        if (val === undefined || val === "") {
          if (isRequired) {
            errs[q.id] = "Please enter an amount (enter 0 if none).";
          }
          continue;
        }
        const n = Number(val);
        if (!Number.isFinite(n)) {
          errs[q.id] = "Please enter a valid number.";
          continue;
        }
        if (q.min_value !== undefined && n < q.min_value) {
          errs[q.id] = `Minimum value is $${q.min_value.toLocaleString()}.`;
        } else if (q.max_value !== undefined && n > q.max_value) {
          errs[q.id] = `Maximum value is $${q.max_value.toLocaleString()}.`;
        }
      } else if (isRequired && (val === undefined || val === "")) {
        errs[q.id] = "Please choose an option.";
      }
    }

    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) {
      setError("Please review the highlighted fields before continuing.");
      return false;
    }
    setError(null);
    return true;
  };

  const handleNumericChange = (q: QuestionnaireItem, raw: string) => {
    setFieldErrors((prev) => {
      if (!prev[q.id]) return prev;
      const next = { ...prev };
      delete next[q.id];
      return next;
    });
    setError(null);

    if (raw === "") {
      setAnswers((prev) => {
        const next = { ...prev };
        delete next[q.id];
        return next;
      });
      return;
    }
    const parsed = Number(raw);
    if (!Number.isNaN(parsed)) {
      setAnswers((prev) => ({ ...prev, [q.id]: parsed }));
    }
  };

  const handleSelectOption = (questionId: string, value: string) => {
    setFieldErrors((prev) => {
      if (!prev[questionId]) return prev;
      const next = { ...prev };
      delete next[questionId];
      return next;
    });
    setError(null);
    setAnswers((prev) => ({ ...prev, [questionId]: value }));
  };

  const handleNext = () => {
    if (!validateStep(currentStep)) return;
    const idx = stepNumbers.indexOf(currentStep);
    if (idx < stepNumbers.length - 1) {
      setCurrentStep(stepNumbers[idx + 1]);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const handlePrev = () => {
    setError(null);
    setFieldErrors({});
    const idx = stepNumbers.indexOf(currentStep);
    if (idx > 0) {
      setCurrentStep(stepNumbers[idx - 1]);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const handleSubmit = async (clarification?: string) => {
    if (!clarification && !validateStep(currentStep)) return;
    setSubmitting(true);
    setError(null);
    try {
      const payload: Record<string, string | number> = { ...answers };
      if (clarification) {
        payload.clarification_response = clarification;
      }
      const res = await submitAssessment(payload);
      setResult(res);
      setClarificationText("");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not evaluate your financial profile. Please review your entries."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const toggleWhy = (id: string) =>
    setExpandedWhy((prev) => ({ ...prev, [id]: !prev[id] }));

  return (
    <div className="min-h-screen bg-canvas text-ink-primary flex flex-col">
      {/* Focused Onboarding Header */}
      <header className="sticky top-0 z-30 h-14 border-b border-hairline bg-surface/90 backdrop-blur-md">
        <div className="max-w-3xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4">
          <Link href="/app/dashboard" className="flex items-center gap-2.5">
            <BrandMark className="h-7 w-7" />
            <span className="text-base font-bold tracking-tight text-ink-primary">
              FinSight
            </span>
          </Link>

          <div className="flex items-center gap-2">
            <ThemeToggleButton />
            <Link
              href={existingProfile ? "/app/profile" : "/app/dashboard"}
              className="px-3 py-1.5 rounded-lg border border-hairline bg-surface hover:bg-subtle text-xs font-semibold text-ink-secondary transition-colors"
            >
              {existingProfile ? "Back to Profile" : "Exit Setup"}
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-3xl mx-auto px-4 sm:px-6 py-8">
        {loading ? (
          <LoadingState message="Preparing your Financial Profile assessment..." />
        ) : result ? (
          /* ==================== RESULTS VIEW ==================== */
          (() => {
            const { profile, assessment } = result;
            const warnings =
              profile.consistency_warnings ||
              assessment.consistency_warnings ||
              [];
            const fh = profile.financial_health;
            const isNeedsClarification =
              assessment.routing_action === "CLARIFY" ||
              assessment.routing_action === "ASK_CLARIFICATION";

            return (
              <div className="rounded-xl border border-hairline bg-surface shadow-card divide-y divide-hairline overflow-hidden">
                {/* Summary Header */}
                <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <CheckCircle2 className="w-5 h-5 text-positive" />
                      <h1 className="text-xl sm:text-2xl font-bold text-ink-primary">
                        Your Financial Profile
                      </h1>
                      <StatusBadge tone="positive">
                        v{profile.profile_version} Saved
                      </StatusBadge>
                    </div>
                    <p className="text-sm text-ink-muted">
                      Assessment confidence:{" "}
                      <span className="font-mono tabular-nums font-semibold text-ink-primary">
                        {(Number(assessment.confidence) * 100).toFixed(0)}%
                      </span>{" "}
                      &middot; Separates emotional comfort from objective cash
                      capacity
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setResult(null);
                      setCurrentStep(1);
                    }}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-hairline bg-subtle hover:border-hairline-strong text-xs font-semibold text-ink-primary transition-colors self-start"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Adjust Answers</span>
                  </button>
                </div>

                {/* Clarification Follow-up */}
                {isNeedsClarification && assessment.follow_up_prompt && (
                  <div className="p-6 bg-warning-tint space-y-3">
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" />
                      <div>
                        <h2 className="text-sm font-bold text-ink-primary">
                          Quick Follow-Up Check
                        </h2>
                        <p className="text-xs text-ink-secondary mt-1 leading-relaxed">
                          {assessment.follow_up_prompt}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <input
                        type="text"
                        placeholder="Add brief context (e.g., emergency savings are held separately)..."
                        value={clarificationText}
                        onChange={(e) => setClarificationText(e.target.value)}
                        className="flex-1 bg-surface border border-hairline rounded-lg px-3 py-2 text-xs text-ink-primary placeholder:text-ink-muted focus:outline-none focus:border-brand"
                      />
                      <button
                        type="button"
                        onClick={() => handleSubmit(clarificationText)}
                        disabled={!clarificationText.trim() || submitting}
                        className="px-4 py-2 rounded-lg bg-brand hover:bg-brand-hover disabled:opacity-40 text-white font-semibold text-xs transition-colors"
                      >
                        {submitting ? "Updating..." : "Refine Profile"}
                      </button>
                    </div>
                  </div>
                )}

                {/* Consistency & Suitability Warnings */}
                {warnings.length > 0 && (
                  <div className="p-6 bg-warning-tint space-y-2">
                    <div className="flex items-center gap-2 text-warning text-xs font-bold">
                      <ShieldAlert className="w-4 h-4 shrink-0" />
                      <span>Trade-offs identified in your inputs</span>
                    </div>
                    <ul className="space-y-1.5 text-xs text-ink-primary leading-relaxed pl-6 list-disc">
                      {warnings.map((w: string, i: number) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Core Risk & Strategy Strip */}
                <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-hairline">
                  <div className="p-5 space-y-1">
                    <div className="text-xs font-medium text-ink-muted">
                      Comfort With Drops (Tolerance)
                    </div>
                    <div className="text-lg font-bold text-ink-primary">
                      {formatEnumLabel(profile.risk_tolerance)}
                    </div>
                    <p className="text-xs text-ink-muted">
                      Emotional appetite for market swings
                    </p>
                  </div>

                  <div className="p-5 space-y-1">
                    <div className="text-xs font-medium text-ink-muted">
                      Financial Cushion (Capacity)
                    </div>
                    <div className="text-lg font-bold text-brand-ink">
                      {formatEnumLabel(profile.risk_capacity)}
                    </div>
                    <p className="text-xs text-ink-muted">
                      Safety margin from cash &amp; debt load
                    </p>
                  </div>

                  <div className="p-5 space-y-1">
                    <div className="text-xs font-medium text-ink-muted">
                      Timeframe &amp; Focus
                    </div>
                    <div className="text-base font-bold text-positive">
                      {formatEnumLabel(profile.investment_horizon)} &middot;{" "}
                      {formatEnumLabel(profile.primary_goal)}
                    </div>
                    <p className="text-xs text-ink-muted">
                      Experience: {formatEnumLabel(profile.experience_level)}
                    </p>
                  </div>
                </div>

                {/* Cash-Flow Snapshot */}
                {fh &&
                  (fh.monthly_surplus != null ||
                    fh.target_emergency_fund != null ||
                    fh.debt_to_income_pct != null) && (
                    <div className="p-5 bg-subtle grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
                      {fh.monthly_surplus != null && (
                        <div>
                          <div className="text-ink-muted">Monthly Surplus</div>
                          <div
                            className={`text-base font-bold font-mono tabular-nums mt-0.5 ${
                              Number(fh.monthly_surplus) >= 0
                                ? "text-positive"
                                : "text-danger"
                            }`}
                          >
                            ${Number(fh.monthly_surplus).toLocaleString()}/mo
                          </div>
                        </div>
                      )}
                      {fh.savings_rate_pct != null && (
                        <div>
                          <div className="text-ink-muted">Cash-Flow Rate</div>
                          <div className="text-base font-bold font-mono tabular-nums text-ink-primary mt-0.5">
                            {Number(fh.savings_rate_pct).toFixed(1)}%
                          </div>
                        </div>
                      )}
                      {fh.target_emergency_fund != null && (
                        <div>
                          <div className="text-ink-muted">6-Mo Safety Target</div>
                          <div className="text-base font-bold font-mono tabular-nums text-brand-ink mt-0.5">
                            ${Number(fh.target_emergency_fund).toLocaleString()}
                          </div>
                        </div>
                      )}
                      {fh.debt_to_income_pct != null && (
                        <div>
                          <div className="text-ink-muted">Debt-to-Income</div>
                          <div className="text-base font-bold font-mono tabular-nums text-ink-primary mt-0.5">
                            {Number(fh.debt_to_income_pct).toFixed(1)}%
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                {/* How Was This Determined? */}
                <div>
                  <button
                    type="button"
                    onClick={() => setShowReasoning((v) => !v)}
                    aria-expanded={showReasoning}
                    className="w-full px-6 py-4 flex items-center justify-between text-xs font-semibold text-ink-secondary hover:bg-subtle transition-colors"
                  >
                    <span>
                      How was this determined? (Jev System One Breakdown)
                    </span>
                    {showReasoning ? (
                      <ChevronDown className="w-4 h-4 text-ink-muted" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-ink-muted" />
                    )}
                  </button>

                  {showReasoning && (
                    <div className="px-6 pb-6 space-y-4">
                      {assessment.routing_reason && (
                        <p className="text-xs text-ink-secondary leading-relaxed">
                          <strong className="text-ink-primary">
                            Engine note:
                          </strong>{" "}
                          {assessment.routing_reason}
                        </p>
                      )}
                      <div className="divide-y divide-hairline border-y border-hairline">
                        {assessment.jev_dimensions.map(
                          (dim: JevDimensionBreakdown) => (
                            <div
                              key={dim.question_id}
                              className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                            >
                              <span className="text-xs font-semibold text-ink-primary">
                                {formatEnumLabel(dim.dimension_name)}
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
                                      {formatEnumLabel(label)}:{" "}
                                      {(Number(prob) * 100).toFixed(0)}%
                                    </span>
                                  )
                                )}
                              </div>
                            </div>
                          )
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Next Actions */}
                <div className="p-6 flex flex-col sm:flex-row gap-3">
                  <button
                    type="button"
                    onClick={() => router.push("/app/profile")}
                    className="flex-1 py-2.5 px-5 rounded-lg bg-brand hover:bg-brand-hover text-white font-semibold text-sm transition-colors flex items-center justify-center gap-2"
                  >
                    <span>Open My Financial Profile</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => router.push("/app/portfolio")}
                    className="py-2.5 px-4 rounded-lg border border-hairline bg-subtle hover:border-hairline-strong text-ink-primary font-semibold text-sm transition-colors"
                  >
                    Check Portfolio Alignment
                  </button>
                  <button
                    type="button"
                    onClick={() => router.push("/app/simulation")}
                    className="py-2.5 px-4 rounded-lg border border-hairline bg-subtle hover:border-hairline-strong text-ink-primary font-semibold text-sm transition-colors"
                  >
                    Run Simulation
                  </button>
                </div>
              </div>
            );
          })()
        ) : (
          /* ==================== 4-STEP QUESTIONNAIRE VIEW ==================== */
          (() => {
            const stepMeta = STEP_META[currentStep] || {
              title: `Part ${currentStep}`,
              subtitle: "",
              shortLabel: `Part ${currentStep}`,
            };
            const currentStepIdx = stepNumbers.indexOf(currentStep);
            const progressPct =
              ((currentStepIdx + 1) / stepNumbers.length) * 100;

            return (
              <div className="space-y-6">
                {/* Chapter Stepper */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-brand-ink">
                      {existingProfile
                        ? "Recalibrate Financial Profile"
                        : "Financial Profile Setup"}
                    </span>
                    <span className="font-mono tabular-nums text-ink-muted">
                      Step {currentStepIdx + 1} of {stepNumbers.length}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {stepNumbers.map((stepNum, i) => {
                      const active = stepNum === currentStep;
                      const done = i < currentStepIdx;
                      return (
                        <button
                          key={stepNum}
                          type="button"
                          onClick={() => {
                            if (i <= currentStepIdx || validateStep(currentStep)) {
                              setCurrentStep(stepNum);
                            }
                          }}
                          className={`text-left px-3 py-2.5 rounded-lg border text-xs transition-colors ${
                            active
                              ? "bg-brand-tint border-brand text-brand-ink font-bold"
                              : done
                                ? "bg-surface border-positive/40 text-positive font-semibold"
                                : "bg-surface border-hairline text-ink-muted hover:text-ink-primary"
                          }`}
                        >
                          <span className="block truncate">
                            {i + 1}. {STEP_META[stepNum]?.shortLabel || `Part ${stepNum}`}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="h-1 w-full bg-subtle rounded-full overflow-hidden">
                    <div
                      className="h-full bg-brand transition-all duration-300"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>

                {/* Step Form Panel */}
                <div className="rounded-xl border border-hairline bg-surface shadow-card divide-y divide-hairline overflow-hidden">
                  <div className="p-6 space-y-1.5">
                    <h1 className="text-xl sm:text-2xl font-bold text-ink-primary tracking-tight">
                      {stepMeta.title}
                    </h1>
                    <p className="text-sm text-ink-muted leading-relaxed max-w-[65ch]">
                      {stepMeta.subtitle}
                    </p>
                  </div>

                  {error && (
                    <div
                      role="alert"
                      className="px-6 py-3.5 bg-danger-tint flex items-start gap-2.5 text-xs text-danger"
                    >
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{error}</span>
                    </div>
                  )}

                  {/* Questions separated cleanly by hairline dividers (no nested cards) */}
                  <div className="divide-y divide-hairline">
                    {currentQuestions.map((q) => {
                      const currentValue = answers[q.id];
                      const qErr = fieldErrors[q.id];
                      const isWhyOpen = !!expandedWhy[q.id];
                      const presets = QUICK_PRESETS[q.id];
                      const inputId = `q-input-${q.id}`;

                      return (
                        <div
                          key={q.id}
                          className={`p-6 space-y-3.5 ${
                            qErr ? "bg-danger-tint/40" : ""
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="space-y-1 max-w-[65ch]">
                              <div className="flex items-center gap-2 flex-wrap">
                                <label
                                  htmlFor={
                                    q.question_type === "numeric"
                                      ? inputId
                                      : undefined
                                  }
                                  className="text-sm sm:text-base font-semibold text-ink-primary"
                                >
                                  {q.title}
                                </label>
                                {q.required === false && (
                                  <StatusBadge>Optional</StatusBadge>
                                )}
                              </div>
                              <p className="text-xs text-ink-muted leading-relaxed">
                                {q.description}
                              </p>
                            </div>

                            <button
                              type="button"
                              onClick={() => toggleWhy(q.id)}
                              aria-expanded={isWhyOpen}
                              className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                                isWhyOpen
                                  ? "bg-brand-tint border-brand/30 text-brand-ink"
                                  : "bg-subtle border-hairline text-ink-muted hover:text-ink-primary"
                              }`}
                            >
                              <HelpCircle className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">
                                Why &amp; example
                              </span>
                            </button>
                          </div>

                          {isWhyOpen && (
                            <div className="rounded-lg bg-subtle px-4 py-3 text-xs space-y-1.5 text-ink-secondary">
                              <div className="flex items-start gap-2">
                                <Info className="w-3.5 h-3.5 text-brand-ink shrink-0 mt-0.5" />
                                <span>
                                  <strong className="text-ink-primary">
                                    Why it matters:
                                  </strong>{" "}
                                  {q.why_it_matters}
                                </span>
                              </div>
                              {q.example && (
                                <div className="pl-5 text-ink-muted">
                                  <strong className="text-ink-secondary">
                                    Example:
                                  </strong>{" "}
                                  {q.example}
                                </div>
                              )}
                            </div>
                          )}

                          {q.question_type === "numeric" ? (
                            <div className="space-y-2.5">
                              <div className="relative">
                                <DollarSign className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                <input
                                  id={inputId}
                                  type="number"
                                  min={q.min_value ?? 0}
                                  max={q.max_value}
                                  step="any"
                                  placeholder={
                                    q.default_value !== undefined
                                      ? `e.g. ${q.default_value}`
                                      : "Enter amount"
                                  }
                                  value={currentValue ?? ""}
                                  onChange={(e) =>
                                    handleNumericChange(q, e.target.value)
                                  }
                                  className="w-full bg-subtle border border-hairline rounded-lg pl-9 pr-24 py-2.5 text-sm font-mono tabular-nums text-ink-primary placeholder:text-ink-muted focus:outline-none focus:border-brand transition-colors"
                                />
                                {q.unit && (
                                  <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-medium text-ink-muted">
                                    {q.unit}
                                  </span>
                                )}
                              </div>

                              {presets && (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-xs text-ink-muted mr-1">
                                    Quick fill:
                                  </span>
                                  {presets.map((presetVal) => {
                                    const selected =
                                      Number(currentValue) === presetVal &&
                                      currentValue !== undefined &&
                                      currentValue !== "";
                                    return (
                                      <button
                                        key={presetVal}
                                        type="button"
                                        onClick={() =>
                                          handleNumericChange(
                                            q,
                                            String(presetVal)
                                          )
                                        }
                                        className={`px-2.5 py-1 rounded-md text-xs font-mono tabular-nums border transition-colors ${
                                          selected
                                            ? "bg-brand-tint border-brand text-brand-ink font-semibold"
                                            : "bg-subtle border-hairline text-ink-secondary hover:text-ink-primary"
                                        }`}
                                      >
                                        {formatPreset(presetVal)}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div
                              role="radiogroup"
                              aria-label={q.title}
                              className="grid grid-cols-1 gap-2"
                            >
                              {q.options?.map((opt) => {
                                const selected = currentValue === opt.value;
                                return (
                                  <button
                                    key={opt.value}
                                    type="button"
                                    role="radio"
                                    aria-checked={selected}
                                    onClick={() =>
                                      handleSelectOption(q.id, opt.value)
                                    }
                                    className={`w-full text-left p-3.5 rounded-lg border transition-colors flex items-start justify-between gap-3 ${
                                      selected
                                        ? "bg-brand-tint border-brand"
                                        : "bg-subtle border-hairline hover:border-hairline-strong"
                                    }`}
                                  >
                                    <div className="space-y-0.5">
                                      <div
                                        className={`text-sm font-semibold ${
                                          selected
                                            ? "text-brand-ink"
                                            : "text-ink-primary"
                                        }`}
                                      >
                                        {opt.label}
                                      </div>
                                      {opt.description && (
                                        <div className="text-xs text-ink-muted leading-relaxed">
                                          {opt.description}
                                        </div>
                                      )}
                                    </div>
                                    <div
                                      className={`w-4 h-4 rounded-full border shrink-0 mt-1 flex items-center justify-center ${
                                        selected
                                          ? "border-brand bg-brand"
                                          : "border-hairline-strong"
                                      }`}
                                    >
                                      {selected && (
                                        <div className="w-1.5 h-1.5 rounded-full bg-white" />
                                      )}
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          {qErr && (
                            <p className="text-xs text-danger font-semibold">
                              {qErr}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Step 1 Live Household Cash-Flow Preview */}
                  {currentStep === 1 &&
                    (cashFlowPreview.surplus !== null ||
                      cashFlowPreview.emergencyTarget !== null) && (
                      <div className="p-6 bg-subtle space-y-3">
                        <div className="flex items-center justify-between text-xs font-semibold text-ink-primary">
                          <span className="flex items-center gap-2">
                            <Wallet className="w-4 h-4 text-brand-ink" />
                            <span>Live Budget Check</span>
                          </span>
                          <span className="font-normal text-ink-muted">
                            Calculated from entries above
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                          {cashFlowPreview.surplus !== null && (
                            <div>
                              <div className="text-ink-muted">
                                Monthly Surplus
                              </div>
                              <div
                                className={`text-base font-bold font-mono tabular-nums mt-0.5 ${
                                  cashFlowPreview.surplus >= 0
                                    ? "text-positive"
                                    : "text-danger"
                                }`}
                              >
                                ${cashFlowPreview.surplus.toLocaleString()}/mo
                              </div>
                            </div>
                          )}
                          {cashFlowPreview.savingsRate !== null && (
                            <div>
                              <div className="text-ink-muted">
                                Free Cash-Flow Rate
                              </div>
                              <div className="text-base font-bold font-mono tabular-nums text-ink-primary mt-0.5">
                                {cashFlowPreview.savingsRate.toFixed(1)}%
                              </div>
                            </div>
                          )}
                          {cashFlowPreview.emergencyTarget !== null && (
                            <div>
                              <div className="text-ink-muted">
                                6-Mo Safety Target
                              </div>
                              <div className="text-base font-bold font-mono tabular-nums text-brand-ink mt-0.5">
                                $
                                {cashFlowPreview.emergencyTarget.toLocaleString()}
                              </div>
                            </div>
                          )}
                        </div>

                        {cashFlowPreview.exceedsSurplus && (
                          <p className="text-xs text-warning flex items-center gap-1.5 pt-1">
                            <AlertTriangle className="w-4 h-4 shrink-0" />
                            <span>
                              Your planned monthly contribution ($
                              {cashFlowPreview.contrib.toLocaleString()}) exceeds
                              your estimated monthly surplus ($
                              {Math.max(
                                0,
                                cashFlowPreview.surplus ?? 0
                              ).toLocaleString()}
                              ).
                            </span>
                          </p>
                        )}
                      </div>
                    )}

                  {/* Footer Actions */}
                  <div className="px-6 py-4 flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={handlePrev}
                      disabled={currentStepIdx === 0 || submitting}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-hairline bg-surface hover:bg-subtle disabled:opacity-35 disabled:pointer-events-none text-xs sm:text-sm font-semibold text-ink-secondary transition-colors"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>Back</span>
                    </button>

                    {currentStepIdx < stepNumbers.length - 1 ? (
                      <button
                        type="button"
                        onClick={handleNext}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-brand hover:bg-brand-hover text-white font-semibold text-xs sm:text-sm transition-colors"
                      >
                        <span>Continue</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleSubmit()}
                        disabled={submitting}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-brand hover:bg-brand-hover disabled:opacity-50 text-white font-semibold text-xs sm:text-sm transition-colors"
                      >
                        {submitting ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>Building Profile...</span>
                          </>
                        ) : (
                          <>
                            <ShieldCheck className="w-4 h-4" />
                            <span>Complete Profile</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })()
        )}
      </main>
    </div>
  );
}
