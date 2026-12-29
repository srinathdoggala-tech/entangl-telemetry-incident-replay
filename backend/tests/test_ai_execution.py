"""Pytest coverage for AI tool execution, live-LLM hallucination harness & temporal isolation."""

import json
from datetime import UTC, datetime

import httpx
import pytest

from app.models import EvidenceItem
from app.services.ai_summary import generate_ai_summary
from app.services.claim_verifier import verify_citations, verify_narrative_claims
from app.services.ordering import order_events
from app.services.scenario_loader import get_scenario_file
from app.services.telemetry import build_point_in_time_snapshot


def _mock_gemini_transport(payload: dict[str, str], status_code: int = 200) -> httpx.MockTransport:
    def handler(request: httpx.Request) -> httpx.Response:
        if status_code != 200:
            return httpx.Response(status_code, json={"error": "upstream failure"})
        return httpx.Response(
            200,
            json={
                "candidates": [
                    {"content": {"parts": [{"text": json.dumps(payload)}]}}
                ]
            },
        )

    return httpx.MockTransport(handler)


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
async def test_simulate_hallucination_mode_intercepted_by_claim_verifier():
    scenario, _ = get_scenario_file("crac04-cooling-failure")
    signal_defs = {s.key: s for s in scenario.signals}
    ordered = order_events(scenario.events, signal_defs)
    cursor = datetime(2026, 10, 14, 10, 10, 0, tzinfo=UTC)

    snap = build_point_in_time_snapshot(scenario, ordered.events, cursor)
    summary = await generate_ai_summary(
        scenario, snap, exclude_signals=set(), ai_mode="simulate_hallucination"
    )

    assert summary.execution.effective_mode == "deterministic_grounded"
    assert summary.execution.fallback_triggered is True
    assert summary.execution.fallback_kind == "citation_verification_failed"
    assert "Claim verifier rejected" in (summary.execution.fallback_reason or "")
    # Rejected draft never leaks into the rendered headline/narrative.
    assert "Reset the breaker" not in summary.narrative
    assert "[E99]" not in summary.root_cause_hypothesis


@pytest.mark.asyncio
async def test_live_llm_valid_grounded_response_accepted(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    scenario, _ = get_scenario_file("crac04-cooling-failure")
    signal_defs = {s.key: s for s in scenario.signals}
    ordered = order_events(scenario.events, signal_defs)
    cursor = datetime(2026, 10, 14, 10, 6, 30, tzinfo=UTC)
    snap = build_point_in_time_snapshot(scenario, ordered.events, cursor)

    # E1 is valve feedback 41% at 10:06:30Z.
    transport = _mock_gemini_transport(
        {
            "headline": "Valve feedback stalled at 41%",
            "narrative": "CHW valve feedback stayed near 41% [E1]; do not override the valve.",
            "root_cause_hypothesis": "Actuator sticking suspected based on [E1].",
        }
    )
    summary = await generate_ai_summary(
        scenario, snap, exclude_signals=set(), ai_mode="live_llm", llm_transport=transport
    )

    assert summary.execution.effective_mode == "live_llm"
    assert summary.execution.citation_check_passed is True
    assert summary.headline == "Valve feedback stalled at 41%"


@pytest.mark.asyncio
async def test_live_llm_prose_number_hallucination_rejected(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    scenario, _ = get_scenario_file("crac04-cooling-failure")
    signal_defs = {s.key: s for s in scenario.signals}
    ordered = order_events(scenario.events, signal_defs)
    cursor = datetime(2026, 10, 14, 10, 10, 0, tzinfo=UTC)
    snap = build_point_in_time_snapshot(scenario, ordered.events, cursor)

    # Actual fan speed [E2] is 0%, supply [E3] is 26.9°C — model invents 41.2°C next to [E3].
    transport = _mock_gemini_transport(
        {
            "headline": "Hallucinated reading",
            "narrative": "CRAC-04 supply air spiked to 41.2°C [E3].",
            "root_cause_hypothesis": "Unknown.",
        }
    )
    summary = await generate_ai_summary(
        scenario, snap, exclude_signals=set(), ai_mode="live_llm", llm_transport=transport
    )

    assert summary.execution.effective_mode == "deterministic_grounded"
    assert summary.execution.fallback_kind == "citation_verification_failed"
    assert "41.2" in (summary.execution.fallback_reason or "")
    assert "41.2" not in summary.narrative


@pytest.mark.asyncio
async def test_live_llm_http_error_falls_back_gracefully(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    scenario, _ = get_scenario_file("crac04-cooling-failure")
    signal_defs = {s.key: s for s in scenario.signals}
    ordered = order_events(scenario.events, signal_defs)
    cursor = datetime(2026, 10, 14, 10, 6, 30, tzinfo=UTC)
    snap = build_point_in_time_snapshot(scenario, ordered.events, cursor)

    transport = _mock_gemini_transport({}, status_code=503)
    summary = await generate_ai_summary(
        scenario, snap, exclude_signals=set(), ai_mode="live_llm", llm_transport=transport
    )

    assert summary.execution.effective_mode == "deterministic_grounded"
    assert summary.execution.fallback_triggered is True
    assert summary.execution.fallback_kind == "provider_error"
    assert summary.execution.citation_check_passed is True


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


def test_prose_verifier_allows_negated_safety_and_catches_unsafe_directive():
    ev = [
        EvidenceItem(
            id="E1",
            event_id="x",
            ts=datetime(2026, 10, 14, 10, 10, 0, tzinfo=UTC),
            equipment_id="RACK-B12",
            signal_key="rack_b12.inlet_temp_c",
            label="Inlet",
            value=29.3,
            unit="°C",
            threshold_note="warn",
            severity="warning",
            verified=True,
        )
    ]
    safe_issues = verify_narrative_claims(
        "Rack hit 29.3°C [E1]. Do not reset the breaker remotely.",
        ev,
    )
    assert safe_issues == []

    unsafe_issues = verify_narrative_claims(
        "Rack hit 29.3°C [E1]. Reset the breaker remotely now. See [E99].",
        ev,
    )
    assert any("Unsafe actuation" in m for m in unsafe_issues)
    assert any("Dangling citation [E99]" in m for m in unsafe_issues)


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
        value=999.9,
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
