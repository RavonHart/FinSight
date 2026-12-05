import Link from "next/link";
import { ArrowLeft, Compass } from "lucide-react";
import { BrandMark } from "@/components/brand-mark";

export default function NotFoundPage() {
  return (
    <main className="min-h-screen bg-canvas text-ink-primary flex flex-col items-center justify-center px-6 py-16">
      <div className="w-full max-w-md rounded-xl border border-hairline bg-surface p-8 text-center shadow-card space-y-6">
        <div className="flex items-center justify-center gap-2.5">
          <BrandMark className="h-7 w-7" />
          <span className="text-lg font-bold tracking-tight text-ink-primary">
            FinSight
          </span>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-mono font-medium text-brand-ink">404</p>
          <h1 className="text-2xl font-bold tracking-tight text-ink-primary">
            Page not found
          </h1>
          <p className="text-sm text-ink-muted leading-relaxed">
            The workspace route or document you requested does not exist or may
            have moved.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
          <Link
            href="/app/dashboard"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-brand hover:bg-brand-hover text-white text-sm font-semibold transition-colors"
          >
            <Compass className="h-4 w-4" />
            <span>Open Overview</span>
          </Link>
          <Link
            href="/"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-hairline bg-subtle hover:border-hairline-strong text-ink-secondary text-sm font-medium transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back Home</span>
          </Link>
        </div>
      </div>
    </main>
  );
}
