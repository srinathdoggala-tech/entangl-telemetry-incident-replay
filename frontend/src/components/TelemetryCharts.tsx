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

const W = 760;
const H = 204;
const PAD = { top: 20, right: 44, bottom: 26, left: 42 };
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
  const isHallA = Boolean(scenario.series["rack_a04.inlet_temp_c"]);
  const PALETTE = ["#D1242F", "#0052FF", "#0A7B5C", "#B85D00", "#6338E5"];

  const thermalSeries: SeriesSpec[] = isHallB
    ? [
        { key: "rack_b12.inlet_temp_c", label: "Rack B12 inlet", color: "#D1242F" },
        { key: "rack_b13.inlet_temp_c", label: "Rack B13 inlet", color: "#B85D00" },
        { key: "crac04.supply_air_temp_c", label: "CRAC-04 supply", color: "#0052FF" },
        { key: "crac04.return_air_temp_c", label: "CRAC-04 return", color: "#6338E5" },
      ]
    : isHallA
      ? [
          { key: "rack_a04.inlet_temp_c", label: "Rack A04 inlet", color: "#0A7B5C" },
          { key: "rack_a05.inlet_temp_c", label: "Rack A05 inlet", color: "#5E6672" },
          { key: "crac01.supply_air_temp_c", label: "CRAC-01 supply", color: "#0052FF" },
        ]
      : scenario.signals
          .filter((s) => s.category === "thermal")
          .slice(0, 4)
          .map((s, i) => ({
            key: s.key,
            label: s.label,
            color: PALETTE[i % PALETTE.length],
          }));

  const actuationSeries: SeriesSpec[] = isHallB
    ? [
        { key: "crac04.fan_speed_pct", label: "Blower %", color: "#0D1117", axis: "left" },
        { key: "crac04.chw_valve_pos_pct", label: "Valve fb %", color: "#0A7B5C", axis: "left" },
        { key: "crac04.chw_valve_cmd_pct", label: "Valve cmd %", color: "#94A3B8", dashed: true, axis: "left" },
        { key: "chw_loop_b.flow_lpm", label: "CHW flow (L/m)", color: "#0052FF", axis: "right" },
      ]
    : isHallA
      ? [
          { key: "crac02.fan_speed_pct", label: "CRAC-02 fan %", color: "#0D1117", axis: "left" },
          { key: "ups_a1.load_pct", label: "UPS-A1 load %", color: "#0A7B5C", axis: "left" },
          { key: "chw_loop_a.flow_lpm", label: "CHW flow (L/m)", color: "#0052FF", axis: "right" },
        ]
      : scenario.signals
          .filter((s) => s.category !== "thermal")
          .slice(0, 4)
          .map((s, i) => ({
            key: s.key,
            label: s.label,
            color: PALETTE[(i + 1) % PALETTE.length],
            axis: s.category === "hydronic" ? ("right" as const) : ("left" as const),
          }));

  const handlePointer = (clientX: number, rect: DOMRect) => {
    const relX = ((clientX - rect.left) / rect.width) * W;
    const clamped = Math.max(PAD.left, Math.min(W - PAD.right, relX));
    const idx = Math.round(((clamped - PAD.left) / PLOT_W) * maxIdx);
    return Math.max(0, Math.min(timestamps.length - 1, idx));
  };

  // Build shaded wedge polygon highlighting valve command vs feedback divergence!
  const buildDivergenceWedge = (yLeft: (v: number) => number): string | null => {
    if (!isHallB) return null;
    const cmd = scenario.series["crac04.chw_valve_cmd_pct"] ?? [];
    const fb = scenario.series["crac04.chw_valve_pos_pct"] ?? [];
    const len = Math.min(cmd.length, fb.length);
    if (len < 2) return null;
    const top: string[] = [];
    const bot: string[] = [];
    for (let i = 0; i < len; i += 1) {
      const c = cmd[i]?.value;
      const f = fb[i]?.value;
      if (c === null || c === undefined || f === null || f === undefined) continue;
      const x = xFor(i).toFixed(1);
      top.push(`${i === 0 ? "M" : "L"} ${x} ${yLeft(c).toFixed(1)}`);
      bot.unshift(`L ${x} ${yLeft(f).toFixed(1)}`);
    }
    if (top.length < 2) return null;
    return `${top.join(" ")} ${bot.join(" ")} Z`;
  };

  const renderChart = (
    idPrefix: string,
    title: string,
    subtitle: string,
    specs: SeriesSpec[],
    leftDomain: [number, number],
    leftUnit: string,
    options?: {
      ashraeBands?: boolean;
      valveWedge?: boolean;
      rightDomain?: [number, number];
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
    const wedgePath = options?.valveWedge ? buildDivergenceWedge(yLeft) : null;

    return (
      <div className="border-t border-lineSoft px-4 py-4 lg:px-6">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h3 className="text-[13px] font-semibold text-graphite">{title}</h3>
            <p className="text-[11px] text-muted">{subtitle}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3.5 text-[11px] text-ink2">
            {specs.map((spec) => (
              <span key={spec.key} className="inline-flex items-center gap-1.5">
                <svg width="14" height="4" aria-hidden="true">
                  <line
                    x1="0"
                    y1="2"
                    x2="14"
                    y2="2"
                    stroke={spec.color}
                    strokeWidth={spec.dashed ? "1.5" : "2"}
                    strokeDasharray={spec.dashed ? "3 2" : undefined}
                  />
                </svg>
                {spec.label}
              </span>
            ))}
          </div>
        </div>

        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="h-auto w-full cursor-crosshair select-none"
          onMouseMove={(e) => setHoverIdx(handlePointer(e.clientX, e.currentTarget.getBoundingClientRect()))}
          onMouseLeave={() => setHoverIdx(null)}
          onClick={(e) => onSelectIndex(handlePointer(e.clientX, e.currentTarget.getBoundingClientRect()))}
        >
          <defs>
            <pattern
              id={`${idPrefix}-hatch`}
              width="6"
              height="6"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <line x1="0" y1="0" x2="0" y2="6" stroke="#6338E5" strokeWidth="1.2" opacity="0.28" />
            </pattern>
            <linearGradient id={`${idPrefix}-area`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#D1242F" stopOpacity="0.12" />
              <stop offset="100%" stopColor="#D1242F" stopOpacity="0" />
            </linearGradient>
          </defs>

          {/* Subtle ASHRAE TC 9.9 A1 bands */}
          {options?.ashraeBands && (
            <>
              <rect
                x={PAD.left}
                y={PAD.top}
                width={PLOT_W}
                height={Math.max(0, yLeft(32) - PAD.top)}
                fill="#D1242F"
                opacity="0.035"
              />
              <line
                x1={PAD.left}
                y1={yLeft(32)}
                x2={W - PAD.right}
                y2={yLeft(32)}
                stroke="#D1242F"
                strokeWidth="0.9"
                strokeDasharray="3 3"
                opacity="0.6"
              />
              <text x={PAD.left + 6} y={yLeft(32) - 4} fontSize="8.5" fill="#D1242F" fontFamily="JetBrains Mono, monospace">
                ASHRAE A1 MAX 32°C
              </text>
              <line
                x1={PAD.left}
                y1={yLeft(27)}
                x2={W - PAD.right}
                y2={yLeft(27)}
                stroke="#B85D00"
                strokeWidth="0.9"
                strokeDasharray="3 3"
                opacity="0.6"
              />
              <text x={PAD.left + 6} y={yLeft(27) + 10} fontSize="8.5" fill="#B85D00" fontFamily="JetBrains Mono, monospace">
                RECOMMENDED 27°C
              </text>
            </>
          )}

          {/* Shaded divergence wedge showing stuck valve gap */}
          {wedgePath && <path d={wedgePath} fill="#B85D00" opacity="0.11" />}

          {/* Horizontal hairline gridlines */}
          {leftTicks.map((t) => (
            <g key={t}>
              <line
                x1={PAD.left}
                y1={yLeft(t)}
                x2={W - PAD.right}
                y2={yLeft(t)}
                stroke="#ECEFF3"
                strokeWidth="1"
              />
              <text
                x={PAD.left - 7}
                y={yLeft(t) + 3}
                textAnchor="end"
                fontSize="9"
                fill="#5E6672"
                fontFamily="JetBrains Mono, monospace"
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
                x={W - PAD.right + 7}
                y={yRight(t) + 3}
                textAnchor="start"
                fontSize="9"
                fill="#0052FF"
                fontFamily="JetBrains Mono, monospace"
              >
                {Math.round(t)}
              </text>
            ))}

          {/* X axis baseline + ticks */}
          <line x1={PAD.left} y1={PAD.top + PLOT_H} x2={W - PAD.right} y2={PAD.top + PLOT_H} stroke="#DFE3E8" />
          {xTickIndices.map((idx) => (
            <text
              key={idx}
              x={xFor(idx)}
              y={H - 8}
              textAnchor="middle"
              fontSize="9"
              fill="#5E6672"
              fontFamily="JetBrains Mono, monospace"
            >
              {formatUtcShort(timestamps[idx])}
            </text>
          ))}

          {/* Future-mask veil beyond replay cursor */}
          {cursorIndex < timestamps.length - 1 && (
            <rect
              x={xFor(cursorIndex)}
              y={PAD.top}
              width={W - PAD.right - xFor(cursorIndex)}
              height={PLOT_H}
              fill="#F7F8FA"
              opacity="0.62"
            />
          )}

          {/* Disjoint signal paths + CAD hatched missing-data gaps */}
          {specs.map((spec) => {
            const pts = scenario.series[spec.key] ?? [];
            const yFn = spec.axis === "right" ? yRight : yLeft;
            const { paths, gaps } = buildSegmentedPaths(pts, xFor, yFn);

            return (
              <g key={spec.key}>
                {gaps.map((g, gi) => {
                  const gx0 = xFor(g.startIdx);
                  const gx1 = Math.max(gx0 + 8, xFor(g.endIdx));
                  return (
                    <g key={gi}>
                      <rect
                        x={gx0}
                        y={PAD.top}
                        width={gx1 - gx0}
                        height={PLOT_H}
                        fill={`url(#${idPrefix}-hatch)`}
                      />
                      <line x1={gx0} y1={PAD.top} x2={gx0} y2={PAD.top + PLOT_H} stroke="#6338E5" strokeWidth="1" strokeDasharray="2 2" />
                      <line x1={gx1} y1={PAD.top} x2={gx1} y2={PAD.top + PLOT_H} stroke="#6338E5" strokeWidth="1" strokeDasharray="2 2" opacity="0.6" />
                      <text
                        x={(gx0 + gx1) / 2}
                        y={PAD.top + 10}
                        textAnchor="middle"
                        fontSize="8"
                        fontWeight="600"
                        fill="#6338E5"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        GAP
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
                    strokeWidth={spec.dashed ? 1.3 : 1.9}
                    strokeDasharray={spec.dashed ? "4 3" : undefined}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                ))}
                {/* Evidence markers */}
                {pts.map((pt, idx) => {
                  const isHighlighted = highlightedEventId === pt.event_id;
                  const isEvidence = activeEventIds.has(pt.event_id);
                  if ((!isHighlighted && !isEvidence) || pt.value === null) return null;
                  return (
                    <circle
                      key={pt.event_id}
                      cx={xFor(idx)}
                      cy={yFn(pt.value)}
                      r={isHighlighted ? 5.5 : 3}
                      fill={isHighlighted ? "#0052FF" : "#FFFFFF"}
                      stroke={isHighlighted ? "#FFFFFF" : spec.color}
                      strokeWidth={isHighlighted ? 2 : 1.5}
                    />
                  );
                })}
              </g>
            );
          })}

          {/* Sharp playhead needle + top flag */}
          <line
            x1={xFor(cursorIndex)}
            y1={PAD.top - 4}
            x2={xFor(cursorIndex)}
            y2={PAD.top + PLOT_H}
            stroke="#0052FF"
            strokeWidth="1.5"
          />
          <rect
            x={xFor(cursorIndex) - 22}
            y={PAD.top - 15}
            width="44"
            height="12"
            fill="#0052FF"
          />
          <text
            x={xFor(cursorIndex)}
            y={PAD.top - 6}
            textAnchor="middle"
            fontSize="7.5"
            fontWeight="600"
            fill="#FFFFFF"
            fontFamily="JetBrains Mono, monospace"
          >
            {formatUtcShort(timestamps[cursorIndex])}
          </text>

          {/* Hover hairline */}
          {hoverIdx !== null && hoverIdx !== cursorIndex && (
            <line
              x1={xFor(hoverIdx)}
              y1={PAD.top}
              x2={xFor(hoverIdx)}
              y2={PAD.top + PLOT_H}
              stroke="#0D1117"
              strokeWidth="0.75"
              strokeDasharray="2 2"
              opacity="0.5"
            />
          )}

          {/* Readout dots at inspectIdx */}
          {specs.map((spec) => {
            const pt = (scenario.series[spec.key] ?? [])[inspectIdx];
            if (!pt || pt.value === null) return null;
            const yFn = spec.axis === "right" ? yRight : yLeft;
            return (
              <circle
                key={`dot-${spec.key}`}
                cx={xFor(inspectIdx)}
                cy={yFn(pt.value)}
                r="2.8"
                fill={spec.color}
                stroke="#FFFFFF"
                strokeWidth="1.1"
              />
            );
          })}
        </svg>

        {/* Quiet monospace readout ledger beneath plot */}
        <div className="mt-1.5 flex flex-wrap items-center gap-x-5 gap-y-1 font-mono text-[10.5px] tabular">
          <span className="font-semibold text-graphite">
            {hoverIdx !== null ? formatUtcTime(timestamps[hoverIdx]) : formatUtcTime(timestamps[cursorIndex])}
          </span>
          {specs.map((spec) => {
            const pt = (scenario.series[spec.key] ?? [])[inspectIdx];
            const isGap = !pt || pt.value === null || pt.quality === "missing" || pt.quality === "fault_injected";
            return (
              <span key={spec.key} className="inline-flex items-center gap-1.5 text-muted">
                <span className="h-[2px] w-2.5" style={{ backgroundColor: spec.color }} />
                <span>{spec.label}</span>
                <span className={isGap ? "font-semibold text-gap" : "font-medium text-graphite"}>
                  {isGap ? "GAP" : pt.value?.toFixed(spec.axis === "right" ? 0 : 1)}
                </span>
              </span>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <section className="bg-surface" aria-label="Synchronized telemetry charts">
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 pt-4 pb-2 lg:px-6">
        <div>
          <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-graphite">
            Synchronized signal traces
          </h2>
          <p className="text-[11.5px] text-muted">
            Click anywhere to scrub. Hatched regions mark dropped packets; shaded area ahead marks future data excluded from inference.
          </p>
        </div>
        <span className="font-mono text-[10.5px] text-muted">{scenario.step_seconds}s sample cadence</span>
      </div>

      {renderChart(
        "therm",
        "Thermal profile (°C)",
        isHallB
          ? "Inlet air vs. CRAC-04 supply/return with ASHRAE TC 9.9 limits."
          : "All thermal readings stay inside ASHRAE recommended operating limits.",
        thermalSeries,
        [15, 40],
        "°",
        { ashraeBands: true },
      )}

      {renderChart(
        "act",
        isHallB ? "Actuation & chilled-water flow" : "Cooling duty & chilled-water flow",
        isHallB
          ? "Amber wedge highlights valve command vs. feedback divergence before blower trip. Right axis: L/min."
          : "Nominal fan duty, electrical control load, and chilled-water flow (L/min).",
        actuationSeries,
        [0, 105],
        "%",
        { rightDomain: [30, 170], valveWedge: isHallB },
      )}
    </section>
  );
}
