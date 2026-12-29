import { useState } from "react";
import type { ExecutionTelemetry as ExecutionTelemetryType, ToolStepTrace } from "../api/types";

interface ExecutionTelemetryProps {
  execution: ExecutionTelemetryType;
}

function stepColor(status: ToolStepTrace["status"]): string {
  switch (status) {
    case "timeout":
      return "bg-red-50 text-crimson border-red-200";
    case "fallback":
    case "degraded":
      return "bg-violet-50 text-gap border-violet-200";
    case "skipped":
      return "bg-canvas text-steel border-hairline";
    default:
      return "bg-emerald-50 text-coolant border-emerald-200";
  }
}

export function ExecutionTelemetry({ execution }: ExecutionTelemetryProps) {
  const [expanded, setExpanded] = useState(false);

  return (
    <section className="panel overflow-hidden" aria-label="AI tool execution telemetry">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left hover:bg-canvas/70"
      >
        <div>
          <div className="text-xs font-semibold text-ink">AI execution telemetry</div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[10px] text-steel tabular">
            <span>mode: {execution.effective_mode}</span>
            <span>{execution.total_duration_ms.toFixed(1)} ms / {execution.timeout_budget_ms} ms budget</span>
            <span>
              fallback:{" "}
              <strong className={execution.fallback_triggered ? "text-gap" : "text-coolant"}>
                {execution.fallback_kind}
              </strong>
            </span>
          </div>
        </div>
        <span className="shrink-0 font-mono text-[11px] text-cobalt">
          {expanded ? "Hide trace" : "Inspect trace"}
        </span>
      </button>

      {expanded && (
        <div className="space-y-2 border-t border-hairline bg-[#FAFBFD] px-4 py-3">
          {execution.fallback_reason && (
            <p className="rounded border border-violet-200 bg-violet-50/60 px-2.5 py-1.5 text-[11px] text-ink">
              <strong className="font-semibold text-gap">Fallback reason:</strong>{" "}
              {execution.fallback_reason}
            </p>
          )}
          <div className="space-y-1.5">
            {execution.steps.map((s) => (
              <div
                key={s.step}
                className="flex flex-wrap items-center justify-between gap-2 rounded border border-hairline bg-white px-2.5 py-1.5 text-[11px]"
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`rounded border px-1.5 py-0 font-mono text-[10px] font-semibold uppercase ${stepColor(s.status)}`}
                  >
                    {s.status}
                  </span>
                  <span className="font-mono font-medium text-ink">{s.step}</span>
                </div>
                <div className="flex items-center gap-3 text-steel">
                  <span className="hidden sm:inline">{s.detail}</span>
                  <span className="font-mono text-[10px] text-ink tabular">
                    {s.duration_ms.toFixed(2)} ms
                  </span>
                </div>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap justify-between gap-2 pt-1 font-mono text-[10px] text-steel">
            <span>provider: {execution.provider}</span>
            <span>snapshot hash: {execution.snapshot_hash}</span>
            <span>simulated_data: {String(execution.simulated_data)}</span>
          </div>
        </div>
      )}
    </section>
  );
}
