"use client";

import React from "react";
import {
  Activity,
  Brain,
  CheckCircle2,
  Circle,
  Layers,
  Loader2,
} from "lucide-react";
import { JevEvaluation, ResearchTask } from "@/lib/research";
import { StatusBadge } from "@/components/ui/primitives";

interface ResearchPlanPanelProps {
  tasks: ResearchTask[];
  jevEvaluations: JevEvaluation[];
  runStatus: string;
  iterations: number;
  toolCalls: number;
  activeStep?: string | null;
}

const DEFAULT_PIPELINE_STEPS = [
  {
    type: "planning",
    title: "Planner & Hypothesis Formulator",
    agent: "PlanningAgent",
  },
  {
    type: "financial_analysis",
    title: "Financial Metrics & Valuations",
    agent: "FinancialAgent",
  },
  {
    type: "market_analysis",
    title: "Competitive & Industry Analysis",
    agent: "MarketAgent",
  },
  {
    type: "news_analysis",
    title: "News, Catalysts & Filings",
    agent: "NewsAgent",
  },
  {
    type: "evidence_validation",
    title: "Evidence Extraction & Embeddings",
    agent: "ValidationAgent",
  },
  {
    type: "jev_analysis",
    title: "Jev System One Judgments",
    agent: "JevSystemOne",
  },
  {
    type: "synthesis",
    title: "Report Synthesis & Grounding",
    agent: "SynthesisAgent",
  },
];

export const ResearchPlanPanel: React.FC<ResearchPlanPanelProps> = ({
  tasks,
  jevEvaluations,
  runStatus,
  activeStep,
}) => {
  const getStepStatus = (stepType: string, stepIndex: number) => {
    if (runStatus === "completed" || runStatus === "completed_partial") {
      return "completed";
    }
    if (runStatus === "failed") {
      return "failed";
    }
    const matchingTask = tasks.find(
      (t) =>
        t.task_type === stepType ||
        t.title.toLowerCase().includes(stepType)
    );
    if (matchingTask && matchingTask.status) {
      return matchingTask.status;
    }
    if (activeStep) {
      const activeIdx = DEFAULT_PIPELINE_STEPS.findIndex(
        (s) => s.type === activeStep
      );
      if (activeIdx !== -1) {
        if (stepIndex < activeIdx) return "completed";
        if (stepIndex === activeIdx) return "running";
        return "pending";
      }
    }
    if (runStatus === "running") {
      const completedTasks = tasks.filter(
        (t) => t.status === "completed"
      ).length;
      if (stepIndex < completedTasks) return "completed";
      if (stepIndex === completedTasks) return "running";
      return "pending";
    }
    return "pending";
  };

  const getQuestionTitle = (qId: string) => {
    switch (qId) {
      case "evidence_sufficiency":
        return "Evidence Sufficiency";
      case "financial_strength":
        return "Financial Balance Sheet Strength";
      case "growth_outlook":
        return "Growth Outlook & Catalysts";
      case "competitive_pressure":
        return "Competitive Moat & Pressures";
      case "concentration_risk":
        return "Customer / Revenue Concentration";
      case "risk_level":
        return "Overall Risk Profile";
      default:
        return qId
          .replace(/_/g, " ")
          .replace(/\b\w/g, (c) => c.toUpperCase());
    }
  };

  const badgeTone =
    runStatus === "completed"
      ? "positive"
      : runStatus === "completed_partial"
        ? "warning"
        : runStatus === "running"
          ? "brand"
          : "neutral";

  return (
    <div className="flex flex-col h-full bg-surface rounded-xl border border-hairline shadow-card overflow-hidden">
      <div className="px-4 py-3 border-b border-hairline flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Layers className="h-4 w-4 text-brand-ink shrink-0" />
          <h2 className="text-sm font-bold text-ink-primary truncate">
            Research Plan &amp; Judgments
          </h2>
        </div>
        <StatusBadge tone={badgeTone}>
          {runStatus.replace("_", " ")}
        </StatusBadge>
      </div>

      <div className="flex-1 p-4 overflow-y-auto space-y-6">
        {/* Workflow Pipeline */}
        <div className="space-y-2.5">
          <h3 className="text-xs font-semibold text-ink-secondary flex items-center gap-1.5">
            <Activity className="h-3.5 w-3.5 text-brand-ink" />
            <span>Execution Stages</span>
          </h3>

          <div className="divide-y divide-hairline rounded-lg border border-hairline bg-subtle overflow-hidden">
            {DEFAULT_PIPELINE_STEPS.map((step, idx) => {
              const status = getStepStatus(step.type, idx);
              return (
                <div
                  key={step.type}
                  className={`px-3 py-2.5 flex items-center justify-between gap-2 ${
                    status === "running" ? "bg-brand-tint" : ""
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {status === "completed" ? (
                      <CheckCircle2 className="h-4 w-4 text-positive shrink-0" />
                    ) : status === "running" ? (
                      <Loader2 className="h-4 w-4 text-brand-ink animate-spin shrink-0" />
                    ) : (
                      <Circle className="h-4 w-4 text-ink-muted shrink-0" />
                    )}
                    <span
                      className={`text-xs font-medium truncate ${
                        status === "pending"
                          ? "text-ink-muted"
                          : "text-ink-primary"
                      }`}
                    >
                      {step.title}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Jev System One Calibrated Judgments */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-ink-secondary flex items-center gap-1.5">
              <Brain className="h-3.5 w-3.5 text-brand-ink" />
              <span>Jev Judgments</span>
            </h3>
            <span className="text-xs font-mono text-ink-muted">Calibrated</span>
          </div>

          {jevEvaluations.length > 0 ? (
            <div className="divide-y divide-hairline rounded-lg border border-hairline bg-subtle overflow-hidden">
              {jevEvaluations.map((evalItem) => {
                const confPercent = Math.round(evalItem.confidence * 100);
                const isHigh = evalItem.confidence >= 0.8;
                const isUnverified = evalItem.confidence < 0.5;
                const tone = isHigh
                  ? "positive"
                  : isUnverified
                    ? "warning"
                    : "brand";

                return (
                  <div key={evalItem.question_id} className="p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-ink-primary">
                        {getQuestionTitle(evalItem.question_id)}
                      </span>
                      <StatusBadge tone={tone}>
                        <span className="font-mono tabular-nums">
                          {confPercent}%
                        </span>
                      </StatusBadge>
                    </div>

                    <div className="flex items-center justify-between text-xs text-ink-muted">
                      <span className="capitalize text-ink-secondary font-medium">
                        {evalItem.choice_value.replace(/_/g, " ").toLowerCase()}
                      </span>
                      <span className="font-mono">{evalItem.model_version}</span>
                    </div>

                    <div className="w-full h-1.5 bg-surface rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          isHigh
                            ? "bg-positive"
                            : isUnverified
                              ? "bg-warning"
                              : "bg-brand"
                        }`}
                        style={{ width: `${confPercent}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="p-4 rounded-lg border border-dashed border-hairline text-center text-xs text-ink-muted">
              Jev confidence judgments populate once evidence extraction
              completes.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
