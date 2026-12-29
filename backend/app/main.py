"""FastAPI application entrypoint for Entangl Telemetry Incident Replay."""

from __future__ import annotations

import os
from datetime import datetime
from typing import Annotated

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware

from app.models import (
    AnalysisResponse,
    AnalyzeRequest,
    CustomAnalyzeRequest,
    ExportResponse,
    FallbackComparison,
    ScenarioDetail,
    ScenarioFile,
    ScenarioSummary,
)
from app.services.ai_summary import generate_ai_summary
from app.services.exporter import build_export_brief
from app.services.ordering import order_events
from app.services.scenario_loader import (
    ScenarioNotFoundError,
    build_scenario_detail,
    build_scenario_detail_from_file,
    get_scenario_file,
    list_scenarios,
)
from app.services.telemetry import build_point_in_time_snapshot

MAX_CUSTOM_EVENTS = 2000

app = FastAPI(
    title="Entangl Telemetry Incident Replay API",
    version="1.0.0",
    description=(
        "Local-JSON synthetic data center telemetry replay API with deterministic event "
        "ordering, missing-signal fallbacks, and evidence-grounded AI summaries."
    ),
)

_raw_origins = os.getenv(
    "CORS_ORIGINS",
    "http://localhost:5173,http://127.0.0.1:5173",
)
_origins = [o.strip() for o in _raw_origins.split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


async def _evaluate_scenario(
    scenario: ScenarioFile,
    req: AnalyzeRequest,
) -> AnalysisResponse:
    excluded = {s.strip() for s in req.exclude_signals if s.strip()}
    signal_defs = {s.key: s for s in scenario.signals}
    ordered = order_events(scenario.events, signal_defs, exclude_signals=excluded)

    cursor_ts = req.cursor_ts or scenario.end_ts
    if cursor_ts < scenario.start_ts:
        cursor_ts = scenario.start_ts
    elif cursor_ts > scenario.end_ts:
        cursor_ts = scenario.end_ts

    snapshot = build_point_in_time_snapshot(
        scenario=scenario,
        ordered_events=ordered.events,
        cursor_ts=cursor_ts,
        exclude_signals=excluded,
    )
    ai_summary = await generate_ai_summary(
        scenario=scenario,
        snapshot=snapshot,
        exclude_signals=excluded,
        ai_mode=req.ai_mode,
        timeout_ms=req.timeout_ms,
    )

    # Reliability diff: compare against clean un-injected deterministic baseline when a
    # fallback, fault injection, or missing signal is active.
    comparison: FallbackComparison | None = None
    if (
        excluded
        or req.ai_mode in ("simulate_timeout", "simulate_hallucination")
        or snapshot.missing_signal_alerts
    ):
        base_ordered = order_events(scenario.events, signal_defs, exclude_signals=set())
        base_snap = build_point_in_time_snapshot(
            scenario=scenario,
            ordered_events=base_ordered.events,
            cursor_ts=cursor_ts,
            exclude_signals=set(),
        )
        base_summary = await generate_ai_summary(
            scenario=scenario,
            snapshot=base_snap,
            exclude_signals=set(),
            ai_mode="deterministic",
            timeout_ms=req.timeout_ms,
        )
        delta = ai_summary.confidence_score - base_summary.confidence_score
        if excluded:
            note = (
                f"Fault injection dropped {len(excluded)} signal(s); confidence shifted "
                f"{delta:+d} pts, fallback='{ai_summary.execution.fallback_kind}'."
            )
        elif req.ai_mode == "simulate_hallucination":
            note = (
                "Adversarial LLM prose/safety claim intercepted by verifier; "
                "served verified deterministic fallback."
            )
        elif req.ai_mode == "simulate_timeout":
            v_ok = ai_summary.execution.citations_verified
            v_tot = ai_summary.execution.citations_total
            note = (
                "Provider timeout triggered deterministic fallback without losing citations "
                f"({v_ok}/{v_tot} verified)."
            )
        else:
            note = (
                f"Native sensor gap in source JSON reduced observability to "
                f"{snapshot.operational_metrics.observability_pct}%."
            )
        comparison = FallbackComparison(
            baseline_confidence_score=base_summary.confidence_score,
            baseline_confidence=base_summary.confidence,
            baseline_fallback_kind=base_summary.execution.fallback_kind,
            baseline_reporting_signals=base_snap.operational_metrics.reporting_signals,
            current_confidence_score=ai_summary.confidence_score,
            current_confidence=ai_summary.confidence,
            current_fallback_kind=ai_summary.execution.fallback_kind,
            current_reporting_signals=snapshot.operational_metrics.reporting_signals,
            confidence_delta=delta,
            note=note,
        )

    return AnalysisResponse(
        scenario_id=scenario.id,
        title=scenario.title,
        data_hall=scenario.data_hall,
        simulated_data=scenario.simulated_data,
        data_disclaimer=scenario.data_disclaimer,
        cursor_ts=snapshot.cursor_ts,
        overall_status=snapshot.overall_status,
        status_label=snapshot.status_label,
        status_reason=snapshot.status_reason,
        active_milestone=snapshot.active_milestone,
        equipment_states=snapshot.equipment_states,
        signal_snapshots=snapshot.signal_snapshots,
        missing_signal_alerts=snapshot.missing_signal_alerts,
        timeline=snapshot.timeline,
        causal_chain=snapshot.causal_chain,
        operational_metrics=snapshot.operational_metrics,
        fallback_comparison=comparison,
        ordering_audit=ordered.audit,
        ai_summary=ai_summary,
        events_considered=snapshot.events_considered,
        future_events_hidden=snapshot.future_events_hidden,
    )


async def _run_analysis(scenario_id: str, req: AnalyzeRequest) -> AnalysisResponse:
    try:
        scenario, _ = get_scenario_file(scenario_id)
    except ScenarioNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return await _evaluate_scenario(scenario, req)


@app.get("/api/health")
def health() -> dict[str, object]:
    scenarios = list_scenarios()
    return {
        "status": "ok",
        "service": "entangl-telemetry-incident-replay",
        "simulated_data": True,
        "live_llm_configured": bool(os.getenv("GEMINI_API_KEY", "").strip()),
        "scenario_count": len(scenarios),
    }


@app.get("/api/scenarios", response_model=list[ScenarioSummary])
def get_scenarios() -> list[ScenarioSummary]:
    return list_scenarios()


@app.get("/api/scenarios/template")
def get_custom_template() -> dict[str, object]:
    """Return a minimal valid custom JSON template users can upload and replay."""
    return {
        "id": "custom-rack-thermal-demo",
        "title": "Custom Rack Thermal Check (Example)",
        "subtitle": "Minimal uploadable template demonstrating arbitrary equipment & signals",
        "facility": "Demo DC",
        "data_hall": "Hall C",
        "operational_question": "Did Rack C02 exceed ASHRAE limits or lose cooling telemetry?",
        "scenario_summary": (
            "Uploadable sample JSON with one warming reading and one missing value."
        ),
        "simulated_data": True,
        "data_disclaimer": "SIMULATED DATA — User-uploaded synthetic JSON telemetry.",
        "expected_severity": "warning",
        "start_ts": "2026-10-15T12:00:00Z",
        "end_ts": "2026-10-15T12:02:00Z",
        "step_seconds": 60,
        "equipment": [
            {
                "id": "CHW-LOOP-C",
                "name": "Chilled Water Loop C",
                "role": "chw_loop",
                "zone": "Hall C",
                "parent_id": None,
                "feeds": ["CRAC-C1"],
                "is_critical_path": True,
                "description": "Header loop",
            },
            {
                "id": "CRAC-C1",
                "name": "CRAC-C1",
                "role": "cooling_unit",
                "zone": "Hall C",
                "parent_id": "CHW-LOOP-C",
                "feeds": ["RACK-C02"],
                "is_critical_path": True,
                "description": "Primary unit",
            },
            {
                "id": "RACK-C02",
                "name": "Rack C02",
                "role": "rack",
                "zone": "Row C",
                "parent_id": "CRAC-C1",
                "feeds": [],
                "is_critical_path": True,
                "description": "Compute rack",
            },
        ],
        "signals": [
            {
                "key": "rack_c02.inlet_temp_c",
                "label": "Rack C02 inlet temp",
                "equipment_id": "RACK-C02",
                "unit": "°C",
                "category": "thermal",
                "expected_min": 18.0,
                "expected_max": 27.0,
                "warn_high": 27.0,
                "crit_high": 32.0,
                "is_primary": True,
                "bms_point": "BMS.HC.RACKC02.INL_T",
                "standard_ref": "ASHRAE TC 9.9 A1",
            },
            {
                "key": "crac_c1.flow_lpm",
                "label": "CRAC-C1 flow",
                "equipment_id": "CRAC-C1",
                "unit": "L/min",
                "category": "hydronic",
                "expected_min": 120.0,
                "expected_max": 160.0,
                "warn_low": 110.0,
                "crit_low": 80.0,
                "is_primary": True,
                "bms_point": "BMS.HC.CRACC1.FLOW",
            },
        ],
        "milestones": [
            {
                "id": "m1",
                "label": "Spike + gap",
                "ts": "2026-10-15T12:02:00Z",
                "severity": "warning",
                "summary": "Inlet exceeds 27°C while flow sensor drops out.",
            }
        ],
        "events": [
            {
                "event_id": "c-01",
                "event_ts": "2026-10-15T12:00:00Z",
                "sequence_id": 1,
                "equipment_id": "RACK-C02",
                "signal_key": "rack_c02.inlet_temp_c",
                "value": 22.0,
                "unit": "°C",
            },
            {
                "event_id": "c-02",
                "event_ts": "2026-10-15T12:01:00Z",
                "sequence_id": 2,
                "equipment_id": "RACK-C02",
                "signal_key": "rack_c02.inlet_temp_c",
                "value": 26.2,
                "unit": "°C",
            },
            {
                "event_id": "c-03",
                "event_ts": "2026-10-15T12:02:00Z",
                "sequence_id": 3,
                "equipment_id": "RACK-C02",
                "signal_key": "rack_c02.inlet_temp_c",
                "value": 28.9,
                "unit": "°C",
            },
            {
                "event_id": "c-04",
                "event_ts": "2026-10-15T12:02:00Z",
                "sequence_id": 4,
                "equipment_id": "CRAC-C1",
                "signal_key": "crac_c1.flow_lpm",
                "value": None,
                "unit": "L/min",
            },
        ],
    }


@app.post("/api/scenarios/build-custom", response_model=ScenarioDetail)
def build_custom_scenario_detail(req: CustomAnalyzeRequest) -> ScenarioDetail:
    """Validate and convert an uploaded custom JSON scenario into full workbench data."""
    if len(req.scenario.events) > MAX_CUSTOM_EVENTS:
        raise HTTPException(
            status_code=422,
            detail=f"Custom scenario exceeds maximum allowed events ({MAX_CUSTOM_EVENTS}).",
        )
    if not req.scenario.signals:
        raise HTTPException(status_code=422, detail="Scenario must define at least one signal.")
    excluded = {s.strip() for s in req.exclude_signals if s.strip()}
    return build_scenario_detail_from_file(req.scenario, exclude_signals=excluded)


@app.post("/api/scenarios/analyze-custom", response_model=AnalysisResponse)
async def analyze_custom_scenario(req: CustomAnalyzeRequest) -> AnalysisResponse:
    """Validate and analyze a user-uploaded synthetic telemetry JSON payload (stateless)."""
    if len(req.scenario.events) > MAX_CUSTOM_EVENTS:
        raise HTTPException(
            status_code=422,
            detail=f"Custom scenario exceeds maximum allowed events ({MAX_CUSTOM_EVENTS}).",
        )
    if not req.scenario.signals:
        raise HTTPException(status_code=422, detail="Scenario must define at least one signal.")
    return await _evaluate_scenario(
        req.scenario,
        AnalyzeRequest(
            cursor_ts=req.cursor_ts,
            exclude_signals=req.exclude_signals,
            ai_mode=req.ai_mode,
            timeout_ms=req.timeout_ms,
        ),
    )


@app.get("/api/scenarios/{scenario_id}", response_model=ScenarioDetail)
def get_scenario(
    scenario_id: str,
    exclude_signals: str = Query(default="", description="Comma-separated signal keys to suppress"),
) -> ScenarioDetail:
    excluded = {s.strip() for s in exclude_signals.split(",") if s.strip()}
    try:
        return build_scenario_detail(scenario_id, exclude_signals=excluded)
    except ScenarioNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/scenarios/{scenario_id}/analyze", response_model=AnalysisResponse)
async def analyze_scenario(scenario_id: str, req: AnalyzeRequest) -> AnalysisResponse:
    return await _run_analysis(scenario_id, req)


@app.post("/api/scenarios/{scenario_id}/export", response_model=ExportResponse)
async def export_scenario_brief(scenario_id: str, req: AnalyzeRequest) -> ExportResponse:
    analysis = await _run_analysis(scenario_id, req)
    return build_export_brief(analysis)


@app.get("/api/scenarios/{scenario_id}/snapshot", response_model=AnalysisResponse)
async def snapshot_scenario(
    scenario_id: str,
    cursor_ts: Annotated[datetime | None, Query()] = None,
    exclude_signals: str = Query(default=""),
) -> AnalysisResponse:
    excluded = [s.strip() for s in exclude_signals.split(",") if s.strip()]
    return await _run_analysis(
        scenario_id,
        AnalyzeRequest(cursor_ts=cursor_ts, exclude_signals=excluded, ai_mode="deterministic"),
    )
