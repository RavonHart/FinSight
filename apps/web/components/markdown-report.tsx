"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  FileText,
  ShieldAlert,
} from "lucide-react";
import { Source } from "@/lib/research";
import { StatusBadge } from "@/components/ui/primitives";

interface MarkdownReportProps {
  markdown: string;
  status:
    | "queued"
    | "running"
    | "completed"
    | "completed_partial"
    | "failed"
    | "cancelled";
  partialReason?: string | null;
  sources?: Source[];
  activeCitation?: number | null;
  onSelectCitation?: (citationIndex: number) => void;
  runIterations?: number;
  toolCallsUsed?: number;
}

export const MarkdownReport: React.FC<MarkdownReportProps> = ({
  markdown,
  status,
  partialReason,
  sources = [],
  activeCitation,
  onSelectCitation,
  runIterations = 1,
  toolCallsUsed = 0,
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(markdown);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const renderFormattedText = (
    text: string,
    depth: number = 0
  ): React.ReactNode[] => {
    if (!text) return [];
    if (depth > 3) return [text];

    const tokenRegex =
      /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\*\*([^*]+)\*\*|`([^`]+)`|\[(\d+)\]|(?<!\*)\*([^*]+)\*(?!\*)|(https?:\/\/[^\s<>)\]]+)/g;
    const elements: React.ReactNode[] = [];
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    let tokenIdx = 0;

    while ((match = tokenRegex.exec(text)) !== null) {
      if (match.index > lastIndex) {
        elements.push(
          <span key={`t-${depth}-${tokenIdx++}`}>
            {text.substring(lastIndex, match.index)}
          </span>
        );
      }

      if (match[1] !== undefined && match[2] !== undefined) {
        const label = match[1];
        const href = match[2];
        elements.push(
          <a
            key={`lnk-${depth}-${tokenIdx++}`}
            href={href}
            target="_blank"
            rel="noreferrer"
            className="text-brand-ink hover:text-brand-ink-hover underline underline-offset-2 break-words"
          >
            {label}
          </a>
        );
      } else if (match[3] !== undefined) {
        elements.push(
          <strong
            key={`b-${depth}-${tokenIdx++}`}
            className="font-semibold text-ink-primary"
          >
            {renderFormattedText(match[3], depth + 1)}
          </strong>
        );
      } else if (match[4] !== undefined) {
        elements.push(
          <code
            key={`c-${depth}-${tokenIdx++}`}
            className="px-1.5 py-0.5 mx-0.5 rounded bg-subtle border border-hairline text-xs font-mono text-brand-ink"
          >
            {match[4]}
          </code>
        );
      } else if (match[5] !== undefined) {
        const citationNum = parseInt(match[5], 10);
        const matchedSource = sources.find(
          (s, idx) =>
            s.citation_index === citationNum || idx + 1 === citationNum
        );
        const isActive = activeCitation === citationNum;

        elements.push(
          <button
            key={`cite-${depth}-${tokenIdx++}`}
            type="button"
            onClick={() => onSelectCitation?.(citationNum)}
            title={
              matchedSource
                ? `${matchedSource.publisher || "Source"}: ${
                    matchedSource.title || matchedSource.url
                  }`
                : `Source #${citationNum}`
            }
            className={`inline-flex items-center px-1.5 py-0.5 mx-0.5 text-xs font-mono font-bold rounded transition-colors ${
              isActive
                ? "bg-brand text-white"
                : "bg-brand-tint text-brand-ink hover:bg-brand hover:text-white border border-brand/30"
            }`}
          >
            [{citationNum}]
          </button>
        );
      } else if (match[6] !== undefined) {
        elements.push(
          <em
            key={`i-${depth}-${tokenIdx++}`}
            className="italic text-ink-secondary"
          >
            {renderFormattedText(match[6], depth + 1)}
          </em>
        );
      } else if (match[7] !== undefined) {
        const href = match[7];
        elements.push(
          <a
            key={`url-${depth}-${tokenIdx++}`}
            href={href}
            target="_blank"
            rel="noreferrer"
            className="text-brand-ink hover:text-brand-ink-hover underline underline-offset-2 break-all"
          >
            {href}
          </a>
        );
      }

      lastIndex = tokenRegex.lastIndex;
    }

    if (lastIndex < text.length) {
      elements.push(
        <span key={`tail-${depth}-${tokenIdx}`}>
          {text.substring(lastIndex)}
        </span>
      );
    }

    return elements;
  };

  const renderContentLines = (rawMarkdown: string) => {
    const lines = rawMarkdown.split("\n");
    const rendered: React.ReactNode[] = [];
    let listType: "ul" | "ol" | null = null;
    let listItems: React.ReactNode[] = [];
    let quoteLines: string[] = [];
    let tableRows: string[][] = [];
    let seenFirstH1 = false;

    const flushList = (key: string) => {
      if (listType && listItems.length > 0) {
        const ListTag = listType === "ol" ? "ol" : "ul";
        rendered.push(
          <ListTag
            key={key}
            className={`space-y-1.5 my-3 pl-5 text-ink-secondary text-sm leading-relaxed ${
              listType === "ol" ? "list-decimal" : "list-disc"
            }`}
          >
            {listItems}
          </ListTag>
        );
        listItems = [];
        listType = null;
      }
    };

    const flushQuote = (key: string) => {
      if (quoteLines.length > 0) {
        const cleaned = quoteLines.filter((q) => q.trim() !== "[!WARNING]");
        const isWarning = quoteLines.some((q) => q.includes("[!WARNING]"));
        rendered.push(
          <blockquote
            key={key}
            className={`my-3 px-4 py-3 rounded-lg border text-xs leading-relaxed ${
              isWarning
                ? "border-warning/30 bg-warning-tint text-ink-primary"
                : "border-hairline bg-subtle text-ink-secondary"
            }`}
          >
            {cleaned.map((line, i) => (
              <div key={i}>{renderFormattedText(line)}</div>
            ))}
          </blockquote>
        );
        quoteLines = [];
      }
    };

    const flushTable = (key: string) => {
      if (tableRows.length > 0) {
        const dataRows = tableRows.filter(
          (row) => !row.every((cell) => /^:?-{2,}:?$/.test(cell.trim()))
        );
        if (dataRows.length > 0) {
          const [headerRow, ...bodyRows] = dataRows;
          rendered.push(
            <div
              key={key}
              className="my-4 overflow-x-auto rounded-lg border border-hairline"
            >
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-subtle text-ink-secondary border-b border-hairline">
                  <tr>
                    {headerRow.map((cell, ci) => (
                      <th key={ci} className="px-3 py-2.5 font-semibold">
                        {renderFormattedText(cell.trim())}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline bg-surface">
                  {bodyRows.map((row, ri) => (
                    <tr key={ri} className="hover:bg-subtle/60">
                      {row.map((cell, ci) => (
                        <td
                          key={ci}
                          className="px-3 py-2.5 text-ink-secondary font-mono tabular-nums first:font-sans"
                        >
                          {renderFormattedText(cell.trim())}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        tableRows = [];
      }
    };

    const flushAll = (idx: number) => {
      flushList(`fl-${idx}`);
      flushQuote(`fq-${idx}`);
      flushTable(`ft-${idx}`);
    };

    lines.forEach((line, idx) => {
      const trimmed = line.trim();
      const olMatch = trimmed.match(/^(\d+)\.\s+(.+)$/);

      if (trimmed.startsWith(">")) {
        flushList(`fl-${idx}`);
        flushTable(`ft-${idx}`);
        quoteLines.push(trimmed.replace(/^>\s?/, ""));
      } else if (trimmed.startsWith("|") && trimmed.endsWith("|")) {
        flushList(`fl-${idx}`);
        flushQuote(`fq-${idx}`);
        const cells = trimmed
          .slice(1, -1)
          .split("|")
          .map((c) => c.trim());
        tableRows.push(cells);
      } else if (trimmed === "---" || trimmed === "***") {
        flushAll(idx);
        rendered.push(<hr key={`hr-${idx}`} className="my-5 border-hairline" />);
      } else if (trimmed.startsWith("# ")) {
        flushAll(idx);
        const h1Text = trimmed.substring(2).trim();
        if (seenFirstH1 && idx < 8) {
          return;
        }
        seenFirstH1 = true;
        rendered.push(
          <h1
            key={`h1-${idx}`}
            className="text-xl sm:text-2xl font-bold tracking-tight text-ink-primary mt-2 mb-3 pb-2.5 border-b border-hairline"
          >
            {h1Text}
          </h1>
        );
      } else if (trimmed.startsWith("## ")) {
        flushAll(idx);
        const headingText = trimmed.substring(3);
        const isUncertainty =
          headingText.toLowerCase().includes("uncertaint") ||
          headingText.toLowerCase().includes("risk") ||
          headingText.toLowerCase().includes("gap");

        rendered.push(
          <h2
            key={`h2-${idx}`}
            className={`text-lg font-bold tracking-tight mt-6 mb-2 flex items-center gap-2 ${
              isUncertainty ? "text-warning" : "text-ink-primary"
            }`}
          >
            {isUncertainty && (
              <AlertTriangle className="h-4 w-4 text-warning inline shrink-0" />
            )}
            <span>{renderFormattedText(headingText)}</span>
          </h2>
        );
      } else if (trimmed.startsWith("### ")) {
        flushAll(idx);
        rendered.push(
          <h3
            key={`h3-${idx}`}
            className="text-sm font-bold text-ink-primary mt-4 mb-1"
          >
            {renderFormattedText(trimmed.substring(4))}
          </h3>
        );
      } else if (trimmed.startsWith("#### ")) {
        flushAll(idx);
        rendered.push(
          <h4
            key={`h4-${idx}`}
            className="text-xs font-bold text-ink-secondary mt-3 mb-1"
          >
            {renderFormattedText(trimmed.substring(5))}
          </h4>
        );
      } else if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
        flushQuote(`fq-${idx}`);
        flushTable(`ft-${idx}`);
        if (listType && listType !== "ul") flushList(`fl-${idx}`);
        listType = "ul";
        listItems.push(
          <li key={`li-${idx}`}>{renderFormattedText(trimmed.substring(2))}</li>
        );
      } else if (olMatch) {
        flushQuote(`fq-${idx}`);
        flushTable(`ft-${idx}`);
        if (listType && listType !== "ol") flushList(`fl-${idx}`);
        listType = "ol";
        listItems.push(
          <li key={`oli-${idx}`}>{renderFormattedText(olMatch[2])}</li>
        );
      } else if (trimmed === "") {
        flushAll(idx);
      } else {
        flushAll(idx);
        rendered.push(
          <p
            key={`p-${idx}`}
            className="text-sm text-ink-secondary leading-relaxed my-2.5"
          >
            {renderFormattedText(trimmed)}
          </p>
        );
      }
    });

    flushAll(lines.length);
    return rendered;
  };

  return (
    <div className="flex flex-col h-full bg-surface rounded-xl border border-hairline shadow-card overflow-hidden">
      <div className="px-4 py-3 border-b border-hairline flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <FileText className="h-4 w-4 text-brand-ink shrink-0" />
            <h2 className="text-sm font-bold text-ink-primary tracking-tight">
              Synthesized Report
            </h2>
            {status === "completed" && (
              <StatusBadge tone="positive">
                <CheckCircle2 className="h-3 w-3" />
                <span>Verified</span>
              </StatusBadge>
            )}
            {status === "completed_partial" && (
              <StatusBadge tone="warning">
                <AlertTriangle className="h-3 w-3" />
                <span>Partial Coverage</span>
              </StatusBadge>
            )}
          </div>
          <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-ink-muted">
            <span>Iterations: {runIterations}</span>
            <span>&bull;</span>
            <span>Tools: {toolCallsUsed}</span>
            <span>&bull;</span>
            <span>Sources: {sources.length}</span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleCopy}
          disabled={!markdown}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-hairline bg-subtle hover:border-hairline-strong disabled:opacity-40 text-xs font-semibold text-ink-secondary hover:text-ink-primary transition-colors"
        >
          {copied ? (
            <Check className="h-3.5 w-3.5 text-positive" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>

      {status === "completed_partial" && (
        <div className="mx-4 mt-4 p-3.5 rounded-lg border border-warning/30 bg-warning-tint text-xs space-y-1">
          <div className="flex items-center gap-2 font-bold text-warning">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>Partial Verification Notice</span>
          </div>
          <p className="text-ink-primary leading-relaxed">
            {partialReason ||
              "This run reached its tool or time budget before corroborating every claim. Unverified points are flagged in Provenance."}
          </p>
        </div>
      )}

      <div className="flex-1 p-5 sm:p-6 overflow-y-auto">
        {markdown ? (
          <div className="max-w-[68ch] mx-auto space-y-1">
            {renderContentLines(markdown)}
          </div>
        ) : (
          <div className="h-full flex flex-col items-center justify-center text-center p-8">
            <FileText className="h-9 w-9 text-ink-muted mb-3" />
            <h3 className="text-sm font-bold text-ink-primary">
              Awaiting Synthesis
            </h3>
            <p className="text-xs text-ink-muted max-w-sm mt-1 leading-relaxed">
              The report will appear once financial filings, market data, and
              Jev evaluations finish.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
