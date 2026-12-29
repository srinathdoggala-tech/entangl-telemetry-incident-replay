# Evaluation Report — Reproducible Reliability Harness

Generated directly by [`backend/scripts/run_eval.py`](../backend/scripts/run_eval.py) against local synthetic JSON scenarios. Zero synthetic/hardcoded scores.

```bash
PYTHONPATH=backend python backend/scripts/run_eval.py
```

## Core Reliability Results

| Check | Scope | Measured Result | Verdict |
|---|---|---|---|
| Healthy control false-positive sweep | 15 timestamps | `0 FP (0.0%)` | **PASS** |
| Zero future-data leakage (baseline cursor) | 393 hidden ahead | `0 leaked` | **PASS** |
| Out-of-order resequencing & dedup | 7 OOO, 1 dup | `monotonic=True, lag=16000ms` | **PASS** |
| Dual missing-sensor fallback | 2 signals absent | `conf=low (54%)` | **PASS** |
| Provider timeout fallback (200 ms budget) | simulate_timeout | `217.8ms -> provider_timeout` | **PASS** |
| Adversarial claim-verifier matrix | 6 cases | `6/6 matched expected` | **PASS** |

## Deterministic Pipeline Latency (local Python 3.11)

- **Evaluations timed:** `53` full snapshot + rule + verifier passes
- **p50 latency:** `2.68 ms`
- **p95 latency:** `5.65 ms`

## Known Escape Cases (Honest Failure Modes)

A deterministic regex verifier eliminates common citation and unit-matched numeric drift in `< 1 ms` — it is **not** a substitute for semantic NLI/LLM-as-a-judge evaluation:

| Adversarial Input Class | Current Result | Why It Escapes & Next Fix |
|---|---|---|
| Word-form numeric hallucination | `ESCAPED (known limit)` | Regex checks digit tokens only; word-form numbers require numeric/NLI extraction. |
| Semantic direction inversion | `ESCAPED (known limit)` | Numeric value (0%) matches [E2]; lexical polarity requires an NLI/judge pass. |
| Cross-clause paraphrase without unit | `ESCAPED (known limit)` | Missing unit token bypasses unit-matched check to avoid false positives on IDs. |

## Next Step at Production Scale

Pair this fast deterministic gate (`< 1 ms` inline on every response) with an offline golden-set NLI judge grading live LLM traces nightly for polarity, word-form numbers, and unsafe paraphrases before promoting prompt or model changes.
