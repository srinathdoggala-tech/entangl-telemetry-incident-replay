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
  { key: "crac04.return_air_temp_c", label: "Drop return-air sensor" },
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
  const total = scenario.timestamps.length;
  const cursorTs = scenario.timestamps[cursorIndex] ?? scenario.end_ts;
  const sev = severityClasses(analysis?.overall_status ?? "nominal");
  const availableInjectable = INJECTABLE_SIGNALS.filter((item) =>
    scenario.signals.some((s) => s.key === item.key),
  );

  return (
    <section className="panel overflow-hidden" aria-label="Incident status and replay controls">
      {/* Top status strip */}
      <div className="panel-header flex flex-wrap items-start justify-between gap-4 px-4 py-3.5 lg:px-5">
        <div className="min-w-0 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[11px] font-semibold uppercase ${sev.badge}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${sev.dot}`} />
              {analysis?.status_label ?? "Loading"}
            </span>
            <span className="font-mono text-xs text-steel tabular">
              {scenario.facility} / {scenario.data_hall}
            </span>
            {analysis && analysis.future_events_hidden > 0 && (
              <span className="rounded bg-canvas px-1.5 py-0.5 font-mono text-[11px] text-steel tabular">
                {analysis.events_considered} visible · {analysis.future_events_hidden} future hidden
              </span>
            )}
          </div>
          <h1 className="mt-1.5 text-lg font-semibold tracking-tight text-ink sm:text-xl">
            {scenario.title}
          </h1>
          <p className="mt-0.5 text-xs leading-relaxed text-steel">
            {analysis?.status_reason ?? scenario.subtitle}
          </p>
        </div>

        <div className="shrink-0 text-right">
          <div className="text-[11px] font-medium text-steel">Replay cursor (UTC)</div>
          <div className="font-mono text-xl font-semibold tracking-tight text-ink tabular">
            {formatUtcTime(cursorTs)}
          </div>
          <div className="font-mono text-[11px] text-steel tabular">
            step {cursorIndex + 1} / {Math.max(1, total)}
            {loadingAnalysis ? " · syncing" : ""}
          </div>
        </div>
      </div>

      {/* Scrubber & transport */}
      <div className="px-4 py-3 lg:px-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Step backward 30 seconds"
              onClick={() => onChangeCursor(Math.max(0, cursorIndex - 1))}
              disabled={cursorIndex <= 0}
              className="rounded border border-hairline bg-white px-2 py-1.5 font-mono text-xs text-ink hover:bg-canvas disabled:opacity-40"
            >
              Prev
            </button>
            <button
              type="button"
              onClick={onTogglePlay}
              className="min-w-[74px] rounded bg-cobalt px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
            >
              {playing ? "Pause" : cursorIndex >= total - 1 ? "Replay" : "Play"}
            </button>
            <button
              type="button"
              aria-label="Step forward 30 seconds"
              onClick={() => onChangeCursor(Math.min(total - 1, cursorIndex + 1))}
              disabled={cursorIndex >= total - 1}
              className="rounded border border-hairline bg-white px-2 py-1.5 font-mono text-xs text-ink hover:bg-canvas disabled:opacity-40"
            >
              Next
            </button>
            <select
              aria-label="Playback speed"
              value={speed}
              onChange={(e) => onChangeSpeed(Number(e.target.value) as PlaybackSpeed)}
              className="ml-1 rounded border border-hairline bg-canvas px-2 py-1.5 font-mono text-xs text-ink"
            >
              {[1, 2, 4, 8].map((s) => (
                <option key={s} value={s}>
                  {s}x
                </option>
              ))}
            </select>
          </div>

          {/* Slider */}
          <div className="min-w-[200px] flex-1">
            <input
              type="range"
              aria-label="Replay timeline scrubber"
              className="replay-range"
              min={0}
              max={Math.max(0, total - 1)}
              value={cursorIndex}
              onChange={(e) => onChangeCursor(Number(e.target.value))}
            />
            <div className="mt-1 flex justify-between font-mono text-[10px] text-steel tabular">
              <span>{formatUtcTime(scenario.start_ts)}</span>
              <span>Space: play/pause · Left/Right: step 30s</span>
              <span>{formatUtcTime(scenario.end_ts)}</span>
            </div>
          </div>
        </div>

        {/* Milestone quick jumps + fault-injection controls */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-hairline/80 pt-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] font-medium text-steel">Jump to</span>
            {scenario.milestones.map((m) => {
              const targetIdx = findNearestTimestampIndex(scenario.timestamps, m.ts);
              const active = Math.abs(targetIdx - cursorIndex) <= 0;
              const dotColor =
                m.severity === "critical"
                  ? "bg-crimson"
                  : m.severity === "warning"
                    ? "bg-ochre"
                    : "bg-coolant";
              return (
                <button
                  key={m.id}
                  type="button"
                  title={m.summary}
                  onClick={() => onChangeCursor(targetIdx)}
                  className={`inline-flex items-center gap-1.5 rounded border px-2 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? "border-cobalt bg-blue-50 text-cobalt"
                      : "border-hairline bg-white text-ink hover:border-slate-400 hover:bg-canvas"
                  }`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />
                  {m.label}
                  <span className="font-mono text-[10px] text-steel tabular">
                    {formatUtcTime(m.ts).slice(0, 5)}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-[11px] text-steel">
              <span className="font-medium">AI mode</span>
              <select
                aria-label="AI execution mode"
                value={aiMode}
                onChange={(e) => onChangeAiMode(e.target.value as AiMode)}
                className="rounded border border-hairline bg-canvas px-2 py-1 font-mono text-[11px] text-ink"
              >
                <option value="deterministic">Deterministic grounded</option>
                <option value="simulate_timeout">Simulate timeout fallback</option>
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
                  className={`rounded border px-2 py-1 text-[11px] font-medium transition-colors ${
                    checked
                      ? "border-gap bg-violet-50 text-gap"
                      : "border-hairline bg-white text-steel hover:border-slate-400 hover:text-ink"
                  }`}
                >
                  {checked ? `Injected: ${sig.label}` : sig.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
