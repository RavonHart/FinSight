import React from "react";
import { AlertCircle, Loader2 } from "lucide-react";

interface PageHeaderProps {
  title: string;
  description?: string;
  meta?: React.ReactNode;
  actions?: React.ReactNode;
}

export function PageHeader({
  title,
  description,
  meta,
  actions,
}: PageHeaderProps) {
  return (
    <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-hairline">
      <div className="space-y-1.5 max-w-2xl">
        <div className="flex items-center gap-2.5 flex-wrap">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-ink-primary">
            {title}
          </h1>
          {meta}
        </div>
        {description && (
          <p className="text-sm text-ink-muted leading-relaxed">
            {description}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {actions}
        </div>
      )}
    </div>
  );
}

interface MetricCellProps {
  label: string;
  value: string;
  sublabel?: string;
  tone?: "default" | "positive" | "warning" | "danger" | "brand";
}

export function MetricCell({
  label,
  value,
  sublabel,
  tone = "default",
}: MetricCellProps) {
  const toneClass =
    tone === "positive"
      ? "text-positive"
      : tone === "warning"
        ? "text-warning"
        : tone === "danger"
          ? "text-danger"
          : tone === "brand"
            ? "text-brand-ink"
            : "text-ink-primary";

  return (
    <div className="p-4 sm:p-5 bg-surface space-y-1">
      <div className="text-xs font-medium text-ink-muted">{label}</div>
      <div
        className={`text-xl sm:text-2xl font-bold font-mono tabular-nums tracking-tight ${toneClass}`}
      >
        {value}
      </div>
      {sublabel && <div className="text-xs text-ink-muted">{sublabel}</div>}
    </div>
  );
}

interface StatusBadgeProps {
  children: React.ReactNode;
  tone?: "neutral" | "brand" | "positive" | "warning" | "danger";
}

export function StatusBadge({ children, tone = "neutral" }: StatusBadgeProps) {
  const styles =
    tone === "positive"
      ? "bg-positive-tint text-positive border-positive/25"
      : tone === "warning"
        ? "bg-warning-tint text-warning border-warning/25"
        : tone === "danger"
          ? "bg-danger-tint text-danger border-danger/25"
          : tone === "brand"
            ? "bg-brand-tint text-brand-ink border-brand/25"
            : "bg-subtle text-ink-secondary border-hairline";

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md border text-xs font-semibold ${styles}`}
    >
      {children}
    </span>
  );
}

export function ErrorBanner({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="rounded-xl border border-danger/30 bg-danger-tint px-4 py-3 flex items-start justify-between gap-3 text-xs text-danger"
    >
      <div className="flex items-start gap-2.5">
        <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
        <span className="leading-relaxed">{message}</span>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="px-2.5 py-1 rounded-md border border-danger/30 bg-surface hover:bg-subtle text-xs font-semibold text-ink-primary shrink-0 transition-colors"
        >
          Retry
        </button>
      )}
    </div>
  );
}

export function LoadingState({ message = "Loading workspace..." }: { message?: string }) {
  return (
    <div className="py-20 flex flex-col items-center justify-center gap-3 text-ink-muted">
      <Loader2 className="h-7 w-7 animate-spin text-brand-ink" />
      <p className="text-sm">{message}</p>
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-hairline bg-surface p-8 sm:p-10 text-center space-y-3 shadow-card">
      <div className="inline-flex items-center justify-center gap-2 text-ink-muted">
        <Icon className="h-6 w-6" />
      </div>
      <h2 className="text-base font-bold text-ink-primary">{title}</h2>
      <p className="text-sm text-ink-muted max-w-md mx-auto leading-relaxed">
        {description}
      </p>
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
}
