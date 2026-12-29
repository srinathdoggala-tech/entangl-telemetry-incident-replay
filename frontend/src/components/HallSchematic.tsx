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

export function HallSchematic({
  dataHall,
  equipment,
  selectedEquipmentId,
  onSelectEquipment,
}: HallSchematicProps) {
  const byId = new Map(equipment.map((e) => [e.id, e]));
  const isHallB = byId.has("CRAC-04");

  const boxes: NodeBox[] = isHallB
    ? [
        { id: "CHW-LOOP-B", x: 18, y: 18, w: 464, h: 48 },
        { id: "CRAC-04", x: 18, y: 98, w: 152, h: 72 },
        { id: "CRAC-03", x: 184, y: 98, w: 146, h: 72 },
        { id: "CRAC-05", x: 344, y: 98, w: 138, h: 72 },
        { id: "RACK-B12", x: 18, y: 204, w: 138, h: 66 },
        { id: "RACK-B13", x: 172, y: 204, w: 138, h: 66 },
        { id: "RACK-B14", x: 326, y: 204, w: 138, h: 66 },
        { id: "UPS-B1", x: 504, y: 108, w: 138, h: 150 },
      ]
    : [
        { id: "CHW-LOOP-A", x: 18, y: 18, w: 464, h: 48 },
        { id: "CRAC-01", x: 48, y: 98, w: 186, h: 72 },
        { id: "CRAC-02", x: 266, y: 98, w: 186, h: 72 },
        { id: "RACK-A04", x: 48, y: 204, w: 186, h: 66 },
        { id: "RACK-A05", x: 266, y: 204, w: 186, h: 66 },
        { id: "UPS-A1", x: 504, y: 108, w: 138, h: 150 },
      ];

  const crac04 = byId.get("CRAC-04");
  const crac05 = byId.get("CRAC-05");
  const crac04Fault = crac04?.status === "fault";
  const crac05Active = crac05?.status === "standby_active";

  const selected = selectedEquipmentId ? byId.get(selectedEquipmentId) : null;

  return (
    <section className="panel overflow-hidden">
      <div className="panel-header flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
        <div>
          <h2 className="text-sm font-semibold text-ink">{dataHall} equipment schematic</h2>
          <p className="text-[11px] text-steel">
            Dependency chain from chilled-water plant to cold-aisle racks. Click a unit to filter signals.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-steel">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-coolant" /> Nominal
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-ochre" /> Warning
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-crimson" /> Fault
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-gap" /> Gap
          </span>
        </div>
      </div>

      <div className="bg-[#FAFBFD] p-3">
        <svg
          viewBox="0 0 660 286"
          className="h-auto w-full select-none"
          role="img"
          aria-label={`${dataHall} cooling and rack dependency schematic`}
        >
          {/* Hydronic & airflow piping */}
          {isHallB ? (
            <g fill="none" strokeWidth="2.5">
              {/* CHW -> CRAC units */}
              <path
                d="M94 66 V98"
                stroke={crac04Fault ? "#C81E1E" : "#0E7C66"}
                className={crac04Fault ? "" : "pipe-flowing"}
              />
              <path d="M257 66 V98" stroke="#0E7C66" className="pipe-flowing" />
              <path
                d="M413 66 V98"
                stroke={crac05Active ? "#0B5FFF" : "#B8C4D0"}
                className={crac05Active ? "pipe-flowing" : ""}
              />
              {/* CRAC-04 -> Racks (broken red when tripped) */}
              <path
                d="M87 170 V204"
                stroke={crac04Fault ? "#C81E1E" : "#0E7C66"}
                strokeDasharray={crac04Fault ? "4 4" : undefined}
                className={crac04Fault ? "" : "pipe-flowing"}
              />
              <path
                d="M126 170 C126 188, 240 182, 240 204"
                stroke={crac04Fault ? "#D89A9A" : "#0E7C66"}
                strokeDasharray={crac04Fault ? "4 4" : undefined}
                opacity={crac04Fault ? 0.65 : 1}
              />
              {/* CRAC-03 compensating -> B13/B14 */}
              <path d="M257 170 V184 H395 V204" stroke="#B45309" strokeWidth="1.75" className="pipe-flowing" />
              {/* Standby CRAC-05 cutover airflow -> B12/B13 */}
              {crac05Active && (
                <path
                  d="M413 170 V192 H96 V204"
                  stroke="#0B5FFF"
                  strokeWidth="2"
                  className="pipe-flowing"
                />
              )}
              {/* Control isolation dashed divider for UPS-B1 */}
              <line x1="493" y1="24" x2="493" y2="268" stroke="#D8DFE6" strokeWidth="1" strokeDasharray="3 3" />
              <path d="M464 237 H504" stroke="#94A3B8" strokeWidth="1.5" strokeDasharray="3 3" />
            </g>
          ) : (
            <g fill="none" strokeWidth="2.5">
              <path d="M141 66 V98" stroke="#0E7C66" className="pipe-flowing" />
              <path d="M359 66 V98" stroke="#0E7C66" className="pipe-flowing" />
              <path d="M141 170 V204" stroke="#0E7C66" className="pipe-flowing" />
              <path d="M359 170 V204" stroke="#0E7C66" className="pipe-flowing" />
              <line x1="484" y1="24" x2="484" y2="268" stroke="#D8DFE6" strokeWidth="1" strokeDasharray="3 3" />
              <path d="M452 237 H504" stroke="#94A3B8" strokeWidth="1.5" strokeDasharray="3 3" />
            </g>
          )}

          {/* Control lane caption */}
          <text
            x="573"
            y="95"
            textAnchor="middle"
            fontSize="10"
            fontWeight="600"
            fill="#516070"
            fontFamily="IBM Plex Sans, sans-serif"
          >
            Power control check
          </text>

          {/* Equipment nodes */}
          {boxes.map((box) => {
            const node = byId.get(box.id);
            if (!node) return null;
            const meta = equipmentStatusMeta(node.status);
            const isSelected = selectedEquipmentId === node.id;
            const hasGap = node.missing_signal_count > 0;
            const strokeColor = isSelected ? "#0B5FFF" : hasGap && node.status !== "fault" ? "#6D28D9" : meta.stroke;

            return (
              <g
                key={node.id}
                transform={`translate(${box.x}, ${box.y})`}
                onClick={() => onSelectEquipment(isSelected ? null : node.id)}
                className="cursor-pointer"
                role="button"
                tabIndex={0}
                aria-label={`${node.id}: ${meta.label}, ${node.primary_metric_value ?? "no reading"}`}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectEquipment(isSelected ? null : node.id);
                  }
                }}
              >
                <rect
                  width={box.w}
                  height={box.h}
                  rx="5"
                  fill={meta.fill}
                  stroke={strokeColor}
                  strokeWidth={isSelected ? 2.5 : hasGap ? 1.8 : 1.5}
                  strokeDasharray={hasGap ? "5 3" : undefined}
                />
                {node.role === "chw_loop" ? (
                  <>
                    <text
                      x="12"
                      y="21"
                      fontSize="12"
                      fontWeight="600"
                      fill="#101820"
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      {node.id}
                    </text>
                    <text x="12" y="37" fontSize="10.5" fill="#516070" fontFamily="IBM Plex Sans, sans-serif">
                      {node.name}
                    </text>
                    <text
                      x={box.w - 12}
                      y="28"
                      textAnchor="end"
                      fontSize="13"
                      fontWeight="600"
                      fill={hasGap ? "#6D28D9" : "#101820"}
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      {node.primary_metric_value ?? "—"}
                    </text>
                  </>
                ) : node.role === "power" ? (
                  <>
                    <text
                      x="12"
                      y="24"
                      fontSize="11.5"
                      fontWeight="600"
                      fill="#101820"
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      {node.id}
                    </text>
                    <text x="12" y="42" fontSize="10" fill="#516070" fontFamily="IBM Plex Sans, sans-serif">
                      Electrical bus
                    </text>
                    <text
                      x="12"
                      y="86"
                      fontSize="18"
                      fontWeight="600"
                      fill="#0E7C66"
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      {node.primary_metric_value ?? "—"}
                    </text>
                    <text x="12" y="106" fontSize="10" fill="#516070" fontFamily="IBM Plex Sans, sans-serif">
                      Steady load rules out
                    </text>
                    <text x="12" y="120" fontSize="10" fill="#516070" fontFamily="IBM Plex Sans, sans-serif">
                      power-side fault
                    </text>
                    <rect x="12" y="129" width="60" height="14" rx="2" fill="#ECFDF5" />
                    <text x="42" y="139" textAnchor="middle" fontSize="9" fontWeight="600" fill="#0E7C66" fontFamily="IBM Plex Mono, monospace">
                      {meta.label}
                    </text>
                  </>
                ) : (
                  <>
                    <text
                      x="10"
                      y="19"
                      fontSize="11.5"
                      fontWeight="600"
                      fill="#101820"
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      {node.id}
                    </text>
                    <text
                      x={box.w - 10}
                      y="18"
                      textAnchor="end"
                      fontSize="8.5"
                      fontWeight="600"
                      fill={hasGap && node.status !== "fault" ? "#6D28D9" : meta.stroke}
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      {meta.label}
                    </text>
                    <text
                      x="10"
                      y="43"
                      fontSize="16"
                      fontWeight="600"
                      fill={
                        node.primary_metric_value === "MISSING"
                          ? "#6D28D9"
                          : node.status === "standby_active"
                            ? "#0B5FFF"
                            : "#101820"
                      }
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      {node.primary_metric_value ??
                        (node.status === "standby_active" ? "ON" : "ARMED")}
                    </text>
                    <text
                      x="10"
                      y={box.h - 9}
                      fontSize="9.5"
                      fill={hasGap ? "#6D28D9" : "#516070"}
                      fontFamily="IBM Plex Sans, sans-serif"
                    >
                      {hasGap
                        ? `${node.missing_signal_count} signal gap(s)`
                        : node.primary_metric_label
                          ? node.primary_metric_label.replace(/^[A-Z0-9-]+ /, "")
                          : node.status === "standby_active"
                            ? "Standby cutover active"
                            : "Reserve · ready"}
                    </text>
                  </>
                )}
              </g>
            );
          })}
        </svg>

        {selected && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded border border-blue-200 bg-blue-50/70 px-3 py-1.5 text-xs">
            <div>
              <span className="font-mono font-semibold text-ink">{selected.id}</span>
              <span className="mx-1.5 text-steel">—</span>
              <span className="text-ink">{selected.reason}</span>
            </div>
            <button
              type="button"
              onClick={() => onSelectEquipment(null)}
              className="font-medium text-cobalt hover:underline"
            >
              Clear filter
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
