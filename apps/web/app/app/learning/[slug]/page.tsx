"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  BookOpen,
  Brain,
  CheckCircle2,
  MessageSquare,
  RotateCcw,
  Send,
  ShieldCheck,
  Sliders,
  XCircle,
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
  AITutorResponse,
  LearningModuleDetail,
  QuizAttemptResponse,
  askAITutor,
  getLearningModule,
  getQuizHistory,
  submitQuiz,
} from "@/lib/learning";

export default function LearningLessonPage() {
  const router = useRouter();
  const params = useParams();
  const slug = params?.slug as string;
  const { user, isLoading: authLoading } = useAuth();

  const [module, setModule] = useState<LearningModuleDetail | null>(null);
  const [activeTab, setActiveTab] = useState<"lesson" | "tutor" | "quiz">(
    "lesson"
  );
  const [explanationMode, setExplanationMode] = useState<
    "standard" | "eli5" | "quant"
  >("standard");
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedAnswers, setSelectedAnswers] = useState<
    Record<string, number>
  >({});
  const [isSubmittingQuiz, setIsSubmittingQuiz] = useState<boolean>(false);
  const [quizError, setQuizError] = useState<string | null>(null);
  const [quizResult, setQuizResult] = useState<QuizAttemptResponse | null>(
    null
  );

  const [tutorQuery, setTutorQuery] = useState<string>("");
  const [tutorMode, setTutorMode] = useState<
    "clarify" | "eli5" | "quant" | "profile_context" | "quiz_help"
  >("clarify");
  const [isTutorLoading, setIsTutorLoading] = useState<boolean>(false);
  const [chatMessages, setChatMessages] = useState<
    Array<{
      sender: "user" | "tutor";
      text: string;
      concepts?: string[];
      followups?: string[];
      isAdvisoryRefusal?: boolean;
    }>
  >([]);

  const [sandboxMonthly, setSandboxMonthly] = useState<number>(500);
  const [sandboxYears, setSandboxYears] = useState<number>(20);
  const [sandboxReturn, setSandboxReturn] = useState<number>(8.0);
  const [sandboxFee, setSandboxFee] = useState<number>(0.25);

  useEffect(() => {
    if (!authLoading && !user) {
      router.push("/login");
    }
  }, [user, authLoading, router]);

  const loadModuleData = async () => {
    if (!slug) return;
    setIsLoading(true);
    setError(null);
    try {
      const data = await getLearningModule(slug);
      setModule(data);

      const history = await getQuizHistory(slug).catch(() => []);
      if (history.length > 0) {
        setQuizResult(history[0]);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load lesson");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (user && slug) {
      loadModuleData();
    }
  }, [user, slug]);

  const handleQuizSubmit = async () => {
    if (!module || !slug) return;
    setQuizError(null);
    if (Object.keys(selectedAnswers).length < module.quiz_questions.length) {
      setQuizError("Please answer all questions before submitting.");
      return;
    }

    setIsSubmittingQuiz(true);
    try {
      const result = await submitQuiz(slug, selectedAnswers);
      setQuizResult(result);
      setModule((prev) =>
        prev
          ? {
              ...prev,
              completed: result.passed || prev.completed,
              progress: result.passed
                ? 100
                : Math.max(Number(prev.progress), 75),
              best_score: Math.max(
                Number(prev.best_score || 0),
                Number(result.score)
              ),
            }
          : null
      );
    } catch (err: unknown) {
      setQuizError(
        err instanceof Error ? err.message : "Quiz submission failed."
      );
    } finally {
      setIsSubmittingQuiz(false);
    }
  };

  const handleAskTutor = async (
    queryText?: string,
    modeOverride?: "clarify" | "eli5" | "quant" | "profile_context"
  ) => {
    const q = queryText || tutorQuery;
    const m = modeOverride || tutorMode;
    if (!q.trim() || !slug) return;

    setChatMessages((prev) => [...prev, { sender: "user", text: q }]);
    if (!queryText) setTutorQuery("");
    setIsTutorLoading(true);

    try {
      const res: AITutorResponse = await askAITutor(slug, q, m);
      setChatMessages((prev) => [
        ...prev,
        {
          sender: "tutor",
          text: res.explanation,
          concepts: res.concepts_referenced,
          followups: res.suggested_followups,
          isAdvisoryRefusal: res.is_advisory_refusal,
        },
      ]);
    } catch (err: unknown) {
      setChatMessages((prev) => [
        ...prev,
        {
          sender: "tutor",
          text: `Could not retrieve AI Tutor response: ${
            err instanceof Error ? err.message : "Please try again."
          }`,
        },
      ]);
    } finally {
      setIsTutorLoading(false);
    }
  };

  const rNet = (sandboxReturn - sandboxFee) / 100 / 12;
  const rGross = sandboxReturn / 100 / 12;
  const nMonths = sandboxYears * 12;
  const netBalance = Math.round(
    sandboxMonthly * ((Math.pow(1 + rNet, nMonths) - 1) / (rNet || 0.0001))
  );
  const grossBalance = Math.round(
    sandboxMonthly * ((Math.pow(1 + rGross, nMonths) - 1) / (rGross || 0.0001))
  );
  const totalContributed = sandboxMonthly * nMonths;
  const feeLoss = Math.max(0, Math.round(grossBalance - netBalance));

  if (authLoading || isLoading) {
    return (
      <AppShell>
        <LoadingState message="Loading interactive lesson..." />
      </AppShell>
    );
  }

  if (error || !module) {
    return (
      <AppShell>
        <div className="space-y-4">
          <ErrorBanner
            message={error || "Module not found"}
            onRetry={loadModuleData}
          />
          <Link
            href="/app/learning"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-ink hover:underline"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Return to Learning Hub</span>
          </Link>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-4">
          <Link
            href="/app/learning"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-muted hover:text-ink-primary transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Learning Hub</span>
          </Link>
        </div>

        <PageHeader
          title={module.title}
          description={module.summary}
          meta={
            <>
              <StatusBadge>{module.category}</StatusBadge>
              <StatusBadge>{module.difficulty}</StatusBadge>
              {module.completed && (
                <StatusBadge tone="positive">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Mastered</span>
                </StatusBadge>
              )}
            </>
          }
          actions={
            <div
              role="tablist"
              aria-label="Lesson views"
              className="flex items-center gap-1 bg-subtle p-1 rounded-lg border border-hairline"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "lesson"}
                onClick={() => setActiveTab("lesson")}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                  activeTab === "lesson"
                    ? "bg-surface text-ink-primary shadow-card"
                    : "text-ink-muted hover:text-ink-primary"
                }`}
              >
                <BookOpen className="h-3.5 w-3.5" />
                <span>Lesson</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "tutor"}
                onClick={() => setActiveTab("tutor")}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                  activeTab === "tutor"
                    ? "bg-surface text-ink-primary shadow-card"
                    : "text-ink-muted hover:text-ink-primary"
                }`}
              >
                <Brain className="h-3.5 w-3.5" />
                <span>AI Tutor</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "quiz"}
                onClick={() => setActiveTab("quiz")}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                  activeTab === "quiz"
                    ? "bg-surface text-ink-primary shadow-card"
                    : "text-ink-muted hover:text-ink-primary"
                }`}
              >
                <Award className="h-3.5 w-3.5" />
                <span>
                  Quiz{module.best_score ? ` (${module.best_score}%)` : ""}
                </span>
              </button>
            </div>
          }
        />

        {/* TAB 1: LESSON */}
        {activeTab === "lesson" && (
          <div className="space-y-6">
            <div className="rounded-xl border border-hairline bg-surface shadow-card divide-y divide-hairline overflow-hidden">
              <div className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-subtle">
                <span className="text-xs font-semibold text-ink-secondary">
                  Explanation Depth
                </span>
                <div className="flex items-center gap-1 bg-surface p-1 rounded-lg border border-hairline">
                  {(
                    [
                      { id: "standard", label: "Core Concept" },
                      { id: "eli5", label: "Everyday Analogy" },
                      { id: "quant", label: "Quantitative Rigor" },
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => setExplanationMode(mode.id)}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                        explanationMode === mode.id
                          ? "bg-brand text-white"
                          : "text-ink-muted hover:text-ink-primary"
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-6 space-y-5">
                <div className="max-w-[68ch] text-sm sm:text-base text-ink-secondary leading-relaxed whitespace-pre-line">
                  {explanationMode === "standard" && module.concept}
                  {explanationMode === "eli5" && module.eli5}
                  {explanationMode === "quant" && module.quant}
                </div>
              </div>

              <div className="p-6 bg-subtle space-y-2">
                <h2 className="text-xs font-bold text-brand-ink">
                  Practical Context &amp; Case Study
                </h2>
                <p className="text-sm text-ink-primary leading-relaxed max-w-[68ch] whitespace-pre-line">
                  {module.example}
                </p>
              </div>

              <div className="p-6 space-y-3">
                <h2 className="text-xs font-bold text-ink-secondary uppercase tracking-wider">
                  Key Takeaways
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {module.key_takeaways.map((item, idx) => (
                    <div
                      key={idx}
                      className="flex items-start gap-2 text-xs text-ink-secondary leading-relaxed"
                    >
                      <CheckCircle2 className="h-4 w-4 text-positive shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Interactive Compound Growth & Fee Drag Sandbox */}
            <section className="rounded-xl border border-hairline bg-surface p-6 shadow-card space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-hairline pb-4">
                <div className="flex items-center gap-2">
                  <Sliders className="h-4 w-4 text-brand-ink" />
                  <h2 className="text-base font-bold text-ink-primary">
                    Interactive Fee Drag &amp; Compounding Explorer
                  </h2>
                </div>
                <span className="text-xs text-ink-muted">
                  Updates live as you adjust sliders
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                <div>
                  <div className="flex justify-between text-xs mb-2">
                    <label
                      htmlFor="sb-monthly"
                      className="font-semibold text-ink-secondary"
                    >
                      Monthly Addition
                    </label>
                    <span className="font-mono tabular-nums font-bold text-ink-primary">
                      ${sandboxMonthly}
                    </span>
                  </div>
                  <input
                    id="sb-monthly"
                    type="range"
                    min="100"
                    max="3000"
                    step="100"
                    value={sandboxMonthly}
                    onChange={(e) => setSandboxMonthly(Number(e.target.value))}
                    className="w-full accent-brand cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-2">
                    <label
                      htmlFor="sb-years"
                      className="font-semibold text-ink-secondary"
                    >
                      Years
                    </label>
                    <span className="font-mono tabular-nums font-bold text-ink-primary">
                      {sandboxYears} yrs
                    </span>
                  </div>
                  <input
                    id="sb-years"
                    type="range"
                    min="5"
                    max="40"
                    step="1"
                    value={sandboxYears}
                    onChange={(e) => setSandboxYears(Number(e.target.value))}
                    className="w-full accent-brand cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-2">
                    <label
                      htmlFor="sb-return"
                      className="font-semibold text-ink-secondary"
                    >
                      Gross Return
                    </label>
                    <span className="font-mono tabular-nums font-bold text-positive">
                      {sandboxReturn}%
                    </span>
                  </div>
                  <input
                    id="sb-return"
                    type="range"
                    min="3.0"
                    max="14.0"
                    step="0.5"
                    value={sandboxReturn}
                    onChange={(e) => setSandboxReturn(Number(e.target.value))}
                    className="w-full accent-positive cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-2">
                    <label
                      htmlFor="sb-fee"
                      className="font-semibold text-ink-secondary"
                    >
                      Expense Fee Drag
                    </label>
                    <span className="font-mono tabular-nums font-bold text-danger">
                      {sandboxFee}%
                    </span>
                  </div>
                  <input
                    id="sb-fee"
                    type="range"
                    min="0.05"
                    max="2.5"
                    step="0.05"
                    value={sandboxFee}
                    onChange={(e) => setSandboxFee(Number(e.target.value))}
                    className="w-full accent-danger cursor-pointer"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 bg-subtle p-4 rounded-lg text-xs">
                <div>
                  <span className="text-ink-muted">Total Contributed</span>
                  <div className="text-base font-bold font-mono tabular-nums text-ink-primary mt-0.5">
                    ${totalContributed.toLocaleString()}
                  </div>
                </div>
                <div>
                  <span className="text-ink-muted">Gross (0% Fee)</span>
                  <div className="text-base font-bold font-mono tabular-nums text-brand-ink mt-0.5">
                    ${grossBalance.toLocaleString()}
                  </div>
                </div>
                <div>
                  <span className="text-ink-muted">Net Ending Value</span>
                  <div className="text-base font-bold font-mono tabular-nums text-positive mt-0.5">
                    ${netBalance.toLocaleString()}
                  </div>
                </div>
                <div>
                  <span className="text-ink-muted">Fee Drag Cost</span>
                  <div className="text-base font-bold font-mono tabular-nums text-danger mt-0.5">
                    -${feeLoss.toLocaleString()}
                  </div>
                </div>
              </div>
            </section>

            {/* Bottom Navigation Prompt */}
            <div className="rounded-xl border border-hairline bg-surface p-4 flex flex-col sm:flex-row items-center justify-between gap-4 shadow-card">
              <div className="flex items-center gap-2.5 text-xs text-ink-secondary">
                <ShieldCheck className="h-4 w-4 text-positive shrink-0" />
                <span>
                  Test your understanding or ask the AI Tutor follow-up
                  questions.
                </span>
              </div>
              <div className="flex items-center gap-2.5 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setActiveTab("tutor")}
                  className="flex-1 sm:flex-initial px-4 py-2 rounded-lg text-xs font-semibold border border-hairline bg-subtle hover:border-hairline-strong text-ink-primary transition-colors flex items-center justify-center gap-1.5"
                >
                  <Brain className="h-4 w-4 text-brand-ink" />
                  <span>Ask AI Tutor</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("quiz")}
                  className="flex-1 sm:flex-initial px-5 py-2 rounded-lg text-xs font-semibold bg-brand hover:bg-brand-hover text-white transition-colors flex items-center justify-center gap-1.5"
                >
                  <Award className="h-4 w-4" />
                  <span>Take Quiz</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: AI TUTOR */}
        {activeTab === "tutor" && (
          <div className="rounded-xl border border-hairline bg-surface shadow-card divide-y divide-hairline overflow-hidden">
            <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-bold text-ink-primary">
                  FinSight AI Financial Tutor
                </h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  Grounded in {module.title} and calibrated to your experience
                  level
                </p>
              </div>

              <div className="flex items-center gap-1 bg-subtle p-1 rounded-lg border border-hairline">
                {(
                  [
                    { id: "clarify", label: "Clarify" },
                    { id: "eli5", label: "Analogy" },
                    { id: "quant", label: "Quant" },
                    { id: "profile_context", label: "Profile Lens" },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setTutorMode(m.id)}
                    className={`px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                      tutorMode === m.id
                        ? "bg-brand text-white"
                        : "text-ink-muted hover:text-ink-primary"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="px-5 py-3 bg-subtle flex items-center gap-2 overflow-x-auto">
              <span className="text-xs font-semibold text-ink-muted shrink-0">
                Try asking:
              </span>
              {[
                `How does ${module.title} protect my wealth?`,
                "Explain this with an everyday analogy",
                "What is the mathematical formula?",
                "How does this relate to my risk profile?",
              ].map((promptText, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleAskTutor(promptText)}
                  className="whitespace-nowrap px-3 py-1.5 rounded-lg text-xs bg-surface border border-hairline hover:border-hairline-strong text-ink-secondary hover:text-ink-primary transition-colors"
                >
                  {promptText}
                </button>
              ))}
            </div>

            <div className="p-5 min-h-[340px] flex flex-col justify-between space-y-5">
              {chatMessages.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center py-10 space-y-2">
                  <MessageSquare className="h-7 w-7 text-brand-ink" />
                  <h3 className="text-sm font-bold text-ink-primary">
                    Ask a question about {module.title}
                  </h3>
                  <p className="text-xs text-ink-muted max-w-md leading-relaxed">
                    Select a quick prompt above or ask anything below for clear,
                    non-advisory educational explanations.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {chatMessages.map((msg, index) => (
                    <div
                      key={index}
                      className={`flex flex-col ${
                        msg.sender === "user" ? "items-end" : "items-start"
                      }`}
                    >
                      <div
                        className={`max-w-2xl rounded-xl p-4 text-xs sm:text-sm leading-relaxed ${
                          msg.sender === "user"
                            ? "bg-brand text-white"
                            : "bg-subtle border border-hairline text-ink-primary"
                        }`}
                      >
                        {msg.sender === "tutor" && msg.isAdvisoryRefusal && (
                          <div className="mb-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-warning-tint text-warning border border-warning/30 text-xs font-bold">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                            <span>Non-Advisory Educational Boundary</span>
                          </div>
                        )}
                        <div className="whitespace-pre-line">{msg.text}</div>

                        {msg.sender === "tutor" &&
                          msg.followups &&
                          msg.followups.length > 0 && (
                            <div className="mt-3 pt-3 border-t border-hairline flex flex-wrap gap-1.5">
                              {msg.followups.map((f, fi) => (
                                <button
                                  key={fi}
                                  type="button"
                                  onClick={() => handleAskTutor(f)}
                                  className="text-xs px-2.5 py-1 rounded-md bg-surface border border-hairline hover:border-brand text-brand-ink transition-colors text-left"
                                >
                                  {f}
                                </button>
                              ))}
                            </div>
                          )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="pt-4 border-t border-hairline space-y-2">
                <div className="flex items-center gap-2">
                  <label htmlFor="tutor-question" className="sr-only">
                    Question for AI Tutor
                  </label>
                  <input
                    id="tutor-question"
                    type="text"
                    value={tutorQuery}
                    onChange={(e) => setTutorQuery(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && handleAskTutor()}
                    placeholder={`Ask about ${module.title}...`}
                    disabled={isTutorLoading}
                    className="flex-1 bg-subtle border border-hairline rounded-lg px-3.5 py-2.5 text-xs sm:text-sm text-ink-primary placeholder:text-ink-muted focus:outline-none focus:border-brand"
                  />
                  <button
                    type="button"
                    onClick={() => handleAskTutor()}
                    disabled={isTutorLoading || !tutorQuery.trim()}
                    className="px-4 py-2.5 rounded-lg bg-brand hover:bg-brand-hover disabled:opacity-45 text-white font-semibold text-xs flex items-center gap-1.5 transition-colors"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>{isTutorLoading ? "Sending..." : "Ask"}</span>
                  </button>
                </div>
                <p className="text-xs text-ink-muted">
                  Educational tutor only &mdash; does not provide individualized
                  buy/sell advice.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: QUIZ */}
        {activeTab === "quiz" && (
          <div className="space-y-6">
            <div className="rounded-xl border border-hairline bg-surface p-5 shadow-card flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-bold text-ink-primary">
                  {module.title} &mdash; Comprehension Check
                </h2>
                <p className="text-xs text-ink-muted mt-1">
                  Score 70% or higher to mark this module complete.
                </p>
              </div>

              {quizResult && (
                <StatusBadge tone={quizResult.passed ? "positive" : "danger"}>
                  <span className="font-mono tabular-nums font-bold">
                    {quizResult.score}% ({quizResult.correct_count}/
                    {quizResult.total_questions}) &middot;{" "}
                    {quizResult.passed ? "Passed" : "Needs Review"}
                  </span>
                </StatusBadge>
              )}
            </div>

            {quizError && <ErrorBanner message={quizError} />}

            <div className="rounded-xl border border-hairline bg-surface shadow-card divide-y divide-hairline overflow-hidden">
              {module.quiz_questions.map((q, qIndex) => {
                const feedbackItem = quizResult?.feedback.find(
                  (f) => f.id === q.id
                );
                const selectedIdx = selectedAnswers[q.id];

                return (
                  <div key={q.id} className="p-6 space-y-4">
                    <div className="flex items-start justify-between gap-4">
                      <div className="space-y-1">
                        <span className="text-xs font-mono font-bold text-brand-ink">
                          Question {qIndex + 1} of {module.quiz_questions.length}
                        </span>
                        <h3 className="text-sm sm:text-base font-semibold text-ink-primary">
                          {q.question}
                        </h3>
                      </div>

                      {feedbackItem && (
                        <StatusBadge
                          tone={feedbackItem.is_correct ? "positive" : "danger"}
                        >
                          {feedbackItem.is_correct ? (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          ) : (
                            <XCircle className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {feedbackItem.is_correct ? "Correct" : "Incorrect"}
                          </span>
                        </StatusBadge>
                      )}
                    </div>

                    <div className="space-y-2">
                      {q.options.map((optionText, optIdx) => {
                        const isChosen = selectedIdx === optIdx;
                        let optionStyle =
                          "border-hairline bg-subtle hover:border-hairline-strong text-ink-primary";

                        if (feedbackItem) {
                          if (optIdx === feedbackItem.correct_index) {
                            optionStyle =
                              "border-positive bg-positive-tint text-positive font-semibold";
                          } else if (isChosen && !feedbackItem.is_correct) {
                            optionStyle =
                              "border-danger bg-danger-tint text-danger";
                          }
                        } else if (isChosen) {
                          optionStyle =
                            "border-brand bg-brand-tint text-brand-ink font-semibold";
                        }

                        return (
                          <button
                            key={optIdx}
                            type="button"
                            onClick={() =>
                              setSelectedAnswers((prev) => ({
                                ...prev,
                                [q.id]: optIdx,
                              }))
                            }
                            disabled={isSubmittingQuiz}
                            className={`w-full text-left p-3.5 rounded-lg border text-xs sm:text-sm flex items-center gap-3 transition-colors ${optionStyle}`}
                          >
                            <span className="h-6 w-6 rounded-full text-xs font-mono font-bold flex items-center justify-center shrink-0 border border-current">
                              {String.fromCharCode(65 + optIdx)}
                            </span>
                            <span className="flex-1">{optionText}</span>
                          </button>
                        );
                      })}
                    </div>

                    {feedbackItem && (
                      <div className="text-xs text-ink-secondary leading-relaxed bg-subtle p-3.5 rounded-lg border border-hairline">
                        <strong className="text-ink-primary">
                          Explanation:{" "}
                        </strong>
                        {feedbackItem.explanation}
                      </div>
                    )}
                  </div>
                );
              })}

              <div className="p-5 flex flex-col sm:flex-row items-center justify-between gap-4 bg-subtle">
                <div className="text-xs text-ink-muted font-mono tabular-nums">
                  {Object.keys(selectedAnswers).length} of{" "}
                  {module.quiz_questions.length} answered
                </div>
                <div className="flex items-center gap-3 w-full sm:w-auto">
                  {quizResult && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedAnswers({});
                        setQuizResult(null);
                      }}
                      className="flex-1 sm:flex-initial px-4 py-2 rounded-lg text-xs font-semibold border border-hairline bg-surface hover:bg-subtle text-ink-primary flex items-center justify-center gap-1.5"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Retake</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleQuizSubmit}
                    disabled={
                      isSubmittingQuiz ||
                      Object.keys(selectedAnswers).length <
                        module.quiz_questions.length
                    }
                    className="flex-1 sm:flex-initial px-5 py-2 rounded-lg text-xs font-semibold bg-brand hover:bg-brand-hover disabled:opacity-45 text-white flex items-center justify-center gap-1.5"
                  >
                    <Award className="h-4 w-4" />
                    <span>
                      {isSubmittingQuiz ? "Grading..." : "Submit Quiz"}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
