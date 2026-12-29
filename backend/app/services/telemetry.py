"""Point-in-time telemetry snapshot builder with zero future-data leakage."""

from __future__ import annotations

from datetime import datetime
from typing import NamedTuple

from app.models import (
    CausalStep,
    EquipmentSnapshot,
    EquipmentStatus,
    Milestone,
    MissingSignalAlert,
    OperationalMetrics,
    OrderedTelemetryEvent,
    ScenarioFile,
    Severity,
    SignalDefinition,
    SignalSnapshot,
    TimelineEntry,
)


class SnapshotResult(NamedTuple):
    cursor_ts: datetime
    overall_status: Severity
    status_label: str
    status_reason: str
    active_milestone: Milestone | None
    equipment_states: list[EquipmentSnapshot]
    signal_snapshots: list[SignalSnapshot]
    missing_signal_alerts: list[MissingSignalAlert]
    timeline: list[TimelineEntry]
    causal_chain: list[CausalStep]
    operational_metrics: OperationalMetrics
    events_considered: int
    future_events_hidden: int
    visible_events: list[OrderedTelemetryEvent]


def _describe_threshold(value: float | None, defn: SignalDefinition) -> str:
    if value is None:
        return "Signal missing — threshold check skipped"
    if defn.crit_high is not None and value >= defn.crit_high:
        return f"Above critical high ({defn.crit_high:g} {defn.unit})"
    if defn.crit_low is not None and value <= defn.crit_low:
        return f"Below critical low ({defn.crit_low:g} {defn.unit})"
    if defn.warn_high is not None and value >= defn.warn_high:
        return f"Above warning high ({defn.warn_high:g} {defn.unit})"
    if defn.warn_low is not None and value <= defn.warn_low:
        return f"Below warning low ({defn.warn_low:g} {defn.unit})"
    if defn.expected_min is not None and defn.expected_max is not None:
        return f"Nominal ({defn.expected_min:g}–{defn.expected_max:g} {defn.unit})"
    return "Within normal operating band"


def _format_value(value: float | None, unit: str) -> str | None:
    if value is None:
        return None
    if unit in ("%", "RPM", "kPa"):
        return f"{value:.0f} {unit}"
    return f"{value:.1f} {unit}".strip()


def _format_timeline_entry(
    ev: OrderedTelemetryEvent,
    signal_defs: dict[str, SignalDefinition],
) -> TimelineEntry:
    defn = signal_defs.get(ev.signal_key)
    label = defn.label if defn else ev.signal_key

    if ev.event_type in ("alarm", "state_change", "operator_note"):
        headline = ev.message or f"{ev.equipment_id} {ev.event_type.replace('_', ' ')}"
        detail = f"{ev.source_system} · {label}"
    elif ev.quality == "fault_injected":
        headline = f"{label} suppressed (simulated sensor dropout)"
        detail = f"Fault injection active on {ev.equipment_id}; value excluded from inference"
    elif ev.quality == "missing":
        headline = f"{label} missing on {ev.equipment_id}"
        detail = (
            f"Received null packet from {ev.source_system}; "
            "degraded-confidence fallback active"
        )
    else:
        val_txt = _format_value(ev.value, ev.unit) or "n/a"
        headline = f"{label}: {val_txt}"
        detail = _describe_threshold(ev.value, defn) if defn else ev.source_system

    return TimelineEntry(
        event_id=ev.event_id,
        ts=ev.event_ts,
        equipment_id=ev.equipment_id,
        signal_key=ev.signal_key,
        event_type=ev.event_type,
        severity=ev.severity,
        quality=ev.quality,
        headline=headline,
        detail=detail,
        value=ev.value,
        unit=ev.unit,
        was_out_of_order=ev.was_out_of_order,
        ingest_lag_ms=ev.ingest_lag_ms,
    )


