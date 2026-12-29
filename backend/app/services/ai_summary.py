"""Real-time AI summary executor with telemetry, timeouts, fallbacks, and citation checks."""

from __future__ import annotations

import asyncio
import hashlib
import json
import os
import time
from typing import Any

import httpx

from app.models import (
    AiMode,
    AiSummaryResult,
    ConfidenceLevel,
    EvidenceItem,
    ExecutionTelemetry,
    FallbackKind,
    SafeNextCheck,
    ScenarioFile,
    ToolStepTrace,
)
from app.services.telemetry import SnapshotResult


def _elapsed_ms(start: float) -> float:
    return round((time.perf_counter() - start) * 1000, 2)


def _snapshot_hash(scenario_id: str, snapshot: SnapshotResult, exclude_signals: set[str]) -> str:
    payload = {
        "scenario_id": scenario_id,
        "cursor_ts": snapshot.cursor_ts.isoformat(),
        "events_considered": snapshot.events_considered,
        "excluded": sorted(exclude_signals),
    }
    return hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()[:12]


def _select_evidence(snapshot: SnapshotResult) -> list[EvidenceItem]:
    """Select verified, high-signal evidence points strictly from visible events."""
    candidates: list[EvidenceItem] = []
    event_index = {e.event_id: e for e in snapshot.visible_events}
    sig_map = {s.key: s for s in snapshot.signal_snapshots}

    # Priority 1: critical & missing primary signals, then warning readings.
    def _sig_rank(s) -> tuple[int, int, str]:
        if s.severity == "critical":
            bucket = 0
        elif s.quality in ("missing", "fault_injected"):
            bucket = 1
        elif s.severity == "warning":
            bucket = 2
        else:
            bucket = 3
        return (bucket, 0 if s.is_primary else 1, s.key)

    ordered_sigs = sorted(snapshot.signal_snapshots, key=_sig_rank)

    used_keys: set[str] = set()
    for snap in ordered_sigs:
        if len(candidates) >= 6:
            break
        if snap.severity == "nominal" and snap.quality not in ("missing", "fault_injected"):
            continue
        if snap.event_id is None or snap.latest_ts is None:
            continue
        ev = event_index.get(snap.event_id)
        if ev is None:
            continue
        candidates.append(
            EvidenceItem(
                id=f"E{len(candidates) + 1}",
                event_id=snap.event_id,
                ts=snap.latest_ts,
                equipment_id=snap.equipment_id,
                signal_key=snap.key,
                event_type="metric",
                label=snap.label,
                value=snap.latest_value,
                unit=snap.unit,
                threshold_note=snap.threshold_status,
                severity=snap.severity,
                verified=True,
            )
        )
        used_keys.add(snap.key)

    # Priority 2: key state transitions or alarms (valve stick, blower trip, standby cutover).
    for ev in reversed(snapshot.visible_events):
        if len(candidates) >= 7:
            break
        if ev.event_type in ("alarm", "state_change") and ev.message:
            candidates.append(
                EvidenceItem(
                    id=f"E{len(candidates) + 1}",
                    event_id=ev.event_id,
                    ts=ev.event_ts,
                    equipment_id=ev.equipment_id,
                    signal_key=ev.signal_key,
                    event_type=ev.event_type,
                    label=ev.message,
                    value=ev.value,
                    unit=ev.unit,
                    threshold_note=f"{ev.source_system} ({ev.event_type.replace('_', ' ')})",
                    severity=ev.severity,
                    verified=True,
                )
            )

    # Priority 3: in nominal baseline, cite representative healthy readings + unaffected control.
    if not candidates:
        for snap in snapshot.signal_snapshots:
            if len(candidates) >= 4:
                break
            if snap.event_id and snap.latest_ts and snap.key not in used_keys and snap.is_primary:
                candidates.append(
                    EvidenceItem(
                        id=f"E{len(candidates) + 1}",
                        event_id=snap.event_id,
                        ts=snap.latest_ts,
                        equipment_id=snap.equipment_id,
                        signal_key=snap.key,
                        label=snap.label,
                        value=snap.latest_value,
                        unit=snap.unit,
                        threshold_note=snap.threshold_status,
                        severity=snap.severity,
                        verified=True,
                    )
                )

    # Ensure power control reading is included during active thermal faults to rule out power loss.
    for power_key in ("ups_b1.load_pct", "pdu_b2.load_kw"):
        if len(candidates) >= 7 or power_key in used_keys:
            continue
        p = sig_map.get(power_key)
        if p and p.event_id and p.latest_ts and snapshot.overall_status != "nominal":
            candidates.append(
                EvidenceItem(
                    id=f"E{len(candidates) + 1}",
                    event_id=p.event_id,
                    ts=p.latest_ts,
                    equipment_id=p.equipment_id,
                    signal_key=p.key,
                    label=p.label,
                    value=p.latest_value,
                    unit=p.unit,
                    threshold_note=f"Control check: {p.threshold_status}",
                    severity=p.severity,
                    verified=True,
                )
            )

    return candidates


