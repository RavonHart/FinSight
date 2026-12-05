"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  Briefcase,
  CheckCircle2,
  Eye,
  RefreshCw,
  Search,
  ShieldCheck,
  Sliders,
  UserCheck,
} from "lucide-react";
import { useAuth } from "@/components/auth-context";
import { BrandMark } from "@/components/brand-mark";
import { ThemeToggleButton } from "@/components/app-shell";

interface HealthData {
  status: string;
  database: string;
  redis: string;
}

const CAPABILITIES = [
  {
    icon: Search,
    title: "Evidence-Backed Equity Research",
    description:
      "Analyzes SEC filings, live market quotes, and financial news with claim-level source provenance and honest gap disclosures.",
  },
  {
    icon: Briefcase,
    title: "Deterministic Portfolio Ledger",
    description:
      "Calculates exact Decimal weighted-average cost basis, realized and unrealized P&L, TWR, XIRR, concentration, and live quotes.",
  },
  {
    icon: Sliders,
    title: "Scenario & Fee Projections",
    description:
      "Models Bear, Base, and Bull compound growth paths with management fee drag and inflation discounting.",
  },
  {
    icon: BookOpen,
    title: "Plain-English Learning & Profile",
    description:
      "Separates emotional risk tolerance from cash-flow capacity and teaches investing fundamentals alongside interactive sandboxes.",
  },
];

