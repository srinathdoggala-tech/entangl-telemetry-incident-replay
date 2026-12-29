import type { AiMode, AnalysisResponse, ScenarioDetail } from "../api/types";
import type { PlaybackSpeed } from "../hooks/useReplayPlayer";
import { findNearestTimestampIndex } from "../lib/chartScale";
import { formatUtcTime, severityClasses } from "../lib/format";

interface ReplayControlsProps {
  scenario: ScenarioDetail;
  analysis: AnalysisResponse | null;
  cursorIndex: number;
  onChangeCursor: (idx: number) => void;
  playing: boolean;
  onTogglePlay: () => void;
  speed: PlaybackSpeed;
  onChangeSpeed: (s: PlaybackSpeed) => void;
  aiMode: AiMode;
  onChangeAiMode: (m: AiMode) => void;
  excludeSignals: string[];
  onToggleExcludeSignal: (signalKey: string) => void;
  loadingAnalysis: boolean;
}

const INJECTABLE_SIGNALS = [
  { key: "crac04.return_air_temp_c", label: "Drop return air" },
  { key: "chw_loop_b.flow_lpm", label: "Drop CHW flow" },
];

export function ReplayControls({
  scenario,
  analysis,
  cursorIndex,
  onChangeCursor,
  playing,
  onTogglePlay,
  speed,
  onChangeSpeed,
  aiMode,
  onChangeAiMode,
  excludeSignals,
  onToggleExcludeSignal,
  loadingAnalysis,
}: ReplayControlsProps) {
  const total = Math.max(1, scenario.timestamps.length);
  const maxIdx = Math.max(1, total - 1);
  const cursorTs = scenario.timestamps[cursorIndex] ?? scenario.end_ts;
  const pct = (cursorIndex / maxIdx) * 100;
  const sev = severityClasses(analysis?.overall_status ?? "nominal");
  const availableInjectable = INJECTABLE_SIGNALS.filter((item) =>
    scenario.signals.some((s) => s.key === item.key),
  );

  return (
    <section
      className="border-b border-line bg-surface"
      aria-label="Incident status and replay controls"
    >
      <div className="mx-auto max-w-[1600px] px-4 pt-5 pb-4 lg:px-6">
        {/* Editorial headline row + giant calm playhead clock */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0 max-w-3xl">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px]">
              <span className={`inline-flex items-center gap-1.5 font-medium ${sev.text}`}>
                <span className={`h-2 w-2 rounded-full ${sev.dot}`} />
                {analysis?.status_label ?? "Loading"}
              </span>
              <span className="text-line">/</span>
              <span className="text-muted">
                {scenario.facility}, {scenario.data_hall}
              </span>
              {analysis && (
                <>
                  <span className="text-line">/</span>
                  <span className="font-mono text-[11px] text-muted tabular">
                    {analysis.events_considered} visible · {analysis.future_events_hidden} ahead
                  </span>
                </>
              )}
            </div>

            <h1 className="mt-1.5 text-[22px] font-semibold leading-tight tracking-[-0.025em] text-graphite sm:text-[26px]">
              {scenario.title}
            </h1>
            <p className="mt-1 max-w-2xl text-[13px] leading-snug text-muted">
              {analysis?.status_reason ?? scenario.subtitle}
            </p>
          </div>

          <div className="shrink-0 text-left sm:text-right">
            <div className="font-mono text-[28px] font-medium leading-none tracking-[-0.03em] text-graphite tabular sm:text-[34px]">
              {formatUtcTime(cursorTs)}
            </div>
            <div className="mt-1 font-mono text-[11px] text-muted tabular">
              Step {cursorIndex + 1} of {total} · UTC
              {loadingAnalysis ? " · syncing" : ""}
            </div>
          </div>
        </div>

        {/* Full-width precision architectural ruler scrubber */}
        <div className="mt-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:gap-5">
          {/* Transport controls */}
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={onTogglePlay}
              className="flex h-8 min-w-[76px] items-center justify-center gap-1.5 rounded-sm bg-graphite px-3 text-[12px] font-medium text-white transition-colors hover:bg-cobalt"
            >
              {playing ? (
                <>
                  <svg width="9" height="10" viewBox="0 0 9 10" fill="currentColor" aria-hidden="true">
                    <rect x="0" y="0" width="3" height="10" />
                    <rect x="6" y="0" width="3" height="10" />
                  </svg>
                  Pause
                </>
              ) : (
                <>
                  <svg width="9" height="10" viewBox="0 0 9 10" fill="currentColor" aria-hidden="true">
                    <path d="M0 0L9 5L0 10V0Z" />
                  </svg>
                  {cursorIndex >= total - 1 ? "Replay" : "Play"}
                </>
              )}
            </button>
            <button
              type="button"
              aria-label="Step backward 30 seconds"
              onClick={() => onChangeCursor(Math.max(0, cursorIndex - 1))}
              disabled={cursorIndex <= 0}
              className="flex h-8 w-8 items-center justify-center rounded-sm border border-line bg-surface font-mono text-[12px] text-ink2 hover:border-graphite hover:text-graphite disabled:opacity-35"
            >
              &lt;
            </button>
            <button
              type="button"
              aria-label="Step forward 30 seconds"
              onClick={() => onChangeCursor(Math.min(total - 1, cursorIndex + 1))}
              disabled={cursorIndex >= total - 1}
              className="flex h-8 w-8 items-center justify-center rounded-sm border border-line bg-surface font-mono text-[12px] text-ink2 hover:border-graphite hover:text-graphite disabled:opacity-35"
            >
              &gt;
            </button>
            <select
              aria-label="Playback speed"
              value={speed}
              onChange={(e) => onChangeSpeed(Number(e.target.value) as PlaybackSpeed)}
              className="h-8 rounded-sm border border-line bg-surface px-2 font-mono text-[11px] text-graphite"
            >
              {[1, 2, 4, 8].map((s) => (
                <option key={s} value={s}>
                  {s}x
                </option>
              ))}
            </select>
          </div>

          {/* Ruler track with tick marks and incident milestone pips */}
          <div className="relative flex-1 pt-1">
            <div className="relative h-8 flex items-center">
              {/* Background rail */}
              <div className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 bg-lineSoft" />
              {/* Observed progress rail */}
              <div
                className="absolute left-0 top-1/2 h-[3px] -translate-y-1/2 bg-graphite"
                style={{ width: `${pct}%` }}
              />
              {/* 30s tick marks */}
              <div className="pointer-events-none absolute inset-x-0 top-1/2 flex -translate-y-1/2 justify-between">
                {scenario.timestamps.map((ts, idx) => {
                  const major = idx % 6 === 0 || idx === total - 1;
                  return (
                    <span
                      key={ts}
                      className={`w-px ${major ? "h-3 bg-slate-400/80" : "h-1.5 bg-slate-300/70"}`}
                    />
                  );
                })}
              </div>
              {/* Milestone pips along the rail */}
              <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2">
                {scenario.milestones.map((m) => {
                  const targetIdx = findNearestTimestampIndex(scenario.timestamps, m.ts);
                  const left = (targetIdx / maxIdx) * 100;
                  const dot =
                    m.severity === "critical"
                      ? "bg-crit"
                      : m.severity === "warning"
                        ? "bg-warn"
                        : "bg-ok";
                  return (
                    <span
                      key={m.id}
                      style={{ left: `${left}%` }}
                      className={`absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-surface ${dot}`}
                    />
                  );
                })}
              </div>
              {/* Real accessible range input overlaid */}
              <input
                type="range"
                aria-label="Replay timeline scrubber"
                className="ruler-input relative z-10"
                min={0}
                max={Math.max(0, total - 1)}
                value={cursorIndex}
                onChange={(e) => onChangeCursor(Number(e.target.value))}
              />
            </div>
            <div className="flex items-center justify-between font-mono text-[10px] text-muted tabular">
              <span>{formatUtcTime(scenario.start_ts)}</span>
              <span className="hidden sm:inline">Space play/pause · Arrow keys step 30s</span>
              <span>{formatUtcTime(scenario.end_ts)}</span>
            </div>
          </div>
        </div>

        {/* Quiet underline milestone jump row + integrated execution controls */}
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 border-t border-lineSoft pt-3">
          <div className="flex flex-wrap items-center gap-x-1 gap-y-1">
            {scenario.milestones.map((m) => {
              const targetIdx = findNearestTimestampIndex(scenario.timestamps, m.ts);
              const active = targetIdx === cursorIndex;
              const dot =
                m.severity === "critical"
                  ? "bg-crit"
                  : m.severity === "warning"
                    ? "bg-warn"
                    : "bg-ok";
              return (
                <button
                  key={m.id}
                  type="button"
                  title={m.summary}
                  onClick={() => onChangeCursor(targetIdx)}
                  className={`inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1 text-[11.5px] transition-colors ${
                    active
                      ? "bg-graphite font-medium text-white"
                      : "text-ink2 hover:bg-paper hover:text-graphite"
                  }`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${active ? "bg-white" : dot}`} />
                  <span>{m.label}</span>
                  <span
                    className={`font-mono text-[10px] tabular ${active ? "text-slate-300" : "text-muted"}`}
                  >
                    {formatUtcTime(m.ts).slice(0, 5)}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-[11.5px] text-muted">
              <span>AI mode</span>
              <select
                aria-label="AI execution mode"
                value={aiMode}
                onChange={(e) => onChangeAiMode(e.target.value as AiMode)}
                className="rounded-sm border border-line bg-surface px-2 py-1 font-mono text-[11px] text-graphite hover:border-graphite"
              >
                <option value="deterministic">Deterministic grounded</option>
                <option value="simulate_timeout">Simulate timeout (200 ms)</option>
                <option value="simulate_hallucination">Simulate hallucination (blocked)</option>
                <option value="live_llm">Live LLM (auto-fallback)</option>
              </select>
            </label>

            {availableInjectable.map((sig) => {
              const checked = excludeSignals.includes(sig.key);
              return (
                <button
                  key={sig.key}
                  type="button"
                  aria-pressed={checked}
                  onClick={() => onToggleExcludeSignal(sig.key)}
                  className={`rounded-sm border px-2 py-1 text-[11px] font-medium transition-colors ${
                    checked
                      ? "border-gap bg-gap text-white"
                      : "border-line bg-surface text-ink2 hover:border-gap hover:text-gap"
                  }`}
                >
                  {checked ? `Dropped: ${sig.label.replace(/^Drop /, "")}` : sig.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