def verify_citations(
    evidence: list[EvidenceItem],
    snapshot: SnapshotResult,
) -> tuple[list[EvidenceItem], int, int]:
    """Re-verify every evidence citation against the exact visible telemetry event log."""
    event_map = {e.event_id: e for e in snapshot.visible_events}
    verified_items: list[EvidenceItem] = []
    passed = 0

    for item in evidence:
        source = event_map.get(item.event_id)
        is_valid = (
            source is not None
            and source.equipment_id == item.equipment_id
            and source.signal_key == item.signal_key
            and source.event_ts == item.ts
            and source.value == item.value
        )
        if is_valid:
            passed += 1
        verified_items.append(item.model_copy(update={"verified": is_valid}))

    return verified_items, passed, len(verified_items)


def _build_safe_next_check(snapshot: SnapshotResult) -> SafeNextCheck:
    sig_map = {s.key: s for s in snapshot.signal_snapshots}
    missing_keys = {m.signal_key for m in snapshot.missing_signal_alerts}
    valve = sig_map.get("crac04.chw_valve_pos_pct")
    fan = sig_map.get("crac04.fan_speed_pct")
    inlet_b12 = sig_map.get("rack_b12.inlet_temp_c")

    if snapshot.overall_status == "nominal":
        return SafeNextCheck(
            title="Maintain passive ASHRAE TC 9.9 envelope monitoring",
            safety_classification="READ-ONLY · NO ACTUATION",
            requires_onsite=False,
            target_points=["BMS.HB.CRAC04.SUP_T", "BMS.HB.RACKB12.INL_T", "BMS.HB.CHW.FLOW"],
            steps=[
                "No intervention required. Continue polling primary thermal and hydronic points.",
                (
                    "Verify redundant standby unit readiness indicator remains armed "
                    "in read-only view."
                ),
            ],
            expected_healthy=(
                "Supply air 17–20°C, rack inlet 18–27°C, CHW valve tracking within ±5%."
            ),
            do_not_do="Do not alter chilled-water valve setpoints or standby lead/lag schedules.",
            escalation_trigger=(
                "Alert on-call DCRE if any rack inlet exceeds 27°C or valve error > 15%."
            ),
        )

    if not any(k in sig_map for k in ("rack_b12.inlet_temp_c", "crac04.fan_speed_pct")):
        anomalies = [s for s in snapshot.signal_snapshots if s.severity != "nominal"]
        targets = [s.bms_point for s in anomalies[:3]] or [
            m.signal_key for m in snapshot.missing_signal_alerts[:3]
        ] or [s.bms_point for s in snapshot.signal_snapshots[:3]]
        return SafeNextCheck(
            title="Verify flagged equipment points locally in read-only view",
            safety_classification="READ-ONLY · NO ACTUATION",
            requires_onsite=snapshot.overall_status == "critical",
            target_points=targets,
            steps=[
                "Confirm the flagged telemetry values match local BMS/PLC read-only displays.",
                "Audit any missing points for gateway timeout or sensor fault before acting.",
                "Cross-check unaffected control signals to isolate local vs. upstream faults.",
            ],
            expected_healthy=(
                "All flagged signals return inside configured expected operating bands."
            ),
            do_not_do=(
                "Do NOT trigger remote resets or override control loops from unverified data."
            ),
            escalation_trigger=(
                "Escalate to on-call facilities lead if critical state persists > 2 polls."
            ),
        )

    if fan and fan.latest_value is not None and fan.latest_value <= 5.0:
        missing_note = (
            " Inspect return-air RTD wiring/point health because live return telemetry is absent."
            if "crac04.return_air_temp_c" in missing_keys
            else ""
        )
        return SafeNextCheck(
            title="Verify CRAC-04 blower trip state & CHW valve actuator locally (read-only)",
            safety_classification="READ-ONLY · NO ACTUATION",
            requires_onsite=True,
            target_points=[
                "BMS.HB.CRAC04.VLV_FB",
                "BMS.HB.CRAC04.FAN_RPM",
                "BMS.HB.CRAC04.OL_TRIP",
                "BMS.HB.RACKB12.INL_T",
            ],
            steps=[
                (
                    "Confirm standby CRAC-05 and adjacent CRAC-03 are actively holding "
                    "Hall B aisle pressure in read-only BMS view."
                ),
                (
                    "Check CRAC-04 blower overload breaker window and VFD fault code "
                    "visually without resetting power."
                ),
                (
                    "Read local mechanical position indicator on CHW-VALVE-04 and compare "
                    "against commanded 72%+ demand."
                ),
                (
                    "Confirm cold-aisle intake temperatures at RACK-B12/B13 with a "
                    f"calibrated handheld IR probe.{missing_note}"
                ),
            ],
            expected_healthy=(
                "Standby airflow holding rack inlets trending toward < 27°C; "
                "CRAC-04 fault code recorded before maintenance dispatch."
            ),
            do_not_do=(
                "Do NOT remotely reset the CRAC-04 overload breaker or force-override "
                "CHW-VALVE-04 before checking actuator torque and coil DP."
            ),
            escalation_trigger=(
                "Escalate immediately to Facilities Incident Commander if RACK-B12 inlet "
                "remains ≥ 35°C for 2 consecutive polls or CRAC-03/05 trip."
            ),
        )

    if missing_keys and (inlet_b12 is None or inlet_b12.severity == "nominal"):
        missing_list = ", ".join(sorted(missing_keys))
        return SafeNextCheck(
            title="Audit missing BMS telemetry gateway points before taking cooling action",
            safety_classification="READ-ONLY · NO ACTUATION",
            requires_onsite=False,
            target_points=[m.signal_key for m in snapshot.missing_signal_alerts[:4]],
            steps=[
                f"Check Modbus/BACnet polling status for missing signal(s): {missing_list}.",
                (
                    "Cross-check adjacent healthy rack inlet sensors (RACK-B13/B14) to verify "
                    "whether thermal trend is real or a point outage."
                ),
                (
                    "Inspect gateway heartbeat/buffer queue timestamps for packet loss "
                    "before paging mechanical dispatch."
                ),
            ],
            expected_healthy=(
                "Polling quality returns to 'good' with fresh timestamps < 60s old "
                "and stable inlet delta."
            ),
            do_not_do=(
                "Do NOT suppress thermal alarms or manually ramp chilled-water pumps "
                "based on missing/stale data alone."
            ),
            escalation_trigger=(
                "Escalate to onsite walkthrough if primary sensor remains missing > 5 min "
                "alongside rising rack inlet temp."
            ),
        )

    if valve and valve.severity != "nominal":
        return SafeNextCheck(
            title="Inspect CHW-VALVE-04 feedback vs. command & confirm standby CRAC readiness",
            safety_classification="READ-ONLY · NO ACTUATION",
            requires_onsite=False,
            target_points=[
                "BMS.HB.CRAC04.VLV_FB",
                "BMS.HB.CRAC04.VLV_CMD",
                "BMS.HB.CHW.FLOW",
                "BMS.HB.CRAC05.RDY",
            ],
            steps=[
                (
                    "Compare BMS commanded valve % vs. physical actuator feedback % to confirm "
                    "mechanical sticking vs. loop starvation."
                ),
                (
                    "Check CHW-LOOP-B differential pressure and supply water temp to isolate "
                    "local valve vs. central plant fault."
                ),
                (
                    "Confirm standby unit CRAC-05 readiness state is healthy in read-only "
                    "view before escalation."
                ),
            ],
            expected_healthy=(
                "Valve feedback within ±5% of command, CHW flow > 130 L/min, "
                "supply air stabilizing below 20°C."
            ),
            do_not_do=(
                "Do NOT issue a remote valve stroke test during elevated rack inlet load "
                "without change approval."
            ),
            escalation_trigger=(
                "Escalate immediately to thermal incident protocol if RACK-B12 exceeds "
                "27°C (ASHRAE A1 recommended limit)."
            ),
        )

    return SafeNextCheck(
        title="Verify missing-signal path and confirm redundant cooling margin (read-only)",
        safety_classification="READ-ONLY · NO ACTUATION",
        requires_onsite=True,
        target_points=["BMS.HB.RACKB12.INL_T", "BMS.HB.CRAC03.FAN_RPM", "BMS.HB.CHW.FLOW"],
        steps=[
            (
                "Cross-check unaffected adjacent rack inlet sensors and read-only power "
                "load (PDU-B2 / UPS-B1)."
            ),
            (
                "Validate gateway health for any dropped telemetry points prior to "
                "mechanical intervention."
            ),
            "Record current CRAC-03 / CRAC-05 load percentages for shift handoff.",
        ],
        expected_healthy=(
            "All critical-path rack inlets trending below 27°C with redundant cooling "
            "capacity available."
        ),
        do_not_do=(
            "Do NOT extrapolate missing sensor readings or perform remote actuator overrides."
        ),
        escalation_trigger=(
            "Page Facilities Incident Commander if any verified inlet hits ≥ 32°C "
            "(ASHRAE A1 allowable max)."
        ),
    )


