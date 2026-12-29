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
  hex: string;
} {
  switch (severity) {
    case "critical":
      return {
        badge: "text-crit",
        dot: "bg-crit",
        text: "text-crit",
        hex: "#D1242F",
      };
    case "warning":
      return {
        badge: "text-warn",
        dot: "bg-warn",
        text: "text-warn",
        hex: "#B85D00",
      };
    default:
      return {
        badge: "text-ok",
        dot: "bg-ok",
        text: "text-ok",
        hex: "#0A7B5C",
      };
  }
}

export function equipmentStatusMeta(status: EquipmentStatus): {
  label: string;
  stroke: string;
  fill: string;
  text: string;
} {
  switch (status) {
    case "fault":
      return { label: "FAULT", stroke: "#D1242F", fill: "#FFFFFF", text: "#D1242F" };
    case "warning":
      return { label: "WARN", stroke: "#B85D00", fill: "#FFFFFF", text: "#B85D00" };
    case "degraded_blind":
      return { label: "BLIND", stroke: "#6338E5", fill: "#FFFFFF", text: "#6338E5" };
    case "compensating":
      return { label: "LOAD+", stroke: "#B85D00", fill: "#FFFFFF", text: "#B85D00" };
    case "standby_active":
      return { label: "ACTIVE", stroke: "#0052FF", fill: "#F6F9FF", text: "#0052FF" };
    default:
      return { label: "OK", stroke: "#0A7B5C", fill: "#FFFFFF", text: "#0A7B5C" };
  }
}

export function qualityLabel(quality: SignalQuality): { text: string; className: string; dot: string } {
  switch (quality) {
    case "missing":
      return { text: "missing", className: "text-gap font-medium", dot: "bg-gap" };
    case "fault_injected":
      return { text: "injected gap", className: "text-gap font-medium", dot: "bg-gap" };
    case "out_of_order":
      return { text: "reordered", className: "text-cobalt font-medium", dot: "bg-cobalt" };
    case "stale":
      return { text: "stale", className: "text-warn font-medium", dot: "bg-warn" };
    default:
      return { text: "good", className: "text-muted", dot: "bg-ok" };
  }
}
