"use client";

import React, { useState } from "react";
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Database,
  ExternalLink,
  FileCheck2,
  HelpCircle,
  Shield,
} from "lucide-react";
import { Claim, Evidence, Source } from "@/lib/research";
import { StatusBadge } from "@/components/ui/primitives";

interface EvidenceProvenancePanelProps {
  sources: Source[];
  evidence: Evidence[];
  claims: Claim[];
  activeCitation: number | null;
  onSelectCitation: (citationIndex: number) => void;
}

export const EvidenceProvenancePanel: React.FC<EvidenceProvenancePanelProps> = ({
  sources,
  evidence,
  claims,
  activeCitation,
  onSelectCitation,
}) => {
  const [activeTab, setActiveTab] = useState<"sources" | "evidence" | "claims">(
    "sources"
  );

  const getTrustTierBadge = (tier: number) => {
    if (tier === 1) {
      return (
        <StatusBadge tone="positive">
          <Shield className="h-3 w-3" />
          <span>Tier 1 Regulatory</span>
        </StatusBadge>
      );
    }
    if (tier === 2) {
      return (
        <StatusBadge tone="brand">
          <Shield className="h-3 w-3" />
          <span>Tier 2 Institutional</span>
        </StatusBadge>
      );
    }
    return (
      <StatusBadge>
        <Shield className="h-3 w-3" />
        <span>Tier 3 Web</span>
      </StatusBadge>
    );
  };

  const getClaimStatusBadge = (
    status: string,
    confidence?: number | string | null
  ) => {
    const confNum = confidence != null ? Number(confidence) : null;
    const confLabel =
      confNum != null && !Number.isNaN(confNum)
        ? `${Math.round(confNum * 100)}%`
        : null;

    if (status === "supported") {
      return (
        <StatusBadge tone="positive">
          <CheckCircle2 className="h-3 w-3" />
          <span>
            {confLabel ? `Supported (${confLabel})` : "Supported"}
          </span>
        </StatusBadge>
      );
    }
    if (status === "unverified") {
      return (
        <StatusBadge tone="warning">
          <AlertCircle className="h-3 w-3" />
          <span>
            {confLabel ? `Unverified (${confLabel})` : "Unverified"}
          </span>
        </StatusBadge>
      );
    }
    return (
      <StatusBadge tone="danger">
        <AlertCircle className="h-3 w-3" />
        <span>{confLabel ? `Disputed (${confLabel})` : "Disputed"}</span>
      </StatusBadge>
    );
  };

  return (
    <div className="flex flex-col h-full bg-surface rounded-xl border border-hairline shadow-card overflow-hidden">
      <div className="px-4 py-3 border-b border-hairline space-y-2.5">
        <div className="flex items-center gap-2">
          <Database className="h-4 w-4 text-brand-ink shrink-0" />
          <h2 className="text-sm font-bold text-ink-primary">
            Evidence &amp; Provenance
          </h2>
        </div>

        <div
          role="tablist"
          aria-label="Provenance sections"
          className="grid grid-cols-3 gap-1 bg-subtle p-1 rounded-lg border border-hairline"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "sources"}
            onClick={() => setActiveTab("sources")}
            className={`px-2 py-1.5 text-xs font-semibold rounded-md transition-colors ${
              activeTab === "sources"
                ? "bg-surface text-ink-primary shadow-card"
                : "text-ink-muted hover:text-ink-primary"
            }`}
          >
            Sources ({sources.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "evidence"}
            onClick={() => setActiveTab("evidence")}
            className={`px-2 py-1.5 text-xs font-semibold rounded-md transition-colors ${
              activeTab === "evidence"
                ? "bg-surface text-ink-primary shadow-card"
                : "text-ink-muted hover:text-ink-primary"
            }`}
          >
            Evidence ({evidence.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "claims"}
            onClick={() => setActiveTab("claims")}
            className={`px-2 py-1.5 text-xs font-semibold rounded-md transition-colors ${
              activeTab === "claims"
                ? "bg-surface text-ink-primary shadow-card"
                : "text-ink-muted hover:text-ink-primary"
            }`}
          >
            Claims ({claims.length})
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-hairline">
        {activeTab === "sources" && (
          <>
            {sources.length > 0 ? (
              sources.map((src, index) => {
                const citeNum = src.citation_index || index + 1;
                const isSelected = activeCitation === citeNum;

                return (
                  <div
                    key={src.id}
                    className={`p-4 space-y-2 transition-colors ${
                      isSelected ? "bg-brand-tint" : "hover:bg-subtle/60"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectCitation(citeNum)}
                        className="flex items-center gap-2 text-left min-w-0"
                      >
                        <span className="h-5 w-5 rounded-full bg-brand-tint text-brand-ink font-mono text-xs font-bold flex items-center justify-center shrink-0">
                          {citeNum}
                        </span>
                        <span className="text-xs font-semibold text-ink-primary truncate">
                          {src.publisher || "Financial Source"}
                        </span>
                      </button>
                      {getTrustTierBadge(src.trust_tier)}
                    </div>

                    <p className="text-xs font-medium text-ink-secondary line-clamp-2">
                      {src.title || src.url}
                    </p>

                    <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
                      {src.url ? (
                        <a
                          href={src.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-brand-ink hover:underline inline-flex items-center gap-1 truncate max-w-[200px]"
                        >
                          <span className="truncate">{src.url}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                      ) : (
                        <span className="truncate">Primary Disclosure</span>
                      )}
                      {(src.published_date || src.published_at) && (
                        <span className="font-mono tabular-nums shrink-0">
                          {src.published_date ||
                            new Date(
                              src.published_at as string
                            ).toLocaleDateString()}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="p-8 text-center text-xs text-ink-muted space-y-2">
                <BookOpen className="h-7 w-7 mx-auto" />
                <p>Sources will populate as research tools run.</p>
              </div>
            )}
          </>
        )}

        {activeTab === "evidence" && (
          <>
            {evidence.length > 0 ? (
              evidence.map((item, idx) => {
                const parsedRel =
                  item.relevance_score != null
                    ? Number(item.relevance_score)
                    : NaN;
                const relevancePct = !Number.isNaN(parsedRel)
                  ? Math.round(parsedRel * 100)
                  : 90;
                const excerpt = item.evidence_text || item.content || "";
                const sourceCiteIdx =
                  item.source?.citation_index ||
                  (item.source_id
                    ? sources.find((s) => s.id === item.source_id)
                        ?.citation_index ||
                      (() => {
                        const foundIdx = sources.findIndex(
                          (s) => s.id === item.source_id
                        );
                        return foundIdx >= 0 ? foundIdx + 1 : null;
                      })()
                    : null);

                return (
                  <div key={item.id} className="p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-ink-muted">
                          #{idx + 1}
                        </span>
                        {sourceCiteIdx && (
                          <button
                            type="button"
                            onClick={() => {
                              onSelectCitation(sourceCiteIdx);
                              setActiveTab("sources");
                            }}
                            className="font-mono px-2 py-0.5 rounded-md bg-brand-tint text-brand-ink font-semibold hover:bg-brand hover:text-white transition-colors"
                          >
                            Source [{sourceCiteIdx}]
                          </button>
                        )}
                      </div>
                      <StatusBadge tone="positive">
                        <span className="font-mono tabular-nums">
                          {relevancePct}% match
                        </span>
                      </StatusBadge>
                    </div>

                    {item.claim && (
                      <p className="text-xs font-semibold text-ink-primary leading-snug">
                        {item.claim}
                      </p>
                    )}

                    <blockquote className="text-xs text-ink-secondary bg-subtle border border-hairline rounded-lg p-3 leading-relaxed">
                      {excerpt
                        ? `"${excerpt}"`
                        : "No passage excerpt captured."}
                    </blockquote>
                  </div>
                );
              })
            ) : (
              <div className="p-8 text-center text-xs text-ink-muted space-y-2">
                <FileCheck2 className="h-7 w-7 mx-auto" />
                <p>Extracted evidence passages will appear here.</p>
              </div>
            )}
          </>
        )}

        {activeTab === "claims" && (
          <>
            {claims.length > 0 ? (
              claims.map((claim) => (
                <div key={claim.id} className="p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <StatusBadge>{claim.claim_type}</StatusBadge>
                    {getClaimStatusBadge(claim.status, claim.confidence)}
                  </div>

                  <p className="text-xs text-ink-primary leading-relaxed font-medium">
                    {claim.claim_text ||
                      claim.statement ||
                      "No claim text recorded."}
                  </p>
                </div>
              ))
            ) : (
              <div className="p-8 text-center text-xs text-ink-muted space-y-2">
                <HelpCircle className="h-7 w-7 mx-auto" />
                <p>Atomic claims grounded against evidence will appear here.</p>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
