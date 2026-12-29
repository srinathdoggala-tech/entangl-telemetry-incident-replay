# Architecture Decision Records (ADRs)

Short, opinionated notes documenting the real trade-offs behind this replay engine.

---

## ADR-001: Causal Event Ordering & Duplicate Conflict Policy
- **Decision:** Sort all events deterministically by `(event_ts, equipment_id, signal_key, sequence_id, event_id)` in UTC — never by `ingested_ts` or arrival order. Deduplicate repeated `event_id` records by keeping the earliest ingested copy and flagging conflicting duplicate values with `dedup_note = "duplicate conflict: kept earliest ingested value"`.
- **Why:** WAN/gateway jitter routinely delivers earlier readings seconds late (up to `16s` in our synthetic Hall B trace). Using ingestion order reverses root-cause chains.
- **Production trade-off:** In a safety-critical BMS/PLC pipeline, conflicting values sharing an `event_id` should be **quarantined to a dead-letter audit table** rather than silently choosing earliest-ingested.

## ADR-002: Zero Imputation Across Missing Telemetry
- **Decision:** `null` and fault-injected readings remain `None` in snapshots, break SVG chart lines into hatched `GAP` spans, reduce `observability_pct`, penalize confidence (`-20 pts` per missing primary signal), and activate `missing_signal` fallback.
- **Why:** Linearly interpolating across a dead return-air RTD hides sensor failures and lets AI summaries sound falsely certain right when visibility is worst.

## ADR-003: Server-Side Point-in-Time Snapshots vs. Client Filtering
- **Decision:** Every scrub cursor triggers `POST /api/scenarios/{id}/analyze`, computing snapshots strictly over `event_ts <= cursor_ts` on the backend.
- **Why:** Guarantees zero future data leakage and enforces a single authoritative implementation of thresholds, thermal slope, causal chains, and claim verification across the UI, exports, and CI tests.
- **Scaling trade-off:** Under hundreds of concurrent scrubbers, debounce cursor requests, cache immutable `(scenario_sha256, cursor_ts)` responses at the edge, or move pure numeric charting to the client while reserving server calls for AI synthesis and verification.

## ADR-004: Declarative Data-Driven Diagnosis Rules
- **Decision:** Extracted diagnosis logic out of fixture-specific `if` blocks into [`backend/app/services/diagnosis_rules.py`](../backend/app/services/diagnosis_rules.py), matching semantic roles (`cooling_unit`, `rack`, `chw_loop`, `power`) and categories (`thermal`, `airflow`, `hydronic`, `control`, `power`).
- **Why:** Lets arbitrary user-uploaded JSON scenarios flow through the exact same rule engine, dynamic CAD schematic, dynamic chart series, and read-only safety checks without writing per-asset code.

## ADR-005: Prose-Level + Structured Claim Verification Against LLM Hallucinations
- **Decision:** Built [`backend/app/services/claim_verifier.py`](../backend/app/services/claim_verifier.py) to check both:
  1. Structured `EvidenceItem` records against exact visible source events.
  2. Free-form prose for **dangling citations** (`[E99]`), **unit-matched numeric drift** immediately preceding `[E#]`, and **non-negated unsafe actuation directives** (`"reset the breaker"`, `"override the valve"`).
- **Why:** LLMs frequently cite a valid `[E3]` ID while paraphrasing a wrong number in prose (`41.2°C` vs `26.9°C`). Intercepting those mismatches triggers automatic fallback to the verified deterministic rule draft (`citation_verification_failed`).
- **Demo verification:** Switch **AI mode → Simulate hallucination (blocked)** in the UI or inspect `test_live_llm_prose_number_hallucination_rejected` in Pytest.

## ADR-006: Zero-DB Vercel Services Deployment
- **Decision:** Bundle the Vite SPA and FastAPI Python backend in one atomic deployment via [`vercel.json`](../vercel.json), keeping scenarios as local SHA-256-fingerprinted JSON files.
- **Why:** Matches a ~7-hour local-first assessment scope with zero database provisioning, zero API-key lock-in, and reproducible offline evaluation. Moving to production would introduce BACnet/Modbus/SNMP collectors, Kafka/NATS buffering, TimescaleDB/ClickHouse storage, and tenant-scoped RBAC.
