"""Pytest coverage for missing-signal detection and conservative fallback summaries."""

from datetime import UTC, datetime

import pytest

from app.services.ai_summary import generate_ai_summary
from app.services.ordering import order_events
from app.services.scenario_loader import get_scenario_file
from app.services.telemetry import build_point_in_time_snapshot


@pytest.mark.asyncio
async def test_missing_return_air_sensor_triggers_fallback_in_flagship_scenario():
    scenario, _ = get_scenario_file("crac04-cooling-failure")
    signal_defs = {s.key: s for s in scenario.signals}
    ordered = order_events(scenario.events, signal_defs)
    cursor = datetime(2026, 10, 14, 10, 10, 0, tzinfo=UTC)

    snap = build_point_in_time_snapshot(scenario, ordered.events, cursor)
    summary = await generate_ai_summary(scenario, snap, exclude_signals=set())

    assert "crac04.return_air_temp_c" in summary.missing_signals
    assert summary.execution.fallback_triggered is True
    assert summary.execution.fallback_kind == "missing_signal"
    assert summary.fallback_banner is not None
    assert "Missing-signal fallback" in summary.fallback_banner
    assert summary.confidence_score < 90

    ret_snap = next(s for s in snap.signal_snapshots if s.key == "crac04.return_air_temp_c")
    assert ret_snap.latest_value is None
    assert ret_snap.quality == "missing"
    # Preserves last good value separately without overwriting latest_value.
    assert ret_snap.last_good_value is not None
    assert ret_snap.last_good_value > 30.0
    assert summary.safe_next_check.safety_classification == "READ-ONLY · NO ACTUATION"


@pytest.mark.asyncio
async def test_dual_missing_signals_downgrades_to_low_confidence_no_hallucination():
    scenario, _ = get_scenario_file("missing-signal-degraded")
    signal_defs = {s.key: s for s in scenario.signals}
    ordered = order_events(scenario.events, signal_defs)
    cursor = datetime(2026, 10, 14, 14, 7, 0, tzinfo=UTC)

    snap = build_point_in_time_snapshot(scenario, ordered.events, cursor)
    summary = await generate_ai_summary(scenario, snap, exclude_signals=set())

    assert set(summary.missing_signals) >= {"crac04.return_air_temp_c", "chw_loop_b.flow_lpm"}
    assert summary.confidence == "low"
    assert summary.execution.fallback_triggered is True
    assert summary.execution.fallback_kind == "missing_signal"
    assert "no missing values are imputed" in summary.narrative.lower()
    assert summary.execution.citation_check_passed is True
    assert "do not" in summary.safe_next_check.do_not_do.lower()


@pytest.mark.asyncio
async def test_fault_injected_signal_exclusion_forces_fallback_even_on_healthy_control():
    scenario, _ = get_scenario_file("hall-a-healthy-control")
    signal_defs = {s.key: s for s in scenario.signals}
    excluded = {"chw_loop_a.flow_lpm"}
    ordered = order_events(scenario.events, signal_defs, exclude_signals=excluded)
    cursor = datetime(2026, 10, 14, 8, 3, 0, tzinfo=UTC)

    snap = build_point_in_time_snapshot(scenario, ordered.events, cursor, exclude_signals=excluded)
    summary = await generate_ai_summary(scenario, snap, exclude_signals=excluded)

    assert snap.overall_status == "warning"
    assert snap.status_label == "Degraded observability"
    assert "chw_loop_a.flow_lpm" in summary.missing_signals
    assert summary.execution.fallback_triggered is True
    assert summary.execution.fallback_kind == "missing_signal"
    injected = next(s for s in snap.signal_snapshots if s.key == "chw_loop_a.flow_lpm")
    assert injected.quality == "fault_injected"
    assert injected.latest_value is None
