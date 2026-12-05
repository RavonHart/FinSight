"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  History,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  X,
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
  Claim,
  Evidence,
  JevEvaluation,
  ResearchProject,
  ResearchRun,
  ResearchTask,
  Source,
  createAndStartRun,
  createProject,
  getRun,
  getRunClaims,
  getRunEvidence,
  getRunJevEvaluations,
  getRunSources,
  getRunTasks,
  listProjects,
  listRuns,
  subscribeToResearchRunSSE,
} from "@/lib/research";
import { ResearchPlanPanel } from "@/components/research-plan-panel";
import { MarkdownReport } from "@/components/markdown-report";
import { EvidenceProvenancePanel } from "@/components/evidence-provenance-panel";

const PRESET_RESEARCH_PROMPTS = [
  "Research NVIDIA: evaluate datacenter revenue sustainability, Blackwell GPU roadmap, and antitrust risks",
  "Analyze Apple: evaluate services margin expansion, AI integration, and China sales headwinds",
  "Evaluate Microsoft: Azure cloud growth, OpenAI partnership, and CapEx intensity",
];

export default function ResearchWorkspacePage() {
  const router = useRouter();
  const { user, isLoading: isAuthLoading } = useAuth();

  const [projects, setProjects] = useState<ResearchProject[]>([]);
  const [activeProject, setActiveProject] =
    useState<ResearchProject | null>(null);
  const [runs, setRuns] = useState<ResearchRun[]>([]);
  const [activeRun, setActiveRun] = useState<ResearchRun | null>(null);

  const [tasks, setTasks] = useState<ResearchTask[]>([]);
  const [sources, setSources] = useState<Source[]>([]);
  const [evidence, setEvidence] = useState<Evidence[]>([]);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [jevEvaluations, setJevEvaluations] = useState<JevEvaluation[]>([]);

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isStartingRun, setIsStartingRun] = useState<boolean>(false);
  const [showNewRunModal, setShowNewRunModal] = useState<boolean>(false);
  const [newRunQuestion, setNewRunQuestion] = useState<string>("");
  const [activeCitation, setActiveCitation] = useState<number | null>(null);
  const [activeStep, setActiveStep] = useState<string | null>(null);
  const [showHistoryDrawer, setShowHistoryDrawer] = useState<boolean>(false);
  const [mobilePane, setMobilePane] = useState<"report" | "plan" | "evidence">(
    "report"
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const unsubscribeRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!isAuthLoading && !user) {
      router.push("/login");
    }
  }, [user, isAuthLoading, router]);

  useEffect(() => {
    if (!user) return;

    let isMounted = true;
    async function initProjects() {
      try {
        setIsLoading(true);
        let projs = await listProjects();
        if (projs.length === 0) {
          const defaultProj = await createProject(
            "Equity Research Alpha",
            "equity"
          );
          projs = [defaultProj];
        }
        if (isMounted) {
          setProjects(projs);
          setActiveProject(projs[0]);
        }
      } catch (err: unknown) {
        if (isMounted) {
          setErrorMessage(
            err instanceof Error ? err.message : "Failed to load projects"
          );
        }
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }

    initProjects();
    return () => {
      isMounted = false;
    };
  }, [user]);

  useEffect(() => {
    if (!activeProject) return;
    const projectId = activeProject.id;

    let isMounted = true;
    async function loadProjectRuns() {
      try {
        const runList = await listRuns(projectId);
        if (isMounted) {
          setRuns(runList);
          if (runList.length > 0 && !activeRun) {
            setActiveRun(runList[0]);
          }
        }
      } catch (err) {
        console.error("Error loading project runs:", err);
      }
    }

    loadProjectRuns();
    return () => {
      isMounted = false;
    };
  }, [activeProject]);

  const refreshRunArtifacts = useCallback(async (runId: string) => {
    try {
      const [freshRun, tList, sList, eList, cList, jList] = await Promise.all([
        getRun(runId).catch(() => null),
        getRunTasks(runId),
        getRunSources(runId),
        getRunEvidence(runId),
        getRunClaims(runId),
        getRunJevEvaluations(runId),
      ]);
      if (freshRun) {
        setActiveRun(freshRun);
        setRuns((prev) =>
          prev.map((r) => (r.id === freshRun.id ? freshRun : r))
        );
      }
      setTasks(tList);
      setSources(sList);
      setEvidence(eList);
      setClaims(cList);
      setJevEvaluations(jList);
    } catch (err) {
      console.warn("Error refreshing run artifacts:", err);
    }
  }, []);

  useEffect(() => {
    if (!activeRun) return;

    refreshRunArtifacts(activeRun.id);

    if (unsubscribeRef.current) {
      unsubscribeRef.current();
      unsubscribeRef.current = null;
    }

    const unsub = subscribeToResearchRunSSE(activeRun.id, {
      onSnapshot: (snapshot) => {
        setActiveRun((prev) => {
          if (!prev || prev.id !== snapshot.run_id) return prev;
          return {
            ...prev,
            status: snapshot.status,
            research_iterations: snapshot.research_iterations,
            tool_calls_used: snapshot.tool_calls_used,
            model_metadata_json: {
              ...prev.model_metadata_json,
              report: snapshot.report || prev.model_metadata_json?.report,
            },
          };
        });
        if (snapshot.tasks && Array.isArray(snapshot.tasks)) {
          setTasks(snapshot.tasks);
        }
      },
      onEvent: (eventName, eventData) => {
        if (eventName === "task_started") {
          setActiveStep(eventData.task_type || eventData.task || null);
          refreshRunArtifacts(activeRun.id);
        } else if (eventName === "task_completed") {
          refreshRunArtifacts(activeRun.id);
        } else if (eventName === "evidence_collected") {
          setActiveStep("evidence_validation");
          refreshRunArtifacts(activeRun.id);
        } else if (eventName === "jev_analysis_completed") {
          setActiveStep("jev_analysis");
          refreshRunArtifacts(activeRun.id);
        } else if (
          eventName === "run_completed" ||
          eventName === "run_completed_partial"
        ) {
          setActiveStep(null);
          setActiveRun((prev) =>
            prev
              ? { ...prev, status: eventData.status || "completed" }
              : prev
          );
          refreshRunArtifacts(activeRun.id);
        }
      },
      onComplete: (terminalStatus) => {
        setActiveStep(null);
        if (
          terminalStatus === "completed" ||
          terminalStatus === "completed_partial" ||
          terminalStatus === "failed" ||
          terminalStatus === "cancelled"
        ) {
          setActiveRun((prev) =>
            prev
              ? {
                  ...prev,
                  status: terminalStatus as ResearchRun["status"],
                }
              : prev
          );
        }
        refreshRunArtifacts(activeRun.id);
      },
      onError: (err) => {
        console.warn("SSE stream notice:", err);
      },
    });

    unsubscribeRef.current = unsub;

    return () => {
      if (unsubscribeRef.current) {
        unsubscribeRef.current();
        unsubscribeRef.current = null;
      }
    };
  }, [activeRun?.id, refreshRunArtifacts]);

  const handleStartRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject || !newRunQuestion.trim()) return;

    try {
      setIsStartingRun(true);
      setErrorMessage(null);
      const newRun = await createAndStartRun(
        activeProject.id,
        newRunQuestion.trim()
      );

      setRuns((prev) => [newRun, ...prev]);
      setActiveRun(newRun);
      setNewRunQuestion("");
      setShowNewRunModal(false);

      const updated = await listRuns(activeProject.id);
      setRuns(updated);
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to initiate research run"
      );
    } finally {
      setIsStartingRun(false);
    }
  };

  if (isLoading || isAuthLoading) {
    return (
      <AppShell maxWidthClass="max-w-[1600px]">
        <LoadingState message="Loading Research Workspace..." />
      </AppShell>
    );
  }

  const reportMarkdown =
    activeRun?.model_metadata_json?.report?.content_markdown || "";
  const partialReason =
    activeRun?.model_metadata_json?.partial_reason ||
    activeRun?.model_metadata_json?.quality_checks?.reason;

  return (
    <AppShell maxWidthClass="max-w-[1600px]">
      <div className="space-y-4 flex flex-col">
        <PageHeader
          title="Research Workspace"
          description={
            activeRun?.question ||
            projects[0]?.name ||
            "Evidence-backed equity synthesis with verified primary filings and claim provenance."
          }
          meta={
            activeRun ? (
              <StatusBadge
                tone={
                  activeRun.status === "completed"
                    ? "positive"
                    : activeRun.status === "completed_partial"
                      ? "warning"
                      : activeRun.status === "failed"
                        ? "danger"
                        : "brand"
                }
              >
                {activeRun.status === "running" && (
                  <Loader2 className="h-3 w-3 animate-spin" />
                )}
                {activeRun.status === "completed" && (
                  <CheckCircle2 className="h-3 w-3" />
                )}
                {activeRun.status === "completed_partial" && (
                  <AlertTriangle className="h-3 w-3" />
                )}
                <span>{activeRun.status.replace("_", " ")}</span>
              </StatusBadge>
            ) : undefined
          }
          actions={
            <>
              {activeRun && (
                <button
                  type="button"
                  onClick={() => refreshRunArtifacts(activeRun.id)}
                  title="Refresh artifacts"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-hairline bg-surface hover:bg-subtle text-xs font-semibold text-ink-secondary transition-colors"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Refresh</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowHistoryDrawer(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-hairline bg-surface hover:bg-subtle text-xs font-semibold text-ink-primary transition-colors"
              >
                <History className="h-3.5 w-3.5 text-brand-ink" />
                <span>History ({runs.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setShowNewRunModal(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-brand hover:bg-brand-hover text-xs font-semibold text-white transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>New Research Run</span>
              </button>
            </>
          }
        />

        {errorMessage && (
          <ErrorBanner
            message={errorMessage}
            onRetry={() => activeRun && refreshRunArtifacts(activeRun.id)}
          />
        )}

        {/* Mobile / Tablet Pane Switcher */}
        {activeRun && (
          <div
            role="tablist"
            aria-label="Research workspace panels"
            className="lg:hidden grid grid-cols-3 gap-1 p-1 rounded-xl border border-hairline bg-subtle"
          >
            {(
              [
                { id: "report", label: "Report" },
                { id: "plan", label: `Plan & Jev (${jevEvaluations.length})` },
                {
                  id: "evidence",
                  label: `Sources (${sources.length})`,
                },
              ] as const
            ).map((pane) => (
              <button
                key={pane.id}
                type="button"
                role="tab"
                aria-selected={mobilePane === pane.id}
                onClick={() => setMobilePane(pane.id)}
                className={`py-2 px-2 rounded-lg text-xs font-semibold transition-colors ${
                  mobilePane === pane.id
                    ? "bg-surface text-ink-primary shadow-card"
                    : "text-ink-muted hover:text-ink-primary"
                }`}
              >
                {pane.label}
              </button>
            ))}
          </div>
        )}

        {/* Three-Panel Desktop / Tabbed Mobile Workspace */}
        {activeRun ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[660px]">
            <div
              className={`lg:col-span-3 lg:h-[700px] ${
                mobilePane === "plan" ? "block h-[600px]" : "hidden lg:block"
              }`}
            >
              <ResearchPlanPanel
                tasks={tasks}
                jevEvaluations={jevEvaluations}
                runStatus={activeRun.status}
                iterations={activeRun.research_iterations}
                toolCalls={activeRun.tool_calls_used}
                activeStep={activeStep}
              />
            </div>

            <div
              className={`lg:col-span-6 lg:h-[700px] ${
                mobilePane === "report" ? "block min-h-[560px]" : "hidden lg:block"
              }`}
            >
              <MarkdownReport
                markdown={reportMarkdown}
                status={activeRun.status}
                partialReason={partialReason}
                sources={sources}
                activeCitation={activeCitation}
                onSelectCitation={(citeNum) => {
                  setActiveCitation(citeNum);
                  setMobilePane("evidence");
                }}
                runIterations={activeRun.research_iterations}
                toolCallsUsed={activeRun.tool_calls_used}
              />
            </div>

            <div
              className={`lg:col-span-3 lg:h-[700px] ${
                mobilePane === "evidence" ? "block h-[600px]" : "hidden lg:block"
              }`}
            >
              <EvidenceProvenancePanel
                sources={sources}
                evidence={evidence}
                claims={claims}
                activeCitation={activeCitation}
                onSelectCitation={(citeNum) => setActiveCitation(citeNum)}
              />
            </div>
          </div>
        ) : (
          <EmptyState
            icon={Search}
            title="No research runs yet"
            description="Launch your first equity research run to synthesize SEC filings, live market quotes, competitive positioning, and calibrated confidence checks."
            action={
              <button
                type="button"
                onClick={() => setShowNewRunModal(true)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-brand hover:bg-brand-hover text-xs font-semibold text-white transition-colors"
              >
                <Plus className="h-4 w-4" />
                <span>Start First Research Run</span>
              </button>
            }
          />
        )}
      </div>

      {/* History Slide-Over Drawer */}
      {showHistoryDrawer && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Research run history"
        >
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-sm"
            onClick={() => setShowHistoryDrawer(false)}
          />
          <div className="relative w-full max-w-md bg-surface border-l border-hairline shadow-popover z-10 flex flex-col h-full">
            <div className="p-5 border-b border-hairline flex items-center justify-between">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-brand-ink" />
                <h2 className="text-sm font-bold text-ink-primary">
                  Run History
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowHistoryDrawer(false)}
                aria-label="Close run history"
                className="p-1.5 rounded-lg text-ink-muted hover:text-ink-primary hover:bg-subtle"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-hairline">
              {runs.map((r) => {
                const isSelected = activeRun?.id === r.id;
                const tone =
                  r.status === "completed"
                    ? "positive"
                    : r.status === "completed_partial"
                      ? "warning"
                      : "brand";
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      setActiveRun(r);
                      setShowHistoryDrawer(false);
                    }}
                    className={`w-full text-left p-4 transition-colors space-y-2 ${
                      isSelected ? "bg-brand-tint" : "hover:bg-subtle"
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono tabular-nums text-ink-muted">
                        {new Date(r.created_at).toLocaleDateString()}
                      </span>
                      <StatusBadge tone={tone}>
                        {r.status.replace("_", " ")}
                      </StatusBadge>
                    </div>
                    <p className="text-xs font-semibold text-ink-primary line-clamp-2">
                      {r.question}
                    </p>
                    <div className="flex items-center gap-3 text-xs text-ink-muted font-mono tabular-nums">
                      <span>Iterations: {r.research_iterations}</span>
                      <span>&bull;</span>
                      <span>Tools: {r.tool_calls_used}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* New Research Run Modal */}
      {showNewRunModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Start new research run"
        >
          <div
            className="fixed inset-0 bg-black/55 backdrop-blur-sm"
            onClick={() => !isStartingRun && setShowNewRunModal(false)}
          />
          <div className="relative w-full max-w-xl bg-surface border border-hairline rounded-xl shadow-popover p-6 z-10 space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-brand-ink" />
                <h2 className="text-base font-bold text-ink-primary">
                  Start New Equity Research
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowNewRunModal(false)}
                disabled={isStartingRun}
                aria-label="Close modal"
                className="p-1.5 rounded-lg text-ink-muted hover:text-ink-primary hover:bg-subtle"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleStartRun} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="new-research-question"
                  className="block text-xs font-semibold text-ink-secondary"
                >
                  Company &amp; Research Focus
                </label>
                <textarea
                  id="new-research-question"
                  rows={3}
                  value={newRunQuestion}
                  onChange={(e) => setNewRunQuestion(e.target.value)}
                  placeholder="e.g. Research NVIDIA: evaluate datacenter revenue sustainability, Blackwell GPU roadmap, and antitrust risks"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-subtle border border-hairline text-xs text-ink-primary placeholder:text-ink-muted focus:outline-none focus:border-brand resize-none"
                  required
                />
              </div>

              <div className="space-y-2">
                <span className="block text-xs font-semibold text-ink-secondary">
                  Suggested Starting Inquiries
                </span>
                <div className="space-y-1.5">
                  {PRESET_RESEARCH_PROMPTS.map((prompt, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setNewRunQuestion(prompt)}
                      className="w-full text-left px-3 py-2 rounded-lg bg-subtle hover:border-hairline-strong border border-hairline text-xs text-ink-secondary hover:text-ink-primary transition-colors flex items-center justify-between gap-2"
                    >
                      <span className="truncate">{prompt}</span>
                      <Zap className="h-3.5 w-3.5 text-brand-ink shrink-0" />
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-hairline">
                <button
                  type="button"
                  onClick={() => setShowNewRunModal(false)}
                  disabled={isStartingRun}
                  className="px-4 py-2 rounded-lg border border-hairline text-xs font-semibold text-ink-secondary hover:bg-subtle"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isStartingRun || !newRunQuestion.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-brand hover:bg-brand-hover text-xs font-semibold text-white transition-colors disabled:opacity-50"
                >
                  {isStartingRun ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Starting...</span>
                    </>
                  ) : (
                    <>
                      <Send className="h-3.5 w-3.5" />
                      <span>Launch Research Run</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
