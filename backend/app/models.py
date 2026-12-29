"""Pydantic v2 data contracts for telemetry replay, ordering, and AI summaries."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

Severity = Literal["nominal", "warning", "critical"]
EquipmentRole = Literal["chw_loop", "cooling_unit", "rack", "power"]
EquipmentStatus = Literal[
    "nominal",
    "compensating",
    "standby_active",
    "warning",
    "fault",
    "degraded_blind",
]
SignalQuality = Literal["good", "missing", "stale", "out_of_order", "fault_injected"]
EventType = Literal["metric", "alarm", "state_change", "operator_note"]
FallbackKind = Literal[
    "none",
    "missing_signal",
    "provider_timeout",
    "provider_error",
    "no_api_key",
    "citation_verification_failed",
]
AiMode = Literal["deterministic", "live_llm", "simulate_timeout", "simulate_hallucination"]
ConfidenceLevel = Literal["high", "medium", "low"]


class EquipmentNode(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    name: str
    role: EquipmentRole
    zone: str
    parent_id: str | None = None
    feeds: list[str] = Field(default_factory=list)
    is_critical_path: bool = False
    description: str


class SignalDefinition(BaseModel):
    model_config = ConfigDict(extra="forbid")

    key: str
    label: str
    equipment_id: str
    unit: str
    category: Literal["thermal", "airflow", "hydronic", "control", "power"]
    expected_min: float | None = None
    expected_max: float | None = None
    warn_high: float | None = None
    crit_high: float | None = None
    warn_low: float | None = None
    crit_low: float | None = None
    is_primary: bool = False
    bms_point: str
    standard_ref: str | None = None


class RawTelemetryEvent(BaseModel):
    model_config = ConfigDict(extra="ignore")

    event_id: str
    event_ts: str
    ingested_ts: str | None = None
    sequence_id: int = 0
    equipment_id: str
    signal_key: str
    value: float | None = None
    unit: str = ""
    source_system: str = "bms-gateway"
    event_type: EventType = "metric"
    message: str | None = None
    quality_flag: str | None = None


class OrderedTelemetryEvent(BaseModel):
    event_id: str
    event_ts: datetime
    ingested_ts: datetime
    sequence_id: int
    raw_index: int
    ordered_index: int
    was_out_of_order: bool
    ingest_lag_ms: int
    equipment_id: str
    signal_key: str
    value: float | None
    unit: str
    source_system: str
    event_type: EventType
    message: str | None = None
    quality: SignalQuality
    severity: Severity = "nominal"
    dedup_note: str | None = None


class ReorderedSample(BaseModel):
    event_id: str
    equipment_id: str
    signal_key: str
    event_ts: datetime
    ingested_ts: datetime
    ingest_lag_ms: int
    raw_index: int
    ordered_index: int


class OrderingAudit(BaseModel):
    raw_count: int
    ordered_count: int
    duplicate_count: int
    out_of_order_count: int
    max_ingest_lag_ms: int
    tie_break_count: int
    skipped_invalid_count: int
    sort_key: str = "(event_ts, equipment_id, signal_key, sequence_id, event_id)"
    sample_reordered: list[ReorderedSample] = Field(default_factory=list)
    duplicates_removed: list[str] = Field(default_factory=list)


class Milestone(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    label: str
    ts: datetime
    severity: Severity
    summary: str


class ScenarioFile(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    title: str
    subtitle: str
    facility: str
    data_hall: str
    operational_question: str
    scenario_summary: str
    simulated_data: bool = True
    data_disclaimer: str
    expected_severity: Severity
    start_ts: datetime
    end_ts: datetime
    step_seconds: int = 30
    equipment: list[EquipmentNode]
    signals: list[SignalDefinition]
    milestones: list[Milestone]
    events: list[RawTelemetryEvent]


class ScenarioSummary(BaseModel):
    id: str
    title: str
    subtitle: str
    facility: str
    data_hall: str
    operational_question: str
    simulated_data: bool
    expected_severity: Severity
    start_ts: datetime
    end_ts: datetime
    event_count: int
    equipment_count: int
    signal_count: int
    out_of_order_count: int
    duplicate_count: int
    missing_event_count: int
    fingerprint_sha256: str


class SignalSeriesPoint(BaseModel):
    ts: datetime
    value: float | None
    quality: SignalQuality
    severity: Severity
    event_id: str


class ScenarioDetail(BaseModel):
    id: str
    title: str
    subtitle: str
    facility: str
    data_hall: str
    operational_question: str
    scenario_summary: str
    simulated_data: bool
    data_disclaimer: str
    expected_severity: Severity
    start_ts: datetime
    end_ts: datetime
    step_seconds: int
    timestamps: list[datetime]
    equipment: list[EquipmentNode]
    signals: list[SignalDefinition]
    milestones: list[Milestone]
    series: dict[str, list[SignalSeriesPoint]]
    ordering_audit: OrderingAudit
    fingerprint_sha256: str
    raw_preview: list[RawTelemetryEvent]


class EquipmentSnapshot(BaseModel):
    id: str
    name: str
    role: EquipmentRole
    zone: str
    parent_id: str | None
    feeds: list[str]
    is_critical_path: bool
    status: EquipmentStatus
    primary_metric_label: str | None = None
    primary_metric_value: str | None = None
    missing_signal_count: int = 0
    reason: str


class SignalSnapshot(BaseModel):
    key: str
    label: str
    equipment_id: str
    unit: str
    category: str
    bms_point: str
    is_primary: bool
    standard_ref: str | None = None
    latest_value: float | None = None
    latest_ts: datetime | None = None
    last_good_value: float | None = None
    last_good_ts: datetime | None = None
    expected_min: float | None = None
    expected_max: float | None = None
    warn_high: float | None = None
    crit_high: float | None = None
    warn_low: float | None = None
    crit_low: float | None = None
    delta_from_baseline: float | None = None
    quality: SignalQuality
    severity: Severity
    event_id: str | None = None
    threshold_status: str


class MissingSignalAlert(BaseModel):
    signal_key: str
    label: str
    equipment_id: str
    is_primary: bool
    missing_since: datetime | None
    last_good_value: float | None
    last_good_ts: datetime | None
    reason: Literal["null_reading", "fault_injected", "no_packets_received"]
    impact: str


class TimelineEntry(BaseModel):
    event_id: str
    ts: datetime
    equipment_id: str
    signal_key: str
    event_type: EventType
    severity: Severity
    quality: SignalQuality
    headline: str
    detail: str
    value: float | None = None
    unit: str = ""
    was_out_of_order: bool = False
    ingest_lag_ms: int = 0


class EvidenceItem(BaseModel):
    id: str
    event_id: str
    ts: datetime
    equipment_id: str
    signal_key: str
    event_type: EventType = "metric"
    label: str
    value: float | None
    unit: str
    threshold_note: str
    severity: Severity
    verified: bool


class SafeNextCheck(BaseModel):
    title: str
    safety_classification: str = "READ-ONLY · NO ACTUATION"
    requires_onsite: bool
    target_points: list[str]
    steps: list[str]
    expected_healthy: str
    do_not_do: str
    escalation_trigger: str


class ToolStepTrace(BaseModel):
    step: str
    status: Literal["ok", "degraded", "timeout", "fallback", "skipped"]
    duration_ms: float
    detail: str


class ExecutionTelemetry(BaseModel):
    requested_mode: AiMode
    effective_mode: Literal["deterministic_grounded", "live_llm"]
    provider: str
    timeout_budget_ms: int
    total_duration_ms: float
    fallback_triggered: bool
    fallback_kind: FallbackKind
    fallback_reason: str | None = None
    citation_check_passed: bool
    citations_verified: int
    citations_total: int
    snapshot_hash: str
    simulated_data: bool = True
    steps: list[ToolStepTrace]


class AiSummaryResult(BaseModel):
    headline: str
    narrative: str
    root_cause_hypothesis: str
    confidence: ConfidenceLevel
    confidence_score: int = Field(ge=0, le=100)
    affected_equipment: list[str]
    missing_signals: list[str]
    fallback_banner: str | None = None
    evidence: list[EvidenceItem]
    safe_next_check: SafeNextCheck
    execution: ExecutionTelemetry


class CausalStep(BaseModel):
    order: int
    ts: datetime
    equipment_id: str
    signal_key: str
    event_id: str
    stage: Literal[
        "precursor",
        "restriction",
        "trip",
        "gap",
        "excursion",
        "mitigation",
        "nominal",
    ]
    label: str
    detail: str
    severity: Severity


class OperationalMetrics(BaseModel):
    thermal_slope_c_per_min: float | None = None
    hottest_signal_key: str | None = None
    hottest_signal_label: str | None = None
    hottest_temp_c: float | None = None
    breach_status: Literal["nominal", "approaching", "breached_warn", "breached_crit"] = "nominal"
    projected_warn_eta_min: float | None = None
    projected_crit_eta_min: float | None = None
    lead_time_before_crit_s: int | None = None
    affected_racks: int = 0
    total_racks: int = 0
    observability_pct: int = 100
    reporting_signals: int = 0
    total_signals: int = 0
    power_control_status: Literal["nominal", "elevated", "missing", "none"] = "none"


class FallbackComparison(BaseModel):
    baseline_confidence_score: int
    baseline_confidence: ConfidenceLevel
    baseline_fallback_kind: FallbackKind
    baseline_reporting_signals: int
    current_confidence_score: int
    current_confidence: ConfidenceLevel
    current_fallback_kind: FallbackKind
    current_reporting_signals: int
    confidence_delta: int
    note: str


class AnalyzeRequest(BaseModel):
    cursor_ts: datetime | None = None
    exclude_signals: list[str] = Field(default_factory=list)
    ai_mode: AiMode = "deterministic"
    timeout_ms: int = Field(default=800, ge=50, le=5000)


class CustomAnalyzeRequest(BaseModel):
    scenario: ScenarioFile
    cursor_ts: datetime | None = None
    exclude_signals: list[str] = Field(default_factory=list)
    ai_mode: AiMode = "deterministic"
    timeout_ms: int = Field(default=800, ge=50, le=5000)


class AnalysisResponse(BaseModel):
    scenario_id: str
    title: str
    data_hall: str
    simulated_data: bool = True
    data_disclaimer: str
    cursor_ts: datetime
    overall_status: Severity
    status_label: str
    status_reason: str
    active_milestone: Milestone | None = None
    equipment_states: list[EquipmentSnapshot]
    signal_snapshots: list[SignalSnapshot]
    missing_signal_alerts: list[MissingSignalAlert]
    timeline: list[TimelineEntry]
    causal_chain: list[CausalStep] = Field(default_factory=list)
    operational_metrics: OperationalMetrics
    fallback_comparison: FallbackComparison | None = None
    ordering_audit: OrderingAudit
    ai_summary: AiSummaryResult
    events_considered: int
    future_events_hidden: int


class ExportResponse(BaseModel):
    scenario_id: str
    cursor_ts: datetime
    simulated_data: bool = True
    filename_base: str
    markdown: str
    json_brief: dict[str, object]