def _synthesize_deterministic(
    scenario: ScenarioFile,
    snapshot: SnapshotResult,
    evidence: list[EvidenceItem],
) -> tuple[str, str, str, ConfidenceLevel, int, str | None]:
    """Produce a grounded, non-hallucinated summary directly from verified evidence."""
    sig_map = {s.key: s for s in snapshot.signal_snapshots}
    missing = snapshot.missing_signal_alerts
    ev_by_key: dict[str, EvidenceItem] = {}
    for item in evidence:
        # Preserve the highest-priority (metric) citation when an alarm shares the signal_key.
        ev_by_key.setdefault(item.signal_key, item)

    def cite(key: str) -> str:
        item = ev_by_key.get(key)
        return f" [{item.id}]" if item else ""

    primary_missing = [m for m in missing if m.is_primary]

    # Confidence calculation explicitly penalizes missing primary telemetry.
    score = 94
    score -= len(primary_missing) * 20
    score -= (len(missing) - len(primary_missing)) * 6
    if snapshot.events_considered < 12:
        score -= 8
    score = max(32, min(96, score))

    confidence: ConfidenceLevel
    if score >= 80:
        confidence = "high"
    elif score >= 58:
        confidence = "medium"
    else:
        confidence = "low"

    fallback_banner: str | None = None
    if missing:
        names = ", ".join(m.label for m in missing[:3])
        fallback_banner = (
            f"Missing-signal fallback active: {names} unavailable at this replay cursor. "
            "Summary avoids extrapolating missing values and lowers confidence accordingly."
        )

    inlet_b12 = sig_map.get("rack_b12.inlet_temp_c")
    supply = sig_map.get("crac04.supply_air_temp_c")
    valve = sig_map.get("crac04.chw_valve_pos_pct")
    valve_cmd = sig_map.get("crac04.chw_valve_cmd_pct")
    flow = sig_map.get("chw_loop_b.flow_lpm")
    fan = sig_map.get("crac04.fan_speed_pct")
    ret = sig_map.get("crac04.return_air_temp_c")
    crac03 = sig_map.get("crac03.fan_speed_pct")
    crac05_active = any(
        e.id == "CRAC-05" and e.status == "standby_active" for e in snapshot.equipment_states
    )
    ups = sig_map.get("ups_b1.load_pct")

    if snapshot.overall_status == "nominal":
        headline = f"{scenario.data_hall} cooling and thermal signals remain nominal"
        inlet_txt = (
            f"{inlet_b12.latest_value:.1f}°C{cite('rack_b12.inlet_temp_c')}"
            if inlet_b12 and inlet_b12.latest_value is not None
            else "nominal"
        )
        narrative = (
            f"Through {snapshot.cursor_ts.strftime('%H:%M:%SZ')}, no equipment faults or "
            f"ASHRAE TC 9.9 threshold breaches appear in the ordered replay stream "
            f"({snapshot.events_considered} events). Observed inlet air sits at {inlet_txt} "
            "with no active sensor dropouts."
        )
        root_cause = "No active fault hypothesis — baseline operating envelope."
        return headline, narrative, root_cause, confidence, score, fallback_banner

    # Missing-signal degraded scenario where primary readings vanish without blower trip.
    if missing and (fan is None or fan.latest_value is None or fan.latest_value > 10):
        if inlet_b12 and inlet_b12.latest_value is not None and inlet_b12.severity != "nominal":
            headline = "Rising rack inlet temp with missing primary cooling telemetry"
            missing_list = ", ".join(m.label for m in missing)
            inlet_cite = cite("rack_b12.inlet_temp_c")
            parts = [
                f"Rack B12 inlet reached {inlet_b12.latest_value:.1f}°C{inlet_cite} "
                f"while {missing_list} stopped reporting."
            ]
            if supply and supply.latest_value is not None:
                sup_cite = cite("crac04.supply_air_temp_c")
                parts.append(
                    f"Last observed CRAC-04 supply air is {supply.latest_value:.1f}°C{sup_cite}."
                )
            parts.append(
                "Because primary return/flow telemetry is absent, root-cause certainty is "
                "downgraded and no missing values are imputed."
            )
            root_cause = (
                "Undetermined cooling degradation vs. telemetry gateway loss — verify physical "
                "BMS points before attributing fault solely to CHW or CRAC hardware."
            )
            return headline, " ".join(parts), root_cause, confidence, score, fallback_banner

    # Generic fallback for arbitrary uploaded custom JSON scenarios.
    if not any(k in sig_map for k in ("rack_b12.inlet_temp_c", "crac04.fan_speed_pct")):
        anomalies = [s for s in snapshot.signal_snapshots if s.severity != "nominal"]
        top = anomalies[0] if anomalies else None
        if top is None and missing:
            headline = "Telemetry gap detected — conservative fallback active"
            names = ", ".join(m.label for m in missing[:3])
            narrative = (
                f"Primary signal(s) stopped reporting ({names}) at "
                f"{snapshot.cursor_ts.strftime('%H:%M:%SZ')}. "
                "No missing values are imputed and confidence is downgraded."
            )
            root_cause = "Sensor/gateway outage or unmonitored fault — verify field points locally."
        elif top is not None:
            t_cite = cite(top.key)
            val_txt = (
                f"{top.latest_value:g} {top.unit}".strip()
                if top.latest_value is not None
                else "MISSING"
            )
            headline = f"{top.equipment_id} {top.label} breached {top.severity} limit"
            narrative = (
                f"In custom replay {scenario.data_hall}, {top.label} on {top.equipment_id} "
                f"reached {val_txt}{t_cite} ({top.threshold_status}). "
                f"{len(anomalies)} active anomaly signal(s) and {len(missing)} gap(s) observed."
            )
            root_cause = (
                f"Threshold violation originated on {top.equipment_id}; "
                "verify adjacent upstream equipment before any corrective actuation."
            )
        else:
            headline = f"{scenario.data_hall} custom telemetry remains nominal"
            narrative = (
                f"No threshold breaches or missing signals detected across "
                f"{snapshot.events_considered} ordered events."
            )
            root_cause = "No active fault hypothesis — baseline operating envelope."
        return headline, narrative, root_cause, confidence, score, fallback_banner

    # Precursor stage: valve sticking + rising temp BEFORE fan trip!
    if fan is None or fan.latest_value is None or fan.latest_value > 5:
        headline = "Early cooling degradation: valve stall driving rising supply & inlet air"
        parts = []
        if valve and valve.latest_value is not None:
            cmd_txt = (
                f" vs. {valve_cmd.latest_value:.0f}% commanded"
                if valve_cmd and valve_cmd.latest_value is not None
                else ""
            )
            vlv_cite = cite("crac04.chw_valve_pos_pct")
            parts.append(
                f"CRAC-04 chilled-water valve feedback is stuck near "
                f"{valve.latest_value:.0f}%{cmd_txt}{vlv_cite}."
            )
        if flow and flow.latest_value is not None:
            flw_cite = cite("chw_loop_b.flow_lpm")
            parts.append(f"CHW-LOOP-B flow dropped to {flow.latest_value:.0f} L/min{flw_cite}.")
        if (
            supply
            and supply.latest_value is not None
            and inlet_b12
            and inlet_b12.latest_value is not None
        ):
            sup_cite = cite("crac04.supply_air_temp_c")
            b12_cite = cite("rack_b12.inlet_temp_c")
            parts.append(
                f"Supply air rose to {supply.latest_value:.1f}°C{sup_cite}, "
                f"pushing RACK-B12 inlet to {inlet_b12.latest_value:.1f}°C{b12_cite}."
            )
        if ups and ups.latest_value is not None:
            parts.append(
                f"UPS-B1 load stayed nominal at {ups.latest_value:.0f}%{cite('ups_b1.load_pct')}, "
                "ruling out a power-side anomaly."
            )
        root_cause = (
            "Likely mechanical sticking or actuator slip on CHW-VALVE-04 reducing coil heat "
            "rejection prior to blower overload."
        )
        return headline, " ".join(parts), root_cause, confidence, score, fallback_banner

    # Critical blower trip stage (with or without recovery cutover!).
    if crac05_active:
        headline = "CRAC-04 blower trip contained by standby cutover; rack temps receding"
    else:
        headline = "CRAC-04 cooling trip causing critical Hall B rack inlet excursion"

    parts = [
        f"CRAC-04 blower speed collapsed to {fan.latest_value:.0f}%{cite('crac04.fan_speed_pct')} "
        f"following valve/flow restriction."
    ]
    if inlet_b12 and inlet_b12.latest_value is not None:
        b12_cite = cite("rack_b12.inlet_temp_c")
        parts.append(
            f"RACK-B12 inlet air is at {inlet_b12.latest_value:.1f}°C{b12_cite} "
            f"({inlet_b12.threshold_status})."
        )
    if ret and ret.quality in ("missing", "fault_injected"):
        ret_cite = cite("crac04.return_air_temp_c")
        parts.append(
            f"CRAC-04 return-air telemetry is currently unavailable{ret_cite} — "
            "this blind spot is flagged rather than estimated."
        )
    if crac03 and crac03.latest_value is not None:
        c3_cite = cite("crac03.fan_speed_pct")
        parts.append(
            f"Adjacent CRAC-03 ramped to {crac03.latest_value:.0f}%{c3_cite} compensating."
        )
    if crac05_active:
        parts.append("Standby CRAC-05 is engaged and supplying recovery airflow to ROW-B.")
    if ups and ups.latest_value is not None:
        ups_cite = cite("ups_b1.load_pct")
        parts.append(
            f"UPS-B1 stayed stable at {ups.latest_value:.0f}%{ups_cite}, "
            "isolating the fault to cooling."
        )

    gap_note = (
        " Return-air sensor gap limits confirmation of exact coil ΔT."
        if ret and ret.quality in ("missing", "fault_injected")
        else ""
    )
    root_cause = (
        "Cascading cooling failure: restricted CHW-VALVE-04 flow raised supply air temperature "
        "and forced sustained high blower duty, preceding CRAC-04 overload trip." + gap_note
    )
    return headline, " ".join(parts), root_cause, confidence, score, fallback_banner


