"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Bell,
  Check,
  Loader2,
  Plus,
  Trash2,
  Zap,
} from "lucide-react";
import { useAuth } from "@/components/auth-context";
import { AppShell } from "@/components/app-shell";
import {
  EmptyState,
  ErrorBanner,
  LoadingState,
  PageHeader,
  StatusBadge,
} from "@/components/ui/primitives";
import {
  NotificationItem,
  WatchlistDetail,
  WatchlistScan,
  WatchlistSummary,
  addWatchlistItem,
  createWatchlist,
  deleteWatchlist,
  getWatchlistDetail,
  listNotifications,
  listWatchlists,
  markNotificationsRead,
  removeWatchlistItem,
  triggerWatchlistScan,
} from "@/lib/watchlists";

export default function WatchlistsPage() {
  const router = useRouter();
  const { user, isLoading: authLoading } = useAuth();

  const [watchlists, setWatchlists] = useState<WatchlistSummary[]>([]);
  const [activeWatchlist, setActiveWatchlist] =
    useState<WatchlistDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newWatchlistName, setNewWatchlistName] = useState("");
  const [creatingWl, setCreatingWl] = useState(false);

  const [tickerInput, setTickerInput] = useState("");
  const [addingTicker, setAddingTicker] = useState(false);

  const [scanning, setScanning] = useState(false);
  const [latestScanResult, setLatestScanResult] =
    useState<WatchlistScan | null>(null);

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [showNotificationDrawer, setShowNotificationDrawer] = useState(false);

  useEffect(() => {
    if (!authLoading && !user) {
      router.push("/login");
    }
  }, [authLoading, user, router]);

  useEffect(() => {
    if (user) {
      loadInitialData();
    }
  }, [user]);

  async function selectWatchlist(id: string) {
    try {
      const detail = await getWatchlistDetail(id);
      setActiveWatchlist(detail);
      if (detail.scans && detail.scans.length > 0) {
        setLatestScanResult(detail.scans[0]);
      } else {
        setLatestScanResult(null);
      }
    } catch (err: unknown) {
      setActionError(
        err instanceof Error ? err.message : "Failed to load watchlist detail"
      );
    }
  }

  async function loadInitialData() {
    try {
      setLoading(true);
      setError(null);

      const [wls, notifs] = await Promise.all([
        listWatchlists(),
        listNotifications(false),
      ]);

      setWatchlists(wls);
      setNotifications(notifs.notifications);
      setUnreadCount(notifs.total_unread);

      if (wls.length > 0) {
        await selectWatchlist(wls[0].id);
      } else {
        const defaultWl = await createWatchlist({
          name: "Core Watchlist",
          scan_enabled: true,
          scan_frequency: "daily",
        });
        await addWatchlistItem(defaultWl.id, "NVDA");
        await addWatchlistItem(defaultWl.id, "AAPL");
        await addWatchlistItem(defaultWl.id, "MSFT");
        const refreshed = await listWatchlists();
        setWatchlists(refreshed);
        await selectWatchlist(defaultWl.id);
      }
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Failed to load watchlists"
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleCreateWatchlist(e: React.FormEvent) {
    e.preventDefault();
    if (!newWatchlistName.trim()) return;
    setActionError(null);

    try {
      setCreatingWl(true);
      const created = await createWatchlist({
        name: newWatchlistName.trim(),
        scan_enabled: true,
        scan_frequency: "daily",
      });
      setNewWatchlistName("");
      setShowCreateModal(false);
      const updatedList = await listWatchlists();
      setWatchlists(updatedList);
      await selectWatchlist(created.id);
    } catch (err: unknown) {
      setActionError(
        err instanceof Error ? err.message : "Failed to create watchlist"
      );
    } finally {
      setCreatingWl(false);
    }
  }

  async function handleDeleteWatchlist(id: string) {
    setActionError(null);
    try {
      await deleteWatchlist(id);
      const updatedList = await listWatchlists();
      setWatchlists(updatedList);
      if (updatedList.length > 0) {
        await selectWatchlist(updatedList[0].id);
      } else {
        setActiveWatchlist(null);
        setLatestScanResult(null);
      }
    } catch (err: unknown) {
      setActionError(
        err instanceof Error ? err.message : "Failed to delete watchlist"
      );
    }
  }

  async function handleAddTicker(e: React.FormEvent) {
    e.preventDefault();
    if (!tickerInput.trim() || !activeWatchlist) return;
    setActionError(null);

    try {
      setAddingTicker(true);
      await addWatchlistItem(
        activeWatchlist.id,
        tickerInput.trim().toUpperCase()
      );
      setTickerInput("");
      await selectWatchlist(activeWatchlist.id);
      const wls = await listWatchlists();
      setWatchlists(wls);
    } catch (err: unknown) {
      setActionError(
        err instanceof Error ? err.message : "Failed to add ticker symbol"
      );
    } finally {
      setAddingTicker(false);
    }
  }

  async function handleRemoveItem(itemId: string) {
    if (!activeWatchlist) return;
    setActionError(null);
    try {
      await removeWatchlistItem(activeWatchlist.id, itemId);
      await selectWatchlist(activeWatchlist.id);
      const wls = await listWatchlists();
      setWatchlists(wls);
    } catch (err: unknown) {
      setActionError(
        err instanceof Error ? err.message : "Failed to remove ticker"
      );
    }
  }

  async function handleTriggerScan() {
    if (!activeWatchlist) return;
    setActionError(null);
    try {
      setScanning(true);
      const scanKey = `manual_scan_${Date.now()}`;
      const scanRes = await triggerWatchlistScan(activeWatchlist.id, scanKey);
      setLatestScanResult(scanRes);
      await selectWatchlist(activeWatchlist.id);

      const notifs = await listNotifications(false);
      setNotifications(notifs.notifications);
      setUnreadCount(notifs.total_unread);
    } catch (err: unknown) {
      setActionError(
        err instanceof Error ? err.message : "Failed to trigger watchlist scan"
      );
    } finally {
      setScanning(false);
    }
  }

  async function handleMarkAllRead() {
    try {
      await markNotificationsRead();
      const notifs = await listNotifications(false);
      setNotifications(notifs.notifications);
      setUnreadCount(0);
    } catch (err) {
      console.error("Mark read error:", err);
    }
  }

  if (authLoading || loading) {
    return (
      <AppShell>
        <LoadingState message="Loading watchlists and market scanner..." />
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          title="Watchlists & Market Scans"
          description="Monitor tracked tickers for volatility spikes, drawdown alerts, valuation shifts, and momentum signals."
          meta={<StatusBadge tone="positive">Daily 06:00 UTC</StatusBadge>}
          actions={
            <div className="relative flex items-center gap-2.5">
              <button
                type="button"
                onClick={() =>
                  setShowNotificationDrawer((v) => !v)
                }
                aria-expanded={showNotificationDrawer}
                aria-label={`Scan notifications (${unreadCount} unread)`}
                className="relative inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-hairline bg-surface hover:bg-subtle text-xs font-semibold text-ink-primary transition-colors"
              >
                <Bell className="h-4 w-4 text-brand-ink" />
                <span>Alerts</span>
                {unreadCount > 0 && (
                  <StatusBadge tone="warning">
                    <span className="font-mono tabular-nums">
                      {unreadCount}
                    </span>
                  </StatusBadge>
                )}
              </button>

              <button
                type="button"
                onClick={() => setShowCreateModal(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-brand hover:bg-brand-hover text-white text-xs font-semibold transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>New Watchlist</span>
              </button>

              {showNotificationDrawer && (
                <div
                  role="region"
                  aria-label="Scan notifications"
                  className="absolute right-0 top-full mt-2 w-80 sm:w-96 max-h-[440px] overflow-y-auto bg-surface border border-hairline rounded-xl shadow-popover z-50 divide-y divide-hairline"
                >
                  <div className="px-4 py-3 flex items-center justify-between">
                    <span className="text-xs font-bold text-ink-primary">
                      Scanner Notifications ({unreadCount} unread)
                    </span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={handleMarkAllRead}
                        className="text-xs font-semibold text-brand-ink hover:underline"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="divide-y divide-hairline">
                    {notifications.length === 0 ? (
                      <p className="p-6 text-center text-xs text-ink-muted">
                        No scan notifications yet.
                      </p>
                    ) : (
                      notifications.map((n) => (
                        <div
                          key={n.id}
                          className={`p-3.5 text-xs space-y-1 ${
                            n.read_at ? "bg-surface text-ink-muted" : "bg-brand-tint text-ink-primary"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-ink-primary">
                              {n.title}
                            </span>
                            <span className="font-mono tabular-nums text-ink-muted shrink-0">
                              {new Date(n.created_at).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </span>
                          </div>
                          <p className="text-ink-secondary leading-relaxed whitespace-pre-line">
                            {n.body}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          }
        />

        {error && <ErrorBanner message={error} onRetry={loadInitialData} />}
        {actionError && <ErrorBanner message={actionError} />}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Watchlist Directory */}
          <div className="lg:col-span-4 space-y-4">
            <section className="rounded-xl border border-hairline bg-surface shadow-card overflow-hidden">
              <div className="px-4 py-3 border-b border-hairline flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase tracking-wider text-ink-secondary">
                  Your Watchlists
                </h2>
                <span className="text-xs font-mono tabular-nums text-ink-muted">
                  {watchlists.length}
                </span>
              </div>

              {watchlists.length === 0 ? (
                <div className="p-6 text-center text-xs text-ink-muted">
                  No watchlists created yet.
                </div>
              ) : (
                <div className="divide-y divide-hairline">
                  {watchlists.map((wl) => {
                    const isSelected = activeWatchlist?.id === wl.id;
                    return (
                      <div
                        key={wl.id}
                        className={`px-4 py-3.5 flex items-center justify-between gap-3 transition-colors ${
                          isSelected ? "bg-brand-tint" : "hover:bg-subtle"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => selectWatchlist(wl.id)}
                          className="flex-1 text-left min-w-0 space-y-1"
                        >
                          <div className="font-semibold text-sm text-ink-primary truncate">
                            {wl.name}
                          </div>
                          <div className="text-xs text-ink-muted flex items-center gap-2 font-mono tabular-nums">
                            <span>{wl.items_count} assets</span>
                            <span>&bull;</span>
                            <span className="capitalize">
                              {wl.scan_frequency || "daily"}
                            </span>
                          </div>
                        </button>

                        <div className="flex items-center gap-2 shrink-0">
                          {wl.latest_scan && (
                            <StatusBadge
                              tone={
                                wl.latest_scan.findings_count > 0
                                  ? "warning"
                                  : "positive"
                              }
                            >
                              {wl.latest_scan.findings_count} signals
                            </StatusBadge>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteWatchlist(wl.id)}
                            aria-label={`Delete watchlist ${wl.name}`}
                            className="p-1.5 rounded-lg text-ink-muted hover:text-danger hover:bg-subtle transition-colors"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <div className="rounded-xl border border-hairline bg-subtle p-4 space-y-1.5 text-xs">
              <h3 className="font-bold text-ink-primary">
                Automated Market Scanner
              </h3>
              <p className="text-ink-muted leading-relaxed">
                Background Celery workers check RSI pullbacks, drawdown bands,
                and valuation shifts across watched assets and aggregate alerts
                per scan.
              </p>
            </div>
          </div>

          {/* Right Column: Active Watchlist & Findings */}
          <div className="lg:col-span-8 space-y-6">
            {activeWatchlist ? (
              <>
                <section className="rounded-xl border border-hairline bg-surface shadow-card overflow-hidden">
                  <div className="p-5 border-b border-hairline flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <h2 className="text-lg font-bold text-ink-primary">
                        {activeWatchlist.name}
                      </h2>
                      <p className="text-xs text-ink-muted mt-0.5">
                        Tracking {activeWatchlist.items.length} assets &middot;{" "}
                        {activeWatchlist.scan_frequency || "Daily"} schedule
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={handleTriggerScan}
                      disabled={scanning || activeWatchlist.items.length === 0}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-brand hover:bg-brand-hover disabled:opacity-40 text-white text-xs font-semibold transition-colors"
                    >
                      {scanning ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>Scanning...</span>
                        </>
                      ) : (
                        <>
                          <Zap className="h-3.5 w-3.5" />
                          <span>Run Market Scan</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* Add Ticker Form */}
                  <form
                    onSubmit={handleAddTicker}
                    className="px-5 py-3.5 bg-subtle border-b border-hairline flex flex-col sm:flex-row gap-2.5"
                  >
                    <label htmlFor="add-ticker-input" className="sr-only">
                      Ticker symbol
                    </label>
                    <input
                      id="add-ticker-input"
                      type="text"
                      value={tickerInput}
                      onChange={(e) => setTickerInput(e.target.value)}
                      placeholder="Add ticker symbol (e.g. NVDA, AAPL, TSM, MSFT)"
                      className="flex-1 bg-surface border border-hairline rounded-lg px-3 py-2 text-xs font-mono text-ink-primary placeholder:text-ink-muted focus:outline-none focus:border-brand uppercase"
                    />
                    <button
                      type="submit"
                      disabled={addingTicker || !tickerInput.trim()}
                      className="px-4 py-2 rounded-lg border border-hairline bg-surface hover:border-hairline-strong disabled:opacity-45 text-xs font-semibold text-ink-primary transition-colors"
                    >
                      {addingTicker ? "Adding..." : "+ Add Ticker"}
                    </button>
                  </form>

                  {/* Tracked Assets Table */}
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-subtle text-ink-secondary border-b border-hairline">
                        <tr>
                          <th className="py-3 px-4 font-semibold">Ticker</th>
                          <th className="py-3 px-4 font-semibold">Company</th>
                          <th className="py-3 px-4 font-semibold">Asset Class</th>
                          <th className="py-3 px-4 font-semibold text-right">
                            Last Price
                          </th>
                          <th className="py-3 px-4 font-semibold text-right">
                            Action
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-hairline">
                        {activeWatchlist.items.length === 0 ? (
                          <tr>
                            <td
                              colSpan={5}
                              className="py-8 text-center text-xs text-ink-muted"
                            >
                              No tickers tracked yet. Add a symbol above to run
                              automated scans.
                            </td>
                          </tr>
                        ) : (
                          activeWatchlist.items.map((item) => (
                            <tr
                              key={item.id}
                              className="hover:bg-subtle/60 transition-colors"
                            >
                              <td className="py-3 px-4 font-mono font-bold text-ink-primary">
                                {item.ticker}
                              </td>
                              <td className="py-3 px-4 text-ink-secondary">
                                {item.name}
                              </td>
                              <td className="py-3 px-4 text-ink-muted capitalize">
                                {item.asset_class}
                              </td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums text-ink-primary">
                                {item.current_price != null
                                  ? `$${Number(item.current_price).toFixed(2)}`
                                  : "—"}
                              </td>
                              <td className="py-3 px-4 text-right">
                                <button
                                  type="button"
                                  onClick={() => handleRemoveItem(item.id)}
                                  className="text-xs font-medium text-ink-muted hover:text-danger transition-colors"
                                >
                                  Remove
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>

                {/* Latest Scan Findings */}
                {latestScanResult && (
                  <section className="rounded-xl border border-hairline bg-surface shadow-card overflow-hidden">
                    <div className="px-5 py-4 border-b border-hairline flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <h3 className="text-base font-bold text-ink-primary">
                          Latest Scan Findings
                        </h3>
                        <StatusBadge
                          tone={
                            latestScanResult.findings_count > 0
                              ? "warning"
                              : "positive"
                          }
                        >
                          {latestScanResult.findings_count} signals
                        </StatusBadge>
                      </div>
                      <span className="text-xs font-mono tabular-nums text-ink-muted">
                        {latestScanResult.completed_at
                          ? `Completed ${new Date(
                              latestScanResult.completed_at
                            ).toLocaleTimeString()}`
                          : "In progress"}
                      </span>
                    </div>

                    <div className="divide-y divide-hairline">
                      {latestScanResult.findings.length === 0 ? (
                        <div className="p-5 flex items-center gap-2.5 text-xs text-positive bg-positive-tint">
                          <Check className="h-4 w-4 shrink-0" />
                          <span>
                            All tracked assets are within normal threshold bands.
                          </span>
                        </div>
                      ) : (
                        latestScanResult.findings.map((finding, idx) => {
                          const tone =
                            finding.severity === "high"
                              ? "danger"
                              : finding.severity === "medium"
                                ? "warning"
                                : "brand";
                          return (
                            <div key={idx} className="p-5 space-y-1.5 text-xs">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono font-bold text-sm text-ink-primary">
                                    {finding.ticker}
                                  </span>
                                  <StatusBadge tone={tone}>
                                    {finding.signal_type.replace(/_/g, " ")}
                                  </StatusBadge>
                                </div>
                                <StatusBadge tone={tone}>
                                  {finding.severity} severity
                                </StatusBadge>
                              </div>
                              <p className="font-semibold text-ink-primary">
                                {finding.summary}
                              </p>
                              <p className="text-ink-muted leading-relaxed">
                                {finding.details}
                              </p>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </section>
                )}
              </>
            ) : (
              <EmptyState
                icon={Zap}
                title="No watchlist selected"
                description="Select an existing watchlist or create a new one to start monitoring equities."
              />
            )}
          </div>
        </div>
      </div>

      {/* Create Watchlist Modal */}
      {showCreateModal && (
        <div
          className="fixed inset-0 bg-black/55 backdrop-blur-sm flex items-center justify-center z-50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Create new watchlist"
        >
          <div className="bg-surface border border-hairline rounded-xl max-w-md w-full p-6 shadow-popover space-y-4">
            <div className="space-y-1">
              <h2 className="text-base font-bold text-ink-primary">
                Create New Watchlist
              </h2>
              <p className="text-xs text-ink-muted">
                Group tickers for scheduled scanner monitoring and alerts.
              </p>
            </div>

            <form onSubmit={handleCreateWatchlist} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="new-watchlist-name"
                  className="block text-xs font-semibold text-ink-secondary"
                >
                  Watchlist Name
                </label>
                <input
                  id="new-watchlist-name"
                  type="text"
                  value={newWatchlistName}
                  onChange={(e) => setNewWatchlistName(e.target.value)}
                  placeholder="e.g. Semiconductor Leaders, Defensive Dividends"
                  className="w-full bg-subtle border border-hairline rounded-lg px-3 py-2 text-xs text-ink-primary placeholder:text-ink-muted focus:outline-none focus:border-brand"
                  required
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-lg border border-hairline text-xs font-semibold text-ink-secondary hover:bg-subtle"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingWl}
                  className="bg-brand hover:bg-brand-hover text-white px-4 py-2 rounded-lg text-xs font-semibold transition-colors"
                >
                  {creatingWl ? "Creating..." : "Create Watchlist"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
