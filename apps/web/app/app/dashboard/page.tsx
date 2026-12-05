"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BookOpen,
  Briefcase,
  ChevronRight,
  Compass,
  Eye,
  Plus,
  Search,
  Sliders,
  User,
} from "lucide-react";
import { useAuth } from "@/components/auth-context";
import { AppShell } from "@/components/app-shell";
import {
  LoadingState,
  MetricCell,
  PageHeader,
  StatusBadge,
} from "@/components/ui/primitives";
import { FinancialProfile, getProfile } from "@/lib/profile";
import {
  PortfolioAnalytics,
  getPortfolioAnalytics,
  listPortfolios,
} from "@/lib/portfolio";
import { ResearchRun, listProjects, listRuns } from "@/lib/research";
import { listNotifications, listWatchlists } from "@/lib/watchlists";
import { LearningSummary, getLearningSummary } from "@/lib/learning";

function formatLabel(raw?: string | null): string {
  if (!raw) return "—";
  return raw
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function DashboardPage() {
  const router = useRouter();
  const { user, isLoading: isAuthLoading } = useAuth();

  const [profile, setProfile] = useState<FinancialProfile | null>(null);
  const [analytics, setAnalytics] = useState<PortfolioAnalytics | null>(null);
  const [recentRuns, setRecentRuns] = useState<ResearchRun[]>([]);
  const [watchlistCount, setWatchlistCount] = useState<number>(0);
  const [unreadAlerts, setUnreadAlerts] = useState<number>(0);
  const [learning, setLearning] = useState<LearningSummary | null>(null);
  const [loadingOverview, setLoadingOverview] = useState<boolean>(true);

  useEffect(() => {
    if (!isAuthLoading && !user) {
      router.push("/login");
    }
  }, [user, isAuthLoading, router]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    async function loadOverview() {
      setLoadingOverview(true);
      try {
        const [prof, ports, projs, wls, notifs, learn] = await Promise.all([
          getProfile().catch(() => null),
          listPortfolios().catch(() => []),
          listProjects().catch(() => []),
          listWatchlists().catch(() => []),
          listNotifications(true).catch(() => ({
            notifications: [],
            total_unread: 0,
          })),
          getLearningSummary().catch(() => null),
        ]);

        if (!active) return;
        setProfile(prof);
        setWatchlistCount(wls.length);
        setUnreadAlerts(notifs.total_unread || 0);
        setLearning(learn);

        const [firstAnalytics, firstRuns] = await Promise.all([
          ports.length > 0
            ? getPortfolioAnalytics(ports[0].id).catch(() => null)
            : Promise.resolve(null),
          projs.length > 0
            ? listRuns(projs[0].id).catch(() => [])
            : Promise.resolve([]),
        ]);

        if (!active) return;
        setAnalytics(firstAnalytics);
        setRecentRuns(firstRuns.slice(0, 4));
      } finally {
        if (active) setLoadingOverview(false);
      }
    }
    loadOverview();
    return () => {
      active = false;
    };
  }, [user]);

  if (isAuthLoading || !user) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center">
        <LoadingState message="Loading your FinSight overview..." />
      </div>
    );
  }

  const totalValue = analytics
    ? `$${Number(analytics.total_value).toLocaleString(undefined, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`
    : "No portfolio";

  const retPct =
    analytics?.total_return_pct != null
      ? Number(analytics.total_return_pct) * 100
      : null;

  const returnSublabel = analytics
    ? retPct != null
      ? `${retPct >= 0 ? "+" : ""}${retPct.toFixed(2)}% total return · ${analytics.holdings_count} holdings`
      : `${analytics.holdings_count} holdings tracked`
    : "Create a portfolio to track live valuations";

  const returnTone: "default" | "positive" | "danger" =
    retPct == null ? "default" : retPct >= 0 ? "positive" : "danger";

  const workspaceRows = [
    {
      href: "/app/research",
      icon: Search,
      title: "Research Workspaces",
      status:
        recentRuns.length > 0
          ? `${recentRuns.length} recent research ${recentRuns.length === 1 ? "report" : "reports"}`
          : "Ready to run",
      summary:
        "Evidence-backed equity synthesis with SEC XBRL fundamentals, market data, and claim provenance.",
    },
    {
      href: "/app/portfolio",
      icon: Briefcase,
      title: "Portfolio Analysis",
      status: analytics
        ? `${analytics.portfolio_name} · ${analytics.holdings_count} holdings`
        : "Setup portfolio",
      summary:
        "Exact Decimal cost basis, realized & unrealized P&L, TWR, XIRR, sector exposure, and profile alignment.",
    },
    {
      href: "/app/watchlists",
      icon: Eye,
      title: "Watchlists & Scans",
      status:
        unreadAlerts > 0
          ? `${unreadAlerts} unread alert${unreadAlerts === 1 ? "" : "s"}`
          : `${watchlistCount} watchlist${watchlistCount === 1 ? "" : "s"}`,
      summary:
        "Monitor tracked equities for volatility spikes, drawdown alerts, momentum shifts, and valuation changes.",
    },
    {
      href: "/app/simulation",
      icon: Sliders,
      title: "Simulation & Projections",
      status: profile ? "Seeded from profile" : "Ready",
      summary:
        "Deterministic Bear, Base, and Bull growth projections incorporating monthly deposits, fees, and inflation.",
    },
    {
      href: "/app/learning",
      icon: BookOpen,
      title: "Interactive Learning & Tutor",
      status: learning
        ? `${learning.completed_modules}/${learning.total_modules} completed`
        : "8 modules",
      summary:
        "Master financial ratios, diversification, and valuation alongside interactive calculators and comprehension quizzes.",
    },
    {
      href: "/app/profile",
      icon: User,
      title: "Financial Profile & Goals",
      status: profile
        ? `${formatLabel(profile.risk_tolerance)} · v${profile.profile_version}`
        : "Not calibrated",
      summary:
        "Separates risk tolerance from real cash-flow risk capacity and tracks household emergency buffers.",
    },
  ];

  return (
    <AppShell>
      <div className="space-y-8">
        <PageHeader
          title={`Welcome back, ${user.name}`}
          description="Your unified workspace for portfolio diagnostics, cited equity research, forward projections, and investing clarity."
          actions={
            <>
              <Link
                href="/app/research"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-brand hover:bg-brand-hover text-white text-xs font-semibold transition-colors"
              >
                <Plus className="h-4 w-4" />
                <span>New Research Run</span>
              </Link>
              <Link
                href="/app/portfolio"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-hairline bg-surface hover:bg-subtle text-ink-primary text-xs font-semibold transition-colors"
              >
                <span>Open Portfolio</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </>
          }
        />

        {/* Onboarding Prompt if Profile Missing */}
        {!loadingOverview && !profile && (
          <div className="rounded-xl border border-brand/30 bg-brand-tint p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <Compass className="h-5 w-5 text-brand-ink shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h2 className="text-sm font-bold text-ink-primary">
                  Complete your 2-minute Financial Profile
                </h2>
                <p className="text-xs text-ink-secondary max-w-2xl leading-relaxed">
                  Tailor portfolio suitability alerts, simulation defaults, and
                  research explanations to your experience level and timeline.
                </p>
              </div>
            </div>
            <Link
              href="/app/onboarding"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-brand hover:bg-brand-hover text-white text-xs font-semibold shrink-0 transition-colors self-start sm:self-auto"
            >
              <span>Start Setup</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        )}

        {/* Executive KPI Strip */}
        <section aria-label="Account summary metrics">
          <div className="rounded-xl border border-hairline bg-surface shadow-card overflow-hidden grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-hairline">
            <MetricCell
              label="Primary Portfolio Valuation"
              value={loadingOverview ? "Loading..." : totalValue}
              sublabel={loadingOverview ? undefined : returnSublabel}
              tone={returnTone}
            />
            <MetricCell
              label="Risk Posture (Tolerance / Capacity)"
              value={
                loadingOverview
                  ? "Loading..."
                  : profile
                    ? `${formatLabel(profile.risk_tolerance)} / ${formatLabel(
                        profile.risk_capacity
                      )}`
                    : "Not calibrated"
              }
              sublabel={
                profile
                  ? `${formatLabel(profile.investment_horizon)} horizon · ${formatLabel(
                      profile.experience_level
                    )}`
                  : "Complete Financial Profile to unlock suitability checks"
              }
            />
            <MetricCell
              label="Watchlists & Alerts"
              value={
                loadingOverview
                  ? "Loading..."
                  : `${watchlistCount} Active`
              }
              sublabel={
                unreadAlerts > 0
                  ? `${unreadAlerts} unread scanner alert${unreadAlerts === 1 ? "" : "s"}`
                  : "No unread scanner alerts"
              }
              tone={unreadAlerts > 0 ? "warning" : "default"}
            />
            <MetricCell
              label="Learning Progress"
              value={
                loadingOverview
                  ? "Loading..."
                  : learning
                    ? `${Number(learning.overall_completion_pct).toFixed(0)}%`
                    : "0%"
              }
              sublabel={
                learning
                  ? `${learning.completed_modules} of ${learning.total_modules} modules mastered`
                  : "Explore 8 investing fundamentals modules"
              }
              tone="brand"
            />
          </div>
        </section>

        {/* Main 2-Column Overview */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Workspaces Directory */}
          <section
            aria-labelledby="workspaces-heading"
            className="lg:col-span-8 rounded-xl border border-hairline bg-surface shadow-card overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-hairline flex items-center justify-between">
              <h2
                id="workspaces-heading"
                className="text-base font-bold text-ink-primary"
              >
                Workspaces
              </h2>
              <span className="text-xs text-ink-muted">
                All platform capabilities
              </span>
            </div>

            <div className="divide-y divide-hairline">
              {workspaceRows.map((row) => {
                const Icon = row.icon;
                return (
                  <Link
                    key={row.href}
                    href={row.href}
                    className="group px-5 py-4 flex items-center justify-between gap-4 hover:bg-subtle transition-colors"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <Icon className="h-4 w-4 text-brand-ink shrink-0" />
                        <h3 className="text-sm font-bold text-ink-primary group-hover:text-brand-ink transition-colors">
                          {row.title}
                        </h3>
                        <StatusBadge>{row.status}</StatusBadge>
                      </div>
                      <p className="text-xs text-ink-muted leading-relaxed pl-6">
                        {row.summary}
                      </p>
                    </div>
                    <ChevronRight className="h-4 w-4 text-ink-muted group-hover:text-brand-ink group-hover:translate-x-0.5 transition-all shrink-0" />
                  </Link>
                );
              })}
            </div>
          </section>

          {/* Recent Equity Research Runs */}
          <section
            aria-labelledby="recent-research-heading"
            className="lg:col-span-4 rounded-xl border border-hairline bg-surface shadow-card overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-hairline flex items-center justify-between">
              <h2
                id="recent-research-heading"
                className="text-base font-bold text-ink-primary"
              >
                Recent Research
              </h2>
              <Link
                href="/app/research"
                className="text-xs font-semibold text-brand-ink hover:text-brand-ink-hover"
              >
                View all
              </Link>
            </div>

            {loadingOverview ? (
              <div className="p-6 text-xs text-ink-muted">
                Checking recent research runs...
              </div>
            ) : recentRuns.length === 0 ? (
              <div className="p-6 space-y-3">
                <p className="text-sm text-ink-secondary">
                  No equity research reports generated yet.
                </p>
                <p className="text-xs text-ink-muted leading-relaxed">
                  Launch a research run to pull SEC XBRL financials, live market
                  quotes, and source-grounded risk analysis.
                </p>
                <Link
                  href="/app/research"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-ink hover:text-brand-ink-hover"
                >
                  <span>Start your first report</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            ) : (
              <div className="divide-y divide-hairline">
                {recentRuns.map((run) => {
                  const tone =
                    run.status === "completed"
                      ? "positive"
                      : run.status === "completed_partial"
                        ? "warning"
                        : run.status === "failed"
                          ? "danger"
                          : "brand";
                  return (
                    <Link
                      key={run.id}
                      href="/app/research"
                      className="block px-5 py-3.5 hover:bg-subtle transition-colors space-y-1.5"
                    >
                      <p className="text-xs font-semibold text-ink-primary line-clamp-2">
                        {run.question}
                      </p>
                      <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
                        <StatusBadge tone={tone}>
                          {formatLabel(run.status)}
                        </StatusBadge>
                        <span className="font-mono tabular-nums">
                          {new Date(run.created_at).toLocaleDateString()}
                        </span>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </AppShell>
  );
}
