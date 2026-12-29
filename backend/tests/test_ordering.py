"""Pytest coverage for deterministic telemetry event ordering and deduplication."""

from app.models import RawTelemetryEvent, SignalDefinition
from app.services.ordering import order_events


def _sample_defs() -> dict[str, SignalDefinition]:
    return {
        "rack_b12.inlet_temp_c": SignalDefinition(
            key="rack_b12.inlet_temp_c",
            label="Rack B12 inlet temp",
            equipment_id="RACK-B12",
            unit="°C",
            category="thermal",
            warn_high=27.0,
            crit_high=32.0,
            is_primary=True,
            bms_point="BMS.HB.RACKB12.INL_T",
        ),
        "chw_loop_b.flow_lpm": SignalDefinition(
            key="chw_loop_b.flow_lpm",
            label="CHW flow",
            equipment_id="CHW-LOOP-B",
            unit="L/min",
            category="hydronic",
            warn_low=115.0,
            crit_low=85.0,
            is_primary=True,
            bms_point="BMS.HB.CHW.FLOW",
        ),
    }


def test_orders_by_event_timestamp_not_ingestion_order():
    raw = [
        RawTelemetryEvent(
            event_id="ev-late-causal",
            event_ts="2026-10-14T10:02:00Z",
            ingested_ts="2026-10-14T10:02:01Z",
            sequence_id=3,
            equipment_id="RACK-B12",
            signal_key="rack_b12.inlet_temp_c",
            value=29.0,
            unit="°C",
        ),
        RawTelemetryEvent(
            event_id="ev-early-delayed",
            event_ts="2026-10-14T10:01:00Z",
            ingested_ts="2026-10-14T10:01:18Z",
            sequence_id=1,
            equipment_id="RACK-B12",
            signal_key="rack_b12.inlet_temp_c",
            value=24.2,
            unit="°C",
        ),
        RawTelemetryEvent(
            event_id="ev-mid-causal",
            event_ts="2026-10-14T10:01:30Z",
            ingested_ts="2026-10-14T10:01:31Z",
            sequence_id=2,
            equipment_id="RACK-B12",
            signal_key="rack_b12.inlet_temp_c",
            value=26.5,
            unit="°C",
        ),
    ]

    result = order_events(raw, _sample_defs())

    assert [e.event_id for e in result.events] == [
        "ev-early-delayed",
        "ev-mid-causal",
        "ev-late-causal",
    ]
    assert result.audit.out_of_order_count == 2
    assert result.audit.max_ingest_lag_ms == 18000
    assert result.events[0].quality == "out_of_order"
    assert result.events[0].ordered_index == 0
    assert result.events[0].raw_index == 1


def test_normalizes_timezone_offsets_to_utc():
    raw = [
        RawTelemetryEvent(
            event_id="ev-offset",
            event_ts="2026-10-14T12:00:30+02:00",  # == 10:00:30Z
            equipment_id="RACK-B12",
            signal_key="rack_b12.inlet_temp_c",
            value=23.0,
            unit="°C",
        ),
        RawTelemetryEvent(
            event_id="ev-utc",
            event_ts="2026-10-14T10:00:00Z",
            equipment_id="RACK-B12",
            signal_key="rack_b12.inlet_temp_c",
            value=21.5,
            unit="°C",
        ),
    ]

    result = order_events(raw, _sample_defs())

    assert [e.event_id for e in result.events] == ["ev-utc", "ev-offset"]
    assert all(e.event_ts.utcoffset().total_seconds() == 0 for e in result.events)


def test_deterministic_tie_break_on_identical_timestamp():
    raw = [
        RawTelemetryEvent(
            event_id="ev-seq-20",
            event_ts="2026-10-14T10:05:00Z",
            sequence_id=20,
            equipment_id="RACK-B12",
            signal_key="rack_b12.inlet_temp_c",
            value=28.1,
            unit="°C",
        ),
        RawTelemetryEvent(
            event_id="ev-seq-10",
            event_ts="2026-10-14T10:05:00Z",
            sequence_id=10,
            equipment_id="RACK-B12",
            signal_key="rack_b12.inlet_temp_c",
            value=27.9,
            unit="°C",
        ),
    ]

    result = order_events(raw, _sample_defs())

    assert [e.event_id for e in result.events] == ["ev-seq-10", "ev-seq-20"]
    assert result.audit.tie_break_count == 1


def test_deduplicates_repeated_event_id_keeping_earliest_ingested():
    raw = [
        RawTelemetryEvent(
            event_id="dup-01",
            event_ts="2026-10-14T10:03:00Z",
            ingested_ts="2026-10-14T10:03:12Z",
            equipment_id="CHW-LOOP-B",
            signal_key="chw_loop_b.flow_lpm",
            value=102.0,
            unit="L/min",
        ),
        RawTelemetryEvent(
            event_id="dup-01",
            event_ts="2026-10-14T10:03:00Z",
            ingested_ts="2026-10-14T10:03:01Z",
            equipment_id="CHW-LOOP-B",
            signal_key="chw_loop_b.flow_lpm",
            value=101.5,
            unit="L/min",
        ),
    ]

    result = order_events(raw, _sample_defs())

    assert result.audit.raw_count == 2
    assert result.audit.ordered_count == 1
    assert result.audit.duplicate_count == 1
    assert result.events[0].value == 101.5
    assert result.events[0].dedup_note == "duplicate conflict: kept earliest ingested value"
    assert "dup-01" in result.audit.duplicates_removed


def test_skips_invalid_timestamp_without_crashing():
    raw = [
        RawTelemetryEvent(
            event_id="bad-ts",
            event_ts="not-a-timestamp",
            equipment_id="RACK-B12",
            signal_key="rack_b12.inlet_temp_c",
            value=25.0,
            unit="°C",
        ),
        RawTelemetryEvent(
            event_id="good-ts",
            event_ts="2026-10-14T10:00:00Z",
            equipment_id="RACK-B12",
            signal_key="rack_b12.inlet_temp_c",
            value=21.5,
            unit="°C",
        ),
    ]

    result = order_events(raw, _sample_defs())

    assert result.audit.skipped_invalid_count == 1
    assert [e.event_id for e in result.events] == ["good-ts"]


def test_flagship_scenario_json_reorders_and_deduplicates():
    from app.services.scenario_loader import get_scenario_file

    scenario, _ = get_scenario_file("crac04-cooling-failure")
    signal_defs = {s.key: s for s in scenario.signals}
    result = order_events(scenario.events, signal_defs)

    assert result.audit.out_of_order_count >= 5
    assert result.audit.duplicate_count == 1
    assert result.audit.skipped_invalid_count == 0
    # Verify monotonic non-decreasing UTC timestamps after ordering.
    timestamps = [e.event_ts for e in result.events]
    assert timestamps == sorted(timestamps)
