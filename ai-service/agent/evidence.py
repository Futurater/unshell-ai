"""Join corporate registry chains and supplemental PDF evidence by entity identity."""
from collections import defaultdict
from copy import deepcopy

import networkx as nx

from ai.ch_parser import parse_companies_house_data
from ai.fetch_ch import RegistryUnavailable, fetch_company_full, normalize_crn
from graph.engine import build_graph, is_control_edge


def _identity(node):
    return node["type"], " ".join(node["label"].casefold().split())


def expand_controllers(state):
    """Expand only registered UK PSCs. Never substitute the first fuzzy name match."""
    nodes, edges = state["nodes"], state["edges"]
    controllers = [n for n in nodes if "CORPORATE_PSC" in n["tags"]]
    known = {n["crn"]: n["id"] for n in nodes if n.get("crn")}
    for company in controllers:
        registration = company.get("registration_number")
        if not registration or company["jurisdiction"] != "United Kingdom":
            continue
        try:
            company["crn"] = normalize_crn(registration)
            known[company["crn"]] = company["id"]
        except ValueError:
            continue

    for company in controllers:
        if not company.get("crn"):
            continue
        try:
            raw = fetch_company_full(company["crn"])
        except (RegistryUnavailable, ValueError):
            state["warnings"].append(f"Could not expand {company['label']} in Companies House.")
            continue
        child_nodes, child_edges, _ = parse_companies_house_data(raw)
        children = {n["id"]: n for n in child_nodes}
        for edge in child_edges:
            if not is_control_edge(edge):
                continue
            child = children[edge["source"]]
            existing = None
            if child.get("registration_number") and child["jurisdiction"] == "United Kingdom":
                try:
                    existing = known.get(normalize_crn(child["registration_number"]))
                except ValueError:
                    pass
            if not existing:
                child["id"] = f"layer2-{company['id']}-{child['id']}"
                child["tags"].append("DEPTH_2")
                child["depth"] = 2
                nodes.append(child)
            edges.append({
                **edge,
                "id": f"layer2-{company['id']}-{edge['id']}",
                "source": existing or child["id"],
                "target": company["id"],
                "source_doc": f"Companies House API ({company['crn']})",
            })
    return state


def attach_evidence(nodes, edges, previous):
    """Keep previous evidence immutable; reject unrelated or ambiguous uploads."""
    graph = deepcopy(previous["graph"])
    known = defaultdict(list)
    for node in graph["nodes"]:
        known[_identity(node)].append(node["id"])
    mapping = {}
    additions = []
    anchors = set()
    for node in nodes:
        matches = known[_identity(node)]
        if len(matches) > 1:
            raise ValueError("The document matches multiple entities in the case.")
        if matches:
            mapping[node["id"]] = matches[0]
            if node["type"] != "individual":
                anchors.add(matches[0])
        else:
            key = f"attachment-{len(graph['nodes']) + len(additions)}-{node['id']}"
            mapping[node["id"]] = key
            additions.append({**node, "id": key})
    added_edges = [
        {**edge, "id": f"evidence-{len(graph['edges']) + idx}",
         "source": mapping[edge["source"]], "target": mapping[edge["target"]]}
        for idx, edge in enumerate(edges)
    ]
    if not any(edge["target"] in anchors for edge in added_edges):
        raise ValueError("The document must show ownership of an existing case entity.")
    graph["edges"].extend(added_edges)
    graph["nodes"].extend(additions)
    return graph["nodes"], graph["edges"]


def resolve_ownership(state):
    nodes, edges = state["nodes"], state["edges"]
    connected = {e[key] for e in edges for key in ("source", "target")}
    nodes = state["nodes"] = [n for n in nodes if n["id"] in connected]
    for node in nodes:
        node["tags"] = [t for t in node.get("tags", [])
                        if t not in ("UBO", "OFAC", "LOOP", "PUPPET", "DEAD_END")]
    graph = build_graph(nodes, [e for e in edges if is_control_edge(e)])
    target = next((n for n in nodes if n.get("is_target")), None)
    if not target:
        # A PDF may cover more than one company. Prefer a downstream company.
        roots = [n for n in nodes if n["type"] != "individual"
                 and graph.in_degree(n["id"]) and not graph.out_degree(n["id"])]
        if len(roots) > 1:
            state["warnings"].append("Several companies were found. Review the selected target.")
        target = roots[0] if roots else next((n for n in nodes if n["type"] != "individual"), nodes[0])
        target["is_target"] = True
        nodes.remove(target)
        nodes.insert(0, target)
    ancestors = nx.ancestors(graph, target["id"])
    owners = [n for n in nodes if n["type"] == "individual" and n["id"] in ancestors]
    owners.sort(key=lambda n: (n.get("depth", 1), -(n.get("ownership_pct") or 0)))
    for owner in owners:
        owner["tags"].append("UBO")
    unresolved = [n for n in nodes if n["type"] != "individual"
                  and n["id"] in ancestors and not graph.in_degree(n["id"])]
    for node in unresolved:
        node["tags"].append("DEAD_END")
    state["is_dead_end"] = not owners or bool(unresolved)
    state["owners"] = owners
    return state
