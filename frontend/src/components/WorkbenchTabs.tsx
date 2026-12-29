import { useState } from "react";
import type { AnalysisResponse, TimelineEntry } from "../api/types";
import { formatDelta, formatUtcTime, formatValue, qualityLabel, severityClasses } from "../lib/format";

type TabId = "timeline" | "signals" | "ordering";
type TimelineFilter = "all" | "critical" | "missing" | "reordered";

interface WorkbenchTabsProps {
  analysis: AnalysisResponse;
  selectedEquipmentId: string | null;
  onClearEquipmentFilter: () => void;
  highlightedEventId: string | null;
  onJumpToTimelineEntry: (entry: TimelineEntry) => void;
}

export function WorkbenchTabs({
  analysis,
  selectedEquipmentId,
  onClearEquipmentFilter,
  highlightedEventId,
  onJumpToTimelineEntry,
}: WorkbenchTabsProps) {
  const [tab, setTab] = useState<TabId>("timeline");
  const [tlFilter, setTlFilter] = useState<TimelineFilter>("all");

  const audit = analysis.ordering_audit;

  const filteredTimeline = analysis.timeline.filter((entry) => {
    if (selectedEquipmentId && entry.equipment_id !== selectedEquipmentId) return false;
    if (tlFilter === "critical") return entry.severity === "critical" || entry.event_type === "alarm";
    if (tlFilter === "missing") return entry.quality === "missing" || entry.quality === "fault_injected";
    if (tlFilter === "reordered") return entry.was_out_of_order;
    return true;
  });

  const filteredSignals = analysis.signal_snapshots.filter(
    (s) => !selectedEquipmentId || s.equipment_id === selectedEquipmentId,
  );

  return (
    <section className="panel overflow-hidden" aria-label="Telemetry evidence workbench">
      <div className="panel-header flex flex-wrap items-center justify-between gap-3 px-4 py-2">
        <div className="flex flex-wrap items-center gap-1" role="tablist">
          {(
            [
              ["timeline", `Incident timeline (${filteredTimeline.length})`],
              ["signals", `Source signals (${filteredSignals.length})`],
              ["ordering", `Ordering proof (${audit.out_of_order_count} reordered)`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                tab === id
                  ? "bg-ink text-white"
                  : "text-steel hover:bg-canvas hover:text-ink"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedEquipmentId && (
            <button
              type="button"
              onClick={onClearEquipmentFilter}
              className="rounded border border-blue-200 bg-blue-50 px-2 py-1 font-mono text-[11px] font-medium text-cobalt hover:bg-blue-100"
            >
              Filter: {selectedEquipmentId} (clear)
            </button>
          )}
          {tab === "timeline" && (
            <div className="flex items-center gap-1 text-[11px]">
              {(["all", "critical", "missing", "reordered"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setTlFilter(f)}
                  className={`rounded border px-2 py-0.5 font-medium capitalize ${
                    tlFilter === f
                      ? "border-cobalt bg-blue-50 text-cobalt"
                      : "border-hairline bg-white text-steel hover:text-ink"
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Tab 1: Incident Timeline */}
      {tab === "timeline" && (
        <div className="max-h-[340px] overflow-auto">
          {filteredTimeline.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-steel">
              No matching events at or before {formatUtcTime(analysis.cursor_ts)}. Try clearing the filter or scrubbing forward.
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 border-b border-hairline bg-canvas text-[11px] text-steel">
                <tr>
                  <th className="px-4 py-2 font-medium">Event UTC</th>
                  <th className="px-3 py-2 font-medium">Equipment</th>
                  <th className="px-3 py-2 font-medium">Event / transition</th>
                  <th className="px-3 py-2 font-medium">Quality</th>
                  <th className="px-4 py-2 text-right font-medium">Lag</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline/70">
                {filteredTimeline.slice(0, 60).map((entry) => {
                  const sev = severityClasses(entry.severity);
                  const q = qualityLabel(entry.quality);
                  const active = highlightedEventId === entry.event_id;
                  return (
                    <tr
                      key={entry.event_id}
                      onClick={() => onJumpToTimelineEntry(entry)}
                      className={`cursor-pointer transition-colors ${
                        active ? "bg-blue-50/70" : "hover:bg-canvas/70"
                      }`}
                    >
                      <td className="whitespace-nowrap px-4 py-2 font-mono text-[11px] text-ink tabular">
                        {formatUtcTime(entry.ts)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px] font-medium text-ink">
                        {entry.equipment_id}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2">
                          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${sev.dot}`} />
                          <span className="font-medium text-ink">{entry.headline}</span>
                        </div>
                        <div className="mt-0.5 pl-3.5 text-[11px] text-steel">{entry.detail}</div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">
                        <span className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium ${q.className}`}>
                          {q.text}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2 text-right font-mono text-[11px] text-steel tabular">
                        {entry.ingest_lag_ms > 0 ? `+${(entry.ingest_lag_ms / 1000).toFixed(0)}s` : "0s"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* Tab 2: Source Signals */}
      {tab === "signals" && (
        <div className="max-h-[340px] overflow-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 border-b border-hairline bg-canvas text-[11px] text-steel">
              <tr>
                <th className="px-4 py-2 font-medium">Signal / BMS point</th>
                <th className="px-3 py-2 font-medium">Equipment</th>
                <th className="px-3 py-2 text-right font-medium">Latest</th>
                <th className="px-3 py-2 text-right font-medium">Delta</th>
                <th className="px-3 py-2 font-medium">Last good</th>
                <th className="px-3 py-2 font-medium">Quality</th>
                <th className="px-4 py-2 font-medium">Threshold check</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline/70">
              {filteredSignals.map((sig) => {
                const q = qualityLabel(sig.quality);
                const valColor =
                  sig.quality === "missing" || sig.quality === "fault_injected"
                    ? "text-gap font-semibold"
                    : sig.severity === "critical"
                      ? "text-crimson font-semibold"
                      : sig.severity === "warning"
                        ? "text-ochre font-semibold"
                        : "text-ink font-medium";
                return (
                  <tr key={sig.key} className="hover:bg-canvas/60">
                    <td className="px-4 py-2">
                      <div className="font-medium text-ink">{sig.label}</div>
                      <div className="font-mono text-[10px] text-steel">{sig.bms_point}</div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px] text-ink">
                      {sig.equipment_id}
                    </td>
                    <td className={`whitespace-nowrap px-3 py-2 text-right font-mono tabular ${valColor}`}>
                      {formatValue(sig.latest_value, sig.unit)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right font-mono text-[11px] text-steel tabular">
                      {formatDelta(sig.delta_from_baseline, sig.unit)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px] text-steel tabular">
                      {sig.last_good_value !== null
                        ? `${formatValue(sig.last_good_value, sig.unit)} @ ${formatUtcTime(sig.last_good_ts).slice(0, 5)}`
                        : "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <span className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium ${q.className}`}>
                        {q.text}
                      </span>
                    </td>
                    <td className="px-4 py-2 text-[11px] text-steel">{sig.threshold_status}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Tab 3: Deterministic Ordering Proof */}
      {tab === "ordering" && (
        <div className="space-y-3 p-4">
          <div className="grid gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
            {[
              ["Raw packets", audit.raw_count],
              ["Ordered output", audit.ordered_count],
              ["Resequenced (OOO)", audit.out_of_order_count],
              ["Duplicates dropped", audit.duplicate_count],
              ["Max ingest lag", `${(audit.max_ingest_lag_ms / 1000).toFixed(1)}s`],
              ["Tie breaks", audit.tie_break_count],
            ].map(([label, val]) => (
              <div key={String(label)} className="rounded border border-hairline bg-canvas px-3 py-2">
                <div className="text-[10px] text-steel">{label}</div>
                <div className="mt-0.5 font-mono text-base font-semibold text-ink tabular">{val}</div>
              </div>
            ))}
          </div>

          <div className="text-[11px] text-steel">
            Canonical sort key: <code className="rounded bg-canvas px-1.5 py-0.5 font-mono text-ink">{audit.sort_key}</code>
          </div>

          {audit.sample_reordered.length === 0 ? (
            <div className="rounded border border-hairline bg-canvas px-3 py-4 text-xs text-steel">
              All packets in this scenario arrived strictly in causal order (0 out-of-order inversions).
            </div>
          ) : (
            <div className="max-h-[220px] overflow-auto rounded border border-hairline">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 border-b border-hairline bg-canvas text-[11px] text-steel">
                  <tr>
                    <th className="px-3 py-2 font-medium">Event ID</th>
                    <th className="px-3 py-2 font-medium">Signal</th>
                    <th className="px-3 py-2 font-medium">Event UTC</th>
                    <th className="px-3 py-2 font-medium">Ingested UTC</th>
                    <th className="px-3 py-2 text-right font-medium">Index change</th>
                    <th className="px-3 py-2 text-right font-medium">Lag</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline/70 font-mono text-[11px] tabular">
                  {audit.sample_reordered.map((r) => (
                    <tr key={r.event_id} className="hover:bg-canvas/60">
                      <td className="px-3 py-1.5 text-ink">{r.event_id}</td>
                      <td className="px-3 py-1.5 text-steel">{r.signal_key}</td>
                      <td className="px-3 py-1.5 text-ink">{formatUtcTime(r.event_ts)}</td>
                      <td className="px-3 py-1.5 text-ochre">{formatUtcTime(r.ingested_ts)}</td>
                      <td className="px-3 py-1.5 text-right text-cobalt">
                        raw #{r.raw_index} to #{r.ordered_index}
                      </td>
                      <td className="px-3 py-1.5 text-right text-ochre">
                        +{(r.ingest_lag_ms / 1000).toFixed(1)}s
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {audit.duplicates_removed.length > 0 && (
            <div className="text-[11px] text-steel">
              Deduplicated event IDs:{" "}
              {audit.duplicates_removed.map((id) => (
                <code key={id} className="mr-1 rounded bg-violet-50 px-1.5 py-0.5 font-mono text-gap">
                  {id}
                </code>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
