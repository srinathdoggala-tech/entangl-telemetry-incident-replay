import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { AnalysisResponse } from "../api/types";
import { formatUtcTime, formatValue, severityClasses } from "../lib/format";

interface CustomJsonModalProps {
  onClose: () => void;
  onLoadIntoWorkbench: (scenarioJson: Record<string, unknown>) => Promise<void>;
}

export function CustomJsonModal({ onClose, onLoadIntoWorkbench }: CustomJsonModalProps) {
  const [rawText, setRawText] = useState("");
  const [result, setResult] = useState<AnalysisResponse | null>(null);
  const [parsedPayload, setParsedPayload] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .getCustomTemplate()
      .then((tpl) => setRawText(JSON.stringify(tpl, null, 2)))
      .catch(() => setRawText(""));
  }, []);

  const parseOrError = (): Record<string, unknown> | null => {
    try {
      return JSON.parse(rawText) as Record<string, unknown>;
    } catch (e) {
      setError(`Invalid JSON syntax: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
  };

  const handleAnalyze = async () => {
    setError(null);
    setResult(null);
    const parsed = parseOrError();
    if (!parsed) return;

    setBusy(true);
    try {
      const res = await api.analyzeCustomScenario(parsed);
      setParsedPayload(parsed);
      setResult(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleOpenInWorkbench = async () => {
    setError(null);
    const parsed = parsedPayload ?? parseOrError();
    if (!parsed) return;
    setBusy(true);
    try {
      await onLoadIntoWorkbench(parsed);
      onClose();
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-graphite/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Replay custom telemetry JSON"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden border border-line bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5">
          <div>
            <h2 className="text-[14px] font-semibold text-graphite">Analyze custom telemetry JSON</h2>
            <p className="text-[11.5px] text-muted">
              Runs statelessly through <code className="font-mono text-graphite">POST /api/scenarios/analyze-custom</code> with arbitrary equipment and signals.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-sm px-2.5 py-1 text-[12px] text-muted hover:bg-paper hover:text-graphite"
          >
            Close
          </button>
        </div>

        <div className="grid flex-1 overflow-hidden md:grid-cols-2 md:divide-x md:divide-line">
          <div className="flex flex-col overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-line bg-paper px-4 py-2 text-[11.5px]">
              <label className="cursor-pointer font-medium text-ink2 hover:text-graphite hover:underline">
                Load .json file
                <input
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={(e) => void handleFilePick(e.target.files?.[0])}
                />
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy || !rawText.trim()}
                  onClick={() => void handleAnalyze()}
                  className="rounded-sm border border-line bg-surface px-2.5 py-1 text-[11.5px] font-medium text-graphite hover:border-graphite disabled:opacity-40"
                >
                  {busy ? "Running..." : "Preview"}
                </button>
                <button
                  type="button"
                  disabled={busy || !rawText.trim()}
                  onClick={() => void handleOpenInWorkbench()}
                  className="rounded-sm bg-graphite px-3 py-1 text-[11.5px] font-medium text-white hover:bg-cobalt disabled:opacity-40"
                >
                  Open in workbench
                </button>
              </div>
            </div>
            <textarea
              aria-label="Custom scenario JSON payload"
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              spellCheck={false}
              className="min-h-[260px] flex-1 resize-none bg-dossier p-4 font-mono text-[11px] leading-relaxed text-graphite focus:outline-none"
            />
          </div>

          <div className="overflow-auto bg-surface p-5 text-[12px]">
            {error && (
              <div className="border-l-2 border-crit pl-3 text-crit">
                <div className="font-semibold">Validation error</div>
                <p className="mt-0.5 break-words text-ink2">{error}</p>
              </div>
            )}

            {!error && !result && (
              <div className="py-12 text-center text-muted">
                Edit the template or load a local <code className="font-mono">.json</code> file, then run replay analysis.
              </div>
            )}

            {result && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-lineSoft pb-2.5">
                  <span className={`font-mono text-[11px] font-semibold uppercase ${severityClasses(result.overall_status).text}`}>
                    {result.status_label}
                  </span>
                  <span className="font-mono text-[10.5px] text-muted tabular">
                    {formatUtcTime(result.cursor_ts)} · {result.ai_summary.confidence} ({result.ai_summary.confidence_score}%)
                  </span>
                </div>

                <div>
                  <h3 className="text-[14px] font-semibold text-graphite">{result.ai_summary.headline}</h3>
                  <p className="mt-1.5 leading-relaxed text-ink2">{result.ai_summary.narrative}</p>
                </div>

                {result.ai_summary.fallback_banner && (
                  <div className="border-l-2 border-gap pl-3 text-[11.5px] text-ink2">
                    <span className="font-mono text-[10px] font-semibold text-gap">Fallback · </span>
                    {result.ai_summary.fallback_banner}
                  </div>
                )}

                <div className="border-l-2 border-ok pl-3 text-[11.5px]">
                  <div className="font-semibold text-graphite">
                    Safe next check <span className="font-mono text-[10px] font-normal text-ok">({result.ai_summary.safe_next_check.safety_classification})</span>
                  </div>
                  <p className="mt-0.5 text-ink2">{result.ai_summary.safe_next_check.title}</p>
                  <p className="mt-1 text-crit">
                    <strong>Do not:</strong> {result.ai_summary.safe_next_check.do_not_do}
                  </p>
                </div>

                <div className="divide-y divide-lineSoft border-t border-b border-lineSoft">
                  {result.ai_summary.evidence.map((ev) => (
                    <div
                      key={ev.id}
                      className="flex items-center justify-between gap-2 py-1.5 font-mono text-[10.5px]"
                    >
                      <span className="truncate text-graphite">
                        <span className="mr-1.5 text-muted">{ev.id}</span>
                        {ev.equipment_id} · {ev.label}
                      </span>
                      <span className={ev.value === null ? "font-semibold text-gap" : "text-muted"}>
                        {ev.value === null ? "MISSING" : formatValue(ev.value, ev.unit)}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="font-mono text-[10px] text-muted tabular">
                  {result.ordering_audit.ordered_count} ordered · {result.ordering_audit.out_of_order_count} resequenced · {result.ordering_audit.duplicate_count} dup dropped · {result.ai_summary.execution.total_duration_ms.toFixed(1)} ms
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
