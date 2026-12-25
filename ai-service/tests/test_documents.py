import json

from fastapi.testclient import TestClient

from agent import orchestrator
from ai.gemini_extractor import OwnershipExtraction
from main import app


def extraction(parent, child, kind):
    return OwnershipExtraction(
        document_type="registry", extraction_confidence=0.8, warnings=[],
        entities=[dict(name=name, type=t, jurisdiction="England", ownership_pct=80,
                       evidence_snippet="owns", role="owner")
                  for name, t in [(parent, kind), (child, "company")]],
        relationships=[dict(owner=parent, owned=child, ownership_pct=80, page_num=2,
                            evidence_snippet="Shareholder register")],
    )


def test_supplement(monkeypatch):
    monkeypatch.setattr(orchestrator, "query_ofac", lambda _: ("clear", "No match"))
    monkeypatch.setattr(orchestrator, "extract_ownership_from_pdf",
                        lambda _: extraction("Holding Ltd", "Example Ltd", "company"))
    files = {"file": ("sample.pdf", b"%PDF-synthetic", "application/pdf")}
    with TestClient(app) as client:
        assert client.post("/investigate/document", files={"file": ("bad.pdf", b"oops")}).status_code == 422
        response = client.post("/investigate/document", files=files)
        assert response.status_code == 200, response.text
        previous = response.json()
        assert previous["is_dead_end"]
        form = {"previous": json.dumps(previous)}
        assert client.post("/approve/other", data=form, files=files).status_code == 409
        route = "/approve/" + previous["thread_id"]
        monkeypatch.setattr(orchestrator, "extract_ownership_from_pdf",
                            lambda _: extraction("Casey", "Different Ltd", "individual"))
        assert client.post(route, data=form, files=files).status_code == 422
        monkeypatch.setattr(orchestrator, "extract_ownership_from_pdf",
                            lambda _: extraction("Casey", "Holding Ltd", "individual"))
        response = client.post(route, data=form, files=files)
        assert response.status_code == 200, response.text
        case = response.json()
        assert case["resolved_ubo"] == "Casey" and not case["is_dead_end"]
        assert len(case["graph"]["edges"]) == 2
        assert case["action_required"] == "Human Review"
        assert not case["pdf_verified"]
