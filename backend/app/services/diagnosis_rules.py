"""Declarative, equipment-agnostic fault diagnosis rules for telemetry replay.

Rules operate on semantic categories (`thermal`, `airflow`, `hydronic`, `control`, `power`)
and equipment roles (`cooling_unit`, `rack`, `chw_loop`, `power`) rather than hardcoded
fixture IDs — so uploaded custom JSON scenarios work with the exact same engine.
"""

from __future__ import annotations

from dataclasses import dataclass

from app.models import EvidenceItem, SafeNextCheck, ScenarioFile, SignalSnapshot
from app.services.telemetry import SnapshotResult


@dataclass(frozen=True)
class DiagnosisDraft:
    rule_id: str
    headline: str
    narrative: str
    root_cause_hypothesis: str
    safe_next_check: SafeNextCheck


def _cite_map(evidence: list[EvidenceItem]) -> dict[str, str]:
    by_key: dict[str, str] = {}
    for item in evidence:
        by_key.setdefault(item.signal_key, f" [{item.id}]")
    return by_key


def _find_first(
    signals: list[SignalSnapshot],
    *,
    category: str | None = None,
    severity_in: tuple[str, ...] | None = None,
    missing_only: bool = False,
    equipment_role_ids: set[str] | None = None,
) -> SignalSnapshot | None:
    for sig in signals:
        if category and sig.category != category:
            continue
        if severity_in and sig.severity not in severity_in:
            continue
        if missing_only and sig.quality not in ("missing", "fault_injected"):
            continue
        if equipment_role_ids is not None and sig.equipment_id not in equipment_role_ids:
            continue
        return sig
    return None


def _find_control_divergence(
    signals: list[SignalSnapshot],
) -> tuple[SignalSnapshot, SignalSnapshot, float] | None:
    """Detect any commanded vs. feedback control pair diverging by >= 15 points."""
    cmds = [s for s in signals if s.category == "control" and "cmd" in s.key.lower()]
    fbs = [s for s in signals if s.category == "control" and "cmd" not in s.key.lower()]
    for fb in fbs:
        if fb.latest_value is None:
            continue
        match = next((c for c in cmds if c.equipment_id == fb.equipment_id), None)
        if match and match.latest_value is not None:
            gap = match.latest_value - fb.latest_value
            if abs(gap) >= 15.0:
                return fb, match, gap
    return None


def _power_control_note(
    signals: list[SignalSnapshot],
    cites: dict[str, str],
) -> str:
    power = _find_first(signals, category="power")
    if power is None or power.latest_value is None:
        return ""
    if power.severity == "nominal":
        return (
            f"{power.equipment_id} remained steady at {power.latest_value:.0f}{power.unit}"
            f"{cites.get(power.key, '')}, isolating the incident away from power."
        )
    return (
        f"{power.equipment_id} also shows {power.severity} load at "
        f"{power.latest_value:.0f}{power.unit}{cites.get(power.key, '')}."
    )


def _compensating_note(snapshot: SnapshotResult, cites: dict[str, str]) -> str:
    comp = next((e for e in snapshot.equipment_states if e.status == "compensating"), None)
    standby = next((e for e in snapshot.equipment_states if e.status == "standby_active"), None)
    parts: list[str] = []
    if comp:
        sig = next(
            (
                s
                for s in snapshot.signal_snapshots
                if s.equipment_id == comp.id and s.latest_value is not None
            ),
            None,
        )
        if sig and sig.latest_value is not None:
            parts.append(
                f"Adjacent {comp.id} ramped to {sig.latest_value:.0f}{sig.unit}"
                f"{cites.get(sig.key, '')} compensating."
            )
    if standby:
        parts.append(f"Standby {standby.id} is actively supplying recovery capacity.")
    return " ".join(parts)