export default function HomePage() {
  const { user } = useAuth();
  const [health, setHealth] = useState<HealthData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [lastChecked, setLastChecked] = useState<string>("");

  const checkHealth = async () => {
    setLoading(true);
    try {
      const apiUrl =
        process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
      const res = await fetch(`${apiUrl}/health`);
      if (res.ok) {
        const data = await res.json();
        setHealth(data);
      } else {
        setHealth({
          status: "degraded",
          database: "unavailable",
          redis: "unavailable",
        });
      }
    } catch {
      setHealth({
        status: "unreachable",
        database: "unknown",
        redis: "unknown",
      });
    } finally {
      setLoading(false);
      setLastChecked(new Date().toLocaleTimeString());
    }
  };

  useEffect(() => {
    checkHealth();
    const interval = setInterval(checkHealth, 30000);
    return () => clearInterval(interval);
  }, []);

  const isHealthy = health?.status === "ok";

  return (
    <div className="min-h-screen bg-canvas text-ink-primary flex flex-col">
      {/* Top Navbar */}
      <header className="border-b border-hairline bg-surface/90 backdrop-blur-md sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5">
            <BrandMark className="h-7 w-7" />
            <span className="text-lg font-bold tracking-tight text-ink-primary">
              FinSight
            </span>
          </Link>

          <div className="flex items-center gap-2.5 sm:gap-3">
            <div
              className={`hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-md border text-xs font-medium ${
                isHealthy
                  ? "bg-positive-tint border-positive/25 text-positive"
                  : "bg-subtle border-hairline text-ink-muted"
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  isHealthy ? "bg-positive" : "bg-warning"
                }`}
              />
              <span>
                {loading
                  ? "Checking services"
                  : isHealthy
                    ? "All services operational"
                    : "API offline"}
              </span>
            </div>

            <ThemeToggleButton />

            {user ? (
              <Link
                href="/app/dashboard"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-brand hover:bg-brand-hover text-white text-xs font-semibold transition-colors"
              >
                <UserCheck className="h-4 w-4" />
                <span>Open Workspace</span>
              </Link>
            ) : (
              <div className="flex items-center gap-2">
                <Link
                  href="/login"
                  className="px-3.5 py-2 rounded-lg border border-hairline bg-surface hover:bg-subtle text-xs font-semibold text-ink-secondary hover:text-ink-primary transition-colors"
                >
                  Sign in
                </Link>
                <Link
                  href="/signup"
                  className="px-3.5 py-2 rounded-lg bg-brand hover:bg-brand-hover text-white text-xs font-semibold transition-colors"
                >
                  Get Started
                </Link>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-16">
        {/* Hero */}
        <section className="max-w-3xl space-y-6">
          <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-ink-primary leading-tight">
            Clear financial research and portfolio clarity, backed by verifiable
            numbers.
          </h1>
          <p className="text-base sm:text-lg text-ink-secondary leading-relaxed max-w-[65ch]">
            FinSight separates deterministic portfolio math from AI reasoning so
            every valuation, filing citation, risk score, and forward
            projection stays auditable and easy to understand.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href={user ? "/app/dashboard" : "/signup"}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-brand hover:bg-brand-hover text-white text-sm font-semibold transition-colors"
            >
              <span>
                {user ? "Go to Workspace" : "Create Free Research Account"}
              </span>
              <ArrowRight className="h-4 w-4" />
            </Link>
            {!user && (
              <Link
                href="/login"
                className="px-5 py-3 rounded-lg border border-hairline bg-surface hover:bg-subtle text-ink-primary text-sm font-semibold transition-colors"
              >
                Sign In
              </Link>
            )}
          </div>
        </section>

        {/* Core Capabilities Strip */}
        <section aria-labelledby="capabilities-heading" className="space-y-4">
          <h2
            id="capabilities-heading"
            className="text-lg font-bold text-ink-primary"
          >
            Built for analytical rigor and everyday readability
          </h2>
          <div className="rounded-xl border border-hairline bg-surface shadow-card divide-y md:divide-y-0 md:divide-x divide-hairline grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4">
            {CAPABILITIES.map((cap) => {
              const Icon = cap.icon;
              return (
                <div key={cap.title} className="p-6 space-y-2.5">
                  <div className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4 text-brand-ink shrink-0" />
                    <h3 className="text-sm font-bold text-ink-primary">
                      {cap.title}
                    </h3>
                  </div>
                  <p className="text-sm text-ink-muted leading-relaxed">
                    {cap.description}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Live Platform Diagnostics Table */}
        <section aria-labelledby="diagnostics-heading" className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="space-y-1">
              <h2
                id="diagnostics-heading"
                className="text-lg font-bold text-ink-primary"
              >
                Live Platform Readiness
              </h2>
              <p className="text-sm text-ink-muted">
                Real-time connection checks against backend compute, database,
                and worker queues.
              </p>
            </div>
            <div className="flex items-center gap-3">
              {lastChecked && (
                <span className="text-xs font-mono tabular-nums text-ink-muted">
                  Checked {lastChecked}
                </span>
              )}
              <button
                type="button"
                onClick={checkHealth}
                disabled={loading}
                aria-label="Refresh health status"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-hairline bg-surface hover:bg-subtle text-xs font-semibold text-ink-secondary transition-colors"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
                />
                <span>Refresh</span>
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-hairline bg-surface shadow-card divide-y md:divide-y-0 md:divide-x divide-hairline grid grid-cols-1 md:grid-cols-3">
            <div className="p-5 space-y-1.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-ink-primary">
                <CheckCircle2 className="h-4 w-4 text-positive" />
                <span>Web Application</span>
              </div>
              <p className="text-xs text-ink-muted">
                Next.js App Router, light and dark theme tokens, authenticated
                routing
              </p>
              <p className="text-xs font-mono text-positive pt-1">
                Active &middot; Port 3000
              </p>
            </div>

            <div className="p-5 space-y-1.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-ink-primary">
                <ShieldCheck className="h-4 w-4 text-brand-ink" />
                <span>FastAPI Compute &amp; Auth</span>
              </div>
              <p className="text-xs text-ink-muted">
                Deterministic Decimal engine, SEC XBRL tools, JWT session
                validation
              </p>
              <p className="text-xs font-mono text-ink-secondary pt-1">
                Status: {health?.status || "checking"} &middot; Port 8000
              </p>
            </div>

            <div className="p-5 space-y-1.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-ink-primary">
                <Eye className="h-4 w-4 text-ink-secondary" />
                <span>PostgreSQL &amp; Redis</span>
              </div>
              <p className="text-xs text-ink-muted">
                Row-level tenant isolation, pgvector evidence indexing, Celery
                queues
              </p>
              <p className="text-xs font-mono text-ink-secondary pt-1">
                DB: {health?.database || "checking"} &middot; Redis:{" "}
                {health?.redis || "checking"}
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-hairline bg-surface py-6 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-ink-muted">
          <span>
            FinSight &mdash; Educational financial intelligence platform (not
            investment advice)
          </span>
          <div className="flex items-center gap-4">
            <Link href="/login" className="hover:text-ink-primary transition-colors">
              Sign in
            </Link>
            <Link href="/signup" className="hover:text-ink-primary transition-colors">
              Create account
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
