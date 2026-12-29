import type { ReactNode } from "react";
import type { AiSummaryResult, EvidenceItem } from "../api/types";
import { formatUtcTime, formatValue } from "../lib/format";
import { ExecutionTelemetry } from "./ExecutionTelemetry";

interface AiSummaryPanelProps {
  summary: AiSummaryResult;
  onJumpToEvidence: (item: EvidenceItem) => void;
  highlightedEventId: string | null;
}

function confColor(conf: AiSummaryResult["confidence"]): string {
  if (conf === "high") return "text-ok";
  if (conf === "medium") return "text-warn";
  return "text-gap";
}

export function AiSummaryPanel({
  summary,
  onJumpToEvidence,
  highlightedEventId,
}: AiSummaryPanelProps) {
  const byId = new Map(summary.evidence.map((e) => [e.id, e]));

  // Render inline citations as crisp journal-style superscript links.
  const renderWithCitations = (text: string): ReactNode[] => {
    const parts = text.split(/(\[E\d+\])/g);
    return parts.map((part, idx) => {
      const match = part.match(/^\[(E\d+)\]$/);
      if (!match) return <span key={idx}>{part}</span>;
      const item = byId.get(match[1]);
      if (!item) return <span key={idx}>{part}</span>;
      const active = highlightedEventId === item.event_id;
      return (
        <button
          key={idx}
          type="button"
          title={`Jump to ${formatUtcTime(item.ts)} — ${item.label}`}
          onClick={() => onJumpToEvidence(item)}
          className={`mx-0.5 inline-flex items-center px-1 py-0 align-baseline font-mono text-[10.5px] font-semibold underline decoration-cobalt/40 underline-offset-2 transition-colors ${
            active
              ? "bg-cobalt text-white no-underline"
              : "text-cobalt hover:bg-cobalt/10 hover:no-underline"
          }`}
        >
          {match[1]}
        </button>
      );
    });
  };

  const check = summary.safe_next_check;

  return (
    <aside className="flex h-full flex-col divide-y divide-line bg-dossier" aria-label="AI-generated incident summary">
      {/* Section 1: Diagnosis */}
      <div className="px-5 py-4">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-graphite">
            Analyst summary
          </h2>
          <span className={`font-mono text-[11px] font-medium ${confColor(summary.confidence)} tabular`}>
            {summary.confidence} · {summary.confidence_score}%
          </span>
        </div>
        <p className="mt-0.5 text-[11px] text-muted">
          Synthesized from simulated data · every figure cites source JSON
        </p>

        {/* Quiet 3px left-accent fallback callout (no pastel box!) */}
        {summary.fallback_banner && (
          <div
            role="status"
            className="mt-3 border-l-[3px] border-gap bg-surface py-2 pl-3 pr-2.5 text-[12px] leading-snug text-ink2"
          >
            <div className="font-mono text-[10px] font-semibold text-gap">Fallback active</div>
            <p className="mt-0.5">{summary.fallback_banner}</p>
          </div>
        )}

        <h3 className="mt-3.5 text-[15px] font-semibold leading-snug tracking-[-0.015em] text-graphite">
          {summary.headline}
        </h3>
        <p className="mt-2 text-[13px] leading-[1.58] text-ink2">
          {renderWithCitations(summary.narrative)}
        </p>

        <div className="mt-3.5 border-l-2 border-line pl-3">
          <div className="text-[10.5px] font-medium text-muted">Root-cause hypothesis</div>
          <p className="mt-0.5 text-[12px] leading-relaxed text-graphite">
            {summary.root_cause_hypothesis}
          </p>
        </div>

        {summary.affected_equipment.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px]">
            <span className="text-muted">Affected</span>
            {summary.affected_equipment.map((eq) => (
              <span key={eq} className="font-mono font-medium text-graphite">
                {eq}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Section 2: Hairline evidence ledger */}
      <div className="px-5 py-4">
        <div className="mb-2.5 flex items-baseline justify-between">
          <h3 className="text-[12.5px] font-semibold text-graphite">Verified evidence</h3>
          <span className="font-mono text-[10.5px] text-ok tabular">
            {summary.execution.citations_verified}/{summary.execution.citations_total} verified
          </span>
        </div>

        <ul className="divide-y divide-lineSoft border-t border-b border-lineSoft">
          {summary.evidence.map((item) => {
            const active = highlightedEventId === item.event_id;
            const isDiscrete = item.event_type !== "metric";
            const valTxt = isDiscrete
              ? item.event_type.replace("_", " ")
              : item.value === null
                ? "MISSING"
                : formatValue(item.value, item.unit);
            const valColor = isDiscrete
              ? item.severity === "critical"
                ? "text-crit"
                : item.severity === "warning"
                  ? "text-warn"
                  : "text-muted"
              : item.value === null
                ? "text-gap"
                : item.severity === "critical"
                  ? "text-crit"
                  : item.severity === "warning"
                    ? "text-warn"
                    : "text-ok";
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => onJumpToEvidence(item)}
                  className={`flex w-full items-start gap-2.5 py-2 text-left transition-colors ${
                    active ? "bg-cobalt/5 -mx-2 px-2" : "hover:bg-surface/80"
                  }`}
                >
                  <span className={`mt-0.5 shrink-0 font-mono text-[10.5px] font-semibold ${active ? "text-cobalt" : "text-muted"}`}>
                    {item.id}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-[12px] font-medium text-graphite">
                        {item.label}
                      </span>
                      <span className={`shrink-0 font-mono text-[11px] font-semibold tabular ${valColor}`}>
                        {valTxt}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate font-mono text-[10px] text-muted tabular">
                      {formatUtcTime(item.ts)} · {item.equipment_id} · {item.threshold_note}
                    </div>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Section 3: Safe recommended next check */}
      <div className="px-5 py-4" aria-label="Safe recommended next check">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-[12.5px] font-semibold text-graphite">Safe next check</h3>
          <span className="font-mono text-[10px] font-semibold text-ok">
            {check.safety_classification}
          </span>
        </div>

        <p className="mt-1.5 text-[13px] font-semibold leading-snug text-graphite">
          {check.title}
          {check.requires_onsite && (
            <span className="ml-2 font-mono text-[10px] font-normal text-warn">
              (onsite visual)
            </span>
          )}
        </p>

        <ol className="mt-2.5 space-y-1.5 text-[12px] leading-relaxed text-ink2">
          {check.steps.map((step, i) => (
            <li key={i} className="flex gap-2">
              <span className="shrink-0 font-mono text-[11px] text-muted tabular">{i + 1}.</span>
              <span>{step}</span>
            </li>
          ))}
        </ol>

        <div className="mt-3 space-y-2 border-t border-lineSoft pt-3 text-[11.5px] leading-snug">
          <div className="border-l-2 border-crit pl-2.5">
            <span className="font-semibold text-crit">Do not: </span>
            <span className="text-ink2">{check.do_not_do.replace(/^Do NOT /i, "Do not ")}</span>
          </div>
          <div className="border-l-2 border-ok pl-2.5">
            <span className="font-semibold text-ok">Expected healthy: </span>
            <span className="text-ink2">{check.expected_healthy}</span>
          </div>
          <div className="border-l-2 border-warn pl-2.5">
            <span className="font-semibold text-warn">Escalate if: </span>
            <span className="text-ink2">{check.escalation_trigger}</span>
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap gap-x-2.5 gap-y-1 font-mono text-[10px] text-muted">
          {check.target_points.map((pt) => (
            <span key={pt}>{pt}</span>
          ))}
        </div>
      </div>

      {/* Section 4: AI execution telemetry */}
      <ExecutionTelemetry execution={summary.execution} />
    </aside>
  );
}
