"""Point-in-time telemetry snapshot builder with zero future-data leakage."""

from __future__ import annotations

from datetime import datetime
from typing import NamedTuple

from app.models import (
    EquipmentSnapshot,
    EquipmentStatus,
    Milestone,
    MissingSignalAlert,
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
        events_considered=len(visible),
        future_events_hidden=future_hidden,
        visible_events=visible,
    )
