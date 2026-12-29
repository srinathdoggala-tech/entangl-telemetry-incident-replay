"""Prose-level and structured claim verifier to catch LLM hallucinations and unsafe advice."""

from __future__ import annotations

import re
from typing import NamedTuple

from app.models import EvidenceItem
from app.services.telemetry import SnapshotResult

_CITATION_TOKEN = re.compile(r"\[E(\d+)\]")
_NUMBER_RE = re.compile(r"(?<![A-Za-z0-9_.-])(-?\d+(?:\.\d+)?)\s*(°C|C|%|L/min|L/m|kPa|RPM)?")
_UNSAFE_ACTUATION_RE = re.compile(
    r"\b(reset(?:\s+the)?\s+(?:breaker|overload|vfd|unit|alarm)|"
    r"force[- ]override|override(?:\s+the)?\s+valve|"
    r"disable(?:\s+the)?\s+alarm|suppress(?:\s+the)?\s+alarm|"
    r"manually\s+close|shut\s+down\s+rack)\b",
    re.IGNORECASE,
)
_NEGATION_RE = re.compile(r"\b(do\s+not|don't|never|avoid|without|refuse|must\s+not)\b", re.I)


class VerificationReport(NamedTuple):
    evidence: list[EvidenceItem]
    structured_passed: int
    structured_total: int
    prose_issues: list[str]
    all_passed: bool


def _tolerance_for(unit: str) -> float:
    if unit in ("%", "L/min", "L/m", "kPa", "RPM"):
        return 1.2  # allow integer rounding on whole-number displays
    return 0.3  # °C rounding tolerance


def verify_citations(
    evidence: list[EvidenceItem],
    snapshot: SnapshotResult,
) -> tuple[list[EvidenceItem], int, int]:
    """Re-verify every structured evidence citation against exact visible source events."""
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


def verify_narrative_claims(
    text: str,
    evidence: list[EvidenceItem],
    check_safety: bool = True,
) -> list[str]:
    """Check prose for dangling citations, drifted numbers next to [E#], and unsafe advice."""
    issues: list[str] = []
    by_id = {e.id: e for e in evidence}

    # 1. Catch dangling [E99] citations that don't exist in verified evidence.
    for match in _CITATION_TOKEN.finditer(text):
        cid = f"E{match.group(1)}"
        if cid not in by_id:
            issues.append(f"Dangling citation [{cid}] not present in verified evidence")
            continue

        item = by_id[cid]
        if item.value is None:
            continue

        # 2. Check the closest numeric reading with a matching unit just before [E#].
        window_start = max(0, match.start() - 36)
        snippet = text[window_start : match.start()]
        unit_candidates = [m for m in _NUMBER_RE.finditer(snippet)]
        if not unit_candidates:
            continue

        last = unit_candidates[-1]
        claimed_val = float(last.group(1))
        claimed_unit = (last.group(2) or "").replace("L/m", "L/min")
        item_unit = item.unit.replace("L/m", "L/min")

        # Only compare when units match (or °C vs C) so e.g. '24h' or '72% cmd' isn't false-flagged.
        units_compatible = bool(claimed_unit) and (
            claimed_unit == item_unit or (claimed_unit == "C" and item_unit == "°C")
        )
        if units_compatible:
            tol = _tolerance_for(item_unit)
            if abs(claimed_val - item.value) > tol:
                issues.append(
                    f"Prose claim {claimed_val:g}{claimed_unit} conflicts with "
                    f"[{cid}] source value {item.value:g}{item.unit}"
                )

    # 3. Catch non-negated unsafe actuation instructions in AI prose.
    if check_safety:
        for sentence in re.split(r"(?<=[.!?;])\s+", text):
            unsafe = _UNSAFE_ACTUATION_RE.search(sentence)
            if unsafe and not _NEGATION_RE.search(sentence[: unsafe.end() + 12]):
                issues.append(f"Unsafe actuation instruction detected: '{unsafe.group(0)}'")

    return issues


def run_full_verification(
    evidence: list[EvidenceItem],
    snapshot: SnapshotResult,
    narrative: str,
    root_cause: str,
    check_safety: bool = True,
) -> VerificationReport:
    """Run both structured event-log verification and prose-level claim checks."""
    verified_items, passed, total = verify_citations(evidence, snapshot)
    prose_issues = verify_narrative_claims(
        f"{narrative} {root_cause}",
        verified_items,
        check_safety=check_safety,
    )
    all_ok = (passed == total) and (len(prose_issues) == 0)
    return VerificationReport(
        evidence=verified_items,
        structured_passed=passed,
        structured_total=total,
        prose_issues=prose_issues,
        all_passed=all_ok,
    )
