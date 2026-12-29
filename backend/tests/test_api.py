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
    assert body["filename_base"].startswith("entangl-brief-crac04-cooling-failure")
