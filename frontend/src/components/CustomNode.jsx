import { Handle, Position } from '@xyflow/react';
import { entityRole } from './caseGraph';

export default function CustomNode({ data }) {
  const { node, folded, toggle, loop, focused } = data;
  const tags = node.tags ?? [];
  const accent = node.is_target ? 'target' : tags.includes('UBO') ? 'owner' : '';
  const flag = loop ? 'Loop' : tags.includes('OFFSHORE') ? 'Offshore' :
    tags.includes('NOMINEE_PUPPET') ? 'Nominee risk' : '';
  return (
    <div className={`case-node ${accent} ${focused ? 'focused' : ''}`}>
      <Handle type="target" position={Position.Top} />
      <header>
        <span>{entityRole(node)}</span>
        {flag && <b>{flag}</b>}
        {toggle && (
          <button className="nodrag" onClick={event => {event.stopPropagation(); toggle();}}
            aria-label={`${folded ? 'Expand' : 'Collapse'} upstream of ${node.label}`} aria-expanded={!folded}>
            {folded ? '+' : '−'}
          </button>
        )}
      </header>
      <strong title={node.label}>{node.label}</strong>
      <small>{node.jurisdiction || 'Unknown jurisdiction'}</small>
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}
