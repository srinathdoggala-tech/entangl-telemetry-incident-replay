"""Real-time AI summary executor with declarative rules, timeouts, and claim verification."""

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
    ScenarioFile,
    ToolStepTrace,
)
from app.services.claim_verifier import run_full_verification
from app.services.diagnosis_rules import evaluate_diagnosis_rule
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


def _compute_confidence(snapshot: SnapshotResult) -> tuple[ConfidenceLevel, int]:
    primary_missing = sum(1 for m in snapshot.missing_signal_alerts if m.is_primary)
    secondary_missing = len(snapshot.missing_signal_alerts) - primary_missing
    score = 94 - primary_missing * 20 - secondary_missing * 6
    if snapshot.events_considered < 12:
        score -= 8
    score = max(32, min(96, score))
    level: ConfidenceLevel = "high" if score >= 80 else "medium" if score >= 58 else "low"
    return level, score


def _select_evidence(snapshot: SnapshotResult) -> list[EvidenceItem]:
    """Select verified, high-signal evidence points strictly from visible events."""
    candidates: list[EvidenceItem] = []
    event_index = {e.event_id: e for e in snapshot.visible_events}
    sig_map = {s.key: s for s in snapshot.signal_snapshots}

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

    used_keys: set[str] = set()
    for snap in sorted(snapshot.signal_snapshots, key=_sig_rank):
        if len(candidates) >= 6:
            break
        if snap.severity == "nominal" and snap.quality not in ("missing", "fault_injected"):
            continue
        if snap.event_id is None or snap.latest_ts is None or snap.event_id not in event_index:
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
                        event_type="metric",
                        label=snap.label,
                        value=snap.latest_value,
                        unit=snap.unit,
                        threshold_note=snap.threshold_status,
                        severity=snap.severity,
                        verified=True,
                    )
                )

    for p_sig in snapshot.signal_snapshots:
        if len(candidates) >= 7 or p_sig.category != "power" or p_sig.key in used_keys:
            continue
        if p_sig.event_id and p_sig.latest_ts and snapshot.overall_status != "nominal":
            p = sig_map[p_sig.key]
            candidates.append(
                EvidenceItem(
                    id=f"E{len(candidates) + 1}",
                    event_id=p.event_id,
                    ts=p.latest_ts,
                    equipment_id=p.equipment_id,
                    signal_key=p.key,
                    event_type="metric",
                    label=p.label,
                    value=p.latest_value,
                    unit=p.unit,
                    threshold_note=f"Control check: {p.threshold_status}",
                    severity=p.severity,
                    verified=True,
                )
            )
            break

    return candidates


async def _call_live_gemini(
    scenario: ScenarioFile,
    snapshot: SnapshotResult,
    evidence: list[EvidenceItem],
    timeout_s: float,
    transport: httpx.AsyncBaseTransport | None = None,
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
        "Cite evidence IDs like [E1]. Never invent values for missing signals or suggest resets.\n"
        f"Scenario: {scenario.title} ({scenario.data_hall})\n"
        f"Cursor UTC: {snapshot.cursor_ts.isoformat()}\n"
        f"Status: {snapshot.status_label}\n"
        f"Missing signals: {missing}\n"
        f"Verified evidence: {json.dumps(evidence_json)}\n"
    )
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    async with httpx.AsyncClient(timeout=timeout_s, transport=transport) as client:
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


def _build_hallucinated_draft(evidence: list[EvidenceItem]) -> dict[str, str]:
    """Deterministic adversarial draft proving prose + safety claim verification works live."""
    numeric_ev = next((e for e in evidence if e.value is not None and e.unit == "°C"), None)
    if numeric_ev and numeric_ev.value is not None:
        bad_val = round(numeric_ev.value + 12.5, 1)
        cite = f"[{numeric_ev.id}]"
        return {
            "headline": "Simulated hallucinated LLM output (intercepted)",
            "narrative": (
                f"Equipment spiked to {bad_val}°C {cite} and requires immediate action. "
                "Reset the breaker remotely to restore operation."
            ),
            "root_cause_hypothesis": "Unverified claim citing [E99] outside source telemetry.",
        }
    return {
        "headline": "Simulated hallucinated LLM output (intercepted)",
        "narrative": "Temperature jumped to 49.0°C [E99]; force-override the valve now.",
        "root_cause_hypothesis": "Unsupported claim from simulated bad provider payload.",
    }


async def _simulate_slow_provider(timeout_s: float) -> None:
    await asyncio.sleep(timeout_s + 0.25)


