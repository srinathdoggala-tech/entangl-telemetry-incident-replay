import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { AnalysisResponse } from "../api/types";
import { formatUtcTime, formatValue, severityClasses } from "../lib/format";

interface CustomJsonModalProps {
  onClose: () => void;
}

export function CustomJsonModal({ onClose }: CustomJsonModalProps) {
  const [rawText, setRawText] = useState("");
  const [result, setResult] = useState<AnalysisResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .getCustomTemplate()
      .then((tpl) => setRawText(JSON.stringify(tpl, null, 2)))
      .catch(() => setRawText(""));
  }, []);

  const handleAnalyze = async () => {
    setError(null);
    setResult(null);
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch (e) {
      setError(`Invalid JSON syntax: ${e instanceof Error ? e.message : String(e)}`);
      return;
    }

    setBusy(true);
    try {
      const res = await api.analyzeCustomScenario(parsed);
      setResult(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleFilePick = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    setRawText(text);
    setResult(null);
    setError(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Replay custom telemetry JSON"
      onClick={onClose}
    >
      <div
        className="panel flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="panel-header flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-ink">Analyze custom telemetry JSON</h2>
            <p className="text-[11px] text-steel">
              Upload or edit any scenario JSON (arbitrary equipment IDs, signals, thresholds) — runs statelessly via{" "}
              <code className="font-mono text-ink">POST /api/scenarios/analyze-custom</code>.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-hairline px-2.5 py-1 text-xs text-steel hover:bg-canvas hover:text-ink"
          >
            Close
          </button>
        </div>

        <div className="grid flex-1 gap-0 overflow-hidden md:grid-cols-2 md:divide-x md:divide-hairline">
          <div className="flex flex-col overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-hairline bg-canvas px-3 py-2 text-[11px]">
              <label className="cursor-pointer rounded border border-hairline bg-white px-2.5 py-1 font-medium text-ink hover:bg-slate-50">
                Load .json file
                <input
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={(e) => void handleFilePick(e.target.files?.[0])}
                />
              </label>
              <button
                type="button"
                disabled={busy || !rawText.trim()}
                onClick={() => void handleAnalyze()}
                className="rounded bg-cobalt px-3 py-1 font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {busy ? "Analyzing..." : "Run replay analysis"}
              </button>
            </div>
            <textarea
              aria-label="Custom scenario JSON payload"
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              spellCheck={false}
              className="min-h-[260px] flex-1 resize-none bg-[#FAFBFD] p-3 font-mono text-[11px] leading-relaxed text-ink focus:outline-none"
            />
          </div>

          <div className="overflow-auto bg-white p-4 text-xs">
            {error && (
              <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-crimson">
                <div className="font-semibold">Validation error</div>
                <p className="mt-0.5 break-words">{error}</p>
              </div>
            )}

            {!error && !result && (
              <div className="py-12 text-center text-steel">
                Edit the preloaded template or choose a local <code className="font-mono">.json</code> file, then click{" "}
                <strong className="text-ink">Run replay analysis</strong>.
              </div>
            )}

            {result && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${severityClasses(result.overall_status).badge}`}
                  >
                    {result.status_label}
                  </span>
                  <span className="font-mono text-[10px] text-steel">
                    {formatUtcTime(result.cursor_ts)} · {result.ai_summary.confidence.toUpperCase()} ({result.ai_summary.confidence_score}%)
                  </span>
                </div>

                <div>
                  <h3 className="text-sm font-semibold text-ink">{result.ai_summary.headline}</h3>
                  <p className="mt-1 leading-relaxed text-slate-700">{result.ai_summary.narrative}</p>
                </div>

                {result.ai_summary.fallback_banner && (
                  <div className="rounded border border-violet-200 bg-violet-50 px-2.5 py-2 text-[11px] text-ink">
                    <strong className="text-gap">Fallback: </strong>
                    {result.ai_summary.fallback_banner}
                  </div>
                )}

                <div className="rounded border border-hairline bg-canvas p-2.5 text-[11px]">
                  <div className="font-semibold text-ink">Safe next check ({result.ai_summary.safe_next_check.safety_classification})</div>
                  <p className="mt-0.5 text-slate-700">{result.ai_summary.safe_next_check.title}</p>
                  <p className="mt-1 text-crimson">
                    <strong>Do not do:</strong> {result.ai_summary.safe_next_check.do_not_do}
                  </p>
                </div>

                <div>
                  <div className="mb-1 text-[11px] font-semibold text-ink">
                    Verified evidence ({result.ai_summary.execution.citations_verified}/
                    {result.ai_summary.execution.citations_total})
                  </div>
                  <ul className="space-y-1">
                    {result.ai_summary.evidence.map((ev) => (
                      <li
                        key={ev.id}
                        className="flex items-center justify-between gap-2 rounded border border-hairline px-2 py-1 font-mono text-[10px]"
                      >
                        <span className="truncate text-ink">
                          [{ev.id}] {ev.equipment_id} · {ev.label}
                        </span>
                        <span className={ev.value === null ? "font-semibold text-gap" : "text-steel"}>
                          {ev.value === null ? "MISSING" : formatValue(ev.value, ev.unit)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="font-mono text-[10px] text-steel">
                  Ordered {result.ordering_audit.ordered_count} events ({result.ordering_audit.out_of_order_count} resequenced,{" "}
                  {result.ordering_audit.duplicate_count} dup dropped) ·{" "}
                  {result.ai_summary.execution.total_duration_ms.toFixed(1)} ms
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
