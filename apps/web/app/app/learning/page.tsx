"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Search,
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
  LearningModuleSummary,
  LearningSummary,
  getLearningSummary,
  listLearningModules,
} from "@/lib/learning";

const CATEGORIES = [
  "All",
  "Basics",
  "Risk",
  "Portfolio",
  "Stocks",
  "Funds",
  "Financial Statements",
  "Valuation",
  "Macroeconomics",
];

export default function LearningHubPage() {
  const router = useRouter();
  const { user, isLoading: authLoading } = useAuth();

  const [modules, setModules] = useState<LearningModuleSummary[]>([]);
  const [summary, setSummary] = useState<LearningSummary | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [selectedDifficulty, setSelectedDifficulty] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && !user) {
      router.push("/login");
    }
  }, [user, authLoading, router]);

  const loadData = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [mods, sum] = await Promise.all([
        listLearningModules(selectedCategory, selectedDifficulty),
        getLearningSummary().catch(() => null),
      ]);
      setModules(mods);
      if (sum) setSummary(sum);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Failed to load curriculum"
      );
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (user) {
      loadData();
    }
  }, [user, selectedCategory, selectedDifficulty]);

  const filteredModules = modules.filter((m) => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return (
      m.title.toLowerCase().includes(q) ||
      m.summary.toLowerCase().includes(q)
    );
  });

  return (
    <AppShell>
      <div className="space-y-8">
        <PageHeader
          title="Financial Learning Hub"
          description="Eight plain-English curriculum modules pairing core financial theory with interactive calculators, comprehension quizzes, and AI Tutor explanations."
          actions={
            <Link
              href="/app/simulation"
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-hairline bg-surface hover:bg-subtle text-xs font-semibold text-ink-primary transition-colors"
            >
              <span>Open Growth Simulator</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          }
        />

        {/* Progress KPI Strip */}
        {summary && (
          <div className="rounded-xl border border-hairline bg-surface shadow-card overflow-hidden">
            <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-hairline">
              <MetricCell
                label="Curriculum Completion"
                value={`${summary.overall_completion_pct}%`}
                tone="brand"
              />
              <MetricCell
                label="Modules Passed"
                value={`${summary.completed_modules} / ${summary.total_modules}`}
                tone="positive"
              />
              <MetricCell
                label="Average Quiz Score"
                value={
                  summary.average_quiz_score
                    ? `${summary.average_quiz_score}%`
                    : "—"
                }
              />
            </div>
            <div className="h-1.5 w-full bg-subtle">
              <div
                className="h-full bg-brand transition-all duration-500"
                style={{
                  width: `${Number(summary.overall_completion_pct) || 0}%`,
                }}
              />
            </div>
          </div>
        )}

        {/* Filter & Search Bar */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {CATEGORIES.map((cat) => {
              const isActive = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`whitespace-nowrap px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors border ${
                    isActive
                      ? "bg-brand border-brand text-white"
                      : "bg-surface border-hairline text-ink-secondary hover:bg-subtle hover:text-ink-primary"
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <label htmlFor="learning-search" className="sr-only">
                Search learning concepts
              </label>
              <input
                id="learning-search"
                type="text"
                placeholder="Search concepts..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full sm:w-52 bg-surface border border-hairline rounded-lg pl-9 pr-3 py-2 text-xs text-ink-primary placeholder:text-ink-muted focus:outline-none focus:border-brand"
              />
            </div>

            <label htmlFor="learning-difficulty" className="sr-only">
              Difficulty level
            </label>
            <select
              id="learning-difficulty"
              value={selectedDifficulty}
              onChange={(e) => setSelectedDifficulty(e.target.value)}
              className="bg-surface border border-hairline rounded-lg px-3 py-2 text-xs text-ink-primary focus:outline-none focus:border-brand"
            >
              <option value="all">All Levels</option>
              <option value="beginner">Beginner</option>
              <option value="intermediate">Intermediate</option>
              <option value="advanced">Advanced</option>
            </select>
          </div>
        </div>

        {/* Modules List */}
        {isLoading ? (
          <LoadingState message="Loading curriculum modules..." />
        ) : error ? (
          <ErrorBanner message={error} onRetry={loadData} />
        ) : filteredModules.length === 0 ? (
          <EmptyState
            icon={BookOpen}
            title="No modules match your filters"
            description="Try clearing the search term or switching back to All categories."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredModules.map((mod) => {
              const progNum = Number(mod.progress) || 0;
              return (
                <article
                  key={mod.id}
                  className="flex flex-col justify-between rounded-xl border border-hairline bg-surface p-5 shadow-card hover:border-hairline-strong transition-colors space-y-5"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <StatusBadge>{mod.category}</StatusBadge>
                      <div className="flex items-center gap-2">
                        <span className="text-xs capitalize text-ink-muted">
                          {mod.difficulty}
                        </span>
                        {mod.completed && (
                          <StatusBadge tone="positive">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Passed</span>
                          </StatusBadge>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <h2 className="text-base font-bold text-ink-primary">
                        {mod.title}
                      </h2>
                      <p className="text-xs text-ink-muted line-clamp-3 leading-relaxed">
                        {mod.summary}
                      </p>
                    </div>
                  </div>

                  <div className="pt-4 border-t border-hairline space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-ink-muted">Progress</span>
                      <span className="font-mono tabular-nums font-semibold text-ink-primary">
                        {progNum}%
                      </span>
                    </div>

                    <div className="w-full bg-subtle h-1.5 rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${
                          mod.completed ? "bg-positive" : "bg-brand"
                        }`}
                        style={{ width: `${progNum}%` }}
                      />
                    </div>

                    <Link
                      href={`/app/learning/${mod.slug}`}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-hairline bg-subtle hover:bg-brand hover:border-brand hover:text-white text-xs font-semibold text-ink-primary transition-colors"
                    >
                      <span>
                        {mod.completed
                          ? "Review & Retake Quiz"
                          : progNum > 0
                            ? "Continue Lesson"
                            : "Start Lesson"}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
}
