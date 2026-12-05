"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowRight, Loader2, Lock, Mail } from "lucide-react";
import { useAuth } from "@/components/auth-context";
import { BrandMark } from "@/components/brand-mark";
import { ThemeToggleButton } from "@/components/app-shell";
import { formatErrorDetail } from "@/lib/auth";

export default function LoginPage() {
  const router = useRouter();
  const { login } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      await login(email, password);
      router.push("/app/dashboard");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : err;
      setError(
        typeof msg === "object" && msg !== null
          ? formatErrorDetail(msg)
          : String(
              msg || "Failed to sign in. Please verify your email and password."
            )
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas text-ink-primary flex flex-col">
      <header className="w-full max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2.5">
          <BrandMark className="h-7 w-7" />
          <span className="text-lg font-bold tracking-tight text-ink-primary">
            FinSight
          </span>
        </Link>
        <ThemeToggleButton />
      </header>

      <main className="flex-1 flex flex-col justify-center px-4 py-10 sm:px-6">
        <div className="mx-auto w-full max-w-md space-y-6">
          <div className="text-center space-y-1.5">
            <h1 className="text-2xl font-bold tracking-tight text-ink-primary">
              Sign in to FinSight
            </h1>
            <p className="text-sm text-ink-muted">
              New here?{" "}
              <Link
                href="/signup"
                className="font-semibold text-brand-ink hover:text-brand-ink-hover transition-colors"
              >
                Create a free research account
              </Link>
            </p>
          </div>

          <div className="rounded-xl border border-hairline bg-surface p-6 sm:p-7 shadow-card space-y-5">
            {error && (
              <div
                role="alert"
                className="p-3 rounded-lg border border-danger/30 bg-danger-tint flex items-start gap-2.5 text-xs text-danger"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <form className="space-y-4" onSubmit={handleSubmit}>
              <div className="space-y-1.5">
                <label
                  htmlFor="login-email"
                  className="block text-xs font-semibold text-ink-secondary"
                >
                  Email address
                </label>
                <div className="relative">
                  <Mail className="h-4 w-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="login-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="block w-full pl-9 pr-3 py-2.5 bg-subtle border border-hairline rounded-lg text-sm text-ink-primary placeholder:text-ink-muted focus:outline-none focus:border-brand transition-colors"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="login-password"
                  className="block text-xs font-semibold text-ink-secondary"
                >
                  Password
                </label>
                <div className="relative">
                  <Lock className="h-4 w-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="login-password"
                    type="password"
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="block w-full pl-9 pr-3 py-2.5 bg-subtle border border-hairline rounded-lg text-sm text-ink-primary placeholder:text-ink-muted focus:outline-none focus:border-brand transition-colors"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full inline-flex justify-center items-center gap-2 py-2.5 px-4 rounded-lg bg-brand hover:bg-brand-hover disabled:opacity-50 text-sm font-semibold text-white transition-colors"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Signing in...</span>
                  </>
                ) : (
                  <>
                    <span>Sign In</span>
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
      </main>
    </div>
  );
}
