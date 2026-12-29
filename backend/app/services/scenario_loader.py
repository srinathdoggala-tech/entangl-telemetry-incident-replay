"""Local JSON scenario loader with strict schema validation and SHA-256 fingerprinting."""

from __future__ import annotations

import hashlib
from functools import lru_cache
from pathlib import Path

from app.models import (
    ScenarioDetail,
    ScenarioFile,
    ScenarioSummary,
    SignalSeriesPoint,
)
from app.services.ordering import order_events

DEFAULT_SCENARIO_DIR = Path(__file__).resolve().parents[2] / "data" / "scenarios"


class ScenarioNotFoundError(KeyError):
    """Raised when a requested scenario ID does not exist."""


def _load_scenario_tuple(scenario_dir: str) -> dict[str, tuple[ScenarioFile, str]]:
    root = Path(scenario_dir)
    loaded: dict[str, tuple[ScenarioFile, str]] = {}
    if not root.exists():
        return loaded
    for path in sorted(root.glob("*.json")):
        raw_bytes = path.read_bytes()
        digest = hashlib.sha256(raw_bytes).hexdigest()[:16]
        scenario = ScenarioFile.model_validate_json(raw_bytes)
        loaded[scenario.id] = (scenario, digest)
    return loaded


@lru_cache(maxsize=8)
def _cached_scenarios(scenario_dir: str) -> dict[str, tuple[ScenarioFile, str]]:
    return _load_scenario_tuple(scenario_dir)


def clear_scenario_cache() -> None:
    _cached_scenarios.cache_clear()


def get_scenario_file(
    scenario_id: str, scenario_dir: Path | None = None
) -> tuple[ScenarioFile, str]:
    directory = str((scenario_dir or DEFAULT_SCENARIO_DIR).resolve())
    scenarios = _cached_scenarios(directory)
    if scenario_id not in scenarios:
        raise ScenarioNotFoundError(f"Scenario '{scenario_id}' not found")
    return scenarios[scenario_id]


def list_scenarios(scenario_dir: Path | None = None) -> list[ScenarioSummary]:
    directory = str((scenario_dir or DEFAULT_SCENARIO_DIR).resolve())
    scenarios = _cached_scenarios(directory)
    summaries: list[ScenarioSummary] = []

    # Sort critical scenarios first so flagship cooling failure leads the picker.
    severity_rank = {"critical": 0, "warning": 1, "nominal": 2}
    items = sorted(
        scenarios.values(),
        key=lambda pair: (severity_rank[pair[0].expected_severity], pair[0].id),
    )

    for scenario, digest in items:
        signal_defs = {s.key: s for s in scenario.signals}
        result = order_events(scenario.events, signal_defs)
        missing_count = sum(1 for e in result.events if e.quality == "missing")
        summaries.append(
            ScenarioSummary(
                id=scenario.id,
                title=scenario.title,
                subtitle=scenario.subtitle,
                facility=scenario.facility,
                data_hall=scenario.data_hall,
                operational_question=scenario.operational_question,
                simulated_data=scenario.simulated_data,
                expected_severity=scenario.expected_severity,
                start_ts=scenario.start_ts,
                end_ts=scenario.end_ts,
                event_count=result.audit.ordered_count,
                equipment_count=len(scenario.equipment),
                signal_count=len(scenario.signals),
                out_of_order_count=result.audit.out_of_order_count,
                duplicate_count=result.audit.duplicate_count,
                missing_event_count=missing_count,
                fingerprint_sha256=digest,
            )
        )
    return summaries


def build_scenario_detail_from_file(
    scenario: ScenarioFile,
    exclude_signals: set[str] | None = None,
    digest: str | None = None,
) -> ScenarioDetail:
    if digest is None:
        raw = scenario.model_dump_json().encode("utf-8")
        digest = hashlib.sha256(raw).hexdigest()[:16]
    signal_defs = {s.key: s for s in scenario.signals}
    ordered = order_events(scenario.events, signal_defs, exclude_signals=exclude_signals)

    series: dict[str, list[SignalSeriesPoint]] = {s.key: [] for s in scenario.signals}
    ts_set = set()
    for ev in ordered.events:
        if ev.event_type == "metric" and ev.signal_key in series:
            ts_set.add(ev.event_ts)
            series[ev.signal_key].append(
                SignalSeriesPoint(
                    ts=ev.event_ts,
                    value=ev.value,
                    quality=ev.quality,
                    severity=ev.severity,
                    event_id=ev.event_id,
                )
            )

    return ScenarioDetail(
        id=scenario.id,
        title=scenario.title,
        subtitle=scenario.subtitle,
        facility=scenario.facility,
        data_hall=scenario.data_hall,
        operational_question=scenario.operational_question,
        scenario_summary=scenario.scenario_summary,
        simulated_data=scenario.simulated_data,
        data_disclaimer=scenario.data_disclaimer,
        expected_severity=scenario.expected_severity,
        start_ts=scenario.start_ts,
        end_ts=scenario.end_ts,
        step_seconds=scenario.step_seconds,
        timestamps=sorted(ts_set),
        equipment=scenario.equipment,
        signals=scenario.signals,
        milestones=sorted(scenario.milestones, key=lambda m: m.ts),
        series=series,
        ordering_audit=ordered.audit,
        fingerprint_sha256=digest,
        raw_preview=scenario.events[:24],
    )


def build_scenario_detail(
    scenario_id: str,
    exclude_signals: set[str] | None = None,
    scenario_dir: Path | None = None,
) -> ScenarioDetail:
    scenario, digest = get_scenario_file(scenario_id, scenario_dir)
    return build_scenario_detail_from_file(scenario, exclude_signals=exclude_signals, digest=digest)
