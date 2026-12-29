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
    <section
      className="border-t border-b border-line bg-surface"
      aria-label="Telemetry evidence workbench"
    >
      <div className="mx-auto max-w-[1600px]">
        {/* Crisp underline tab header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 lg:px-6">
          <div className="flex flex-wrap items-center gap-6" role="tablist">
            {(
              [
                ["timeline", "Incident timeline", filteredTimeline.length],
                ["signals", "Source signals", filteredSignals.length],
                ["ordering", "Ordering proof", `${audit.out_of_order_count} reordered`],
              ] as const
            ).map(([id, label, count]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={`-mb-px border-b-2 py-3 text-[12.5px] font-medium transition-colors ${
                  tab === id
                    ? "border-graphite text-graphite"
                    : "border-transparent text-muted hover:text-graphite"
                }`}
              >
                {label}
                <span className="ml-1.5 font-mono text-[10.5px] font-normal text-muted tabular">
                  {count}
                </span>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 py-2">
            {selectedEquipmentId && (
              <button
                type="button"
                onClick={onClearEquipmentFilter}
                className="font-mono text-[11px] font-medium text-cobalt hover:underline"
              >
                Asset: {selectedEquipmentId} (clear)
              </button>
            )}
            {tab === "timeline" && (
              <div className="flex items-center gap-3 text-[11.5px]">
                {(["all", "critical", "missing", "reordered"] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setTlFilter(f)}
                    className={`capitalize transition-colors ${
                      tlFilter === f
                        ? "font-semibold text-graphite underline underline-offset-4"
                        : "text-muted hover:text-graphite"
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Tab 1: Timeline */}
        {tab === "timeline" && (
          <div className="max-h-[360px] overflow-auto">
            {filteredTimeline.length === 0 ? (
              <div className="px-6 py-10 text-center text-[12.5px] text-muted">
                No matching events at or before {formatUtcTime(analysis.cursor_ts)}.
              </div>
            ) : (
              <table className="w-full text-left text-[12px]">
                <thead className="sticky top-0 border-b border-line bg-paper text-[10.5px] text-muted">
                  <tr>
                    <th className="px-4 py-2 font-medium lg:px-6">Event UTC</th>
                    <th className="px-3 py-2 font-medium">Asset</th>
                    <th className="px-3 py-2 font-medium">Transition</th>
                    <th className="px-3 py-2 font-medium">Quality</th>
                    <th className="px-4 py-2 text-right font-medium lg:px-6">Ingest lag</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-lineSoft">
                  {filteredTimeline.slice(0, 60).map((entry) => {
                    const sev = severityClasses(entry.severity);
                    const q = qualityLabel(entry.quality);
                    const active = highlightedEventId === entry.event_id;
                    return (
                      <tr
                        key={entry.event_id}
                        onClick={() => onJumpToTimelineEntry(entry)}
                        className={`cursor-pointer transition-colors ${
                          active ? "bg-cobalt/5" : "hover:bg-paper/80"
                        }`}
                      >
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-graphite tabular lg:px-6">
                          {formatUtcTime(entry.ts)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] font-medium text-graphite">
                          {entry.equipment_id}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-2">
                            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${sev.dot}`} />
                            <span className="font-medium text-graphite">{entry.headline}</span>
                          </div>
                          <div className="mt-0.5 pl-3.5 text-[11px] text-muted">{entry.detail}</div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[10.5px]">
                          <span className={`inline-flex items-center gap-1.5 ${q.className}`}>
                            <span className={`h-1.5 w-1.5 rounded-full ${q.dot}`} />
                            {q.text}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono text-[11px] text-muted tabular lg:px-6">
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

        {/* Tab 2: Source signals */}
        {tab === "signals" && (
          <div className="max-h-[360px] overflow-auto">
            <table className="w-full text-left text-[12px]">
              <thead className="sticky top-0 border-b border-line bg-paper text-[10.5px] text-muted">
                <tr>
                  <th className="px-4 py-2 font-medium lg:px-6">Signal / BMS point</th>
                  <th className="px-3 py-2 font-medium">Asset</th>
                  <th className="px-3 py-2 text-right font-medium">Latest</th>
                  <th className="px-3 py-2 text-right font-medium">Delta</th>
                  <th className="px-3 py-2 font-medium">Last good</th>
                  <th className="px-3 py-2 font-medium">Quality</th>
                  <th className="px-4 py-2 font-medium lg:px-6">Threshold check</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-lineSoft">
                {filteredSignals.map((sig) => {
                  const q = qualityLabel(sig.quality);
                  const valColor =
                    sig.quality === "missing" || sig.quality === "fault_injected"
                      ? "text-gap font-semibold"
                      : sig.severity === "critical"
                        ? "text-crit font-semibold"
                        : sig.severity === "warning"
                          ? "text-warn font-semibold"
                          : "text-graphite font-medium";
                  return (
                    <tr key={sig.key} className="hover:bg-paper/70">
                      <td className="px-4 py-2.5 lg:px-6">
                        <div className="font-medium text-graphite">{sig.label}</div>
                        <div className="font-mono text-[10px] text-muted">{sig.bms_point}</div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-graphite">
                        {sig.equipment_id}
                      </td>
                      <td className={`whitespace-nowrap px-3 py-2.5 text-right font-mono tabular ${valColor}`}>
                        {formatValue(sig.latest_value, sig.unit)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono text-[11px] text-muted tabular">
                        {formatDelta(sig.delta_from_baseline, sig.unit)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-muted tabular">
                        {sig.last_good_value !== null
                          ? `${formatValue(sig.last_good_value, sig.unit)} @ ${formatUtcTime(sig.last_good_ts).slice(0, 5)}`
                          : "—"}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[10.5px]">
                        <span className={`inline-flex items-center gap-1.5 ${q.className}`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${q.dot}`} />
                          {q.text}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-[11px] text-muted lg:px-6">{sig.threshold_status}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Tab 3: Deterministic ordering proof */}
        {tab === "ordering" && (
          <div>
            <div className="grid divide-y divide-line border-b border-line bg-paper sm:grid-cols-3 sm:divide-y-0 sm:divide-x lg:grid-cols-6">
              {[
                ["Raw packets", audit.raw_count],
                ["Ordered output", audit.ordered_count],
                ["Resequenced (OOO)", audit.out_of_order_count],
                ["Duplicates dropped", audit.duplicate_count],
                ["Max ingest lag", `${(audit.max_ingest_lag_ms / 1000).toFixed(1)}s`],
                ["Tie breaks", audit.tie_break_count],
              ].map(([label, val]) => (
                <div key={String(label)} className="px-4 py-3 lg:px-6">
                  <div className="text-[10.5px] text-muted">{label}</div>
                  <div className="mt-0.5 font-mono text-[18px] font-medium text-graphite tabular">{val}</div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-[11px] text-muted lg:px-6">
              <span>
                Sort key: <code className="font-mono text-graphite">{audit.sort_key}</code>
              </span>
              {audit.duplicates_removed.length > 0 && (
                <span>
                  Suppressed duplicates:{" "}
                  <code className="font-mono text-gap">{audit.duplicates_removed.join(", ")}</code>
                </span>
              )}
            </div>

            {audit.sample_reordered.length === 0 ? (
              <div className="px-6 py-8 text-center text-[12px] text-muted">
                All packets arrived in causal order (0 out-of-order inversions).
              </div>
            ) : (
              <div className="max-h-[240px] overflow-auto border-t border-lineSoft">
                <table className="w-full text-left text-[11.5px]">
                  <thead className="sticky top-0 border-b border-line bg-paper text-[10.5px] text-muted">
                    <tr>
                      <th className="px-4 py-2 font-medium lg:px-6">Event ID</th>
                      <th className="px-3 py-2 font-medium">Signal</th>
                      <th className="px-3 py-2 font-medium">Event UTC</th>
                      <th className="px-3 py-2 font-medium">Ingested UTC</th>
                      <th className="px-3 py-2 text-right font-medium">Resequenced</th>
                      <th className="px-4 py-2 text-right font-medium lg:px-6">Lag</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-lineSoft font-mono text-[11px] tabular">
                    {audit.sample_reordered.map((r) => (
                      <tr key={r.event_id} className="hover:bg-paper/70">
                        <td className="px-4 py-2 text-graphite lg:px-6">{r.event_id}</td>
                        <td className="px-3 py-2 text-muted">{r.signal_key}</td>
                        <td className="px-3 py-2 text-graphite">{formatUtcTime(r.event_ts)}</td>
                        <td className="px-3 py-2 text-warn">{formatUtcTime(r.ingested_ts)}</td>
                        <td className="px-3 py-2 text-right text-cobalt">
                          #{r.raw_index} to #{r.ordered_index}
                        </td>
                        <td className="px-4 py-2 text-right text-warn lg:px-6">
                          +{(r.ingest_lag_ms / 1000).toFixed(1)}s
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