def _compute_operational_metrics(
    scenario: ScenarioFile,
    visible: list[OrderedTelemetryEvent],
    equipment_states: list[EquipmentSnapshot],
    signal_snapshots: list[SignalSnapshot],
    cursor_ts: datetime,
) -> OperationalMetrics:
    """Quantify early-warning lead time, thermal slope, blast radius, and observability."""
    total_signals = len(signal_snapshots)
    reporting_signals = sum(
        1 for s in signal_snapshots if s.quality not in ("missing", "fault_injected")
    )
    obs_pct = int(round((reporting_signals / total_signals) * 100)) if total_signals else 100

    racks = [e for e in equipment_states if e.role == "rack"]
    affected_racks = sum(1 for r in racks if r.status in ("warning", "fault", "degraded_blind"))

    power_sigs = [s for s in signal_snapshots if s.category == "power"]
    if not power_sigs:
        power_status = "none"
    elif any(s.quality in ("missing", "fault_injected") for s in power_sigs):
        power_status = "missing"
    elif any(s.severity != "nominal" for s in power_sigs):
        power_status = "elevated"
    else:
        power_status = "nominal"

    # Focus on rack inlet / thermal signals with numeric readings at cursor.
    rack_ids = {r.id for r in racks}
    thermal_candidates = [
        s
        for s in signal_snapshots
        if s.category == "thermal"
        and s.unit == "°C"
        and s.latest_value is not None
        and s.quality not in ("missing", "fault_injected")
    ]
    preferred = [s for s in thermal_candidates if s.equipment_id in rack_ids] or thermal_candidates
    hottest = max(preferred, key=lambda s: s.latest_value or -999.0, default=None)

    slope: float | None = None
    proj_warn: float | None = None
    proj_crit: float | None = None
    breach_status = "nominal"

    if hottest and hottest.latest_value is not None:
        val = hottest.latest_value
        warn_lim = hottest.warn_high if hottest.warn_high is not None else 27.0
        crit_lim = hottest.crit_high if hottest.crit_high is not None else 32.0

        # Compute recent rate-of-rise (°C/min) across valid readings within the last 3 minutes.
        window_pts = [
            e
            for e in visible
            if e.event_type == "metric"
            and e.signal_key == hottest.key
            and e.value is not None
            and e.quality not in ("missing", "fault_injected")
            and (cursor_ts - e.event_ts).total_seconds() <= 180.0
        ]
        if len(window_pts) >= 2:
            first_pt = window_pts[0]
            last_pt = window_pts[-1]
            dt_min = (last_pt.event_ts - first_pt.event_ts).total_seconds() / 60.0
            if dt_min > 0:
                slope = round(((last_pt.value or 0.0) - (first_pt.value or 0.0)) / dt_min, 2)

        if val >= crit_lim:
            breach_status = "breached_crit"
        elif val >= warn_lim:
            breach_status = "breached_warn"
            if slope is not None and slope >= 0.15:
                proj_crit = round((crit_lim - val) / slope, 1)
        elif slope is not None and slope >= 0.15:
            breach_status = "approaching"
            proj_warn = round((warn_lim - val) / slope, 1)
            proj_crit = round((crit_lim - val) / slope, 1)

    # Observed early-warning lead time: earliest non-nominal precursor -> earliest critical breach.
    first_warn_ts: datetime | None = None
    first_crit_ts: datetime | None = None
    for ev in visible:
        if ev.severity == "warning" and first_warn_ts is None:
            first_warn_ts = ev.event_ts
        elif ev.event_type == "state_change" and first_warn_ts is None:
            msg = (ev.message or "").lower()
            if any(w in msg for w in ("stuck", "degraded", "restricted", "valve")):
                first_warn_ts = ev.event_ts
        if ev.severity == "critical" and first_crit_ts is None:
            # Prefer equipment trip or critical breach over initial warning.
            first_crit_ts = ev.event_ts

    lead_time_s: int | None = None
    if first_warn_ts is not None and first_crit_ts is not None and first_crit_ts > first_warn_ts:
        lead_time_s = int((first_crit_ts - first_warn_ts).total_seconds())

    return OperationalMetrics(
        thermal_slope_c_per_min=slope,
        hottest_signal_key=hottest.key if hottest else None,
        hottest_signal_label=hottest.label if hottest else None,
        hottest_temp_c=hottest.latest_value if hottest else None,
        breach_status=breach_status,
        projected_warn_eta_min=proj_warn,
        projected_crit_eta_min=proj_crit,
        lead_time_before_crit_s=lead_time_s,
        affected_racks=affected_racks,
        total_racks=len(racks),
        observability_pct=obs_pct,
        reporting_signals=reporting_signals,
        total_signals=total_signals,
        power_control_status=power_status,
    )


