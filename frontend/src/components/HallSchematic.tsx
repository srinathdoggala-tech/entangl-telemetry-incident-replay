import type { EquipmentSnapshot } from "../api/types";
import { equipmentStatusMeta } from "../lib/format";

interface HallSchematicProps {
  dataHall: string;
  equipment: EquipmentSnapshot[];
  selectedEquipmentId: string | null;
  onSelectEquipment: (id: string | null) => void;
}

interface NodeBox {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

function FanGlyph({
  cx,
  cy,
  color,
  spinning,
  tripped,
}: {
  cx: number;
  cy: number;
  color: string;
  spinning: boolean;
  tripped: boolean;
}) {
  return (
    <g transform={`translate(${cx}, ${cy})`}>
      <circle r="10" fill="#FFFFFF" stroke={color} strokeWidth="1.25" />
      <g className={spinning ? "rotor-active" : ""}>
        <path
          d="M0 -1.5 C3 -6, 6 -5, 4.5 -1 C3 0.5, 1.5 0, 0 -1.5 Z"
          fill={color}
          opacity={tripped ? 0.35 : 0.85}
        />
        <path
          d="M1.5 0 C6 3, 5 6, 1 4.5 C-0.5 3, 0 1.5, 1.5 0 Z"
          fill={color}
          opacity={tripped ? 0.35 : 0.85}
        />
        <path
          d="M0 1.5 C-3 6, -6 5, -4.5 1 C-3 -0.5, -1.5 0, 0 1.5 Z"
          fill={color}
          opacity={tripped ? 0.35 : 0.85}
        />
        <path
          d="M-1.5 0 C-6 -3, -5 -6, -1 -4.5 C0.5 -3, 0 -1.5, -1.5 0 Z"
          fill={color}
          opacity={tripped ? 0.35 : 0.85}
        />
        <circle r="1.8" fill={color} />
      </g>
      {tripped && (
        <line x1="-8" y1="8" x2="8" y2="-8" stroke="#D1242F" strokeWidth="1.8" />
      )}
    </g>
  );
}

export function HallSchematic({
  dataHall,
  equipment,
  selectedEquipmentId,
  onSelectEquipment,
}: HallSchematicProps) {
  const byId = new Map(equipment.map((e) => [e.id, e]));
  const isHallB = byId.has("CRAC-04");
  const isHallA = byId.has("CRAC-01") && !isHallB;

  const buildDynamicBoxes = (): NodeBox[] => {
    const loops = equipment.filter((e) => e.role === "chw_loop");
    const coolers = equipment.filter((e) => e.role === "cooling_unit");
    const racks = equipment.filter((e) => e.role === "rack");
    const powers = equipment.filter((e) => e.role === "power");
    const mainW = powers.length > 0 ? 468 : 636;
    const out: NodeBox[] = [];

    const rowLayout = (items: EquipmentSnapshot[], y: number, h: number) => {
      if (!items.length) return;
      const gap = 12;
      const w = (mainW - gap * (items.length - 1)) / items.length;
      items.forEach((item, i) => out.push({ id: item.id, x: 24 + i * (w + gap), y, w, h }));
    };

    rowLayout(loops, 20, 46);
    rowLayout(coolers, 100, 78);
    rowLayout(racks, 214, 74);
    if (powers.length > 0) {
      const gap = 12;
      const ph = (188 - gap * (powers.length - 1)) / powers.length;
      powers.forEach((p, i) => out.push({ id: p.id, x: 528, y: 100 + i * (ph + gap), w: 132, h: ph }));
    }
    return out;
  };

  const boxes: NodeBox[] = isHallB
    ? [
        { id: "CHW-LOOP-B", x: 24, y: 20, w: 468, h: 46 },
        { id: "CRAC-04", x: 24, y: 100, w: 148, h: 78 },
        { id: "CRAC-03", x: 184, y: 100, w: 148, h: 78 },
        { id: "CRAC-05", x: 344, y: 100, w: 148, h: 78 },
        { id: "RACK-B12", x: 24, y: 214, w: 148, h: 74 },
        { id: "RACK-B13", x: 184, y: 214, w: 148, h: 74 },
        { id: "RACK-B14", x: 344, y: 214, w: 148, h: 74 },
        { id: "UPS-B1", x: 528, y: 100, w: 132, h: 188 },
      ]
    : isHallA
      ? [
          { id: "CHW-LOOP-A", x: 24, y: 20, w: 468, h: 46 },
          { id: "CRAC-01", x: 48, y: 100, w: 196, h: 78 },
          { id: "CRAC-02", x: 272, y: 100, w: 196, h: 78 },
          { id: "RACK-A04", x: 48, y: 214, w: 196, h: 74 },
          { id: "RACK-A05", x: 272, y: 214, w: 196, h: 74 },
          { id: "UPS-A1", x: 528, y: 100, w: 132, h: 188 },
        ]
      : buildDynamicBoxes();

  const boxById = new Map(boxes.map((b) => [b.id, b]));

  const crac04 = byId.get("CRAC-04");
  const crac05 = byId.get("CRAC-05");
  const crac04Fault = crac04?.status === "fault";
  const crac05Active = crac05?.status === "standby_active";
  const selected = selectedEquipmentId ? byId.get(selectedEquipmentId) : null;

  return (
    <section className="border-b border-line bg-surface">
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 pt-4 pb-2 lg:px-6">
        <div>
          <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-graphite">
            {dataHall} thermal topology
          </h2>
          <p className="text-[11.5px] text-muted">
            Chilled-water manifold to cold-aisle racks. Select any asset to isolate its signals.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-[11px] text-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-ok" /> Nominal
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-warn" /> Warning
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-crit" /> Fault
          </span>
          <span className="inline-flex items-center gap-1.5">
            <svg width="10" height="10" aria-hidden="true">
              <defs>
                <pattern id="leg-hatch" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                  <line x1="0" y1="0" x2="0" y2="4" stroke="#6338E5" strokeWidth="1.5" />
                </pattern>
              </defs>
              <rect width="10" height="10" fill="url(#leg-hatch)" stroke="#6338E5" strokeWidth="0.75" />
            </svg>
            Sensor gap
          </span>
        </div>
      </div>

      <div className="px-4 pb-4 lg:px-6">
        <div className="border border-line bg-[#FCFDFF]">
          <svg
            viewBox="0 0 684 310"
            className="h-auto w-full select-none"
            role="img"
            aria-label={`${dataHall} cooling and rack CAD topology schematic`}
          >
            <defs>
              <pattern id="cad-dots" width="16" height="16" patternUnits="userSpaceOnUse">
                <circle cx="1" cy="1" r="0.85" fill="#D5DCE4" />
              </pattern>
              <pattern
                id="gap-hatch"
                width="6"
                height="6"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(45)"
              >
                <line x1="0" y1="0" x2="0" y2="6" stroke="#6338E5" strokeWidth="1.4" opacity="0.22" />
              </pattern>
            </defs>

            {/* Architectural dot grid drafting ground */}
            <rect width="684" height="310" fill="url(#cad-dots)" />

            {/* Isolating vertical drafting line */}
            <line x1="510" y1="20" x2="510" y2="288" stroke="#DFE3E8" strokeWidth="1" strokeDasharray="3 3" />

            {/* Hydronic & airflow lines */}
            {isHallB ? (
              <g fill="none" strokeWidth="1.75">
                {/* Manifold drops */}
                <path
                  d="M98 66 V100"
                  stroke={crac04Fault ? "#D1242F" : "#0A7B5C"}
                  className={crac04Fault ? "" : "pipe-active"}
                />
                <path d="M258 66 V100" stroke="#0A7B5C" className="pipe-active" />
                <path
                  d="M418 66 V100"
                  stroke={crac05Active ? "#0052FF" : "#C5CCD6"}
                  className={crac05Active ? "pipe-active" : ""}
                />
                {/* CRAC-04 downflow supply */}
                <path
                  d="M98 178 V214"
                  stroke={crac04Fault ? "#D1242F" : "#0A7B5C"}
                  strokeDasharray={crac04Fault ? "3 3" : undefined}
                  className={crac04Fault ? "" : "pipe-active"}
                />
                <path
                  d="M126 178 V196 H258 V214"
                  stroke={crac04Fault ? "#D9989D" : "#0A7B5C"}
                  strokeDasharray={crac04Fault ? "3 3" : undefined}
                  opacity={crac04Fault ? 0.65 : 0.85}
                />
                {/* CRAC-03 adjacent supply */}
                <path
                  d="M258 178 V196 H418 V214"
                  stroke="#B85D00"
                  strokeWidth="1.5"
                  className="pipe-active"
                />
                {/* Standby CRAC-05 cutover airflow */}
                {crac05Active && (
                  <path
                    d="M418 178 V190 H98 V214"
                    stroke="#0052FF"
                    strokeWidth="1.75"
                    className="pipe-active"
                  />
                )}
                {/* Reference link to power control */}
                <path d="M492 251 H528" stroke="#C5CCD6" strokeWidth="1.2" strokeDasharray="3 3" />
              </g>
            ) : isHallA ? (
              <g fill="none" strokeWidth="1.75">
                <path d="M146 66 V100" stroke="#0A7B5C" className="pipe-active" />
                <path d="M370 66 V100" stroke="#0A7B5C" className="pipe-active" />
                <path d="M146 178 V214" stroke="#0A7B5C" className="pipe-active" />
                <path d="M370 178 V214" stroke="#0A7B5C" className="pipe-active" />
                <path d="M468 251 H528" stroke="#C5CCD6" strokeWidth="1.2" strokeDasharray="3 3" />
              </g>
            ) : (
              <g fill="none" strokeWidth="1.75">
                {equipment.map((node) => {
                  if (!node.parent_id) return null;
                  const from = boxById.get(node.parent_id);
                  const to = boxById.get(node.id);
                  if (!from || !to) return null;
                  const x1 = from.x + from.w / 2;
                  const y1 = from.y + from.h;
                  const x2 = to.x + to.w / 2;
                  const y2 = to.y;
                  const midY = (y1 + y2) / 2;
                  const fault = node.status === "fault";
                  return (
                    <path
                      key={`${node.parent_id}-${node.id}`}
                      d={`M${x1} ${y1} V${midY} H${x2} V${y2}`}
                      stroke={fault ? "#D1242F" : "#0A7B5C"}
                      className={fault ? "" : "pipe-active"}
                    />
                  );
                })}
              </g>
            )}

            {/* Zone labels painted above pipes with crisp drafting halos */}
            {[
              { x: 24, y: 13, text: "SUPPLY HEADER" },
              { x: 24, y: 92, text: "AIR HANDLERS (N+1)" },
              { x: 24, y: 206, text: "COLD AISLE RACKS" },
              { x: 528, y: 92, text: "POWER CONTROL" },
            ].map((lbl) => (
              <text
                key={lbl.text}
                x={lbl.x}
                y={lbl.y}
                fontSize="8.5"
                fontFamily="JetBrains Mono, monospace"
                fill="#7B8594"
                stroke="#FCFDFF"
                strokeWidth="4.5"
                strokeLinejoin="round"
                style={{ paintOrder: "stroke" }}
              >
                {lbl.text}
              </text>
            ))}

            {/* Equipment silhouettes */}
            {boxes.map((box) => {
              const node = byId.get(box.id);
              if (!node) return null;
              const meta = equipmentStatusMeta(node.status);
              const isSelected = selectedEquipmentId === node.id;
              const hasGap = node.missing_signal_count > 0;
              const isFault = node.status === "fault";
              const isActiveStandby = node.status === "standby_active";
              const isReserveOff = node.id === "CRAC-05" && !isActiveStandby;
              const accent = isSelected
                ? "#0052FF"
                : hasGap && !isFault
                  ? "#6338E5"
                  : isReserveOff
                    ? "#94A3B8"
                    : meta.stroke;

              return (
                <g
                  key={node.id}
                  transform={`translate(${box.x}, ${box.y})`}
                  onClick={() => onSelectEquipment(isSelected ? null : node.id)}
                  className="cursor-pointer"
                  role="button"
                  tabIndex={0}
                  aria-label={`${node.id}: ${meta.label}, ${node.primary_metric_value ?? "reserve"}`}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectEquipment(isSelected ? null : node.id);
                    }
                  }}
                >
                  {/* Base sheet */}
                  <rect
                    width={box.w}
                    height={box.h}
                    fill={isSelected ? "#F5F8FF" : meta.fill}
                    stroke={isSelected ? "#0052FF" : "#C9D1DC"}
                    strokeWidth={isSelected ? 1.8 : 1}
                  />
                  {/* Diagonal hatched overlay for missing telemetry */}
                  {hasGap && (
                    <rect
                      width={box.w}
                      height={box.h}
                      fill="url(#gap-hatch)"
                      pointerEvents="none"
                    />
                  )}
                  {/* Surgical 2.5px status accent bar along top edge */}
                  <rect width={box.w} height="2.5" fill={accent} />

                  {/* Corner selection crosshairs */}
                  {isSelected && (
                    <g stroke="#0052FF" strokeWidth="1.2">
                      <path d="M-3 -3 H3 M-3 -3 V3" />
                      <path d={`M${box.w + 3} -3 H${box.w - 3} M${box.w + 3} -3 V3`} />
                    </g>
                  )}

                  {node.role === "chw_loop" ? (
                    <>
                      <text x="12" y="21" fontSize="11.5" fontWeight="600" fill="#0D1117" fontFamily="JetBrains Mono, monospace">
                        {node.id}
                      </text>
                      <text x="12" y="36" fontSize="10" fill="#5E6672" fontFamily="Instrument Sans, sans-serif">
                        {node.name}
                      </text>
                      <text
                        x={box.w - 12}
                        y="29"
                        textAnchor="end"
                        fontSize="14"
                        fontWeight="500"
                        fill={hasGap ? "#6338E5" : "#0D1117"}
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {node.primary_metric_value ?? "—"}
                      </text>
                    </>
                  ) : node.role === "power" ? (
                    <>
                      <text x="12" y="24" fontSize="11.5" fontWeight="600" fill="#0D1117" fontFamily="JetBrains Mono, monospace">
                        {node.id}
                      </text>
                      <text x="12" y="39" fontSize="10" fill="#5E6672" fontFamily="Instrument Sans, sans-serif">
                        Control electrical bus
                      </text>
                      <line x1="12" y1="54" x2={box.w - 12} y2="54" stroke="#ECEFF3" />
                      <text x="12" y="92" fontSize="24" fontWeight="500" fill="#0A7B5C" fontFamily="JetBrains Mono, monospace">
                        {node.primary_metric_value ?? "—"}
                      </text>
                      <text x="12" y="114" fontSize="10" fill="#5E6672" fontFamily="Instrument Sans, sans-serif">
                        Nominal load confirms
                      </text>
                      <text x="12" y="128" fontSize="10" fill="#5E6672" fontFamily="Instrument Sans, sans-serif">
                        cooling-only incident
                      </text>
                      <line x1="12" y1="150" x2={box.w - 12} y2="150" stroke="#ECEFF3" />
                      <circle cx="16" cy="168" r="2.5" fill="#0A7B5C" />
                      <text x="24" y="171" fontSize="9.5" fontWeight="600" fill="#0A7B5C" fontFamily="JetBrains Mono, monospace">
                        {meta.label}
                      </text>
                    </>
                  ) : node.role === "cooling_unit" ? (
                    <>
                      <text x="10" y="20" fontSize="11" fontWeight="600" fill="#0D1117" fontFamily="JetBrains Mono, monospace">
                        {node.id}
                      </text>
                      <text
                        x={box.w - 10}
                        y="19"
                        textAnchor="end"
                        fontSize="8.5"
                        fontWeight="600"
                        fill={hasGap && !isFault ? "#6338E5" : isReserveOff ? "#64748B" : meta.text}
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {isReserveOff ? "STBY" : meta.label}
                      </text>
                      <FanGlyph
                        cx={box.w - 22}
                        cy={48}
                        color={isFault ? "#D1242F" : isActiveStandby ? "#0052FF" : isReserveOff ? "#94A3B8" : "#0A7B5C"}
                        spinning={!isFault && !isReserveOff}
                        tripped={isFault}
                      />
                      <text
                        x="10"
                        y="51"
                        fontSize="17"
                        fontWeight="500"
                        fill={node.primary_metric_value === "MISSING" ? "#6338E5" : isActiveStandby ? "#0052FF" : "#0D1117"}
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {node.primary_metric_value ?? (isActiveStandby ? "ON" : "ARMED")}
                      </text>
                      <text x="10" y={box.h - 10} fontSize="9.5" fill={hasGap ? "#6338E5" : "#5E6672"} fontFamily="Instrument Sans, sans-serif">
                        {hasGap
                          ? `${node.missing_signal_count} telemetry gap`
                          : node.primary_metric_label
                            ? node.primary_metric_label.replace(/^[A-Z0-9-]+ /, "")
                            : isActiveStandby
                              ? "Cutover active"
                              : "Lead/lag reserve"}
                      </text>
                    </>
                  ) : (
                    <>
                      {/* Subtle server-rack louver silhouette on right side */}
                      <g stroke={isFault ? "#D1242F" : node.status === "warning" ? "#B85D00" : "#B8C2CE"} strokeWidth="1" opacity={isFault ? 0.55 : 0.45}>
                        {[28, 34, 40, 46, 52, 58].map((ly) => (
                          <line key={ly} x1={box.w - 30} y1={ly} x2={box.w - 10} y2={ly} />
                        ))}
                      </g>
                      <text x="10" y="20" fontSize="11" fontWeight="600" fill="#0D1117" fontFamily="JetBrains Mono, monospace">
                        {node.id}
                      </text>
                      <text
                        x={box.w - 10}
                        y="19"
                        textAnchor="end"
                        fontSize="8.5"
                        fontWeight="600"
                        fill={meta.text}
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {meta.label}
                      </text>
                      <text
                        x="10"
                        y="49"
                        fontSize="17"
                        fontWeight="500"
                        fill={isFault ? "#D1242F" : "#0D1117"}
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {node.primary_metric_value ?? "—"}
                      </text>
                      <text x="10" y={box.h - 10} fontSize="9.5" fill="#5E6672" fontFamily="Instrument Sans, sans-serif">
                        {node.primary_metric_label?.replace(/^[A-Z0-9-]+ /, "") ?? node.zone}
                      </text>
                    </>
                  )}
                </g>
              );
            })}
          </svg>
        </div>

        {selected && (
          <div className="mt-2 flex items-center justify-between gap-2 border-l-2 border-cobalt bg-paper px-3 py-1.5 text-[12px]">
            <div>
              <span className="font-mono font-semibold text-graphite">{selected.id}</span>
              <span className="mx-2 text-muted">—</span>
              <span className="text-ink2">{selected.reason}</span>
            </div>
            <button
              type="button"
              onClick={() => onSelectEquipment(null)}
              className="shrink-0 font-mono text-[11px] text-cobalt hover:underline"
            >
              clear
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
