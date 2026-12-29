import { useState } from "react";
import type { EvidenceItem, ScenarioDetail } from "../api/types";
import { buildSegmentedPaths, makeLinearScale } from "../lib/chartScale";
import { formatUtcShort, formatUtcTime } from "../lib/format";

interface TelemetryChartsProps {
  scenario: ScenarioDetail;
  cursorIndex: number;
  onSelectIndex: (idx: number) => void;
  highlightedEventId: string | null;
  evidence: EvidenceItem[];
}

interface SeriesSpec {
  key: string;
  label: string;
  color: string;
  dashed?: boolean;
  axis?: "left" | "right";
}

const W = 720;
const H = 198;
const PAD = { top: 18, right: 48, bottom: 26, left: 46 };
const PLOT_W = W - PAD.left - PAD.right;
const PLOT_H = H - PAD.top - PAD.bottom;

export function TelemetryCharts({
  scenario,
  cursorIndex,
  onSelectIndex,
  highlightedEventId,
  evidence,
}: TelemetryChartsProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const timestamps = scenario.timestamps;
  const maxIdx = Math.max(1, timestamps.length - 1);
  const xFor = makeLinearScale(0, maxIdx, PAD.left, W - PAD.right);

  const isHallB = Boolean(scenario.series["rack_b12.inlet_temp_c"]);

  const thermalSeries: SeriesSpec[] = isHallB
    ? [
        { key: "rack_b12.inlet_temp_c", label: "Rack B12 inlet", color: "#C81E1E" },
        { key: "rack_b13.inlet_temp_c", label: "Rack B13 inlet", color: "#B45309" },
        { key: "crac04.supply_air_temp_c", label: "CRAC-04 supply", color: "#0B5FFF" },
        { key: "crac04.return_air_temp_c", label: "CRAC-04 return", color: "#6D28D9" },
      ]
    : [
        { key: "rack_a04.inlet_temp_c", label: "Rack A04 inlet", color: "#0E7C66" },
        { key: "rack_a05.inlet_temp_c", label: "Rack A05 inlet", color: "#516070" },
        { key: "crac01.supply_air_temp_c", label: "CRAC-01 supply", color: "#0B5FFF" },
      ];

  const actuationSeries: SeriesSpec[] = isHallB
    ? [
        { key: "crac04.fan_speed_pct", label: "CRAC-04 fan %", color: "#101820", axis: "left" },
        { key: "crac04.chw_valve_pos_pct", label: "Valve fb %", color: "#0E7C66", axis: "left" },
        { key: "crac04.chw_valve_cmd_pct", label: "Valve cmd %", color: "#94A3B8", dashed: true, axis: "left" },
        { key: "chw_loop_b.flow_lpm", label: "CHW flow (L/m)", color: "#0B5FFF", axis: "right" },
      ]
    : [
        { key: "crac02.fan_speed_pct", label: "CRAC-02 fan %", color: "#101820", axis: "left" },
        { key: "ups_a1.load_pct", label: "UPS-A1 load %", color: "#0E7C66", axis: "left" },
        { key: "chw_loop_a.flow_lpm", label: "CHW flow (L/m)", color: "#0B5FFF", axis: "right" },
      ];

  const handlePointer = (clientX: number, rect: DOMRect) => {
    const relX = ((clientX - rect.left) / rect.width) * W;
    const clamped = Math.max(PAD.left, Math.min(W - PAD.right, relX));
    const idx = Math.round(((clamped - PAD.left) / PLOT_W) * maxIdx);
    return Math.max(0, Math.min(timestamps.length - 1, idx));
  };

  const renderChart = (
    title: string,
    subtitle: string,
    specs: SeriesSpec[],
    leftDomain: [number, number],
    leftUnit: string,
    options?: {
      ashraeBands?: boolean;
      rightDomain?: [number, number];
      rightUnit?: string;
    },
  ) => {
    const yLeft = makeLinearScale(leftDomain[0], leftDomain[1], PAD.top + PLOT_H, PAD.top);
    const yRight = options?.rightDomain
      ? makeLinearScale(options.rightDomain[0], options.rightDomain[1], PAD.top + PLOT_H, PAD.top)
      : yLeft;

    const tickCount = 4;
    const leftTicks = Array.from({ length: tickCount + 1 }, (_, i) =>
      leftDomain[0] + ((leftDomain[1] - leftDomain[0]) * i) / tickCount,
    );
    const xTickIndices = Array.from(
      new Set([0, Math.floor(maxIdx * 0.25), Math.floor(maxIdx * 0.5), Math.floor(maxIdx * 0.75), maxIdx]),
    );
    const inspectIdx = hoverIdx ?? cursorIndex;
    const activeEventIds = new Set(evidence.map((e) => e.event_id));

    return (
      <div className="border-t border-hairline/80 first:border-t-0">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3 pb-1">
          <div>
            <h3 className="text-xs font-semibold text-ink">{title}</h3>
            <p className="text-[11px] text-steel">{subtitle}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-steel">
            {specs.map((spec) => (
              <span key={spec.key} className="inline-flex items-center gap-1.5">
                <svg width="16" height="4" aria-hidden="true">
                  <line
                    x1="0"
                    y1="2"
                    x2="16"
                    y2="2"
                    stroke={spec.color}
                    strokeWidth="2"
                    strokeDasharray={spec.dashed ? "3 2" : undefined}
                  />
                </svg>
                {spec.label}
              </span>
            ))}
          </div>
        </div>

        <div className="px-2 pb-2">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="h-auto w-full cursor-crosshair select-none"
            onMouseMove={(e) => setHoverIdx(handlePointer(e.clientX, e.currentTarget.getBoundingClientRect()))}
            onMouseLeave={() => setHoverIdx(null)}
            onClick={(e) => onSelectIndex(handlePointer(e.clientX, e.currentTarget.getBoundingClientRect()))}
          >
            {/* ASHRAE TC 9.9 A1 bands on thermal chart */}
            {options?.ashraeBands && (
              <>
                <rect
                  x={PAD.left}
                  y={PAD.top}
                  width={PLOT_W}
                  height={Math.max(0, yLeft(32) - PAD.top)}
                  fill="#FEF2F2"
                />
                <rect
                  x={PAD.left}
                  y={yLeft(32)}
                  width={PLOT_W}
                  height={Math.max(0, yLeft(27) - yLeft(32))}
                  fill="#FFFBEB"
                />
                <line
                  x1={PAD.left}
                  y1={yLeft(32)}
                  x2={W - PAD.right}
                  y2={yLeft(32)}
                  stroke="#DC2626"
                  strokeWidth="1"
                  strokeDasharray="4 3"
                  opacity="0.7"
                />
                <text x={PAD.left + 6} y={yLeft(32) - 4} textAnchor="start" fontSize="9" fill="#B91C1C" fontFamily="IBM Plex Mono, monospace">
                  ASHRAE A1 max 32°C
                </text>
                <line
                  x1={PAD.left}
                  y1={yLeft(27)}
                  x2={W - PAD.right}
                  y2={yLeft(27)}
                  stroke="#B45309"
                  strokeWidth="1"
                  strokeDasharray="4 3"
                  opacity="0.75"
                />
                <text x={PAD.left + 6} y={yLeft(27) + 11} textAnchor="start" fontSize="9" fill="#B45309" fontFamily="IBM Plex Mono, monospace">
                  Recommended 27°C
                </text>
              </>
            )}

            {/* Gridlines & left Y axis */}
            {leftTicks.map((t) => (
              <g key={t}>
                <line
                  x1={PAD.left}
                  y1={yLeft(t)}
                  x2={W - PAD.right}
                  y2={yLeft(t)}
                  stroke="#E6EBF0"
                  strokeWidth="1"
                />
                <text
                  x={PAD.left - 6}
                  y={yLeft(t) + 3}
                  textAnchor="end"
                  fontSize="9.5"
                  fill="#516070"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {Math.round(t)}
                  {leftUnit}
                </text>
              </g>
            ))}

            {/* Right Y axis ticks */}
            {options?.rightDomain &&
              Array.from({ length: tickCount + 1 }, (_, i) =>
                options.rightDomain![0] +
                ((options.rightDomain![1] - options.rightDomain![0]) * i) / tickCount,
              ).map((t) => (
                <text
                  key={`r-${t}`}
                  x={W - PAD.right + 6}
                  y={yRight(t) + 3}
                  textAnchor="start"
                  fontSize="9.5"
                  fill="#0B5FFF"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {Math.round(t)}
                </text>
              ))}

            {/* X axis ticks */}
            {xTickIndices.map((idx) => (
              <text
                key={idx}
                x={xFor(idx)}
                y={H - 8}
                textAnchor="middle"
                fontSize="9.5"
                fill="#516070"
                fontFamily="IBM Plex Mono, monospace"
              >
                {formatUtcShort(timestamps[idx])}
              </text>
            ))}

            {/* Future-mask veil beyond replay cursor to reinforce zero future leakage */}
            {cursorIndex < timestamps.length - 1 && (
              <rect
                x={xFor(cursorIndex)}
                y={PAD.top}
                width={W - PAD.right - xFor(cursorIndex)}
                height={PLOT_H}
                fill="#F3F5F7"
                opacity="0.58"
              />
            )}

            {/* Series lines & explicit missing-data gap regions */}
            {specs.map((spec) => {
              const pts = scenario.series[spec.key] ?? [];
              const yFn = spec.axis === "right" ? yRight : yLeft;
              const { paths, gaps } = buildSegmentedPaths(pts, xFor, yFn);
              return (
                <g key={spec.key}>
                  {gaps.map((g, gi) => {
                    const gx0 = xFor(g.startIdx);
                    const gx1 = Math.max(gx0 + 6, xFor(g.endIdx));
                    return (
                      <g key={gi}>
                        <rect
                          x={gx0}
                          y={PAD.top}
                          width={gx1 - gx0}
                          height={PLOT_H}
                          fill="#6D28D9"
                          opacity="0.1"
                        />
                        <line
                          x1={gx0}
                          y1={PAD.top}
                          x2={gx0}
                          y2={PAD.top + PLOT_H}
                          stroke="#6D28D9"
                          strokeWidth="1"
                          strokeDasharray="2 2"
                        />
                        <text
                          x={(gx0 + gx1) / 2}
                          y={PAD.top + 11}
                          textAnchor="middle"
                          fontSize="8.5"
                          fontWeight="600"
                          fill="#6D28D9"
                          fontFamily="IBM Plex Mono, monospace"
                        >
                          gap
                        </text>
                      </g>
                    );
                  })}
                  {paths.map((d, pi) => (
                    <path
                      key={pi}
                      d={d}
                      fill="none"
                      stroke={spec.color}
                      strokeWidth={spec.dashed ? 1.5 : 2}
                      strokeDasharray={spec.dashed ? "4 3" : undefined}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  ))}
                  {/* Highlighted evidence markers */}
                  {pts.map((pt, idx) => {
                    const isHighlighted = highlightedEventId === pt.event_id;
                    const isEvidence = activeEventIds.has(pt.event_id);
                    if (!isHighlighted && !isEvidence) return null;
                    if (pt.value === null) return null;
                    return (
                      <circle
                        key={pt.event_id}
                        cx={xFor(idx)}
                        cy={yFn(pt.value)}
                        r={isHighlighted ? 6 : 3.5}
                        fill={isHighlighted ? "#0B5FFF" : "#FFFFFF"}
                        stroke={isHighlighted ? "#FFFFFF" : spec.color}
                        strokeWidth={isHighlighted ? 2 : 1.75}
                      />
                    );
                  })}
                </g>
              );
            })}

            {/* Playhead line */}
            <line
              x1={xFor(cursorIndex)}
              y1={PAD.top}
              x2={xFor(cursorIndex)}
              y2={PAD.top + PLOT_H}
              stroke="#0B5FFF"
              strokeWidth="1.75"
            />

            {/* Hover crosshair */}
            {hoverIdx !== null && hoverIdx !== cursorIndex && (
              <line
                x1={xFor(hoverIdx)}
                y1={PAD.top}
                x2={xFor(hoverIdx)}
                y2={PAD.top + PLOT_H}
                stroke="#64748B"
                strokeWidth="1"
                strokeDasharray="2 2"
              />
            )}

            {/* Readout marker dots at inspectIdx */}
            {specs.map((spec) => {
              const pt = (scenario.series[spec.key] ?? [])[inspectIdx];
              if (!pt || pt.value === null) return null;
              const yFn = spec.axis === "right" ? yRight : yLeft;
              return (
                <circle
                  key={`dot-${spec.key}`}
                  cx={xFor(inspectIdx)}
                  cy={yFn(pt.value)}
                  r="3.2"
                  fill={spec.color}
                  stroke="#FFFFFF"
                  strokeWidth="1.2"
                />
              );
            })}
          </svg>

          {/* Compact readout strip below chart (zero overlay blocking!) */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-2 text-[11px] font-mono tabular">
            <span className="font-semibold text-ink">
              {hoverIdx !== null ? `Hover ${formatUtcTime(timestamps[hoverIdx])}` : `At ${formatUtcTime(timestamps[cursorIndex])}`}
            </span>
            {specs.map((spec) => {
              const pt = (scenario.series[spec.key] ?? [])[inspectIdx];
              const isGap = !pt || pt.value === null || pt.quality === "missing" || pt.quality === "fault_injected";
              return (
                <span key={spec.key} className="inline-flex items-center gap-1 text-steel">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: spec.color }} />
                  <span>{spec.label}:</span>
                  <span className={isGap ? "font-semibold text-gap" : "font-medium text-ink"}>
                    {isGap ? "MISSING" : pt.value?.toFixed(spec.axis === "right" ? 0 : 1)}
                  </span>
                </span>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  return (
    <section className="panel overflow-hidden" aria-label="Synchronized telemetry charts">
      <div className="panel-header flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
        <div>
          <h2 className="text-sm font-semibold text-ink">Source telemetry signals</h2>
          <p className="text-[11px] text-steel">
            Click anywhere on a chart to move the replay cursor. Missing readings render as violet gaps — never interpolated.
          </p>
        </div>
        <span className="rounded border border-hairline bg-canvas px-2 py-0.5 font-mono text-[10px] text-steel">
          {scenario.step_seconds}s sample interval · shaded = future hidden
        </span>
      </div>

      {renderChart(
        "Thermal profile (°C)",
        isHallB
          ? "ASHRAE TC 9.9 A1 bands overlaid; shaded region marks events after the current replay cursor."
          : "All rack inlets and supply temperatures remain well below ASHRAE recommended 27°C.",
        thermalSeries,
        [15, 40],
        "°",
        { ashraeBands: true },
      )}

      {renderChart(
        isHallB ? "Cooling actuation & chilled-water flow" : "Cooling duty & chilled-water flow",
        isHallB
          ? "Valve feedback (green) diverges from command (dashed) before CRAC-04 blower trip. Right axis: flow (L/min)."
          : "Nominal fan duty, UPS load, and steady chilled-water flow (L/min on right axis).",
        actuationSeries,
        [0, 105],
        "%",
        { rightDomain: [30, 170], rightUnit: "L/m" },
      )}
    </section>
  );
}
