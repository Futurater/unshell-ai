import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { cardWidth, cardHeight, entityRole, layout, pretty, relationship, screeningLabel, sourceName } from './caseGraph';

const shorten = (text, max) => text.length <= max ? text : text.slice(0, max - 1) + '…';
const date = value => new Date(value).toLocaleString();

export function ReportGraph({ model, svgRef }) {
  const { positions, width, height } = layout(model);
  return (
    <svg xmlns="http://www.w3.org/2000/svg" ref={svgRef} viewBox={`0 0 ${width} ${height}`}
      width={width} height={height} role="img" aria-label="Ownership and control graph" fontFamily="Arial, sans-serif">
      <defs>
        <marker id="case-directed" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
          <path d="M0 0 L7 3.5 L0 7Z" fill="#75678a" />
        </marker>
      </defs>
      <rect width={width} height={height} fill="#faf9fc" />
      {model.edges.map(edge => {
        const start = positions.get(edge.source);
        const end = positions.get(edge.target);
        if (!start || !end) return null;
        const x1 = start.x + cardWidth / 2, y1 = start.y + cardHeight;
        const x2 = end.x + cardWidth / 2, y2 = end.y;
        const same = start.y === end.y;
        const reverse = y1 > y2;
        const d = reverse ?
          `M${start.x + cardWidth} ${y1 - 24} C${width + 6} ${y1 + 26} ${width + 6} ${y2 - 26} ${end.x + cardWidth} ${y2 + 24}` :
          `M${x1} ${y1} Q${x1} ${y1 + 80} ${x2} ${y2}`;
        const labelX = (3 * x1 + x2) / 4, labelY = same ? y1 + 18 : (3 * y1 + y2) / 4 + 40;
        return (
          <g key={edge.id}>
            <title>{relationship(edge)}</title>
            <path d={d} stroke={model.loops.has(edge.id) ? '#ae2635' : '#75678a'}
              strokeWidth="2" fill="none" markerEnd="url(#case-directed)" />
            {!reverse && <text x={labelX} y={labelY} fontSize="13" textAnchor="middle" fill="#313d5a"
              stroke="#faf9fc" strokeWidth="5" paintOrder="stroke">{shorten(relationship(edge), 28)}</text>}
          </g>
        );
      })}
      {model.nodes.map(node => {
        const { x, y } = positions.get(node.id);
        const dark = node.is_target;
        return (
          <g key={node.id} transform={`translate(${x},${y})`} fill={dark ? 'white' : '#313d5a'}>
            <title>{node.label}</title>
            <rect width={cardWidth} height={cardHeight} rx="9" fill={dark ? '#313d5a' : '#fff'} stroke="#9086a9" />
            <text x="14" y="24" fontSize="11">{entityRole(node).toUpperCase()}</text>
            <text x="14" y="54" fontSize="14" fontWeight="700">{shorten(node.label, 21)}</text>
            <text x="14" y="83" fontSize="12">{shorten(node.jurisdiction || 'Unknown', 27)}</text>
          </g>
        );
      })}
    </svg>
  );
}

export default function CaseReport({ model, data, subject, reference, onClose }) {
  const dialog = useRef(null);
  const generated = new Date();
  const recordDate = data.saved_at || data.createdAt;
  const flags = [...(data.fatal_flags ?? []), ...(data.cumulative_vectors ?? [])];
  useEffect(() => {
    dialog.current.showModal();
  }, []);

  function printReport() {
    const old = document.title;
    document.title = `Unshell – ${subject}`;
    window.print();
    document.title = old;
  }

  return createPortal(
    <dialog className="case-report" onCancel={onClose} ref={dialog} aria-label="Investigation report">
      <nav>
        <button onClick={onClose}>Close preview</button>
        <button className="case-primary" onClick={printReport}>Print / Save as PDF</button>
      </nav>
      <article>
        <header>UNSHELL <b>Investigation report</b></header>
        <h1>{subject}</h1>
        <p>{reference} {recordDate && ' · Saved ' + date(recordDate)}</p>
        <p>Generated {date(generated)} · {data.saved_id || data._id || data.thread_id || 'Unsaved case'}</p>
        <h2>Findings</h2>
        <dl>
          <dt>Risk score</dt><dd>{data.risk_score ?? '—'} / 100 · {pretty(data.risk_label)}</dd>
          <dt>Suggested action</dt><dd>{data.action_required || 'Human Review'}</dd>
          <dt>Beneficial owner</dt><dd>{data.resolved_ubo || 'Unresolved'}</dd>
          <dt>OFAC screening</dt><dd>{screeningLabel(data)} {data.sanctions_detail && ' · ' + data.sanctions_detail}</dd>
          {data.extraction_confidence != null && <><dt>Document extraction</dt><dd>{Math.round(data.extraction_confidence * 100)}% model confidence · unverified</dd></>}
          <dt>Flags</dt><dd>{flags.length ? flags.map(pretty).join(', ') : 'None recorded'}</dd>
        </dl>
        {data.warnings?.map((warning, i) => <p key={i}>{warning}</p>)}
        <p>Screening uses available OFAC data. A name match needs identity verification.
          Check the source records before acting on these findings.</p>
        {model.nodes.length > 0 && <ReportGraph model={model} />}
        <h2>Entities ({model.nodes.length})</h2>
        <table>
          <thead><tr><th>Name</th><th>Role</th><th>Jurisdiction</th><th>Indicators</th></tr></thead>
          <tbody>{model.nodes.map(node => (
            <tr key={node.id}><td>{node.label}</td><td>{entityRole(node)}</td>
              <td>{node.jurisdiction || 'Unknown'}</td><td>{node.tags?.map(pretty).join(', ') || '—'}</td></tr>
          ))}</tbody>
        </table>
        <h2>Relationship evidence ({model.edges.length})</h2>
        {model.edges.map(edge => (
          <section key={edge.id}>
            <strong>{model.byId.get(edge.source)?.label || edge.source} → {model.byId.get(edge.target)?.label || edge.target}</strong>
            <p>{relationship(edge)} · {sourceName(edge)} {model.loops.has(edge.id) && ' · Circular relationship'}</p>
            <p>{edge.evidence_snippet || 'No excerpt recorded.'}</p>
          </section>
        ))}
        {!!data.reviews?.length && <>
          <h2>Analyst notes and decisions</h2>
          {data.reviews.map((entry, i) => <section key={entry._id || i}>
            <strong>{pretty(entry.decision)} · {date(entry.createdAt)}</strong>
            <p>{entry.text}</p>
          </section>)}
        </>}
      </article>
    </dialog>, document.body,
  );
}
