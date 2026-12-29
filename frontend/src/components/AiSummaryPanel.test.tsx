// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AiSummaryResult } from "../api/types";
import { AiSummaryPanel } from "./AiSummaryPanel";

afterEach(() => {
  cleanup();
});

const SAMPLE_SUMMARY: AiSummaryResult = {
  headline: "CRAC-04 cooling trip driving Hall B thermal excursion",
  narrative:
    "CRAC-04 blower speed dropped to 0% [E1]. Return air telemetry is unavailable [E2].",
  root_cause_hypothesis: "Cascading valve restriction preceded overload trip.",
  confidence: "medium",
  confidence_score: 74,
  affected_equipment: ["CRAC-04", "RACK-B12"],
  missing_signals: ["crac04.return_air_temp_c"],
  fallback_banner:
    "Missing-signal fallback active: CRAC-04 return air temp unavailable.",
  evidence: [
    {
      id: "E1",
      event_id: "hb-20-fan",
      ts: "2026-10-14T10:10:00Z",
      equipment_id: "CRAC-04",
      signal_key: "crac04.fan_speed_pct",
      event_type: "metric",
      label: "CRAC-04 blower speed",
      value: 0,
      unit: "%",
      threshold_note: "Below critical low (10 %)",
      severity: "critical",
      verified: true,
    },
    {
      id: "E2",
      event_id: "hb-20-ret",
      ts: "2026-10-14T10:10:00Z",
      equipment_id: "CRAC-04",
      signal_key: "crac04.return_air_temp_c",
      event_type: "metric",
      label: "CRAC-04 return air temp",
      value: null,
      unit: "°C",
      threshold_note: "Signal missing",
      severity: "nominal",
      verified: true,
    },
  ],
  safe_next_check: {
    title: "Verify CRAC-04 trip state locally",
    safety_classification: "READ-ONLY · NO ACTUATION",
    requires_onsite: true,
    target_points: ["BMS.HB.CRAC04.OL_TRIP"],
    steps: ["Check overload breaker window visually without resetting."],
    expected_healthy: "Standby holding rack inlets below 27°C.",
    do_not_do: "Do NOT remotely reset the overload breaker.",
    escalation_trigger: "Escalate if inlet remains >= 35°C.",
  },
  execution: {
    requested_mode: "simulate_hallucination",
    effective_mode: "deterministic_grounded",
    provider: "rule-engine:cooling_unit_trip (guardrail)",
    timeout_budget_ms: 800,
    total_duration_ms: 1.4,
    fallback_triggered: true,
    fallback_kind: "citation_verification_failed",
    fallback_reason: "Prose claim 41.2°C conflicts with [E1]",
    citation_check_passed: false,
    citations_verified: 2,
    citations_total: 2,
    snapshot_hash: "abc123def456",
    simulated_data: true,
    steps: [
      {
        step: "verify_citations",
        status: "fallback",
        duration_ms: 0.35,
        detail: "Rejected draft (1 prose issue(s)) -> fallback",
      },
    ],
  },
};

describe("AiSummaryPanel", () => {
  it("renders fallback banner, read-only guardrail, and missing reading honestly", () => {
    render(
      <AiSummaryPanel
        summary={SAMPLE_SUMMARY}
        onJumpToEvidence={vi.fn()}
        highlightedEventId={null}
      />,
    );

    expect(screen.getByRole("status")).toHaveTextContent(/Missing-signal fallback active/i);
    expect(screen.getByText(/READ-ONLY · NO ACTUATION/i)).toBeInTheDocument();
    expect(screen.getByText("MISSING")).toBeInTheDocument();
    expect(screen.getByText(/Do not remotely reset/i)).toBeInTheDocument();
  });

  it("jumps to the exact evidence item when an inline citation chip is clicked", async () => {
    const user = userEvent.setup();
    const onJump = vi.fn();

    render(
      <AiSummaryPanel
        summary={SAMPLE_SUMMARY}
        onJumpToEvidence={onJump}
        highlightedEventId={null}
      />,
    );

    const inlineCite = screen.getAllByRole("button", { name: /^E2/i })[0];
    await user.click(inlineCite);

    expect(onJump).toHaveBeenCalledTimes(1);
    expect(onJump).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "E2",
        event_id: "hb-20-ret",
        value: null,
      }),
    );
  });

  it("expands the execution trace and displays fallback diagnostics", async () => {
    const user = userEvent.setup();

    render(
      <AiSummaryPanel
        summary={SAMPLE_SUMMARY}
        onJumpToEvidence={vi.fn()}
        highlightedEventId={null}
      />,
    );

    await user.click(screen.getByRole("button", { name: /Inspect trace/i }));

    expect(screen.getByText(/Prose claim 41\.2°C conflicts with \[E1\]/i)).toBeInTheDocument();
    expect(screen.getByText("verify_citations")).toBeInTheDocument();
    expect(screen.getByText(/hash abc123def456/i)).toBeInTheDocument();
  });
});
