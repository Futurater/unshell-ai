"""State shared by the registry and uploaded-document LangGraph pipelines."""
from typing import TypedDict


class InvestigationState(TypedDict, total=False):
    target_identifier: str
    thread_id: str
    nodes: list[dict]
    edges: list[dict]
    officers: list[dict]
    registry_signals: dict
    document: dict
    previous: dict
    warnings: list[str]
    owners: list[dict]
    is_dead_end: bool
    risk_score: int
    fatal_flags: list[str]
    cumulative_vectors: list[str]
    sanctions_status: str
    sanctions_detail: str
    final_payload: dict
