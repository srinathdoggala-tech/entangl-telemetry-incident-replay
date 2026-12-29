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
    ExportResponse,
    ScenarioDetail,
    ScenarioSummary,
)
from app.services.ai_summary import generate_ai_summary
from app.services.exporter import build_export_brief
from app.services.ordering import order_events
from app.services.scenario_loader import (
    ScenarioNotFoundError,
    build_scenario_detail,
    get_scenario_file,
    list_scenarios,
)
from app.services.telemetry import build_point_in_time_snapshot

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


async def _run_analysis(scenario_id: str, req: AnalyzeRequest) -> AnalysisResponse:
    try:
        scenario, _ = get_scenario_file(scenario_id)
    except ScenarioNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    excluded = {s.strip() for s in req.exclude_signals if s.strip()}
    signal_defs = {s.key: s for s in scenario.signals}
    ordered = order_events(scenario.events, signal_defs, exclude_signals=excluded)

    cursor_ts = req.cursor_ts or scenario.end_ts
    # Clamp cursor strictly inside scenario bounds for predictable UI scrubbing.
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
        ordering_audit=ordered.audit,
        ai_summary=ai_summary,
        events_considered=snapshot.events_considered,
        future_events_hidden=snapshot.future_events_hidden,
    )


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
