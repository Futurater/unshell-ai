import { entityRole, relationship, pretty, sourceName } from './caseGraph';

export default function EvidencePanel({ model, selected, selectedEdge, onClose, onEdge, crn }) {
  const node = model.byId.get(selected);
  if (!node && !selectedEdge) return null;
  const edge = selectedEdge;
  const parents = model.incoming.get(selected) ?? [];
  const children = model.outgoing.get(selected) ?? [];
  const path = model.path(selected);
  const omitted = new Set(path.map(e => e.id));
  const links = [...new Set([...parents, ...children].filter(e => !omitted.has(e.id)))];
  const name = id => model.byId.get(id)?.label || id;

  function relationships(list, label) {
    return list.length > 0 && <section>
      <h3>{label}</h3>
      {list.map(e => (
        <button key={e.id} onClick={() => onEdge(e)} className={edge?.id === e.id ? 'active' : ''}>
          {name(e.source)} → {name(e.target)}
          <small>{relationship(e)}</small>
        </button>
      ))}
    </section>;
  }

  return (
    <aside className="case-evidence">
      <header>
        <h2>{edge ? 'Relationship evidence' : 'Entity details'}</h2>
        <button onClick={onClose} aria-label="Close evidence">×</button>
      </header>
      {edge ? (
        <section>
          <h3>{relationship(edge)}</h3>
          <strong>{name(edge.source)} → {name(edge.target)}</strong>
          <h3>Source</h3>
          <p>{sourceName(edge)}</p>
          {edge.source_doc?.startsWith('Companies House') && model.target?.id === edge.target &&
            /^[A-Z0-9]{8}$/.test(crn) && (
            <a href={`https://find-and-update.company-information.service.gov.uk/company/${crn}/${edge.relationship === 'officer' ? 'officers' : 'persons-with-significant-control'}`}
              target="_blank" rel="noreferrer">Open registry ↗</a>
          )}
          <h3>Evidence</h3>
          <blockquote>{edge.evidence_snippet || 'No source excerpt recorded.'}</blockquote>
          {edge.trust_score < 0.6 && <p className="case-warning">Check this relationship against the original source.</p>}
          {model.loops.has(edge.id) && <p className="case-warning">This link forms part of a circular relationship.</p>}
        </section>
      ) : (
        <section>
          <strong>{node.label}</strong>
          <p>{entityRole(node)} · {node.jurisdiction || 'Unknown jurisdiction'}</p>
          {node.appointment_date && <p>Appointed {node.appointment_date}</p>}
          {node.incorporation_date && <p>Incorporated {node.incorporation_date}</p>}
          {node.tags?.length > 0 && <p>{node.tags.map(pretty).join(' · ')}</p>}
        </section>
      )}
      {relationships(path, 'Path to subject')}
      {relationships(links, 'Other relationships')}
    </aside>
  );
}