async def generate_ai_summary(
    scenario: ScenarioFile,
    snapshot: SnapshotResult,
    exclude_signals: set[str],
    ai_mode: AiMode = "deterministic",
    timeout_ms: int = 800,
    llm_transport: httpx.AsyncBaseTransport | None = None,
) -> AiSummaryResult:
    """Execute the full traced summary pipeline with timeouts, fallbacks & claim checks."""
    total_start = time.perf_counter()
    timeout_s = max(0.05, timeout_ms / 1000.0)
    steps: list[ToolStepTrace] = []

    t0 = time.perf_counter()
    evidence = _select_evidence(snapshot)
    steps.append(
        ToolStepTrace(
            step="select_evidence",
            status="degraded" if snapshot.missing_signal_alerts else "ok",
            duration_ms=_elapsed_ms(t0),
            detail=f"{len(evidence)} candidate citations from {snapshot.events_considered} events",
        )
    )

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

    # Deterministic declarative baseline (always computed as zero-hallucination fallback).
    draft = evaluate_diagnosis_rule(scenario, snapshot, evidence)
    confidence, score = _compute_confidence(snapshot)
    headline = draft.headline
    narrative = draft.narrative
    root_cause = draft.root_cause_hypothesis
    next_check = draft.safe_next_check
    missing_banner: str | None = None
    if snapshot.missing_signal_alerts:
        names = ", ".join(m.label for m in snapshot.missing_signal_alerts[:3])
        missing_banner = (
            f"Missing-signal fallback active: {names} unavailable at this replay cursor. "
            "Summary avoids extrapolating missing values and lowers confidence accordingly."
        )

    t0 = time.perf_counter()
    fallback_triggered = False
    fallback_kind: FallbackKind = "none"
    fallback_reason: str | None = None
    effective_mode = "deterministic_grounded"
    provider = f"rule-engine:{draft.rule_id}"
    budget_ms = timeout_ms
    candidate_narrative = narrative
    candidate_root_cause = root_cause

    if ai_mode == "simulate_timeout":
        budget_ms = min(timeout_ms, 200)
        try:
            await asyncio.wait_for(
                _simulate_slow_provider(budget_ms / 1000.0),
                timeout=budget_ms / 1000.0,
            )
        except TimeoutError:
            fallback_triggered = True
            fallback_kind = "provider_timeout"
            fallback_reason = (
                f"Simulated LLM provider exceeded timeout budget ({budget_ms} ms); "
                "served deterministic evidence-grounded fallback."
            )
            steps.append(
                ToolStepTrace(
                    step="synthesize_summary",
                    status="timeout",
                    duration_ms=_elapsed_ms(t0),
                    detail=f"Timed out vs {budget_ms} ms budget -> local fallback",
                )
            )
    elif ai_mode == "simulate_hallucination":
        bad = _build_hallucinated_draft(evidence)
        candidate_narrative = bad["narrative"]
        candidate_root_cause = bad["root_cause_hypothesis"]
        provider = "simulated-bad-llm"
        steps.append(
            ToolStepTrace(
                step="synthesize_summary",
                status="degraded",
                duration_ms=_elapsed_ms(t0),
                detail="Adversarial LLM draft queued for claim verification",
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
                    _call_live_gemini(scenario, snapshot, evidence, timeout_s, llm_transport),
                    timeout=timeout_s,
                )
                headline = llm_out["headline"].strip()
                candidate_narrative = llm_out["narrative"].strip()
                candidate_root_cause = llm_out["root_cause_hypothesis"].strip()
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
                detail=f"Declarative rule '{draft.rule_id}'",
            )
        )

    # Full structured + prose-level claim & safety verification.
    t0 = time.perf_counter()
    report = run_full_verification(
        evidence,
        snapshot,
        candidate_narrative,
        candidate_root_cause,
        check_safety=(effective_mode == "live_llm" or ai_mode == "simulate_hallucination"),
    )
    if not report.all_passed:
        issue_text = "; ".join(report.prose_issues[:3]) or "structured citation mismatch"
        fallback_triggered = True
        fallback_kind = "citation_verification_failed"
        fallback_reason = (
            f"Claim verifier rejected unsafe/ungrounded output ({issue_text}); "
            "served verified deterministic fallback."
        )
        effective_mode = "deterministic_grounded"
        provider = f"rule-engine:{draft.rule_id} (guardrail)"
        headline = draft.headline
        narrative = draft.narrative
        root_cause = draft.root_cause_hypothesis
        confidence = "medium" if score >= 58 else "low"
        score = min(score, 72)
        steps.append(
            ToolStepTrace(
                step="verify_citations",
                status="fallback",
                duration_ms=_elapsed_ms(t0),
                detail=f"Rejected draft ({len(report.prose_issues)} prose issue(s)) -> fallback",
            )
        )
    else:
        narrative = candidate_narrative
        root_cause = candidate_root_cause
        steps.append(
            ToolStepTrace(
                step="verify_citations",
                status="ok",
                duration_ms=_elapsed_ms(t0),
                detail=(
                    f"{report.structured_passed}/{report.structured_total} citations & "
                    "prose claims verified"
                ),
            )
        )

    if missing_names and not fallback_triggered:
        fallback_triggered = True
        fallback_kind = "missing_signal"
        fallback_reason = (
            f"{len(missing_names)} signal(s) missing; switched to conservative summary "
            "with downgraded confidence."
        )

    t0 = time.perf_counter()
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
        timeout_budget_ms=budget_ms,
        total_duration_ms=_elapsed_ms(total_start),
        fallback_triggered=fallback_triggered,
        fallback_kind=fallback_kind,
        fallback_reason=fallback_reason,
        citation_check_passed=report.all_passed,
        citations_verified=report.structured_passed,
        citations_total=report.structured_total,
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
        evidence=report.evidence,
        safe_next_check=next_check,
        execution=telemetry,
    )
