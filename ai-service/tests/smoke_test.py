from uuid import uuid4

from fastapi.testclient import TestClient

from agent import orchestrator
from ai.fetch_ch import RegistryUnavailable
from main import app


def test_registry_case(monkeypatch):
    monkeypatch.setattr(orchestrator, "fetch_company_full", lambda crn: {
        "company_name": "Sample Ltd", "crn": crn,
        "pscs": [{"name": "Jane Sample"}, {"name": "John Sample"}],
    })
    monkeypatch.setattr(orchestrator, "query_ofac", lambda name: (
        "potential_match" if name.startswith("John") else "clear", "Test",
    ))
    job = str(uuid4())
    with TestClient(app) as client:
        response = client.post("/investigate", json={"crn": "123"}, headers={"X-Progress-Id": job})
        assert response.status_code == 200, response.text
        data = response.json()
        assert data["crn"] == "00000123"
        assert data["sanctions_hit"] and data["action_required"] == "Human Review"
        assert client.get("/progress/" + job).json()["percent"] == 100


def test_registry_errors(monkeypatch):
    def offline(crn):
        raise RegistryUnavailable("Offline")

    monkeypatch.setattr(orchestrator, "fetch_company_full", offline)
    with TestClient(app) as client:
        assert client.post("/investigate", json={"crn": "invalid"}).status_code == 422
        assert client.post("/investigate", json={"crn": "123"}).status_code == 503
