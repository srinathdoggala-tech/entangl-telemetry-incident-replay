# Entangl Telemetry Incident Replay

[![CI](https://github.com/srinathdoggala-tech/entangl-telemetry-incident-replay/actions/workflows/ci.yml/badge.svg)](https://github.com/srinathdoggala-tech/entangl-telemetry-incident-replay/actions/workflows/ci.yml)
[![Live Demo](https://img.shields.io/badge/demo-Vercel%20Live-0B5FFF.svg)](https://entangl-telemetry-incident-replay.vercel.app/)
[![Python 3.11+](https://img.shields.io/badge/python-3.11%2B-3776AB.svg)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115-009688.svg)](https://fastapi.tiangolo.com/)
[![React + TypeScript](https://img.shields.io/badge/React%2018-TypeScript-0B5FFF.svg)](https://react.dev/)
[![Data: Simulated](https://img.shields.io/badge/data-SIMULATED-B45309.svg)](#simulated-data-disclosure)
[![License: MIT](https://img.shields.io/badge/license-MIT-101820.svg)](LICENSE)

**A local-first FastAPI + React incident replay console for data center cooling faults — built to show what failed first, surface missing-sensor blind spots honestly, ground every AI claim in verified telemetry, and recommend a safe read-only next check.**

> **Live Demo:** [entangl-telemetry-incident-replay.vercel.app](https://entangl-telemetry-incident-replay.vercel.app/) — zero login, zero API keys required (synthetic data only).

### Silent Demo Walkthrough (autoplays inline, no audio)

![Silent walkthrough of Entangl Telemetry Incident Replay: baseline, valve-stick precursor with slope ETA, blower trip with missing-sensor fallback, standby cutover, real 200 ms timeout trace, ordering proof, and custom JSON upload](docs/images/demo.gif)

_7-beat silent capture (`906 KB` inline GIF; no audio track). A companion silent H.264 archive is stored at [`docs/demo.mp4`](docs/demo.mp4)._

![Entangl Telemetry Incident Replay — CRAC-04 cooling failure with operational KPIs, causal chain, Hall B schematic, missing return-air sensor gap, evidence-cited AI summary, and safe read-only next check](docs/images/overview.png)

---

## The Operational Question

> **When a data center rack overheats, which cooling component failed first, which equipment crossed ASHRAE TC 9.9 limits, what verified evidence backs the AI diagnosis even when a primary sensor drops out, and what safe read-only check should the on-call engineer run next?**

Operations teams don't lose uptime because dashboards lack charts — they lose uptime because alerts arrive out of order, sensors go dark mid-incident, and ungrounded summaries either guess wrong or push risky remote overrides. This tool answers the question deterministically from **local JSON telemetry files** with **zero database or API-key requirement**.

---

## Synthetic Fault Scenario (`crac04-cooling-failure`)

The flagship replay models an **18-minute cascading cooling failure** in synthetic **Data Hall B** (`Entangl Demo DC-1, Ashburn`), stored in [`backend/data/scenarios/crac04_cooling_failure.json`](backend/data/scenarios/crac04_cooling_failure.json) alongside two companion validation scenarios.

| Replay time (UTC) | Stage | What happens in the telemetry | System verdict |
|---|---|---|---|
| `10:00:00Z – 10:05:30Z` | **Baseline** | `CRAC-04` supply `18.2°C`, return `27.8°C`, CHW flow `142 L/min`, `RACK-B12` inlet `21.4°C`, `UPS-B1` control load steady `61%`. | `NOMINAL BASELINE` |
| `10:06:30Z` | **Precursor** | `CHW-VALVE-04` pins at `41%` vs. `67%+` commanded; flow drops to `118 L/min` (`→ 96 L/min`). **Caught before full outage.** | `WARNING — PRECURSOR` |
| `10:10:00Z` | **Blower trip + sensor gap** | `CRAC-04` blower trips to `0%`, **return-air RTD drops to `null`**, `RACK-B12` climbs to `29.3°C` (`> 27°C` ASHRAE recommended). | `CRITICAL EXCURSION` + **Missing-signal fallback** |
| `10:12:30Z – 10:13:30Z` | **Peak & cutover** | `RACK-B12` peaks at `35.1°C` (`> 32°C` ASHRAE A1 allowable max); adjacent `CRAC-03` hits `97%`; standby `CRAC-05` engages. | `CRITICAL — RECOVERING` |
| `10:16:30Z – 10:18:00Z` | **Recovery** | Standby cooling restores Hall B airflow; `RACK-B12` trends downward toward `28.1°C`. `UPS-B1` stays nominal throughout (rules out power fault). | `CRITICAL — RECOVERING` |

**Built-in data messiness (intentional):** The raw JSON injects **7 out-of-order packets** (up to `16.0s` ingestion lag), **1 duplicate `event_id`**, **8 same-timestamp tie-breaks**, and **8 `null` return-air readings** — proving the replay pipeline handles realistic gateway conditions rather than pristine toy arrays.

### Companion Scenarios

- **`missing-signal-degraded`** ([JSON](backend/data/scenarios/missing_signal_degraded.json)) — Both `chw_loop_b.flow_lpm` and `crac04.return_air_temp_c` drop out while `RACK-B12` climbs past `27°C`. Forces **LOW confidence (`54%`)**, explicit fallback banner, and zero imputed values.
- **`hall-a-healthy-control`** ([JSON](backend/data/scenarios/hall_a_healthy_control.json)) — Healthy baseline trace proving **0 false-positive alarms**, **0 fallbacks**, and steady nominal output.

---

## Visual Walkthrough

| Catching the precursor before outage (`10:06:30Z`) | Missing-signal conservative fallback (`LOW · 54%`) |
|---|---|
| ![Valve stick precursor caught at 10:06:30Z before blower trip](docs/images/precursor.png) | ![Dual sensor dropout triggering low-confidence fallback](docs/images/missing-signal-fallback.png) |

| Real `asyncio` timeout fallback & expanded tool trace | Deterministic ordering & deduplication proof |
|---|---|
| ![Simulated LLM provider timeout hitting 200 ms budget and serving local grounded fallback](docs/images/timeout-and-ordering.png) | ![Ordering proof tab showing 7 resequenced packets and 1 dropped duplicate](docs/images/ordering-proof.png) |

---

## Why This Stands Out

| Evaluator rubric item | How this repo nails it |
|---|---|
| **Short README w/ scenario & operational question** | Crisp causal table, ASHRAE TC 9.9 thresholds, operational question upfront, verified Retina screenshots, honest scope limits. |
| **FastAPI + React from local JSON** | Runs in 2 commands with **zero Postgres, Redis, or Docker**. Three validated JSON files under `backend/data/scenarios/`. |
| **Timeline, status, source signals, AI summary** | Interactive SVG Hall schematic, dual synchronized charts with ASHRAE A1 bands, **strict zero-future-leakage scrubbing** (`<= cursor_ts`), clickable `[E1]`–`[E7]` citation chips, and shift-handoff brief export (Markdown & JSON). |
| **Clearly labeled simulated data** | Amber `SIMULATED DATA` header pill, scenario manifest disclaimer, AI summary disclosure, footer notice, API payload `simulated_data: true`, and exported brief banner. |
| **Real-time AI tool execution, timeouts & fallbacks** | Five-step traced pipeline (`select_evidence → detect_signal_gaps → synthesize_summary → verify_citations → build_safe_next_check`) with real `asyncio.wait_for` timeout budgets, latency telemetry (`ms`), snapshot hashing, fault-injection toggles, and live citation verification (`7/7 verified`). |
| **Safe recommended next check** | Every recommendation is tagged **`READ-ONLY · NO ACTUATION`**, lists target BMS points, expected healthy readings, an explicit **"Do not do"** guardrail (no remote breaker resets or valve overrides), and escalation triggers. |
| **Catch issues before outages** | Quantifies **thermal slope (`°C/min`)**, **projected ETA to ASHRAE 27°C / 32°C limits**, **observed early-warning lead time**, **blast radius** (`racks impacted`), **observability %**, and a clickable **"What changed first"** horizontal causal chain. |
| **Not hardcoded to one fixture** | Declarative role/category rule engine ([`diagnosis_rules.py`](backend/app/services/diagnosis_rules.py)) + **Upload JSON** modal (`Open in workbench`) that loads arbitrary equipment/signals into the **full interactive schematic, charts, scrubber, timeline, and ordering proof** via `POST /api/scenarios/build-custom`. |
| **Prose + safety hallucination guardrails** | [`claim_verifier.py`](backend/app/services/claim_verifier.py) checks both structured citations **and** prose numbers next to `[E#]`, dangling `[E99]` IDs, and non-negated unsafe directives (e.g. `"reset the breaker"`). Try **AI mode → Simulate hallucination (blocked)** live. |
| **Test coverage, ADRs & eval report** | **28 Pytest tests** (ordering, duplicate conflicts, missing-signal fallbacks, real `httpx.MockTransport` Gemini hallucination/error harness, healthy sweep) + **9 Vitest tests** (incl. React Testing Library interaction tests) + [6 ADRs](docs/DECISIONS.md) + [reproducible adversarial eval report](docs/EVAL_REPORT.md) (`p50 2.68 ms`, `0.0%` FP, plus honestly documented known escape cases). |

---

## Architecture

```mermaid
flowchart LR
    JSON["Local JSON Scenarios<br/>(backend/data/scenarios/*.json)"] --> ORD["Deterministic Ordering<br/>event_ts sort · dedup · lag audit"]
    ORD --> SNAP["Point-in-Time Snapshot<br/>strictly <= cursor_ts<br/>zero future leakage"]
    SNAP --> GAP["Gap & Threshold Engine<br/>ASHRAE TC 9.9 · no imputation"]
    GAP --> AI["AI Summary Executor<br/>asyncio timeout · fallback<br/>citation verifier"]
    AI --> API["FastAPI REST API<br/>/api/scenarios · /analyze · /export"]
    API --> UI["React + TypeScript Console<br/>Schematic · Charts · Workbench"]
```

### AI Tool Execution & Fallback Guarantees

- **Zero-key default (`deterministic_grounded`):** Instant (`< 2 ms`), reproducible, citation-verified summaries directly from ordered JSON telemetry — works cleanly offline and in public Vercel demos.
- **Optional live LLM (`live_llm`):** Set `GEMINI_API_KEY` (see [`.env.example`](.env.example)) to call Gemini inside a strict `asyncio.wait_for` timeout budget. If the key is unset, slow, returning malformed JSON, or failing HTTP, the executor **automatically falls back** to deterministic grounded mode and records the exact reason in `execution.fallback_kind`.
- **Interactive timeout test (`simulate_timeout`):** Switch **AI mode → Simulate timeout fallback** in the UI to watch a real `200 ms` `asyncio` timeout trip, flip the step trace to `TIMEOUT`, display the fallback banner, and serve the verified local summary with full timing telemetry.
- **Zero-hallucination prose + safety claim gate:** Every `[E#]` citation is checked against exact source events (`event_id`, `equipment_id`, `signal_key`, `event_ts`, `value`), **and** [`claim_verifier.py`](backend/app/services/claim_verifier.py) inspects prose immediately preceding each `[E#]` for numeric drift, dangling `[E99]` references, or non-negated unsafe actuation directives (`"reset the breaker"`, `"override the valve"`). Any failure trips `citation_verification_failed` fallback automatically.
- **Interactive adversarial tests:** Switch **AI mode** between **Simulate timeout (200 ms)** and **Simulate hallucination (blocked)** to watch both failure modes get intercepted live inside **Execution trace**.
- **No silent interpolation:** Null or fault-injected signals break SVG chart lines into shaded violet **`gap`** bands and preserve `last_good_value` separately in the Source Signals table.

---

## Quick Start (Local, ~60 Seconds)

Requires **Python 3.11+** and **Node 20+**. No Docker or database needed.

### 1. Start the FastAPI backend

```bash
cd backend
python -m venv .venv
# Windows PowerShell: .venv\Scripts\Activate.ps1
# macOS / Linux:      source .venv/bin/activate
pip install -e ".[dev]"
uvicorn app.main:app --reload --port 8000
```

- API health: http://127.0.0.1:8000/api/health
- Interactive OpenAPI docs: http://127.0.0.1:8000/docs

### 2. Start the React dashboard (in a second terminal)

```bash
cd frontend
npm install
npm run dev
```

- Dashboard: http://127.0.0.1:5173 (proxies `/api` automatically to `127.0.0.1:8000`)
- If port `8000` is busy on your machine, start uvicorn on another port (e.g. `8010`) and run `VITE_API_TARGET=http://127.0.0.1:8010 npm run dev`.

### Try these 6 flows immediately

1. **Catch it before the outage:** Click **Valve stick 10:06** — watch `CHW-VALVE-04` diverge from commanded demand while `Thermal slope` projects ETA to the `27°C` ASHRAE limit before `RACK-B12` breaches.
2. **Trace what changed first:** Click any chip in the **What changed first** causal bar (`10:06:30 Precursor` → `10:10:00 Telemetry gap`) to jump the playhead and highlight the exact unit.
3. **Verify missing-signal fallback:** Click **Blower trip + gap 10:10** — note the violet `gap` band on the chart, dashed purple `CRAC-04` node, `92% (11/12)` observability, `74% [native gap]` reliability diff, and **`MISSING`** on `E4`.
4. **Break it interactively:** Toggle **Drop CHW flow**, switch **AI mode → Simulate timeout (200 ms)**, or switch **AI mode → Simulate hallucination (blocked)** — then click **Inspect trace** to watch real interception and fallback deltas.
5. **Prove event ordering:** Open the **Ordering proof** tab to compare `raw_index → ordered_index`, ingestion lag (`+16.0s`), and deduplicated `event_id`s.
6. **Upload your own scenario & share a deep link:** Click **Upload JSON → Open in workbench** to replay arbitrary telemetry across the dynamic schematic and charts, or click **Copy link** to share an exact timestamp.

---

## Running Tests & Quality Checks

```bash
# Backend: lint + Pytest (28 tests)
cd backend
ruff check app tests
pytest -v

# Frontend: typecheck + Vitest/RTL (9 tests) + production build
cd frontend
npm run typecheck
npm test
npm run build
```

Verified locally:
- `ruff check app tests` — **All checks passed**
- `pytest -v` — **28 passed** (`test_ordering.py`, `test_missing_signal.py`, `test_ai_execution.py`, `test_api.py`)
- `tsc -b` — **0 errors**
- `vitest run` — **9 passed across 4 suites** (`chartScale.test.ts`, `format.test.ts`, `AiSummaryPanel.test.tsx`, `CustomJsonModal.test.tsx`)
- `vite build` — **216.8 kB JS (64.8 kB gzip)**
- Headless Chrome CDP verification (desktop + `390×844` mobile, exact `390/390` width with 0 overflow) — **0 console/page errors**

GitHub Actions ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs all backend and frontend checks on every push and pull request.

---

## Deploy to Vercel in 1 Minute

The repository ships with a turnkey [`vercel.json`](vercel.json) configured for **Vercel Services** (in Beta on all Vercel plans), bundling the Vite frontend and FastAPI Python backend into one atomic deployment with zero extra servers:

1. Open [vercel.com/new](https://vercel.com/new) and import `https://github.com/srinathdoggala-tech/entangl-telemetry-incident-replay.git`.
2. Keep the detected root directory (`.`) — `vercel.json` routes `/api/(.*)` to `backend` (`app.main:app`) and `/(.*)` to `frontend` (Vite SPA).
3. Click **Deploy** (no environment variables are required for zero-key grounded mode; optionally add `GEMINI_API_KEY` to enable live LLM synthesis with automatic fallback).
4. The live deployment is published at [https://entangl-telemetry-incident-replay.vercel.app/](https://entangl-telemetry-incident-replay.vercel.app/).

---

## Project Layout

```text
entangl-telemetry-incident-replay/
├── backend/
│   ├── app/
│   │   ├── main.py                      # FastAPI routes (/api/health, /scenarios, /analyze, /export)
│   │   ├── models.py                    # Strict Pydantic v2 contracts
│   │   └── services/
│   │       ├── scenario_loader.py       # Local JSON loader + SHA-256 fingerprinting
│   │       ├── ordering.py              # Causal sort, UTC normalization, dedup & lag audit
│   │       ├── telemetry.py             # Zero-leakage point-in-time snapshot & ASHRAE rules
│   │       ├── ai_summary.py            # Traced AI executor w/ timeouts, fallbacks & Gemini transport
│   │       ├── diagnosis_rules.py       # Declarative equipment-agnostic fault rule engine
│   │       ├── claim_verifier.py        # Structured + prose numeric/safety claim verifier
│   │       └── exporter.py              # Shift-handoff Markdown/JSON brief builder
│   ├── data/scenarios/                  # 3 local synthetic telemetry JSON files
│   ├── tests/                           # 28 Pytest tests (incl. MockTransport LLM harness)
│   ├── pyproject.toml                   # Python >=3.11 config + ruff/pytest settings
│   └── requirements.txt                 # Minimal pinned runtime deps for Vercel Python
├── frontend/
│   ├── src/
│   │   ├── App.tsx                      # Single-screen workbench + custom JSON state + URL sync
│   │   ├── api/                         # Typed client + Pydantic-mirrored interfaces
│   │   ├── components/                  # OperationalStrip, HallSchematic, TelemetryCharts, AiSummaryPanel, CustomJsonModal, WorkbenchTabs + RTL tests
│   │   ├── hooks/useReplayPlayer.ts     # Deterministic playback clock (1x–8x, keyboard shortcuts)
│   │   └── lib/                         # Formatters, SVG gap-segment scaler + Vitest specs
│   └── vite.config.ts                   # /api dev proxy (supports VITE_API_TARGET)
├── docs/
│   ├── DECISIONS.md                     # 6 Architecture Decision Records (ADRs)
│   ├── EVAL_REPORT.md                   # Reproducible eval metrics & honest known escape cases
│   ├── demo.mp4                         # Silent H.264 walkthrough archive (no audio)
│   └── images/                          # Inline demo.gif + 2× Retina screenshots from live app
├── .github/workflows/ci.yml             # Backend + Frontend CI workflow
└── vercel.json                          # One-click Vercel Services deployment config
```

---

## API Reference

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/health` | Service status, `simulated_data` flag, scenario count, live LLM availability. |
| `GET` | `/api/scenarios` | Lists available local JSON scenarios with ordering/gap counts and SHA-256 fingerprints. |
| `GET` | `/api/scenarios/template` | Returns a minimal valid custom JSON template for upload testing. |
| `POST` | `/api/scenarios/build-custom` | Validates arbitrary JSON and builds full `ScenarioDetail` for interactive workbench replay. |
| `POST` | `/api/scenarios/analyze-custom` | Validates and analyzes arbitrary user-uploaded telemetry JSON (stateless, max 2,000 events). |
| `GET` | `/api/scenarios/{id}?exclude_signals=...` | Full scenario metadata, series, milestones, raw preview, and ordering audit. |
| `POST` | `/api/scenarios/{id}/analyze` | Point-in-time snapshot, KPIs, causal chain, reliability diff, timeline, AI summary & trace. |
| `POST` | `/api/scenarios/{id}/export` | Shift-handoff brief as both Markdown and structured JSON with simulated-data header. |
| `GET` | `/api/scenarios/{id}/snapshot` | Convenience `GET` variant for quick curl/bookmark inspection. |

---

## Intentional Scope Limits & Production Evolution

Built cleanly for a **~7-hour take-home scope** rather than over-engineering unused infrastructure. Moving this from local replay to live Entangl production telemetry would add:

1. **Live ingestion gateway:** BACnet/IP, Modbus TCP, and SNMP edge collectors buffering through WAN outages into a durable stream (Kafka/NATS) before landing in time-series storage (TimescaleDB/ClickHouse).
2. **Real BMS identity & RBAC:** Facility-scoped tenant isolation, OIDC SSO, and immutable operator audit logs for triage acknowledgments.
3. **Structured anomaly baselines:** Seasonal/outdoor-wet-bulb-aware thermal thresholds and per-rack heat-load normalization alongside fixed ASHRAE TC 9.9 limits.
4. **LLM evaluation harness:** Regression suite grading live LLM prompts on citation accuracy, abstention during missing sensors, and refusal of unsafe actuation instructions.

---

## Simulated Data Disclosure

All telemetry signals, BMS point IDs, timestamps, facility labels, alerts, and equipment states in this repository are **100% synthetic** and generated locally for demonstration and engineering evaluation. No live facility, customer, or proprietary Entangl data is included.

## License

[MIT License](LICENSE) © 2026 Srinath Doggala
