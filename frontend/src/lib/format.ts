import type { EquipmentStatus, Severity, SignalQuality } from "../api/types";

export function formatUtcTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().slice(11, 19) + "Z";
}

export function formatUtcShort(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().slice(11, 16);
}

export function formatValue(value: number | null | undefined, unit: string): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "MISSING";
  if (unit === "%" || unit === "RPM" || unit === "kPa") return `${Math.round(value)} ${unit}`;
  return `${value.toFixed(1)}${unit ? ` ${unit}` : ""}`;
}

export function formatDelta(delta: number | null | undefined, unit: string): string {
  if (delta === null || delta === undefined || Number.isNaN(delta)) return "—";
  if (Math.abs(delta) < 0.05) return `0.0 ${unit}`.trim();
  const sign = delta > 0 ? "+" : "";
  const formatted = unit === "%" ? Math.round(delta).toString() : delta.toFixed(1);
  return `${sign}${formatted}${unit ? ` ${unit}` : ""}`;
}

export function severityClasses(severity: Severity): {
  badge: string;
  dot: string;
  text: string;
} {
  switch (severity) {
    case "critical":
      return {
        badge: "bg-red-50 text-crimson border-red-200",
        dot: "bg-crimson",
        text: "text-crimson",
      };
    case "warning":
      return {
        badge: "bg-amber-50 text-ochre border-amber-200",
        dot: "bg-ochre",
        text: "text-ochre",
      };
    default:
      return {
        badge: "bg-emerald-50 text-coolant border-emerald-200",
        dot: "bg-coolant",
        text: "text-coolant",
      };
  }
}

export function equipmentStatusMeta(status: EquipmentStatus): {
  label: string;
  stroke: string;
  fill: string;
  badge: string;
} {
  switch (status) {
    case "fault":
      return {
        label: "FAULT",
        stroke: "#C81E1E",
        fill: "#FEF2F2",
        badge: "bg-red-50 text-crimson border-red-200",
      };
    case "warning":
      return {
        label: "WARNING",
        stroke: "#B45309",
        fill: "#FFFBEB",
        badge: "bg-amber-50 text-ochre border-amber-200",
      };
    case "degraded_blind":
      return {
        label: "NO SIGNAL",
        stroke: "#6D28D9",
        fill: "#F5F3FF",
        badge: "bg-violet-50 text-gap border-violet-200",
      };
    case "compensating":
      return {
        label: "COMPENSATING",
        stroke: "#B45309",
        fill: "#FFFDF5",
        badge: "bg-amber-50 text-ochre border-amber-200",
      };
    case "standby_active":
      return {
        label: "ACTIVE",
        stroke: "#0B5FFF",
        fill: "#EFF6FF",
        badge: "bg-blue-50 text-cobalt border-blue-200",
      };
    default:
      return {
        label: "NOMINAL",
        stroke: "#0E7C66",
        fill: "#FFFFFF",
        badge: "bg-emerald-50 text-coolant border-emerald-200",
      };
  }
}

export function qualityLabel(quality: SignalQuality): { text: string; className: string } {
  switch (quality) {
    case "missing":
      return { text: "missing", className: "bg-violet-50 text-gap border-violet-200" };
    case "fault_injected":
      return { text: "injected gap", className: "bg-violet-100 text-gap border-violet-300" };
    case "out_of_order":
      return { text: "reordered", className: "bg-blue-50 text-cobalt border-blue-200" };
    case "stale":
      return { text: "stale", className: "bg-amber-50 text-ochre border-amber-200" };
    default:
      return { text: "good", className: "bg-emerald-50 text-coolant border-emerald-200" };
  }
}
