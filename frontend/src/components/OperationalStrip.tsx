import type { AnalysisResponse, CausalStep } from "../api/types";
import { formatUtcTime } from "../lib/format";

interface OperationalStripProps {
  analysis: AnalysisResponse;
  onJumpToCausalStep: (step: CausalStep) => void;
  highlightedEventId: string | null;
}

function formatLeadTime(seconds: number | null): string {
  if (seconds === null || seconds <= 0) return "—";
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m > 0 ? `${m}m ${s.toString().padStart(2, "0")}s` : `${s}s`;
}

function stepDotClass(step: CausalStep): string {
  if (step.stage === "gap") return "bg-gap";
  if (step.stage === "mitigation") return "bg-cobalt";
  if (step.severity === "critical") return "bg-crit";
  if (step.severity === "warning") return "bg-warn";
  return "bg-ok";
}

export function OperationalStrip({
  analysis,
  onJumpToCausalStep,
  highlightedEventId,
}: OperationalStripProps) {
  const m = analysis.operational_metrics;
  const cmp = analysis.fallback_comparison;

  const slopeTxt =
    m.thermal_slope_c_per_min === null
      ? "—"
      : `${m.thermal_slope_c_per_min > 0 ? "+" : ""}${m.thermal_slope_c_per_min.toFixed(2)} °C/min`;

  let thermalSub = "Inside ASHRAE recommended envelope";
  let thermalTone = "text-ok";
  if (m.breach_status === "breached_crit") {
    thermalTone = "text-crit";
    thermalSub = m.lead_time_before_crit_s
      ? `Precursor gave ${formatLeadTime(m.lead_time_before_crit_s)} lead time`
      : "ASHRAE A1 max (32°C) exceeded";
  } else if (m.breach_status === "breached_warn") {
    thermalTone = "text-warn";
    thermalSub =
      m.projected_crit_eta_min !== null
        ? `~${m.projected_crit_eta_min} min to 32°C at current slope`
        : "Above 27°C recommended limit";
  } else if (m.breach_status === "approaching") {
    thermalTone = "text-warn";
    thermalSub =
      m.projected_warn_eta_min !== null
        ? `~${m.projected_warn_eta_min} min to 27°C at current slope`
        : "Rising thermal slope detected";
  }

  const obsTone = m.observability_pct < 100 ? "text-gap" : "text-graphite";
  const powerLabel =
    m.power_control_status === "nominal"
      ? "UPS steady · power fault ruled out"
      : m.power_control_status === "elevated"
        ? "Power load elevated"
        : m.power_control_status === "missing"
          ? "Power control signal missing"
          : "No power control bus";

  return (
    <section
      className="border-b border-line bg-paper"
      aria-label="Operational impact and causal chain"
    >
      <div className="mx-auto max-w-[1600px]">
        {/* Open architectural 4-column ledger (no floating cards) */}
        <div className="grid divide-y divide-line sm:grid-cols-2 sm:divide-y-0 sm:divide-x lg:grid-cols-4">
          <div className="px-4 py-3.5 lg:px-6">
            <div className="flex items-baseline justify-between gap-2 text-[11px] text-muted">
              <span>Thermal slope</span>
              <span className="font-mono tabular">
                {m.hottest_temp_c !== null ? `max ${m.hottest_temp_c.toFixed(1)}°C` : "—"}
              </span>
            </div>
            <div className={`mt-1 font-mono text-[22px] font-medium leading-none tracking-[-0.02em] tabular ${thermalTone}`}>
              {slopeTxt}
            </div>
            <div className="mt-1.5 text-[11.5px] text-muted">{thermalSub}</div>
          </div>

          <div className="px-4 py-3.5 lg:px-6">
            <div className="text-[11px] text-muted">Blast radius</div>
            <div className="mt-1 font-mono text-[22px] font-medium leading-none tracking-[-0.02em] text-graphite tabular">
              {m.affected_racks}
              <span className="text-[15px] font-normal text-muted"> / {m.total_racks} racks</span>
            </div>
            <div className="mt-1.5 text-[11.5px] text-muted">{powerLabel}</div>
          </div>

          <div className="px-4 py-3.5 lg:px-6">
            <div className="flex items-baseline justify-between gap-2 text-[11px] text-muted">
              <span>Observability</span>
              <span className="font-mono tabular">
                {m.reporting_signals}/{m.total_signals} signals
              </span>
            </div>
            <div className={`mt-1 font-mono text-[22px] font-medium leading-none tracking-[-0.02em] tabular ${obsTone}`}>
              {m.observability_pct}%
            </div>
            <div className="mt-1.5 text-[11.5px] text-muted">
              {m.observability_pct < 100
                ? "Missing sensor flagged · no imputation"
                : "Full configured BMS coverage"}
            </div>
          </div>

          <div className="px-4 py-3.5 lg:px-6">
            <div className="text-[11px] text-muted">AI confidence &amp; fallback</div>
            {cmp ? (
              <>
                <div className="mt-1 flex items-baseline gap-2 font-mono text-[22px] font-medium leading-none tracking-[-0.02em] tabular">
                  {cmp.confidence_delta !== 0 ? (
                    <>
                      <span className="text-[16px] font-normal text-muted line-through decoration-slate-300">
                        {cmp.baseline_confidence_score}%
                      </span>
                      <span className="text-gap">{cmp.current_confidence_score}%</span>
                      <span className="text-[11px] font-medium text-gap">
                        ({cmp.confidence_delta} pts)
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="text-gap">{cmp.current_confidence_score}%</span>
                      <span className="text-[11px] font-medium text-gap">
                        {cmp.current_fallback_kind === "provider_timeout"
                          ? "timeout fallback"
                          : cmp.current_fallback_kind === "citation_verification_failed"
                            ? "claim blocked"
                            : cmp.current_fallback_kind === "missing_signal"
                              ? "native gap"
                              : cmp.current_fallback_kind}
                      </span>
                    </>
                  )}
                </div>
                <div className="mt-1.5 truncate text-[11.5px] text-muted" title={cmp.note}>
                  {cmp.current_fallback_kind === "provider_timeout"
                    ? "Grounded fallback served inside budget"
                    : `${cmp.current_fallback_kind.replace("_", " ")} fallback active`}
                </div>
              </>
            ) : (
              <>
                <div className="mt-1 font-mono text-[22px] font-medium leading-none tracking-[-0.02em] text-ok tabular">
                  {analysis.ai_summary.confidence_score}%
                  <span className="ml-2 text-[12px] font-normal text-muted">nominal</span>
                </div>
                <div className="mt-1.5 text-[11.5px] text-muted">
                  {analysis.ai_summary.execution.citations_verified}/
                  {analysis.ai_summary.execution.citations_total} citations verified · no fallback
                </div>
              </>
            )}
          </div>
        </div>

        {/* Minimal Swiss horizontal causal sequence bar */}
        {analysis.causal_chain.length > 0 && (
          <div className="flex flex-wrap items-center gap-y-1.5 border-t border-line px-4 py-2 text-[11.5px] lg:px-6">
            <span className="mr-3 font-medium text-graphite">Causal chain</span>
            {analysis.causal_chain.map((step, i) => {
              const active = highlightedEventId === step.event_id;
              return (
                <div key={`${step.stage}-${step.event_id}`} className="flex items-center">
                  {i > 0 && <span className="mx-2 h-px w-4 bg-line" aria-hidden="true" />}
                  <button
                    type="button"
                    title={step.detail}
                    onClick={() => onJumpToCausalStep(step)}
                    className={`inline-flex items-center gap-1.5 rounded-sm px-1.5 py-0.5 transition-colors ${
                      active
                        ? "bg-cobalt/10 text-cobalt font-medium"
                        : "text-ink2 hover:bg-surface hover:text-graphite"
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${stepDotClass(step)}`} />
                    <span className="font-mono text-[10.5px] text-muted tabular">
                      {formatUtcTime(step.ts).slice(0, 8)}
                    </span>
                    <span>{step.label}</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
