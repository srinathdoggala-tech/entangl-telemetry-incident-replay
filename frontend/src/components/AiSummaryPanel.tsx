import type { ReactNode } from "react";
import type { AiSummaryResult, EvidenceItem } from "../api/types";
import { formatUtcTime, formatValue } from "../lib/format";
import { ExecutionTelemetry } from "./ExecutionTelemetry";

interface AiSummaryPanelProps {
  summary: AiSummaryResult;
  onJumpToEvidence: (item: EvidenceItem) => void;
  highlightedEventId: string | null;
}

function confidenceBadge(conf: AiSummaryResult["confidence"]): string {
  switch (conf) {
    case "high":
      return "bg-emerald-50 text-coolant border-emerald-200";
    case "medium":
      return "bg-amber-50 text-ochre border-amber-200";
    default:
      return "bg-violet-50 text-gap border-violet-200";
  }
}

export function AiSummaryPanel({
  summary,
  onJumpToEvidence,
  highlightedEventId,
}: AiSummaryPanelProps) {
  const byId = new Map(summary.evidence.map((e) => [e.id, e]));

  // Replace [E1], [E2]... inline citations with interactive jump buttons.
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
          className={`mx-0.5 inline-flex items-center rounded border px-1 py-0 font-mono text-[11px] font-semibold align-baseline transition-colors ${
            active
              ? "border-cobalt bg-cobalt text-white"
              : "border-blue-200 bg-blue-50 text-cobalt hover:border-cobalt hover:bg-blue-100"
          }`}
        >
          {match[1]}
        </button>
      );
    });
  };

  const check = summary.safe_next_check;

  return (
    <div className="space-y-4">
      <section className="panel overflow-hidden" aria-label="AI-generated incident summary">
        <div className="panel-header flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
          <div>
            <h2 className="text-sm font-semibold text-ink">AI-generated summary</h2>
            <p className="text-[11px] text-steel">
              Built from simulated data; every claim cites ordered telemetry events.
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <span
              className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${confidenceBadge(summary.confidence)}`}
            >
              {summary.confidence} · {summary.confidence_score}%
            </span>
          </div>
        </div>

        <div className="space-y-3 p-4">
          {/* Missing-signal or provider-timeout fallback notice */}
          {summary.fallback_banner && (
            <div
              role="status"
              className="rounded border border-violet-200 bg-violet-50 px-3 py-2 text-xs leading-relaxed text-gap"
            >
              <span className="font-mono text-[10px] font-semibold uppercase tracking-wide">
                Fallback active
              </span>
              <p className="mt-0.5 text-ink">{summary.fallback_banner}</p>
            </div>
          )}

          <div>
            <h3 className="text-sm font-semibold leading-snug text-ink">{summary.headline}</h3>
            <p className="mt-1.5 text-[13px] leading-relaxed text-slate-700">
              {renderWithCitations(summary.narrative)}
            </p>
          </div>

          <div className="rounded border border-hairline bg-canvas px-3 py-2">
            <div className="text-[11px] font-medium text-steel">Root-cause hypothesis</div>
            <p className="mt-0.5 text-xs leading-relaxed text-ink">
              {summary.root_cause_hypothesis}
            </p>
          </div>

          {/* Affected equipment chips */}
          {summary.affected_equipment.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-steel">Affected:</span>
              {summary.affected_equipment.map((eq) => (
                <span
                  key={eq}
                  className="rounded border border-hairline bg-white px-1.5 py-0.5 font-mono text-[11px] font-medium text-ink"
                >
                  {eq}
                </span>
              ))}
            </div>
          )}

          {/* Evidence list */}
          <div className="border-t border-hairline pt-3">
            <div className="mb-2 flex items-center justify-between">
              <h4 className="text-xs font-semibold text-ink">Verified evidence citations</h4>
              <span className="font-mono text-[10px] text-coolant">
                {summary.execution.citations_verified}/{summary.execution.citations_total} verified
              </span>
            </div>
            <ul className="space-y-1.5">
              {summary.evidence.map((item) => {
                const active = highlightedEventId === item.event_id;
                const isDiscrete = item.event_type !== "metric";
                const valTxt = isDiscrete
                  ? item.event_type.replace("_", " ").toUpperCase()
                  : item.value === null
                    ? "MISSING"
                    : formatValue(item.value, item.unit);
                const valColor = isDiscrete
                  ? item.severity === "critical"
                    ? "text-crimson"
                    : item.severity === "warning"
                      ? "text-ochre"
                      : "text-steel"
                  : item.value === null
                    ? "text-gap"
                    : item.severity === "critical"
                      ? "text-crimson"
                      : item.severity === "warning"
                        ? "text-ochre"
                        : "text-coolant";
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => onJumpToEvidence(item)}
                      className={`flex w-full items-start gap-2 rounded border px-2.5 py-1.5 text-left transition-colors ${
                        active
                          ? "border-cobalt bg-blue-50/70"
                          : "border-hairline bg-white hover:border-slate-400 hover:bg-canvas"
                      }`}
                    >
                      <span className="mt-0.5 shrink-0 rounded bg-blue-50 px-1 font-mono text-[10px] font-semibold text-cobalt">
                        {item.id}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline justify-between gap-1">
                          <span className="truncate text-xs font-medium text-ink">
                            {item.label}
                          </span>
                          <span className={`font-mono text-xs font-semibold tabular ${valColor}`}>
                            {valTxt}
                          </span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[10px] text-steel">
                          <span className="font-mono tabular">{formatUtcTime(item.ts)}</span>
                          <span className="font-mono">{item.equipment_id}</span>
                          <span className="truncate">{item.threshold_note}</span>
                        </div>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </section>

      {/* Safe recommended next check */}
      <section className="panel overflow-hidden" aria-label="Safe recommended next check">
        <div className="panel-header flex flex-wrap items-center justify-between gap-2 bg-emerald-50/40 px-4 py-2.5">
          <h2 className="text-sm font-semibold text-ink">Safe recommended next check</h2>
          <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-coolant">
            {check.safety_classification}
          </span>
        </div>

        <div className="space-y-2.5 p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[13px] font-semibold text-ink">{check.title}</h3>
            {check.requires_onsite && (
              <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-ochre">
                Onsite visual check
              </span>
            )}
          </div>

          <ol className="list-decimal space-y-1.5 pl-4 text-slate-700">
            {check.steps.map((step, i) => (
              <li key={i} className="leading-relaxed">
                {step}
              </li>
            ))}
          </ol>

          <div className="flex flex-wrap gap-1 pt-0.5">
            {check.target_points.map((pt) => (
              <span
                key={pt}
                className="rounded border border-hairline bg-canvas px-1.5 py-0.5 font-mono text-[10px] text-steel"
              >
                {pt}
              </span>
            ))}
          </div>

          <div className="grid gap-2 border-t border-hairline pt-2.5 sm:grid-cols-2">
            <div>
              <div className="text-[10px] font-semibold text-coolant">Expected healthy</div>
              <p className="mt-0.5 text-[11px] leading-snug text-slate-700">
                {check.expected_healthy}
              </p>
            </div>
            <div>
              <div className="text-[10px] font-semibold text-crimson">Do not do</div>
              <p className="mt-0.5 text-[11px] leading-snug text-slate-700">{check.do_not_do}</p>
            </div>
          </div>

          <div className="rounded border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 text-[11px] leading-snug text-ink">
            <span className="font-semibold text-ochre">Escalation trigger: </span>
            {check.escalation_trigger}
          </div>
        </div>
      </section>

      {/* AI tool execution telemetry strip */}
      <ExecutionTelemetry execution={summary.execution} />
    </div>
  );
}
