"""One evidence, scoring and screening pipeline for registry and PDF cases."""
from collections.abc import Callable
from contextlib import closing
from pathlib import Path
import sqlite3
import uuid

from langgraph.graph import END, StateGraph

from agent.evidence import attach_evidence, expand_controllers, resolve_ownership
from agent.screening import query_ofac
from agent.state import InvestigationState
from ai.ch_parser import parse_companies_house_data
from ai.fetch_ch import fetch_company_full, normalize_crn
from ai.gemini_extractor import extract_ownership_from_pdf, convert_extraction_to_graph_format
from graph.engine import build_graph, calculate_risk_score, decision, detect_cycles, is_control_edge

Progress = Callable[[str, int], None]


def get_known_addresses() -> list[str]:
    path = Path(__file__).resolve().parents[1] / "data" / "known_addresses.db"
    try:
        with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as db:
            return [r[0] for r in db.execute("SELECT address_text FROM shell_addresses")]
    except sqlite3.Error:
        return []


def fetch_uk_api_node(state: InvestigationState) -> dict:
    data = fetch_company_full(state["target_identifier"])
    nodes, edges, officers = parse_companies_house_data(data)
    signals = {key: data[key] for key in (
        "incorporation_date", "sic_codes", "filing_count", "is_dormant", "accounts_overdue",
        "has_insolvency", "company_status", "charge_count", "resigned_officer_count",
    ) if key in data}
    # Preserve scoring inputs for later supplements, without persisting entire API responses.
    signals["address"] = data.get("registered_address", "")
    signals["pscs"] = [{"ownership_pct": p.get("ownership_pct")} for p in data.get("pscs", [])]
    return {"nodes": nodes, "edges": edges, "officers": officers, "registry_signals": signals}


def calculate_risk_node(state: InvestigationState) -> dict:
    nodes, edges = state["nodes"], state["edges"]
    signals = {"incorporation_date": None, "sic_codes": [], "address": "", "pscs": []}
    signals.update(state.get("registry_signals", {}))
    score, flags, vectors = calculate_risk_score(
        nodes=nodes, edges=edges, graph=build_graph(nodes, edges),
        known_shell_addresses=get_known_addresses(), **signals,
    )
    previous = state.get("previous")
    if previous and not state.get("registry_signals"):
        # Legacy cases lack inputs to reproduce their original registry score.
        score = max(score, previous.get("risk_score") or 0)
        flags = list(dict.fromkeys([*flags, *previous.get("fatal_flags", [])]))
        vectors = list(dict.fromkeys([*vectors, *previous.get("cumulative_vectors", [])]))
    return {"risk_score": score, "fatal_flags": flags, "cumulative_vectors": vectors}


def sanctions_check_node(state: InvestigationState) -> dict:
    results = []
    for owner in state["owners"]:
        status, detail = query_ofac(owner["label"])
        if status == "potential_match":
            owner["tags"].append("OFAC")
        results.append((status, f"{owner['label']} — {detail}"))
    if not results or state["is_dead_end"]:
        results.append(("pending", "Ownership is not fully resolved"))
    priority = ("potential_match", "unavailable", "pending", "clear")
    status = min((s for s, _ in results), key=priority.index)
    return {
        "nodes": state["nodes"],
        "sanctions_status": status,
        "sanctions_detail": " | ".join(detail for _, detail in results),
    }


