import sqlite3

import pytest

from agent import screening
from graph.engine import build_graph, calculate_risk_score, decision, get_risk_label


@pytest.mark.parametrize("score,label", [
    (0, "LOW_RISK"), (29, "LOW_RISK"), (30, "MEDIUM_RISK"), (64, "MEDIUM_RISK"),
    (65, "HIGH_RISK"), (94, "HIGH_RISK"), (95, "CRITICAL"), (100, "CRITICAL"),
])
def test_labels(score, label):
    assert get_risk_label(score) == label
    for status in ["unavailable", "pending", "potential_match"]:
        assert decision(score, [], status) == ("review_required", label, "Human Review")
    assert decision(score, [], "clear", incomplete=True)[0] == "review_required"
    assert (decision(score, [], "clear")[2] == "Auto-Approve") == (score < 30)


def test_cycle_requires_control_edges():
    nodes = [{"id": key, "type": "company"} for key in "ab"]
    edges = [{"source": "a", "target": "b", "relationship": "ownership"},
             {"source": "b", "target": "a", "relationship": "officer"}]

    def score():
        return calculate_risk_score(nodes, edges, build_graph(nodes, edges), None, [], "", [], [])

    assert "CIRCULAR_LOOP" not in score()[1]
    edges[1]["relationship"] = "control"
    assert "CIRCULAR_LOOP" in score()[1]
    assert all("LOOP" in node["tags"] for node in nodes)


def test_screening_coverage(monkeypatch, tmp_path):
    path = tmp_path / "test.db"
    monkeypatch.setattr(screening, "DATABASE", path)
    assert screening.query_ofac("Unknown")[0] == "pending"
    assert screening.query_ofac("J Smith")[0] == "unavailable"
    assert not path.exists()
    with sqlite3.connect(path) as db:
        db.execute("CREATE TABLE sdn_list(name TEXT)")
        assert screening.query_ofac("J Smith")[0] == "unavailable"
        db.execute("INSERT INTO sdn_list VALUES ('Jane Smith')")
    assert screening.query_ofac("J Smith")[0] == "potential_match"
    assert screening.query_ofac("Jane Smith")[0] == "potential_match"
    assert screening.query_ofac("Casey Jones")[0] == "clear"