def evaluate_diagnosis_rule(
    scenario: ScenarioFile,
    snapshot: SnapshotResult,
    evidence: list[EvidenceItem],
) -> DiagnosisDraft:
    """Evaluate ordered declarative fault rules against the current point-in-time snapshot."""
    sigs = snapshot.signal_snapshots
    cites = _cite_map(evidence)
    missing = snapshot.missing_signal_alerts
    rack_ids = {e.id for e in scenario.equipment if e.role == "rack"}
    cooler_ids = {e.id for e in scenario.equipment if e.role == "cooling_unit"}

    tripped_airflow = next(
        (
            s
            for s in sigs
            if s.category == "airflow"
            and s.equipment_id in cooler_ids
            and s.latest_value is not None
            and s.severity == "critical"
            and s.latest_value <= 10.0
        ),
        None,
    )
    hot_rack = max(
        (
            s
            for s in sigs
            if s.category == "thermal"
            and s.equipment_id in rack_ids
            and s.latest_value is not None
            and s.severity != "nominal"
        ),
        key=lambda s: s.latest_value or -999.0,
        default=None,
    )
    supply_warn = _find_first(
        sigs, category="thermal", severity_in=("warning", "critical"), equipment_role_ids=cooler_ids
    )
    hydronic_low = _find_first(sigs, category="hydronic", severity_in=("warning", "critical"))
    divergence = _find_control_divergence(sigs)
    power_note = _power_control_note(sigs, cites)
    comp_note = _compensating_note(snapshot, cites)
    standby_on = any(e.status == "standby_active" for e in snapshot.equipment_states)

    # Rule 1: Nominal baseline (zero anomalies, zero missing signals).
    if snapshot.overall_status == "nominal":
        first_rack = _find_first(sigs, category="thermal", equipment_role_ids=rack_ids)
        val_txt = (
            f"{first_rack.latest_value:.1f}{first_rack.unit}{cites.get(first_rack.key, '')}"
            if first_rack and first_rack.latest_value is not None
            else "nominal bounds"
        )
        return DiagnosisDraft(
            rule_id="nominal_baseline",
            headline=f"{scenario.data_hall} cooling and thermal signals remain nominal",
            narrative=(
                f"Through {snapshot.cursor_ts.strftime('%H:%M:%SZ')}, no threshold breaches "
                f"or sensor gaps appear across {snapshot.events_considered} ordered events. "
                f"Representative inlet reading sits at {val_txt}."
            ),
            root_cause_hypothesis="No active fault hypothesis — baseline operating envelope.",
            safe_next_check=SafeNextCheck(
                title="Maintain passive envelope monitoring",
                safety_classification="READ-ONLY · NO ACTUATION",
                requires_onsite=False,
                target_points=[s.bms_point for s in sigs if s.is_primary][:3],
                steps=[
                    "Continue polling primary thermal, airflow, and hydronic points.",
                    "Confirm standby cooling readiness indicator remains armed in read-only view.",
                ],
                expected_healthy="All primary signals stay inside configured operating bands.",
                do_not_do="Do not alter valve setpoints or standby lead/lag schedules.",
                escalation_trigger=(
                    "Alert on-call engineer if any rack inlet breaches warning high."
                ),
            ),
        )

    # Rule 2: Critical cooling-unit trip (with optional recovery cutover and missing-sensor note).
    if tripped_airflow is not None:
        unit_id = tripped_airflow.equipment_id
        headline = (
            f"{unit_id} airflow trip contained by standby cutover; temps receding"
            if standby_on
            else f"{unit_id} cooling trip driving {scenario.data_hall} thermal excursion"
        )
        parts = [
            f"{unit_id} {tripped_airflow.label.lower()} dropped to "
            f"{tripped_airflow.latest_value:.0f}{tripped_airflow.unit}"
            f"{cites.get(tripped_airflow.key, '')}."
        ]
        if hot_rack and hot_rack.latest_value is not None:
            parts.append(
                f"{hot_rack.equipment_id} inlet is at {hot_rack.latest_value:.1f}{hot_rack.unit}"
                f"{cites.get(hot_rack.key, '')} ({hot_rack.threshold_status})."
            )
        if missing:
            gap = missing[0]
            parts.append(
                f"{gap.label} is unavailable{cites.get(gap.signal_key, '')} — "
                "blind spot flagged rather than estimated."
            )
        if comp_note:
            parts.append(comp_note)
        if power_note:
            parts.append(power_note)

        gap_clause = (
            f" Missing {missing[0].label.lower()} limits full delta-T confirmation."
            if missing
            else ""
        )
        root_cause = (
            (
                f"Cascading cooling loss on {unit_id}: upstream flow/control restriction "
                f"elevated thermal duty prior to blower trip.{gap_clause}"
            )
            if divergence or hydronic_low
            else (
                f"Airflow loss on {unit_id} removed active cooling from downstream rack(s)."
                f"{gap_clause}"
            )
        )
        target_pts = [tripped_airflow.bms_point]
        if divergence:
            target_pts.append(divergence[0].bms_point)
        if hot_rack:
            target_pts.append(hot_rack.bms_point)
        if missing:
            target_pts.append(missing[0].signal_key)
        gap_step = (
            f" Inspect wiring and gateway polling for missing point {missing[0].signal_key}."
            if missing
            else ""
        )
        return DiagnosisDraft(
            rule_id="cooling_unit_trip",
            headline=headline,
            narrative=" ".join(parts),
            root_cause_hypothesis=root_cause,
            safe_next_check=SafeNextCheck(
                title=f"Verify {unit_id} trip state & upstream actuator locally (read-only)",
                safety_classification="READ-ONLY · NO ACTUATION",
                requires_onsite=True,
                target_points=target_pts[:4],
                steps=[
                    (
                        "Confirm redundant/standby units hold cold-aisle pressure "
                        "in read-only BMS view."
                    ),
                    (
                        f"Inspect {unit_id} overload breaker window and VFD fault code "
                        "without resetting."
                    ),
                    "Read local mechanical valve position indicator vs. commanded demand.",
                    (
                        "Verify downstream rack intake temperatures with a handheld "
                        f"IR probe.{gap_step}"
                    ),
                ],
                expected_healthy=(
                    "Standby airflow trending inlets back inside recommended limits; "
                    "fault code recorded before maintenance dispatch."
                ),
                do_not_do=(
                    f"Do NOT remotely reset {unit_id} overload or force-override actuators "
                    "before checking torque and coil DP."
                ),
                escalation_trigger=(
                    "Escalate to Incident Commander if any rack inlet stays >= 35°C "
                    "for 2 consecutive polls or redundant unit trips."
                ),
            ),
        )

    # Rule 3: Missing primary telemetry while thermal readings rise (or standalone gap).
    if missing and (hot_rack is not None or not hydronic_low and not divergence):
        names = ", ".join(m.label for m in missing[:3])
        if hot_rack and hot_rack.latest_value is not None:
            parts = [
                f"{hot_rack.equipment_id} inlet reached "
                f"{hot_rack.latest_value:.1f}{hot_rack.unit}{cites.get(hot_rack.key, '')} "
                f"while {names} stopped reporting."
            ]
            if supply_warn and supply_warn.latest_value is not None:
                parts.append(
                    f"Last observed {supply_warn.label.lower()} is "
                    f"{supply_warn.latest_value:.1f}{supply_warn.unit}"
                    f"{cites.get(supply_warn.key, '')}."
                )
            parts.append(
                "Root-cause certainty is downgraded and no missing values are imputed."
            )
            return DiagnosisDraft(
                rule_id="degraded_observability_warming",
                headline="Rising rack temperature with missing primary cooling telemetry",
                narrative=" ".join(parts),
                root_cause_hypothesis=(
                    "Undetermined cooling degradation vs. telemetry gateway loss — verify physical "
                    "BMS points before attributing fault solely to mechanical hardware."
                ),
                safe_next_check=SafeNextCheck(
                    title="Verify missing-signal path and adjacent inlets (read-only)",
                    safety_classification="READ-ONLY · NO ACTUATION",
                    requires_onsite=True,
                    target_points=[m.signal_key for m in missing[:3]] + [hot_rack.bms_point],
                    steps=[
                        f"Check protocol polling status for missing signal(s): {names}.",
                        "Cross-check unaffected adjacent rack inlet sensors and power load.",
                        "Record current redundant cooling duty before dispatching mechanical crew.",
                    ],
                    expected_healthy="Missing points resume < 60s age; inlets trend below warning.",
                    do_not_do="Do NOT extrapolate missing readings or suppress thermal alarms.",
                    escalation_trigger="Escalate immediately if verified inlet hits >= 32°C.",
                ),
            )

        return DiagnosisDraft(
            rule_id="telemetry_gap_only",
            headline="Telemetry gap detected — conservative fallback active",
            narrative=(
                f"Primary signal(s) stopped reporting ({names}) through "
                f"{snapshot.cursor_ts.strftime('%H:%M:%SZ')}. No values are imputed and "
                "confidence is lowered accordingly."
            ),
            root_cause_hypothesis=(
                "Gateway polling timeout or sensor fault — insufficient evidence for "
                "mechanical root-cause attribution."
            ),
            safe_next_check=SafeNextCheck(
                title="Audit missing BMS gateway points before cooling intervention",
                safety_classification="READ-ONLY · NO ACTUATION",
                requires_onsite=False,
                target_points=[m.signal_key for m in missing[:4]],
                steps=[
                    f"Inspect gateway polling queue for missing signal(s): {names}.",
                    "Cross-check adjacent sensors to distinguish point outage from thermal trend.",
                    "Confirm gateway heartbeat timestamps remain fresh.",
                ],
                expected_healthy="Polling quality returns to good with fresh timestamps < 60s old.",
                do_not_do="Do NOT manually ramp pumps or suppress alarms from missing data alone.",
                escalation_trigger="Escalate to onsite check if gap persists > 5 min.",
            ),
        )

    # Rule 4: Precursor actuator divergence / hydronic restriction before full trip.
    if divergence or hydronic_low:
        parts = []
        if divergence:
            fb, cmd, _ = divergence
            parts.append(
                f"{fb.equipment_id} {fb.label.lower()} is stuck near "
                f"{fb.latest_value:.0f}{fb.unit}{cites.get(fb.key, '')} "
                f"(vs. {cmd.latest_value:.0f}{cmd.unit} commanded)."
            )
        if hydronic_low and hydronic_low.latest_value is not None:
            parts.append(
                f"{hydronic_low.equipment_id} {hydronic_low.label.lower()} dropped to "
                f"{hydronic_low.latest_value:.0f}{hydronic_low.unit}"
                f"{cites.get(hydronic_low.key, '')}."
            )
        if supply_warn and supply_warn.latest_value is not None:
            parts.append(
                f"Supply air climbed to {supply_warn.latest_value:.1f}{supply_warn.unit}"
                f"{cites.get(supply_warn.key, '')}."
            )
        if hot_rack and hot_rack.latest_value is not None:
            parts.append(
                f"{hot_rack.equipment_id} inlet reached "
                f"{hot_rack.latest_value:.1f}{hot_rack.unit}{cites.get(hot_rack.key, '')}."
            )
        if power_note:
            parts.append(power_note)

        target_pts = []
        if divergence:
            target_pts.extend([divergence[0].bms_point, divergence[1].bms_point])
        if hydronic_low:
            target_pts.append(hydronic_low.bms_point)
        return DiagnosisDraft(
            rule_id="actuator_or_hydronic_precursor",
            headline="Early cooling degradation: control/flow restriction before full trip",
            narrative=" ".join(parts),
            root_cause_hypothesis=(
                "Likely mechanical sticking or actuator slip reducing coil heat rejection "
                "ahead of downstream rack excursion or overload trip."
            ),
            safe_next_check=SafeNextCheck(
                title="Compare actuator feedback vs. command & confirm standby readiness",
                safety_classification="READ-ONLY · NO ACTUATION",
                requires_onsite=False,
                target_points=target_pts[:4] or [s.bms_point for s in sigs[:3]],
                steps=[
                    "Compare commanded valve % vs. physical actuator feedback % in BMS.",
                    (
                        "Check loop differential pressure and supply water temp to isolate "
                        "plant vs. unit."
                    ),
                    "Confirm standby unit readiness indicator is healthy before escalation.",
                ],
                expected_healthy="Actuator tracking within ±5% of command and stable flow.",
                do_not_do=(
                    "Do NOT run a remote valve stroke test under elevated load without approval."
                ),
                escalation_trigger="Escalate if any rack inlet crosses ASHRAE recommended 27°C.",
            ),
        )

    # Rule 5: Generic threshold violation (works for any uploaded custom asset/signal).
    anomalies = [s for s in sigs if s.severity != "nominal"]
    top = anomalies[0]
    val_txt = (
        f"{top.latest_value:g} {top.unit}".strip() if top.latest_value is not None else "MISSING"
    )
    return DiagnosisDraft(
        rule_id="generic_threshold_breach",
        headline=f"{top.equipment_id} {top.label} breached {top.severity} threshold",
        narrative=(
            f"In {scenario.data_hall}, {top.label} on {top.equipment_id} reached "
            f"{val_txt}{cites.get(top.key, '')} ({top.threshold_status}). "
            f"{len(anomalies)} active anomaly signal(s) observed."
        ),
        root_cause_hypothesis=(
            f"Threshold violation originated on {top.equipment_id}; verify upstream "
            "dependencies and local displays before corrective actuation."
        ),
        safe_next_check=SafeNextCheck(
            title=f"Verify {top.equipment_id} flagged points locally (read-only)",
            safety_classification="READ-ONLY · NO ACTUATION",
            requires_onsite=snapshot.overall_status == "critical",
            target_points=[s.bms_point for s in anomalies[:3]],
            steps=[
                "Confirm the flagged telemetry matches local BMS/PLC read-only displays.",
                "Audit gateway freshness and cross-check unaffected control signals.",
            ],
            expected_healthy="Flagged readings return inside configured operating bands.",
            do_not_do=(
                "Do NOT trigger remote resets or override control loops from unverified data."
            ),
            escalation_trigger="Escalate to on-call lead if critical state persists > 2 polls.",
        ),
    )
