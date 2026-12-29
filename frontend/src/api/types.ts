export type Severity = "nominal" | "warning" | "critical";
export type EquipmentRole = "chw_loop" | "cooling_unit" | "rack" | "power";
export type EquipmentStatus =
  | "nominal"
  | "compensating"
  | "standby_active"
  | "warning"
  | "fault"
  | "degraded_blind";
export type SignalQuality = "good" | "missing" | "stale" | "out_of_order" | "fault_injected";
export type EventType = "metric" | "alarm" | "state_change" | "operator_note";
export type FallbackKind =
  | "none"
  | "missing_signal"
  | "provider_timeout"
  | "provider_error"
  | "no_api_key"
  | "citation_verification_failed";
export type AiMode =
  | "deterministic"
  | "live_llm"
  | "simulate_timeout"
  | "simulate_hallucination";
export type ConfidenceLevel = "high" | "medium" | "low";

export interface EquipmentNode {
  id: string;
  name: string;
  role: EquipmentRole;
  zone: string;
  parent_id: string | null;
  feeds: string[];
  is_critical_path: boolean;
  description: string;
}

export interface SignalDefinition {
  key: string;
  label: string;
  equipment_id: string;
  unit: string;
  category: "thermal" | "airflow" | "hydronic" | "control" | "power";
  expected_min: number | null;
  expected_max: number | null;
  warn_high: number | null;
  crit_high: number | null;
  warn_low: number | null;
  crit_low: number | null;
  is_primary: boolean;
  bms_point: string;
  standard_ref: string | null;
}

export interface Milestone {
  id: string;
  label: string;
  ts: string;
  severity: Severity;
  summary: string;
}

export interface ReorderedSample {
  event_id: string;
  equipment_id: string;
  signal_key: string;
  event_ts: string;
  ingested_ts: string;
  ingest_lag_ms: number;
  raw_index: number;
  ordered_index: number;
}

export interface OrderingAudit {
  raw_count: number;
  ordered_count: number;
  duplicate_count: number;
  out_of_order_count: number;
  max_ingest_lag_ms: number;
  tie_break_count: number;
  skipped_invalid_count: number;
  sort_key: string;
  sample_reordered: ReorderedSample[];
  duplicates_removed: string[];
}

export interface ScenarioSummary {
  id: string;
  title: string;
  subtitle: string;
  facility: string;
  data_hall: string;
  operational_question: string;
  simulated_data: boolean;
  expected_severity: Severity;
  start_ts: string;
  end_ts: string;
  event_count: number;
  equipment_count: number;
  signal_count: number;
  out_of_order_count: number;
  duplicate_count: number;
  missing_event_count: number;
  fingerprint_sha256: string;
}

export interface SignalSeriesPoint {
  ts: string;
  value: number | null;
  quality: SignalQuality;
  severity: Severity;
  event_id: string;
}

export interface RawTelemetryEvent {
  event_id: string;
  event_ts: string;
  ingested_ts: string | null;
  sequence_id: number;
  equipment_id: string;
  signal_key: string;
  value: number | null;
  unit: string;
  source_system: string;
  event_type: EventType;
  message: string | null;
  quality_flag: string | null;
}

export interface ScenarioDetail {
  id: string;
  title: string;
  subtitle: string;
  facility: string;
  data_hall: string;
  operational_question: string;
  scenario_summary: string;
  simulated_data: boolean;
  data_disclaimer: string;
  expected_severity: Severity;
  start_ts: string;
  end_ts: string;
  step_seconds: number;
  timestamps: string[];
  equipment: EquipmentNode[];
  signals: SignalDefinition[];
  milestones: Milestone[];
  series: Record<string, SignalSeriesPoint[]>;
  ordering_audit: OrderingAudit;
  fingerprint_sha256: string;
  raw_preview: RawTelemetryEvent[];
}

export interface EquipmentSnapshot {
  id: string;
  name: string;
  role: EquipmentRole;
  zone: string;
  parent_id: string | null;
  feeds: string[];
  is_critical_path: boolean;
  status: EquipmentStatus;
  primary_metric_label: string | null;
  primary_metric_value: string | null;
  missing_signal_count: number;
  reason: string;
}

export interface SignalSnapshot {
  key: string;
  label: string;
  equipment_id: string;
  unit: string;
  category: string;
  bms_point: string;
  is_primary: boolean;
  standard_ref: string | null;
  latest_value: number | null;
  latest_ts: string | null;
  last_good_value: number | null;
  last_good_ts: string | null;
  expected_min: number | null;
  expected_max: number | null;
  warn_high: number | null;
  crit_high: number | null;
  warn_low: number | null;
  crit_low: number | null;
  delta_from_baseline: number | null;
  quality: SignalQuality;
  severity: Severity;
  event_id: string | null;
  threshold_status: string;
}