async def _call_live_gemini(
    scenario: ScenarioFile,
    snapshot: SnapshotResult,
    evidence: list[EvidenceItem],
    timeout_s: float,
) -> dict[str, Any]:
    """Optional Gemini REST synthesis wrapped strictly inside an asyncio timeout."""
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        raise KeyError("GEMINI_API_KEY is not configured")

    model = os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip()
    evidence_json = [
        {
            "id": e.id,
            "ts": e.ts.isoformat(),
            "equipment_id": e.equipment_id,
            "signal_key": e.signal_key,
            "value": e.value,
            "unit": e.unit,
            "note": e.threshold_note,
        }
        for e in evidence
    ]
    missing = [m.signal_key for m in snapshot.missing_signal_alerts]
    prompt = (
        "You are a data center reliability assistant analyzing SIMULATED telemetry.\n"
        "Respond strictly as compact JSON with keys: headline, narrative, root_cause_hypothesis.\n"
        "Cite evidence IDs like [E1]. Never invent values for missing signals.\n"
        f"Scenario: {scenario.title} ({scenario.data_hall})\n"
        f"Cursor UTC: {snapshot.cursor_ts.isoformat()}\n"
        f"Status: {snapshot.status_label}\n"
        f"Missing signals: {missing}\n"
        f"Verified evidence: {json.dumps(evidence_json)}\n"
    )
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    async with httpx.AsyncClient(timeout=timeout_s) as client:
        resp = await client.post(
            url,
            params={"key": api_key},
            json={
                "contents": [{"parts": [{"text": prompt}]}],
                "generationConfig": {"responseMimeType": "application/json", "temperature": 0.1},
            },
        )
        resp.raise_for_status()
        data = resp.json()
    text = data["candidates"][0]["content"]["parts"][0]["text"]
    parsed = json.loads(text)
    required = ("headline", "narrative", "root_cause_hypothesis")
    if not all(isinstance(parsed.get(k), str) and parsed[k].strip() for k in required):
        raise ValueError("LLM JSON response missing required string fields")
    return parsed


