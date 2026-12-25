import { useEffect, useMemo, useState } from 'react';
import {
  ReactFlow, Background, Controls, ReactFlowProvider, useReactFlow, useStore, applyNodeChanges,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import CustomNode from './CustomNode';
import { layout, relationship } from './caseGraph';

const nodeTypes = { customNode: CustomNode };
const fit = { padding: 0.23, minZoom: 0.04, maxZoom: 1.15 };

function Canvas({ model, collapsed, toggle, selected, selectedEdge, highlight, matches, onPick, onEdge, clear, expanded }) {
  const { fitView } = useReactFlow();
  const width = useStore(state => state.width);
  const height = useStore(state => state.height);
  const { positions } = useMemo(() => layout(model, collapsed), [model, collapsed]);
  // Remount only for changes to graph topology, retaining manual positions during searches.
  const [nodes, setNodes] = useState(() => [...positions].map(([id, position]) => ({
    id, position, type: 'customNode', data: { node: model.byId.get(id) },
  })));
  const loopIds = new Set(model.edges.filter(edge => model.loops.has(edge.id)).map(e => e.source));
  const route = highlight ? model.path(selected) : [];
  const pathIds = new Set(route.flatMap(edge => [edge.source, edge.target]));
  const flowNodes = nodes.map(item => {
    const { id } = item;
    const focused = selected === id || pathIds.has(id);
    const canFold = model.incoming.get(id).some(edge => model.depth.get(edge.source) > model.depth.get(id));
    return {
      ...item, ariaLabel: item.data.node.label,
      data: {
        ...item.data, focused, loop: loopIds.has(id), folded: collapsed.has(id),
        toggle: canFold ? () => toggle(id) : null,
      },
      style: { opacity: focused || (!route.length && matches.has(id)) ? 1 : 0.27 },
    };
  });
  const flowEdges = model.edges.filter(edge =>
    positions.has(edge.source) && positions.has(edge.target) && !collapsed.has(edge.target)
  ).map(edge => {
    const loop = model.loops.has(edge.id);
    const active = route.includes(edge) || selectedEdge?.id === edge.id;
    const color = loop ? '#b83540' : active ? '#534191' : '#958aaf';
    const label = relationship(edge);
    return {
      ...edge, data: edge, label, ariaLabel: label,
      labelStyle: { fill: active ? 'white' : '#313d5a', fontSize: 11 },
      labelBgStyle: { fill: active ? color : 'white', stroke: color, strokeWidth: 0.7 },
      labelBgPadding: [7, 5], labelBgBorderRadius: 5,
      markerEnd: { type: 'arrowclosed', color, width: 14, height: 14 },
      style: { stroke: color, strokeWidth: active || loop ? 2.8 : 1.65,
        strokeDasharray: edge.trust_score < 0.6 ? '5 4' : undefined,
        opacity: route.length && !active ? 0.28 : 1 },
    };
  });

  useEffect(() => {
    const timer = setTimeout(() => {
      const ids = highlight ? model.path(selected).flatMap(edge => [edge.source, edge.target]) : [];
      if (selected) ids.push(selected);
      fitView({ ...fit, duration: 260, nodes: ids.length ? ids.map(id => ({ id })) : undefined });
    }, 60);
    return () => clearTimeout(timer);
  }, [expanded, fitView, highlight, model, selected, width, height]);

  if (!nodes.length) return <p className="case-empty">No graph data available for this case.</p>;
  return (
    <ReactFlow
      nodes={flowNodes} edges={flowEdges} nodeTypes={nodeTypes}
      onNodesChange={changes => setNodes(prev => applyNodeChanges(changes, prev))}
      onEdgeClick={(_, edge) => onEdge(edge.data)}
      onNodeClick={(_, node) => onPick(node.id)}
      onPaneClick={clear} deleteKeyCode={null} nodesConnectable={false}
      fitView fitViewOptions={fit} minZoom={0.04} maxZoom={3}
      proOptions={{ hideAttribution: true }}>
      <Background color="#bdb7d0" gap={22} size={1.1} />
      <Controls showInteractive={false} fitViewOptions={fit} />
    </ReactFlow>
  );
}

export default function GraphCanvas(props) {
  return (
    <ReactFlowProvider key={JSON.stringify([...props.collapsed])}>
      <Canvas {...props} />
    </ReactFlowProvider>
  );
}