export interface MissingSignalAlert {
  signal_key: string;
  label: string;
  equipment_id: string;
  is_primary: boolean;
  missing_since: string | null;
  last_good_value: number | null;
  last_good_ts: string | null;
  reason: "null_reading" | "fault_injected" | "no_packets_received";
  impact: string;
}

export interface TimelineEntry {
  event_id: string;
  ts: string;
  equipment_id: string;
  signal_key: string;
  event_type: EventType;
  severity: Severity;
  quality: SignalQuality;
  headline: string;
  detail: string;
  value: number | null;
  unit: string;
  was_out_of_order: boolean;
  ingest_lag_ms: number;
}

export interface EvidenceItem {
  id: string;
  event_id: string;
  ts: string;
  equipment_id: string;
  signal_key: string;
  event_type: EventType;
  label: string;
  value: number | null;
  unit: string;
  threshold_note: string;
  severity: Severity;
  verified: boolean;
}

export interface SafeNextCheck {
  title: string;
  safety_classification: string;
  requires_onsite: boolean;
  target_points: string[];
  steps: string[];
  expected_healthy: string;
  do_not_do: string;
  escalation_trigger: string;
}

export interface ToolStepTrace {
  step: string;
  status: "ok" | "degraded" | "timeout" | "fallback" | "skipped";
  duration_ms: number;
  detail: string;
}

export interface ExecutionTelemetry {
  requested_mode: AiMode;
  effective_mode: "deterministic_grounded" | "live_llm";
  provider: string;
  timeout_budget_ms: number;
  total_duration_ms: number;
  fallback_triggered: boolean;
  fallback_kind: FallbackKind;
  fallback_reason: string | null;
  citation_check_passed: boolean;
  citations_verified: number;
  citations_total: number;
  snapshot_hash: string;
  simulated_data: boolean;
  steps: ToolStepTrace[];
}

export interface AiSummaryResult {
  headline: string;
  narrative: string;
  root_cause_hypothesis: string;
  confidence: ConfidenceLevel;
  confidence_score: number;
  affected_equipment: string[];
  missing_signals: string[];
  fallback_banner: string | null;
  evidence: EvidenceItem[];
  safe_next_check: SafeNextCheck;
  execution: ExecutionTelemetry;
}

export interface CausalStep {
  order: number;
  ts: string;
  equipment_id: string;
  signal_key: string;
  event_id: string;
  stage:
    | "precursor"
    | "restriction"
    | "trip"
    | "gap"
    | "excursion"
    | "mitigation"
    | "nominal";
  label: string;
  detail: string;
  severity: Severity;
}

export interface OperationalMetrics {
  thermal_slope_c_per_min: number | null;
  hottest_signal_key: string | null;
  hottest_signal_label: string | null;
  hottest_temp_c: number | null;
  breach_status: "nominal" | "approaching" | "breached_warn" | "breached_crit";
  projected_warn_eta_min: number | null;
  projected_crit_eta_min: number | null;
  lead_time_before_crit_s: number | null;
  affected_racks: number;
  total_racks: number;
  observability_pct: number;
  reporting_signals: number;
  total_signals: number;
  power_control_status: "nominal" | "elevated" | "missing" | "none";
}

export interface FallbackComparison {
  baseline_confidence_score: number;
  baseline_confidence: ConfidenceLevel;
  baseline_fallback_kind: FallbackKind;
  baseline_reporting_signals: number;
  current_confidence_score: number;
  current_confidence: ConfidenceLevel;
  current_fallback_kind: FallbackKind;
  current_reporting_signals: number;
  confidence_delta: number;
  note: string;
}

export interface AnalyzeRequest {
  cursor_ts: string;
  exclude_signals: string[];
  ai_mode: AiMode;
  timeout_ms: number;
}

export interface AnalysisResponse {
  scenario_id: string;
  title: string;
  data_hall: string;
  simulated_data: boolean;
  data_disclaimer: string;
  cursor_ts: string;
  overall_status: Severity;
  status_label: string;
  status_reason: string;
  active_milestone: Milestone | null;
  equipment_states: EquipmentSnapshot[];
  signal_snapshots: SignalSnapshot[];
  missing_signal_alerts: MissingSignalAlert[];
  timeline: TimelineEntry[];
  causal_chain: CausalStep[];
  operational_metrics: OperationalMetrics;
  fallback_comparison: FallbackComparison | null;
  ordering_audit: OrderingAudit;
  ai_summary: AiSummaryResult;
  events_considered: number;
  future_events_hidden: number;
}

export interface ExportResponse {
  scenario_id: string;
  cursor_ts: string;
  simulated_data: boolean;
  filename_base: string;
  markdown: string;
  json_brief: Record<string, unknown>;
}