def _build_causal_chain(
    visible: list[OrderedTelemetryEvent],
    signal_defs: dict[str, SignalDefinition],
) -> list[CausalStep]:
    """Extract a crisp, chronological sequence answering 'what changed first?'."""
    picked: list[CausalStep] = []
    seen_buckets: set[str] = set()

    def add_step(
        ev: OrderedTelemetryEvent,
        stage: str,
        label: str,
        detail: str,
    ) -> None:
        if stage in seen_buckets or len(picked) >= 6:
            return
        seen_buckets.add(stage)
        picked.append(
            CausalStep(
                order=len(picked) + 1,
                ts=ev.event_ts,
                equipment_id=ev.equipment_id,
                signal_key=ev.signal_key,
                event_id=ev.event_id,
                stage=stage,  # type: ignore[arg-type]
                label=label,
                detail=detail,
                severity=ev.severity,
            )
        )

    for ev in visible:
        msg = (ev.message or "").lower()
        defn = signal_defs.get(ev.signal_key)
        short_name = defn.label if defn else ev.signal_key

        if ev.event_type == "state_change" and any(w in msg for w in ("stuck", "valve")):
            add_step(ev, "precursor", "Precursor: valve stuck", ev.message or short_name)
        elif ev.event_type == "alarm" and "flow" in msg:
            add_step(ev, "restriction", "Flow restriction", ev.message or short_name)
        elif (
            ev.event_type == "metric"
            and defn
            and defn.category == "hydronic"
            and ev.severity != "nominal"
        ):
            add_step(
                ev,
                "restriction",
                "Hydronic drop",
                f"{short_name} at {_format_value(ev.value, ev.unit)}",
            )
        elif ev.event_type == "alarm" and any(w in msg for w in ("trip", "overload")):
            add_step(ev, "trip", "Equipment trip", ev.message or short_name)
        elif ev.quality in ("missing", "fault_injected") and ev.event_type == "metric":
            add_step(
                ev,
                "gap",
                "Telemetry gap",
                f"{short_name} stopped reporting ({ev.equipment_id})",
            )
        elif ev.event_type == "alarm" and any(
            k in msg for k in ("ashrae a1", "critical", "exceeded")
        ):
            if ev.severity == "critical":
                add_step(ev, "excursion", "ASHRAE A1 breach", ev.message or short_name)
        elif ev.event_type == "state_change" and any(
            w in msg for w in ("standby", "cutover", "engaged")
        ):
            add_step(ev, "mitigation", "Standby engaged", ev.message or short_name)
        elif (
            ev.event_type == "metric"
            and ev.severity == "warning"
            and "precursor" not in seen_buckets
        ):
            add_step(
                ev,
                "precursor",
                "First warning signal",
                f"{short_name} at {_format_value(ev.value, ev.unit)}",
            )
        elif (
            ev.event_type == "metric"
            and ev.severity == "critical"
            and "excursion" not in seen_buckets
        ):
            add_step(
                ev,
                "excursion",
                "Critical threshold",
                f"{short_name} at {_format_value(ev.value, ev.unit)}",
            )

    # Re-sort strictly by event timestamp and assign sequential order numbers.
    picked.sort(key=lambda s: (s.ts, s.order))
    return [s.model_copy(update={"order": i + 1}) for i, s in enumerate(picked)]


