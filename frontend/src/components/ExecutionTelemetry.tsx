import { useState } from "react";
import type { ExecutionTelemetry as ExecutionTelemetryType, ToolStepTrace } from "../api/types";

interface ExecutionTelemetryProps {
  execution: ExecutionTelemetryType;
}

function statusTextColor(status: ToolStepTrace["status"]): string {
  switch (status) {
    case "timeout":
      return "text-crit";
    case "fallback":
    case "degraded":
      return "text-gap";
    case "skipped":
      return "text-muted";
    default:
      return "text-ok";
  }
}

export function ExecutionTelemetry({ execution }: ExecutionTelemetryProps) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="px-5 py-3.5" aria-label="AI tool execution telemetry">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-baseline justify-between gap-2 text-left group"
      >
        <div>
          <span className="text-[12.5px] font-semibold text-graphite">Execution trace</span>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 font-mono text-[10.5px] text-muted tabular">
            <span>{execution.total_duration_ms.toFixed(1)} / {execution.timeout_budget_ms} ms</span>
            <span className={execution.fallback_triggered ? "font-medium text-gap" : "text-ok"}>
              {execution.fallback_kind}
            </span>
          </div>
        </div>
        <span className="shrink-0 font-mono text-[10.5px] text-cobalt group-hover:underline">
          {expanded ? "Hide trace" : "Inspect trace"}
        </span>
      </button>

      {expanded && (
        <div className="mt-3 space-y-2 border-t border-lineSoft pt-3">
          {execution.fallback_reason && (
            <p className="border-l-2 border-gap pl-2.5 text-[11px] leading-snug text-ink2">
              {execution.fallback_reason}
            </p>
          )}
          <div className="divide-y divide-lineSoft font-mono text-[10.5px]">
            {execution.steps.map((s) => (
              <div key={s.step} className="flex items-baseline justify-between gap-3 py-1.5">
                <div className="min-w-0">
                  <span className={`mr-2 font-semibold uppercase ${statusTextColor(s.status)}`}>
                    {s.status}
                  </span>
                  <span className="text-graphite">{s.step}</span>
                  <div className="mt-0.5 truncate font-sans text-[10.5px] text-muted">
                    {s.detail}
                  </div>
                </div>
                <span className="shrink-0 text-graphite tabular">{s.duration_ms.toFixed(2)} ms</span>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap justify-between gap-2 pt-1 font-mono text-[9.5px] text-muted">
            <span>{execution.provider}</span>
            <span>hash {execution.snapshot_hash}</span>
          </div>
        </div>
      )}
    </div>
  );
}
