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
  if (step.severity === "critical") return "bg-crimson";
  if (step.severity === "warning") return "bg-ochre";
  return "bg-coolant";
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
      ? "n/a"
      : `${m.thermal_slope_c_per_min > 0 ? "+" : ""}${m.thermal_slope_c_per_min.toFixed(2)} °C/min`;

  let thermalSub = "Within ASHRAE recommended band";
  let thermalTone = "text-coolant";
  if (m.breach_status === "breached_crit") {
    thermalTone = "text-crimson";
    thermalSub = m.lead_time_before_crit_s
      ? `Precursor preceded breach by ${formatLeadTime(m.lead_time_before_crit_s)}`
      : "ASHRAE A1 allowable max (32°C) exceeded";
  } else if (m.breach_status === "breached_warn") {
    thermalTone = "text-ochre";
    thermalSub =
      m.projected_crit_eta_min !== null
        ? `Est. ~${m.projected_crit_eta_min} min to 32°C at current slope`
        : "Above 27°C recommended limit";
  } else if (m.breach_status === "approaching") {
    thermalTone = "text-ochre";
    thermalSub =
      m.projected_warn_eta_min !== null
        ? `Early trend: ~${m.projected_warn_eta_min} min to 27°C limit`
        : "Rising thermal slope detected";
  }

  const obsTone = m.observability_pct < 100 ? "text-gap" : "text-coolant";
  const powerLabel =
    m.power_control_status === "nominal"
      ? "UPS steady · power ruled out"
      : m.power_control_status === "elevated"
        ? "Power load elevated"
        : m.power_control_status === "missing"
          ? "Power control signal missing"
          : "No power control bus";

  return (
    <section className="panel overflow-hidden" aria-label="Operational impact and causal chain">
      {/* Compact 4-column metric bar */}
      <div className="grid divide-y divide-hairline sm:grid-cols-2 sm:divide-y-0 sm:divide-x lg:grid-cols-4">
        <div className="px-4 py-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[11px] font-medium text-steel">Thermal slope</span>
            <span className="font-mono text-[10px] text-steel tabular">
              {m.hottest_temp_c !== null ? `peak ${m.hottest_temp_c.toFixed(1)}°C` : "—"}
            </span>
          </div>
          <div className={`mt-0.5 font-mono text-base font-semibold tabular ${thermalTone}`}>
            {slopeTxt}
          </div>
          <div className="mt-0.5 text-[11px] text-steel">{thermalSub}</div>
        </div>

        <div className="px-4 py-2.5">
          <div className="text-[11px] font-medium text-steel">Blast radius</div>
          <div className="mt-0.5 font-mono text-base font-semibold text-ink tabular">
            {m.affected_racks} / {m.total_racks} racks
          </div>
          <div className="mt-0.5 text-[11px] text-steel">{powerLabel}</div>
        </div>

        <div className="px-4 py-2.5">
          <div className="text-[11px] font-medium text-steel">Observability</div>
          <div className={`mt-0.5 font-mono text-base font-semibold tabular ${obsTone}`}>
            {m.observability_pct}%
            <span className="ml-1.5 text-xs font-normal text-steel">
              ({m.reporting_signals}/{m.total_signals} signals)
            </span>
          </div>
          <div className="mt-0.5 text-[11px] text-steel">
            {m.observability_pct < 100
              ? "Sensor gap active — no imputation"
              : "All configured BMS points reporting"}
          </div>
        </div>

        <div className="px-4 py-2.5">
          <div className="text-[11px] font-medium text-steel">Reliability diff</div>
          {cmp ? (
            <>
              <div className="mt-0.5 flex flex-wrap items-baseline gap-1.5 font-mono text-base font-semibold tabular">
                {cmp.confidence_delta !== 0 ? (
                  <>
                    <span className="text-steel">{cmp.baseline_confidence_score}%</span>
                    <span className="text-xs text-steel">to</span>
                    <span className={cmp.confidence_delta < 0 ? "text-gap" : "text-coolant"}>
                      {cmp.current_confidence_score}%
                    </span>
                    <span className="rounded border border-violet-200 bg-violet-50 px-1 py-0 text-[10px] font-semibold text-gap">
                      {cmp.confidence_delta} pts
                    </span>
                  </>
                ) : (
                  <>
                    <span className="text-gap">{cmp.current_confidence_score}%</span>
                    <span className="rounded border border-violet-200 bg-violet-50 px-1 py-0 text-[10px] font-semibold text-gap">
                      {cmp.current_fallback_kind === "provider_timeout"
                        ? "timeout fallback"
                        : cmp.current_fallback_kind === "missing_signal"
                          ? "native gap"
                          : cmp.current_fallback_kind}
                    </span>
                  </>
                )}
              </div>
              <div className="mt-0.5 truncate text-[11px] text-steel" title={cmp.note}>
                {cmp.current_fallback_kind === "provider_timeout"
                  ? "Served grounded fallback within budget"
                  : `${cmp.current_fallback_kind} fallback engaged`}
              </div>
            </>
          ) : (
            <>
              <div className="mt-0.5 font-mono text-base font-semibold text-coolant tabular">
                No fallback
              </div>
              <div className="mt-0.5 text-[11px] text-steel">
                {analysis.ai_summary.execution.citations_verified}/
                {analysis.ai_summary.execution.citations_total} citations verified
              </div>
            </>
          )}
        </div>
      </div>

      {/* Clickable chronological causal chain ("What changed first?") */}
      {analysis.causal_chain.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-hairline bg-[#FAFBFD] px-4 py-2">
          <span className="mr-1 text-[11px] font-semibold text-ink">What changed first</span>
          {analysis.causal_chain.map((step, i) => {
            const active = highlightedEventId === step.event_id;
            return (
              <div key={`${step.stage}-${step.event_id}`} className="flex items-center gap-1.5">
                {i > 0 && <span className="font-mono text-[10px] text-slate-400">&gt;</span>}
                <button
                  type="button"
                  title={step.detail}
                  onClick={() => onJumpToCausalStep(step)}
                  className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] transition-colors ${
                    active
                      ? "border-cobalt bg-blue-50 text-cobalt"
                      : "border-hairline bg-white text-ink hover:border-slate-400 hover:bg-canvas"
                  }`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${stepDotClass(step)}`} />
                  <span className="font-mono text-[10px] text-steel tabular">
                    {formatUtcTime(step.ts).slice(0, 8)}
                  </span>
                  <span className="font-medium">{step.label}</span>
                </button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
