import type { SignalSeriesPoint } from "../api/types";

export interface GapSpan {
  startIdx: number;
  endIdx: number;
}

export interface SeriesSegments {
  paths: string[];
  gaps: GapSpan[];
}

/**
 * Build disjoint SVG polyline paths that explicitly break across missing/null points.
 * Never interpolates across sensor dropouts so operators cannot misread blind spots.
 */
export function buildSegmentedPaths(
  points: SignalSeriesPoint[],
  xForIndex: (idx: number) => number,
  yForValue: (val: number) => number,
): SeriesSegments {
  const paths: string[] = [];
  const gaps: GapSpan[] = [];
  let current: string[] = [];
  let gapStart: number | null = null;

  points.forEach((pt, idx) => {
    const isMissing =
      pt.value === null || pt.quality === "missing" || pt.quality === "fault_injected";

    if (isMissing) {
      if (current.length > 0) {
        paths.push(current.join(" "));
        current = [];
      }
      if (gapStart === null) gapStart = idx;
      return;
    }

    if (gapStart !== null) {
      gaps.push({ startIdx: gapStart, endIdx: idx - 1 });
      gapStart = null;
    }

    const cmd = current.length === 0 ? "M" : "L";
    current.push(`${cmd} ${xForIndex(idx).toFixed(1)} ${yForValue(pt.value as number).toFixed(1)}`);
  });

  if (current.length > 0) paths.push(current.join(" "));
  if (gapStart !== null) gaps.push({ startIdx: gapStart, endIdx: points.length - 1 });

  return { paths, gaps };
}

/** Return the index of the timestamp closest to the given target ISO string. */
export function findNearestTimestampIndex(timestamps: string[], targetIso: string): number {
  if (timestamps.length === 0) return 0;
  const target = Date.parse(targetIso);
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < timestamps.length; i += 1) {
    const dist = Math.abs(Date.parse(timestamps[i]) - target);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/** Linear scaler clamped to bounds for predictable SVG coordinates. */
export function makeLinearScale(domainMin: number, domainMax: number, rangeMin: number, rangeMax: number) {
  const span = domainMax - domainMin || 1;
  return (value: number): number => {
    const t = (value - domainMin) / span;
    return rangeMin + t * (rangeMax - rangeMin);
  };
}
