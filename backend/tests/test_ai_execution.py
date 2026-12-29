"""Pytest coverage for AI tool execution timeouts, fallbacks, citations, and temporal isolation."""

from datetime import UTC, datetime

import pytest

from app.models import EvidenceItem
from app.services.ai_summary import generate_ai_summary, verify_citations
from app.services.ordering import order_events
from app.services.scenario_loader import get_scenario_file
from app.services.telemetry import build_point_in_time_snapshot


@pytest.mark.asyncio
async def test_simulated_provider_timeout_triggers_deterministic_fallback():
    scenario, _ = get_scenario_file("crac04-cooling-failure")
    signal_defs = {s.key: s for s in scenario.signals}
    ordered = order_events(scenario.events, signal_defs)
    cursor = datetime(2026, 10, 14, 10, 6, 30, tzinfo=UTC)

    snap = build_point_in_time_snapshot(scenario, ordered.events, cursor)
    summary = await generate_ai_summary(
        scenario, snap, exclude_signals=set(), ai_mode="simulate_timeout", timeout_ms=250
    )

    assert summary.execution.requested_mode == "simulate_timeout"
    assert summary.execution.effective_mode == "deterministic_grounded"
    assert summary.execution.fallback_triggered is True
    assert summary.execution.fallback_kind == "provider_timeout"
    assert summary.execution.total_duration_ms >= 100
    assert any(step.status == "timeout" for step in summary.execution.steps)
    assert summary.fallback_banner is not None
    assert "timeout" in summary.fallback_banner.lower()


@pytest.mark.asyncio
async def test_live_llm_without_api_key_falls_back_gracefully(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    scenario, _ = get_scenario_file("crac04-cooling-failure")
    signal_defs = {s.key: s for s in scenario.signals}
    ordered = order_events(scenario.events, signal_defs)
    cursor = datetime(2026, 10, 14, 10, 6, 30, tzinfo=UTC)

    snap = build_point_in_time_snapshot(scenario, ordered.events, cursor)
    summary = await generate_ai_summary(scenario, snap, exclude_signals=set(), ai_mode="live_llm")

    assert summary.execution.effective_mode == "deterministic_grounded"
    assert summary.execution.fallback_triggered is True
    assert summary.execution.fallback_kind == "no_api_key"
    assert summary.execution.citation_check_passed is True


def test_citation_verifier_catches_tampered_value():
    scenario, _ = get_scenario_file("crac04-cooling-failure")
    signal_defs = {s.key: s for s in scenario.signals}
    ordered = order_events(scenario.events, signal_defs)
    cursor = datetime(2026, 10, 14, 10, 10, 0, tzinfo=UTC)
    snap = build_point_in_time_snapshot(scenario, ordered.events, cursor)

    real_ev = next(e for e in snap.visible_events if e.signal_key == "rack_b12.inlet_temp_c")
    tampered = EvidenceItem(
        id="E1",
        event_id=real_ev.event_id,
        ts=real_ev.event_ts,
        equipment_id=real_ev.equipment_id,
        signal_key=real_ev.signal_key,
        label="Tampered reading",
        value=999.9,  # hallucinated value!
        unit="°C",
        threshold_note="fake",
        severity="critical",
        verified=True,
    )

    checked, passed, total = verify_citations([tampered], snap)
    assert total == 1
    assert passed == 0
    assert checked[0].verified is False


@pytest.mark.asyncio
async def test_live_llm_error_falls_back_gracefully(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("GEMINI_API_KEY", "fake-key-for-error-test")

    async def _boom(*args, **kwargs):
        raise ValueError("malformed JSON from provider")

    monkeypatch.setattr("app.services.ai_summary._call_live_gemini", _boom)

    scenario, _ = get_scenario_file("crac04-cooling-failure")
    signal_defs = {s.key: s for s in scenario.signals}
    ordered = order_events(scenario.events, signal_defs)
    cursor = datetime(2026, 10, 14, 10, 6, 30, tzinfo=UTC)

    snap = build_point_in_time_snapshot(scenario, ordered.events, cursor)
    summary = await generate_ai_summary(scenario, snap, exclude_signals=set(), ai_mode="live_llm")

    assert summary.execution.effective_mode == "deterministic_grounded"
    assert summary.execution.fallback_triggered is True
    assert summary.execution.fallback_kind == "provider_error"
    assert "ValueError" in (summary.execution.fallback_reason or "")
    assert summary.execution.citation_check_passed is True


@pytest.mark.asyncio
async def test_no_future_data_leakage_at_baseline_cursor():
    scenario, _ = get_scenario_file("crac04-cooling-failure")
    signal_defs = {s.key: s for s in scenario.signals}
    ordered = order_events(scenario.events, signal_defs)
    baseline_cursor = datetime(2026, 10, 14, 10, 2, 0, tzinfo=UTC)

    snap = build_point_in_time_snapshot(scenario, ordered.events, baseline_cursor)
    summary = await generate_ai_summary(scenario, snap, exclude_signals=set())

    assert snap.overall_status == "nominal"
    assert snap.future_events_hidden > 300
    assert summary.missing_signals == []
    assert all(e.ts <= baseline_cursor for e in summary.evidence)
    assert "trip" not in summary.headline.lower()
    assert "excursion" not in summary.headline.lower()