async def _simulate_slow_provider(timeout_s: float) -> None:
    """Deliberately exceed the configured timeout budget so real timeout fallback triggers."""
    await asyncio.sleep(timeout_s + 0.25)


async def generate_ai_summary(
    scenario: ScenarioFile,
    snapshot: SnapshotResult,
    exclude_signals: set[str],
    ai_mode: AiMode = "deterministic",
    timeout_ms: int = 800,
) -> AiSummaryResult:
    """Execute the full summary pipeline with step-level telemetry, timeouts, and fallbacks."""
    total_start = time.perf_counter()
    timeout_s = max(0.05, timeout_ms / 1000.0)
    steps: list[ToolStepTrace] = []

    # Step 1: Evidence extraction from strictly visible events.
    t0 = time.perf_counter()
    evidence = _select_evidence(snapshot)
    steps.append(
        ToolStepTrace(
            step="select_evidence",
            status="degraded" if snapshot.missing_signal_alerts else "ok",
            duration_ms=_elapsed_ms(t0),
            detail=(
                f"{len(evidence)} candidate citations from "
                f"{snapshot.events_considered} visible events"
            ),
        )
    )

    # Step 2: Detect missing-signal conditions before synthesis.
    t0 = time.perf_counter()
    missing_names = [m.signal_key for m in snapshot.missing_signal_alerts]
    steps.append(
        ToolStepTrace(
            step="detect_signal_gaps",
            status="degraded" if missing_names else "ok",
            duration_ms=_elapsed_ms(t0),
            detail=(
                f"{len(missing_names)} gap(s): {', '.join(missing_names[:3])}"
                if missing_names
                else "No missing signals at cursor"
            ),
        )
    )

    # Step 3: Synthesize summary (with real asyncio timeout guard for remote/slow providers).
    t0 = time.perf_counter()
    fallback_triggered = False
    fallback_kind: FallbackKind = "none"
    fallback_reason: str | None = None
    effective_mode: str = "deterministic_grounded"
    provider = "entangl-local-grounded-v1"

    headline, narrative, root_cause, confidence, score, missing_banner = _synthesize_deterministic(
        scenario, snapshot, evidence
    )

    if ai_mode == "simulate_timeout":
        effective_timeout_ms = min(timeout_ms, 200)
        try:
            await asyncio.wait_for(
                _simulate_slow_provider(effective_timeout_ms / 1000.0),
                timeout=effective_timeout_ms / 1000.0,
            )
        except TimeoutError:
            fallback_triggered = True
            fallback_kind = "provider_timeout"
            fallback_reason = (
                f"Simulated LLM provider exceeded timeout budget ({effective_timeout_ms} ms); "
                "served deterministic evidence-grounded fallback."
            )
            steps.append(
                ToolStepTrace(
                    step="synthesize_summary",
                    status="timeout",
                    duration_ms=_elapsed_ms(t0),
                    detail=f"Timed out vs {effective_timeout_ms} ms budget -> local fallback",
                )
            )
    elif ai_mode == "live_llm":
        if not os.getenv("GEMINI_API_KEY", "").strip():
            fallback_triggered = True
            fallback_kind = "no_api_key"
            fallback_reason = (
                "GEMINI_API_KEY is not configured in this environment; "
                "using deterministic evidence-grounded fallback."
            )
            steps.append(
                ToolStepTrace(
                    step="synthesize_summary",
                    status="fallback",
                    duration_ms=_elapsed_ms(t0),
                    detail="No live key set -> zero-key local fallback",
                )
            )
        else:
            try:
                llm_out = await asyncio.wait_for(
                    _call_live_gemini(scenario, snapshot, evidence, timeout_s),
                    timeout=timeout_s,
                )
                headline = llm_out["headline"].strip()
                narrative = llm_out["narrative"].strip()
                root_cause = llm_out["root_cause_hypothesis"].strip()
                effective_mode = "live_llm"
                provider = os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip()
                steps.append(
                    ToolStepTrace(
                        step="synthesize_summary",
                        status="ok",
                        duration_ms=_elapsed_ms(t0),
                        detail=f"Live response from {provider}",
                    )
                )
            except TimeoutError:
                fallback_triggered = True
                fallback_kind = "provider_timeout"
                fallback_reason = (
                    f"Live LLM call exceeded {timeout_ms} ms timeout budget; "
                    "served deterministic grounded fallback."
                )
                steps.append(
                    ToolStepTrace(
                        step="synthesize_summary",
                        status="timeout",
                        duration_ms=_elapsed_ms(t0),
                        detail=f"Live call timed out at {timeout_ms} ms -> fallback",
                    )
                )
            except Exception as exc:
                fallback_triggered = True
                fallback_kind = "provider_error"
                fallback_reason = (
                    f"Live LLM call failed ({type(exc).__name__}); "
                    "served deterministic grounded fallback."
                )
                steps.append(
                    ToolStepTrace(
                        step="synthesize_summary",
                        status="fallback",
                        duration_ms=_elapsed_ms(t0),
                        detail=f"Provider error ({type(exc).__name__}) -> fallback",
                    )
                )
    else:
        steps.append(
            ToolStepTrace(
                step="synthesize_summary",
                status="degraded" if missing_names else "ok",
                duration_ms=_elapsed_ms(t0),
                detail="Deterministic evidence-grounded synthesis",
            )
        )

    if missing_names and not fallback_triggered:
        fallback_triggered = True
        fallback_kind = "missing_signal"
        fallback_reason = (
            f"{len(missing_names)} signal(s) missing; switched to conservative summary "
            "with downgraded confidence."
        )

    # Step 4: Verify every cited evidence item against raw ordered event log.
    t0 = time.perf_counter()
    verified_evidence, passed, total = verify_citations(evidence, snapshot)
    all_passed = passed == total
    if not all_passed:
        fallback_triggered = True
        fallback_kind = "citation_verification_failed"
        fallback_reason = "One or more citations failed exact value/timestamp verification."
        confidence = "low"
        score = min(score, 45)
    steps.append(
        ToolStepTrace(
            step="verify_citations",
            status="ok" if all_passed else "fallback",
            duration_ms=_elapsed_ms(t0),
            detail=f"{passed}/{total} citations matched ordered source events",
        )
    )

    # Step 5: Build strictly read-only safe next check.
    t0 = time.perf_counter()
    next_check = _build_safe_next_check(snapshot)
    steps.append(
        ToolStepTrace(
            step="build_safe_next_check",
            status="ok",
            duration_ms=_elapsed_ms(t0),
            detail=next_check.safety_classification,
        )
    )

    affected_equipment = [
        e.id
        for e in snapshot.equipment_states
        if e.status in ("fault", "warning", "degraded_blind", "compensating")
    ]

    banner_parts = []
    if missing_banner:
        banner_parts.append(missing_banner)
    if fallback_triggered and fallback_kind != "missing_signal" and fallback_reason:
        banner_parts.append(fallback_reason)
    combined_banner = " ".join(banner_parts) if banner_parts else None

    telemetry = ExecutionTelemetry(
        requested_mode=ai_mode,
        effective_mode="live_llm" if effective_mode == "live_llm" else "deterministic_grounded",
        provider=provider,
        timeout_budget_ms=min(timeout_ms, 200) if ai_mode == "simulate_timeout" else timeout_ms,
        total_duration_ms=_elapsed_ms(total_start),
        fallback_triggered=fallback_triggered,
        fallback_kind=fallback_kind,
        fallback_reason=fallback_reason,
        citation_check_passed=all_passed,
        citations_verified=passed,
        citations_total=total,
        snapshot_hash=_snapshot_hash(scenario.id, snapshot, exclude_signals),
        simulated_data=True,
        steps=steps,
    )

    return AiSummaryResult(
        headline=headline,
        narrative=narrative,
        root_cause_hypothesis=root_cause,
        confidence=confidence,
        confidence_score=score,
        affected_equipment=affected_equipment,
        missing_signals=missing_names,
        fallback_banner=combined_banner,
        evidence=verified_evidence,
        safe_next_check=next_check,
        execution=telemetry,
    )
