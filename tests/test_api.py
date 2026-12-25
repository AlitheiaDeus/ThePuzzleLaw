"""Smoke tests for FastAPI endpoints and SSE step streaming."""

import copy
from fastapi.testclient import TestClient

from app.main import app
from tests.scenarios import SCENARIOS

client = TestClient(app)


def test_health_and_solvers_listing():
    r_health = client.get("/api/health")
    assert r_health.status_code == 200
    assert r_health.json()["status"] == "ok"

    r_solvers = client.get("/api/solvers")
    assert r_solvers.status_code == 200
    solvers = r_solvers.json()["solvers"]
    assert len(solvers) >= 15


def test_index_html_served():
    r = client.get("/")
    assert r.status_code == 200
    assert "The Puzzle Law" in r.text


def test_sync_solve_and_stream_endpoints():
    solvers = client.get("/api/solvers").json()["solvers"]
    first_preset = next(iter(SCENARIOS["sudoku"].values()))
    preset = copy.deepcopy(first_preset)

    r_sync = client.post("/api/solve/sudoku", json={"state": preset, "params": {}})
    assert r_sync.status_code == 200
    data = r_sync.json()
    assert data["ok"] is True
    assert data["steps"][-1]["type"] == "solution"

    r_stream = client.post("/api/solve/sudoku/stream", json={"state": preset, "params": {}})
    assert r_stream.status_code == 200
    assert "event: job" in r_stream.text
    assert "event: step" in r_stream.text
    assert "event: done" in r_stream.text


def test_favorites_persistence(tmp_path, monkeypatch):
    import app.main as main_mod

    monkeypatch.setattr(main_mod, "FAVORITES_FILE", tmp_path / ".favorites.json")

    r_get = client.get("/api/favorites")
    assert r_get.status_code == 200
    assert r_get.json()["favorites"] == []

    r_put = client.put("/api/favorites", json={"favorites": ["sudoku", "minesweeper", "sudoku"]})
    assert r_put.status_code == 200
    assert r_put.json()["favorites"] == ["minesweeper", "sudoku"]

    r_get2 = client.get("/api/favorites")
    assert r_get2.status_code == 200
    assert r_get2.json()["favorites"] == ["minesweeper", "sudoku"]
