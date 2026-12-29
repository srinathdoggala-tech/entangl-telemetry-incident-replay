import { describe, expect, it } from "vitest";
import { formatDelta, formatUtcTime, formatValue } from "./format";

describe("format helpers", () => {
  it("renders MISSING when a telemetry reading is null", () => {
    expect(formatValue(null, "°C")).toBe("MISSING");
    expect(formatValue(27.44, "°C")).toBe("27.4 °C");
    expect(formatValue(98.2, "%")).toBe("98 %");
  });

  it("formats signed deltas and UTC times", () => {
    expect(formatDelta(6.4, "°C")).toBe("+6.4 °C");
    expect(formatDelta(-12, "%")).toBe("-12 %");
    expect(formatUtcTime("2026-10-14T10:10:00Z")).toBe("10:10:00Z");
    expect(formatUtcTime(null)).toBe("—");
  });
});
