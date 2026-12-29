"""FastAPI integration tests covering endpoints, healthy control, and exports."""

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health_and_scenario_catalog():
    health = client.get("/api/health")
    assert health.status_code == 200
    payload = health.json()
    assert payload["status"] == "ok"
    assert payload["simulated_data"] is True
    assert payload["scenario_count"] == 3

    listing = client.get("/api/scenarios")
    assert listing.status_code == 200
    ids = [s["id"] for s in listing.json()]
    assert ids[0] == "crac04-cooling-failure"
    assert "missing-signal-degraded" in ids
    assert "hall-a-healthy-control" in ids


def test_unknown_scenario_returns_404():
    res = client.get("/api/scenarios/does-not-exist")
    assert res.status_code == 404

    res_post = client.post("/api/scenarios/does-not-exist/analyze", json={})
    assert res_post.status_code == 404


def test_healthy_control_produces_zero_false_positives():
    res = client.post(
        "/api/scenarios/hall-a-healthy-control/analyze",
        json={"ai_mode": "deterministic"},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["overall_status"] == "nominal"
    assert body["missing_signal_alerts"] == []
    assert body["ai_summary"]["execution"]["fallback_triggered"] is False
    assert body["ai_summary"]["execution"]["citation_check_passed"] is True
    assert body["simulated_data"] is True


def test_export_brief_contains_simulated_disclaimer_and_safe_check():
    res = client.post(
        "/api/scenarios/crac04-cooling-failure/export",
        json={"cursor_ts": "2026-10-14T10:10:00Z", "ai_mode": "deterministic"},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["simulated_data"] is True
    assert "SIMULATED DATA NOTICE" in body["markdown"]
    assert "READ-ONLY" in body["markdown"]
    assert "Missing-signal fallback" in body["markdown"]
    assert "Causal Sequence" in body["markdown"]
    assert "Observability:" in body["markdown"]
    assert body["filename_base"].startswith("entangl-brief-crac04-cooling-failure")


def test_custom_json_template_and_stateless_replay_endpoint():
    tpl = client.get("/api/scenarios/template")
    assert tpl.status_code == 200
    template_json = tpl.json()

    res = client.post(
        "/api/scenarios/analyze-custom",
        json={"scenario": template_json, "ai_mode": "deterministic"},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["scenario_id"] == "custom-rack-thermal-demo"
    assert body["overall_status"] == "warning"
    assert "crac_c1.flow_lpm" in body["ai_summary"]["missing_signals"]
    assert body["ai_summary"]["execution"]["fallback_kind"] == "missing_signal"
    assert body["ai_summary"]["execution"]["citation_check_passed"] is True
    assert body["operational_metrics"]["total_racks"] == 1
    assert body["operational_metrics"]["observability_pct"] == 50
    assert body["fallback_comparison"] is not None


def test_custom_json_build_detail_for_full_workbench():
    tpl = client.get("/api/scenarios/template").json()
    res = client.post("/api/scenarios/build-custom", json={"scenario": tpl})
    assert res.status_code == 200
    detail = res.json()
    assert detail["id"] == "custom-rack-thermal-demo"
    assert len(detail["timestamps"]) == 3
    assert "rack_c02.inlet_temp_c" in detail["series"]
    assert "crac_c1.flow_lpm" in detail["series"]


def test_custom_json_rejects_malformed_schema_with_422():
    res = client.post(
        "/api/scenarios/analyze-custom",
        json={"scenario": {"id": "broken"}},
    )
    assert res.status_code == 422


def test_operational_metrics_lead_time_and_causal_chain():
    precursor = client.post(
        "/api/scenarios/crac04-cooling-failure/analyze",
        json={"cursor_ts": "2026-10-14T10:08:00Z", "ai_mode": "deterministic"},
    ).json()
    assert precursor["operational_metrics"]["thermal_slope_c_per_min"] > 0
    assert precursor["operational_metrics"]["breach_status"] == "approaching"
    assert precursor["operational_metrics"]["projected_warn_eta_min"] is not None

    peak = client.post(
        "/api/scenarios/crac04-cooling-failure/analyze",
        json={"cursor_ts": "2026-10-14T10:13:30Z", "ai_mode": "deterministic"},
    ).json()
    assert peak["operational_metrics"]["breach_status"] == "breached_crit"
    assert peak["operational_metrics"]["lead_time_before_crit_s"] > 0
    assert peak["operational_metrics"]["affected_racks"] >= 2
    assert peak["operational_metrics"]["power_control_status"] == "nominal"
    chain = peak["causal_chain"]
    assert len(chain) >= 4
    assert [step["order"] for step in chain] == list(range(1, len(chain) + 1))
    assert [step["ts"] for step in chain] == sorted(step["ts"] for step in chain)
    assert chain[0]["stage"] == "precursor"


def test_fault_injection_populates_reliability_diff():
    res = client.post(
        "/api/scenarios/crac04-cooling-failure/analyze",
        json={
            "cursor_ts": "2026-10-14T10:06:30Z",
            "exclude_signals": ["chw_loop_b.flow_lpm", "crac04.return_air_temp_c"],
            "ai_mode": "deterministic",
        },
    )
    assert res.status_code == 200
    cmp = res.json()["fallback_comparison"]
    assert cmp is not None
    assert cmp["baseline_confidence_score"] > cmp["current_confidence_score"]
    assert cmp["confidence_delta"] < 0
    assert cmp["current_fallback_kind"] == "missing_signal"


def test_full_timeline_sweep_healthy_control_zero_false_positives():
    detail = client.get("/api/scenarios/hall-a-healthy-control").json()
    for ts in detail["timestamps"]:
        res = client.post(
            "/api/scenarios/hall-a-healthy-control/analyze",
            json={"cursor_ts": ts, "ai_mode": "deterministic"},
        )
        assert res.status_code == 200
        body = res.json()
        assert body["overall_status"] == "nominal"
        assert body["missing_signal_alerts"] == []
        assert body["ai_summary"]["execution"]["fallback_triggered"] is False
        assert body["ai_summary"]["execution"]["citation_check_passed"] is True
