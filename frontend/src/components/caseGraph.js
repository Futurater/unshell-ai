export const pretty = (text = '') => String(text || '').replaceAll('_', ' ').toLowerCase();

export function screeningLabel(data) {
  const status = data.sanctions_status ?? (data.sanctions_hit ? 'potential_match' : 'unavailable');
  return ({
    clear: 'No name match',
    unavailable: 'Unavailable',
    pending: 'Owner unresolved',
    potential_match: 'Potential match',
  })[status] || 'Unavailable';
}

export function relationship(edge) {
  const role = (edge.label || 'Relationship').replaceAll('_', ' ').replace(/,\s*[\d.]+%$/, '');
  if (edge.ownership_band) return edge.ownership_band;
  if (!(edge.ownership_pct > 0)) return role;
  // The registry parser stores band midpoints. Preserve exact percentages in uploaded documents.
  const band = /^Companies House API/.test(edge.source_doc)
    ? ({ 37.5: '25–50%', 62.5: '50–75%', 87.5: '75–100%' })[edge.ownership_pct]
    : null;
  const title = role === 'significant control' ? 'Control' : role;
  return `${title} · ${band || edge.ownership_pct + '%'}`;
}

export const entityRole = node => node.is_target ? 'Target company'
  : node.tags?.includes('UBO') ? 'Beneficial owner'
  : node.role || pretty(node.type) || 'Entity';

export const sourceName = edge => (edge.source_doc || 'Source unavailable') +
  (edge.source_page != null ? ` · p. ${edge.source_page}` : '');

export function graphModel(graph) {
  const nodes = graph?.nodes ?? [];
  const edges = graph?.edges ?? [];
  const byId = new Map(nodes.map(node => [node.id, node]));
  const outgoing = new Map(nodes.map(node => [node.id, []]));
  const incoming = new Map(nodes.map(node => [node.id, []]));
  for (const edge of edges) {
    if (!byId.has(edge.source) || !byId.has(edge.target)) continue;
    outgoing.get(edge.source).push(edge);
    incoming.get(edge.target).push(edge);
  }
  const target = nodes.find(n => n.is_target) ||
    nodes.find(n => !outgoing.get(n.id).length && n.type === 'company') || nodes[0];

  // Track ancestors in reverse, so a loop terminates and shared owners appear once.
  function ancestors(id, collapsed = new Set()) {
    const depth = new Map();
    if (!id) return depth;
    depth.set(id, 0);
    for (const [child, level] of depth) {
      if (collapsed.has(child)) continue;
      for (const { source } of incoming.get(child) || []) {
        if (!depth.has(source)) depth.set(source, level + 1);
      }
    }
    return depth;
  }
  const depth = ancestors(target?.id);
  const loops = new Set();
  for (const node of nodes) {
    if (!outgoing.get(node.id).length || !incoming.get(node.id).length) continue;
    const upstream = ancestors(node.id);
    for (const edge of outgoing.get(node.id)) {
      if (upstream.has(edge.target)) loops.add(edge.id);
    }
  }
  // Follow the shortest recorded path from the selected entity to the subject.
  function path(id) {
    const route = [];
    while (depth.get(id) > 0) {
      const edge = outgoing.get(id).find(e => depth.get(e.target) === depth.get(id) - 1);
      route.push(edge);
      id = edge.target;
    }
    return route;
  }
  return { nodes, edges, target, byId, incoming, outgoing, ancestors, depth, loops, path };
}

export const cardWidth = 230;
export const cardHeight = 104;

export function layout(model, collapsed = new Set()) {
  const levels = model.ancestors(model.target?.id, collapsed);
  const rows = new Map();
  for (const item of model.nodes) {
    // Retain separate components from PDF extractions even when a branch folds.
    if (model.depth.has(item.id) && !levels.has(item.id)) continue;
    const row = levels.get(item.id) ?? 1;
    if (!rows.has(row)) rows.set(row, []);
    rows.get(row).push(item);
  }
  const width = Math.max(1, ...Array.from(rows.values(), row => row.length)) * 286;
  const max = Math.max(0, ...rows.keys());
  const positions = new Map();
  for (const [row, items] of rows) {
    items.forEach((node, idx) => positions.set(node.id, {
      x: (width - cardWidth) / 2 + (idx - (items.length - 1) / 2) * 286,
      y: (max - row) * 252 + 40,
    }));
  }
  return { positions, width, height: max * 252 + cardHeight + 80 };
}