def compile_output_node(state: InvestigationState) -> dict:
    score = state["risk_score"]
    screening = state["sanctions_status"]
    # Model extraction is supporting evidence. It cannot verify itself.
    status, label, action = decision(
        score, state["fatal_flags"], screening,
        incomplete=bool(state.get("document") or state["warnings"] or state["is_dead_end"]),
    )
    nodes, edges = state["nodes"], state["edges"]
    for node in nodes:
        tags = set(node["tags"])
        if "LOOP" in tags:
            node["risk_level"] = "CRITICAL"
        elif tags.intersection(("OFAC", "PUPPET", "OFFSHORE", "CORPORATE_DIRECTOR")):
            node["risk_level"] = "HIGH_RISK"
        elif tags.intersection(("DEAD_END", "NO_PSC")):
            node["risk_level"] = "MEDIUM_RISK"
        elif node.get("is_target"):
            node["risk_level"] = label
        elif "PDF_EXTRACTED" in tags:
            node["risk_level"] = "UNVERIFIED_AI"
        else:
            node["risk_level"] = "UNVERIFIED"
    graph = build_graph(nodes, [e for e in edges if is_control_edge(e)])
    owners = state["owners"]
    result = {
        **state.get("document", {}),
        "status": status,
        "thread_id": state["thread_id"],
        "risk_score": score,
        "risk_label": label,
        "fatal_flags": state["fatal_flags"],
        "cumulative_vectors": state["cumulative_vectors"],
        "action_required": action,
        "resolved_ubo": owners[0]["label"] if owners else "Unresolved",
        "ubo_type": "individual" if owners else "unknown",
        "sanctions_hit": screening == "potential_match",
        "sanctions_status": screening,
        "sanctions_detail": state["sanctions_detail"],
        "pdf_verified": False,
        "is_dead_end": state["is_dead_end"],
        "officers": state.get("officers", []),
        "graph": {"nodes": nodes, "edges": edges},
        "warnings": state["warnings"],
        "stats": {
            "total_entities": len(nodes),
            "loops_detected": len(detect_cycles(graph)),
            "puppets_detected": sum("PUPPET" in n["tags"] for n in nodes),
            "jurisdictions": sorted({n.get("jurisdiction") or "Unknown" for n in nodes}),
            "investigation_depth": max((n.get("depth", 1) for n in nodes), default=1),
            "registry_signals": state.get("registry_signals", {}),
        },
    }
    if state.get("target_identifier"):
        result["crn"] = state["target_identifier"]
    return {"final_payload": result}


def build_investigation_graph(document=False):
    workflow = StateGraph(InvestigationState)
    steps = [] if document else [("registry", fetch_uk_api_node), ("expansion", expand_controllers)]
    steps.extend([
        ("ownership", resolve_ownership),
        ("risk", calculate_risk_node),
        ("screening", sanctions_check_node),
        ("output", compile_output_node),
    ])
    workflow.set_entry_point(steps[0][0])
    for index, (name, handler) in enumerate(steps):
        workflow.add_node(name, handler)
        workflow.add_edge(name, steps[index + 1][0] if index + 1 < len(steps) else END)
    return workflow.compile()


REGISTRY_FLOW = build_investigation_graph()
DOCUMENT_FLOW = build_investigation_graph(document=True)
NEXT_STAGE = {
    "registry": ("Tracing corporate controllers", 35),
    "expansion": ("Linking ownership evidence", 55),
    "ownership": ("Calculating risk indicators", 70),
    "risk": ("Checking local OFAC data", 82),
    "screening": ("Preparing case results", 95),
}


def _run(flow, initial: InvestigationState, progress: Progress | None):
    for update in flow.stream(initial, stream_mode="updates"):
        for name, values in update.items():
            if name == "output":
                return values["final_payload"]
            if progress and name in NEXT_STAGE:
                progress(*NEXT_STAGE[name])
    raise RuntimeError("Incomplete investigation")


def run_investigation(crn: str, progress: Progress | None = None) -> dict:
    if progress:
        progress("Fetching Companies House records", 10)
    return _run(REGISTRY_FLOW, {
        "target_identifier": normalize_crn(crn),
        "thread_id": str(uuid.uuid4()),
        "warnings": [],
    }, progress)


def run_investigation_document(
    pdf_bytes: bytes, filename: str = "document.pdf", *,
    previous: dict | None = None, progress: Progress | None = None,
) -> dict:
    if progress:
        progress("Extracting ownership evidence from PDF", 10)
    extraction = extract_ownership_from_pdf(pdf_bytes)
    if progress:
        progress("Linking document evidence", 55)
    nodes, edges = convert_extraction_to_graph_format(extraction, document_name=filename)
    if previous:
        nodes, edges = attach_evidence(nodes, edges, previous)
    prior = previous or {}
    return _run(DOCUMENT_FLOW, {
        "thread_id": prior.get("thread_id") or str(uuid.uuid4()),
        "target_identifier": prior.get("crn", ""),
        "nodes": nodes,
        "edges": edges,
        "officers": prior.get("officers", []),
        "previous": prior,
        "registry_signals": (prior.get("stats") or {}).get("registry_signals", {}),
        "warnings": [*prior.get("warnings", []), *extraction.warnings],
        "document": {
            "document_type": extraction.document_type,
            "extraction_confidence": extraction.extraction_confidence,
        },
    }, progress)