def build_point_in_time_snapshot(
    scenario: ScenarioFile,
    ordered_events: list[OrderedTelemetryEvent],
    cursor_ts: datetime,
    exclude_signals: set[str] | None = None,
) -> SnapshotResult:
    """Compute system state strictly from events with event_ts <= cursor_ts."""
    excluded = exclude_signals or set()
    signal_defs = {s.key: s for s in scenario.signals}

    visible = [e for e in ordered_events if e.event_ts <= cursor_ts]
    future_hidden = len(ordered_events) - len(visible)

    # Track baseline (first valid reading), latest reading, and last good reading per signal.
    baseline: dict[str, float] = {}
    latest_ev: dict[str, OrderedTelemetryEvent] = {}
    last_good_ev: dict[str, OrderedTelemetryEvent] = {}
    first_missing_ts: dict[str, datetime] = {}

    for ev in visible:
        if ev.event_type != "metric":
            continue
        latest_ev[ev.signal_key] = ev
        if ev.value is not None and ev.quality in ("good", "out_of_order"):
            baseline.setdefault(ev.signal_key, ev.value)
            last_good_ev[ev.signal_key] = ev
            first_missing_ts.pop(ev.signal_key, None)
        elif ev.value is None or ev.quality in ("missing", "fault_injected"):
            first_missing_ts.setdefault(ev.signal_key, ev.event_ts)

    signal_snapshots: list[SignalSnapshot] = []
    missing_alerts: list[MissingSignalAlert] = []
    sig_map: dict[str, SignalSnapshot] = {}

    for defn in scenario.signals:
        ev = latest_ev.get(defn.key)
        good = last_good_ev.get(defn.key)
        is_excluded = defn.key in excluded

        if ev is None:
            quality = "fault_injected" if is_excluded else "missing"
            severity: Severity = "nominal"
            threshold_status = (
                "Excluded by fault injection" if is_excluded else "No packets received yet"
            )
            if defn.is_primary or is_excluded:
                missing_alerts.append(
                    MissingSignalAlert(
                        signal_key=defn.key,
                        label=defn.label,
                        equipment_id=defn.equipment_id,
                        is_primary=defn.is_primary,
                        missing_since=cursor_ts,
                        last_good_value=None,
                        last_good_ts=None,
                        reason="fault_injected" if is_excluded else "no_packets_received",
                        impact=(
                            "Primary diagnostic signal unavailable; confidence downgraded."
                            if defn.is_primary
                            else "Secondary telemetry missing; correlation limited."
                        ),
                    )
                )
        else:
            quality = ev.quality
            severity = ev.severity
            threshold_status = (
                "Suppressed by simulated missing-signal injection"
                if quality == "fault_injected"
                else _describe_threshold(ev.value, defn)
            )
            if quality in ("missing", "fault_injected"):
                missing_alerts.append(
                    MissingSignalAlert(
                        signal_key=defn.key,
                        label=defn.label,
                        equipment_id=defn.equipment_id,
                        is_primary=defn.is_primary,
                        missing_since=first_missing_ts.get(defn.key, ev.event_ts),
                        last_good_value=good.value if good else None,
                        last_good_ts=good.event_ts if good else None,
                        reason="fault_injected" if quality == "fault_injected" else "null_reading",
                        impact=(
                            f"Primary signal for {defn.equipment_id} lost; refusing to extrapolate."
                            if defn.is_primary
                            else f"Optional signal for {defn.equipment_id} unavailable."
                        ),
                    )
                )

        delta: float | None = None
        if ev is not None and ev.value is not None and defn.key in baseline:
            delta = round(ev.value - baseline[defn.key], 2)

        snap = SignalSnapshot(
            key=defn.key,
            label=defn.label,
            equipment_id=defn.equipment_id,
            unit=defn.unit,
            category=defn.category,
            bms_point=defn.bms_point,
            is_primary=defn.is_primary,
            standard_ref=defn.standard_ref,
            latest_value=ev.value if ev else None,
            latest_ts=ev.event_ts if ev else None,
            last_good_value=good.value if good else None,
            last_good_ts=good.event_ts if good else None,
            expected_min=defn.expected_min,
            expected_max=defn.expected_max,
            warn_high=defn.warn_high,
            crit_high=defn.crit_high,
            warn_low=defn.warn_low,
            crit_low=defn.crit_low,
            delta_from_baseline=delta,
            quality=quality,
            severity=severity,
            event_id=ev.event_id if ev else None,
            threshold_status=threshold_status,
        )
        signal_snapshots.append(snap)
        sig_map[defn.key] = snap

    # Evaluate equipment status from visible metrics + alarms/state changes.
    recent_messages: dict[str, list[OrderedTelemetryEvent]] = {}
    for ev in visible:
        if ev.event_type in ("alarm", "state_change"):
            recent_messages.setdefault(ev.equipment_id, []).append(ev)

    equipment_states: list[EquipmentSnapshot] = []
    for eq in scenario.equipment:
        eq_sigs = [s for s in signal_snapshots if s.equipment_id == eq.id]
        eq_missing = [s for s in eq_sigs if s.quality in ("missing", "fault_injected")]
        eq_crit = [s for s in eq_sigs if s.severity == "critical"]
        eq_warn = [s for s in eq_sigs if s.severity == "warning"]
        msgs = recent_messages.get(eq.id, [])
        last_msg = msgs[-1].message.lower() if msgs and msgs[-1].message else ""

        status: EquipmentStatus = "nominal"
        reason = "All observed readings within operating limits."

        if eq_crit or any(w in last_msg for w in ("trip", "overload", "offline", "fault")):
            if eq.id == "CRAC-03" and not eq_crit:
                status = "compensating"
                reason = "Ramped up to cover adjacent cooling loss."
            else:
                status = "fault"
                if eq_crit:
                    top = eq_crit[0]
                    reason = f"{top.label}: {top.threshold_status}."
                else:
                    reason = msgs[-1].message or "Critical equipment fault reported."
        elif eq.id == "CRAC-05" and "standby" in last_msg and "engaged" in last_msg:
            status = "standby_active"
            reason = "Standby unit cut in to restore Hall B airflow."
        elif eq.id == "CRAC-03" and (
            eq_warn or any("compensat" in (m.message or "").lower() for m in msgs)
        ):
            status = "compensating"
            top = eq_warn[0] if eq_warn else None
            reason = (
                f"Compensating at elevated load ({top.latest_value:.0f}{top.unit})."
                if top and top.latest_value is not None
                else "Redundant cooling unit compensating."
            )
        elif eq_warn:
            status = "warning"
            top = eq_warn[0]
            reason = f"{top.label}: {top.threshold_status}."
        elif eq_missing:
            status = "degraded_blind"
            names = ", ".join(s.label for s in eq_missing[:2])
            reason = f"Missing telemetry ({names}); blind spot flagged."

        # Choose one crisp primary readout for the schematic node.
        primary = next((s for s in eq_sigs if s.is_primary), eq_sigs[0] if eq_sigs else None)
        p_label = primary.label if primary else None
        if primary is None:
            p_val = None
        elif primary.quality in ("missing", "fault_injected"):
            p_val = "MISSING"
        else:
            p_val = _format_value(primary.latest_value, primary.unit)

        equipment_states.append(
            EquipmentSnapshot(
                id=eq.id,
                name=eq.name,
                role=eq.role,
                zone=eq.zone,
                parent_id=eq.parent_id,
                feeds=eq.feeds,
                is_critical_path=eq.is_critical_path,
                status=status,
                primary_metric_label=p_label,
                primary_metric_value=p_val,
                missing_signal_count=len(eq_missing),
                reason=reason,
            )
        )

    # Determine overall incident status & clear operator reason.
    crit_eq = [e for e in equipment_states if e.status == "fault"]
    warn_eq = [e for e in equipment_states if e.status == "warning"]
    blind_eq = [e for e in equipment_states if e.status == "degraded_blind"]
    standby_engaged = any(e.status == "standby_active" for e in equipment_states)

    if crit_eq:
        overall_status: Severity = "critical"
        names = ", ".join(e.id for e in crit_eq[:3])
        if standby_engaged:
            status_label = "Critical — recovering"
            status_reason = (
                f"Active fault on {names}; standby cooling engaged, thermal recovery underway."
            )
        else:
            status_label = "Critical excursion"
            status_reason = f"Critical fault or ASHRAE A1 limit breach on {names}."
    elif warn_eq:
        overall_status = "warning"
        names = ", ".join(e.id for e in warn_eq[:3])
        status_label = "Warning — precursor"
        status_reason = f"Early degradation detected on {names} before full cooling loss."
    elif missing_alerts:
        overall_status = "warning"
        status_label = "Degraded observability"
        names = ", ".join(m.signal_key for m in missing_alerts[:2])
        status_reason = f"Telemetry missing for {names}; operating in conservative fallback mode."
    elif blind_eq:
        overall_status = "warning"
        status_label = "Degraded observability"
        status_reason = "One or more sensors stopped reporting."
    else:
        overall_status = "nominal"
        status_label = "Nominal baseline"
        status_reason = "All replayed equipment signals are within ASHRAE recommended limits."

    # Active milestone at or before cursor.
    past_milestones = [
        m for m in sorted(scenario.milestones, key=lambda x: x.ts) if m.ts <= cursor_ts
    ]
    active_milestone = past_milestones[-1] if past_milestones else None

    # Build timeline prioritizing alarms, state changes, missing readings, and anomalous metrics.
    # Always include a compact set of meaningful transitions so the timeline stays readable.
    timeline: list[TimelineEntry] = []
    last_metric_status: dict[str, tuple[Severity, str]] = {}
    for ev in visible:
        if ev.event_type in ("alarm", "state_change", "operator_note"):
            timeline.append(_format_timeline_entry(ev, signal_defs))
            continue
        state_pair = (ev.severity, ev.quality)
        prev_pair = last_metric_status.get(ev.signal_key)
        is_first = prev_pair is None
        changed = prev_pair != state_pair
        is_notable = ev.severity != "nominal" or ev.quality in (
            "missing",
            "fault_injected",
            "out_of_order",
        )
        is_primary_first = (
            is_first and ev.signal_key in sig_map and sig_map[ev.signal_key].is_primary
        )
        if changed and (is_notable or is_primary_first):
            timeline.append(_format_timeline_entry(ev, signal_defs))
        last_metric_status[ev.signal_key] = state_pair

    timeline.reverse()  # newest first for active incident triage

    causal_chain = _build_causal_chain(visible, signal_defs)
    metrics = _compute_operational_metrics(
        scenario=scenario,
        visible=visible,
        equipment_states=equipment_states,
        signal_snapshots=signal_snapshots,
        cursor_ts=cursor_ts,
    )

    return SnapshotResult(
        cursor_ts=cursor_ts,
        overall_status=overall_status,
        status_label=status_label,
        status_reason=status_reason,
        active_milestone=active_milestone,
        equipment_states=equipment_states,
        signal_snapshots=signal_snapshots,
        missing_signal_alerts=missing_alerts,
        timeline=timeline,
        causal_chain=causal_chain,
        operational_metrics=metrics,
        events_considered=len(visible),
        future_events_hidden=future_hidden,
        visible_events=visible,
    )
