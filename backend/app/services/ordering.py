"""Deterministic telemetry event ordering, clock-skew flagging, and deduplication."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import NamedTuple

from app.models import (
    OrderedTelemetryEvent,
    OrderingAudit,
    RawTelemetryEvent,
    ReorderedSample,
    Severity,
    SignalDefinition,
    SignalQuality,
)


class OrderingResult(NamedTuple):
    events: list[OrderedTelemetryEvent]
    audit: OrderingAudit


def parse_utc_timestamp(raw: str) -> datetime:
    """Parse an ISO-8601 timestamp string and normalize it to timezone-aware UTC."""
    if not raw or not isinstance(raw, str):
        raise ValueError("Timestamp must be a non-empty string")
    normalized = raw.strip()
    if normalized.endswith("Z"):
        normalized = normalized[:-1] + "+00:00"
    dt = datetime.fromisoformat(normalized)
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def evaluate_signal_severity(
    value: float | None,
    defn: SignalDefinition | None,
) -> Severity:
    """Classify a numeric reading against ASHRAE / equipment thresholds."""
    if value is None or defn is None:
        return "nominal"
    if defn.crit_high is not None and value >= defn.crit_high:
        return "critical"
    if defn.crit_low is not None and value <= defn.crit_low:
        return "critical"
    if defn.warn_high is not None and value >= defn.warn_high:
        return "warning"
    if defn.warn_low is not None and value <= defn.warn_low:
        return "warning"
    return "nominal"


def order_events(
    raw_events: list[RawTelemetryEvent],
    signal_defs: dict[str, SignalDefinition],
    exclude_signals: set[str] | None = None,
) -> OrderingResult:
    """Sort telemetry events deterministically by event time, never ingestion time.

    Ordering key:
        (event_ts, equipment_id, signal_key, sequence_id, event_id)

    Also:
    - Deduplicates repeated `event_id` records (keeping the earliest ingested copy).
    - Flags invalid/unparseable timestamps instead of crashing the replay stream.
    - Tracks out-of-order arrivals (where `raw_index` disagrees with causal order),
      ingestion lag (`ingested_ts - event_ts`), and same-timestamp tie breaks.
    - Marks null values or fault-injected excluded signals explicitly so downstream
      analysis activates missing-signal fallback rather than interpolating/guessing.
    """
    excluded = exclude_signals or set()
    parsed: list[tuple[int, RawTelemetryEvent, datetime, datetime]] = []
    skipped_invalid = 0

    for raw_idx, ev in enumerate(raw_events):
        try:
            event_ts = parse_utc_timestamp(ev.event_ts)
            ingested_ts = parse_utc_timestamp(ev.ingested_ts) if ev.ingested_ts else event_ts
        except ValueError:
            skipped_invalid += 1
            continue
        parsed.append((raw_idx, ev, event_ts, ingested_ts))

    # Deduplicate by event_id, keeping earliest ingested copy; flag conflicting payloads!
    seen: dict[str, tuple[int, RawTelemetryEvent, datetime, datetime]] = {}
    duplicates_removed: list[str] = []
    conflicting_duplicates: set[str] = set()

    for item in parsed:
        raw_idx, ev, event_ts, ingested_ts = item
        if ev.event_id not in seen:
            seen[ev.event_id] = item
        else:
            prev = seen[ev.event_id]
            duplicates_removed.append(ev.event_id)
            if prev[1].value != ev.value:
                conflicting_duplicates.add(ev.event_id)
            if (ingested_ts, raw_idx) < (prev[3], prev[0]):
                seen[ev.event_id] = item

    unique_items = list(seen.values())
    unique_items.sort(
        key=lambda row: (
            row[2],  # event_ts (UTC)
            row[1].equipment_id,
            row[1].signal_key,
            row[1].sequence_id,
            row[1].event_id,
        )
    )

    # Detect tie breaks where multiple distinct events share identical (event_ts, equipment, signal)
    tie_counts: dict[tuple[datetime, str, str], int] = {}
    for _, ev, event_ts, _ in unique_items:
        bucket = (event_ts, ev.equipment_id, ev.signal_key)
        tie_counts[bucket] = tie_counts.get(bucket, 0) + 1
    tie_break_count = sum(count - 1 for count in tie_counts.values() if count > 1)

    ordered: list[OrderedTelemetryEvent] = []
    sample_reordered: list[ReorderedSample] = []
    out_of_order_count = 0
    max_lag_ms = 0

    # Track inversions relative to raw ingestion order: an event is out-of-order if it has
    # an earlier causal timestamp than an event that appeared before it in the raw array.
    max_raw_ts_seen: datetime | None = None
    out_of_order_ids: set[str] = set()
    for _, ev, event_ts, _ in sorted(unique_items, key=lambda r: r[0]):
        if max_raw_ts_seen is not None and event_ts < max_raw_ts_seen:
            out_of_order_ids.add(ev.event_id)
        else:
            max_raw_ts_seen = event_ts

    dup_set = set(duplicates_removed)

    for ordered_idx, (raw_idx, ev, event_ts, ingested_ts) in enumerate(unique_items):
        lag_ms = max(0, int(round((ingested_ts - event_ts).total_seconds() * 1000)))
        if lag_ms > max_lag_ms:
            max_lag_ms = lag_ms

        was_ooo = ev.event_id in out_of_order_ids
        if was_ooo:
            out_of_order_count += 1
            sample_reordered.append(
                ReorderedSample(
                    event_id=ev.event_id,
                    equipment_id=ev.equipment_id,
                    signal_key=ev.signal_key,
                    event_ts=event_ts,
                    ingested_ts=ingested_ts,
                    ingest_lag_ms=lag_ms,
                    raw_index=raw_idx,
                    ordered_index=ordered_idx,
                )
            )

        is_injected = ev.signal_key in excluded
        effective_value = None if is_injected else ev.value
        defn = signal_defs.get(ev.signal_key)

        quality: SignalQuality
        if is_injected:
            quality = "fault_injected"
        elif effective_value is None and ev.event_type == "metric":
            quality = "missing"
        elif ev.quality_flag == "stale":
            quality = "stale"
        elif was_ooo:
            quality = "out_of_order"
        else:
            quality = "good"

        severity: Severity
        if ev.event_type == "alarm":
            msg_lower = (ev.message or "").lower()
            if any(w in msg_lower for w in ("trip", "critical", "excursion", "fault", "overload")):
                severity = "critical"
            else:
                severity = "warning"
        elif ev.event_type == "state_change":
            msg_lower = (ev.message or "").lower()
            if any(w in msg_lower for w in ("fault", "trip", "offline")):
                severity = "critical"
            elif any(w in msg_lower for w in ("cutover", "stuck", "degraded", "standby")):
                severity = "warning"
            else:
                severity = "nominal"
        else:
            severity = evaluate_signal_severity(effective_value, defn)

        ordered.append(
            OrderedTelemetryEvent(
                event_id=ev.event_id,
                event_ts=event_ts,
                ingested_ts=ingested_ts,
                sequence_id=ev.sequence_id,
                raw_index=raw_idx,
                ordered_index=ordered_idx,
                was_out_of_order=was_ooo,
                ingest_lag_ms=lag_ms,
                equipment_id=ev.equipment_id,
                signal_key=ev.signal_key,
                value=effective_value,
                unit=ev.unit or (defn.unit if defn else ""),
                source_system=ev.source_system,
                event_type=ev.event_type,
                message=ev.message,
                quality=quality,
                severity=severity,
                dedup_note=(
                    "duplicate conflict: kept earliest ingested value"
                    if ev.event_id in conflicting_duplicates
                    else ("duplicate copy suppressed" if ev.event_id in dup_set else None)
                ),
            )
        )

    audit = OrderingAudit(
        raw_count=len(raw_events),
        ordered_count=len(ordered),
        duplicate_count=len(duplicates_removed),
        out_of_order_count=out_of_order_count,
        max_ingest_lag_ms=max_lag_ms,
        tie_break_count=tie_break_count,
        skipped_invalid_count=skipped_invalid,
        sample_reordered=sample_reordered[:12],
        duplicates_removed=duplicates_removed[:12],
    )
    return OrderingResult(events=ordered, audit=audit)
