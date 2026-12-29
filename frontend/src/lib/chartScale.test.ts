import { describe, expect, it } from "vitest";
import type { SignalSeriesPoint } from "../api/types";
import { buildSegmentedPaths, findNearestTimestampIndex } from "./chartScale";

describe("chartScale", () => {
  it("splits SVG path segments across missing points without interpolating", () => {
    const points: SignalSeriesPoint[] = [
      { ts: "2026-10-14T10:00:00Z", value: 28.0, quality: "good", severity: "nominal", event_id: "1" },
      { ts: "2026-10-14T10:00:30Z", value: 29.0, quality: "good", severity: "nominal", event_id: "2" },
      { ts: "2026-10-14T10:01:00Z", value: null, quality: "missing", severity: "nominal", event_id: "3" },
      { ts: "2026-10-14T10:01:30Z", value: null, quality: "missing", severity: "nominal", event_id: "4" },
      { ts: "2026-10-14T10:02:00Z", value: 33.5, quality: "good", severity: "warning", event_id: "5" },
    ];

    const res = buildSegmentedPaths(
      points,
      (i) => i * 10,
      (v) => v,
    );

    expect(res.paths).toHaveLength(2);
    expect(res.paths[0]).toBe("M 0.0 28.0 L 10.0 29.0");
    expect(res.paths[1]).toBe("M 40.0 33.5");
    expect(res.gaps).toEqual([{ startIdx: 2, endIdx: 3 }]);
  });

  it("finds nearest timestamp index cleanly", () => {
    const ts = [
      "2026-10-14T10:00:00Z",
      "2026-10-14T10:00:30Z",
      "2026-10-14T10:01:00Z",
    ];
    expect(findNearestTimestampIndex(ts, "2026-10-14T10:00:25Z")).toBe(1);
    expect(findNearestTimestampIndex(ts, "2026-10-14T10:05:00Z")).toBe(2);
  });
});
