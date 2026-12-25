import { entityRole, pretty } from './caseGraph';

export default function EntitySidebar({ model, matches, query, filter, setQuery, setFilter, selected, onPick, onClose }) {
  const values = field => [...new Set(model.nodes.map(n => n[field]).filter(Boolean))].sort();
  const { nodes } = model;
  return (
    <aside className="case-entities">
      <header>
        <h2>Entities <small>{matches.length} / {nodes.length}</small></h2>
        <button className="case-mobile" aria-label="Close entities" onClick={onClose}>×</button>
      </header>
      <div className="case-filters">
        <input type="search" placeholder="Search name or role" aria-label="Search entities"
          value={query} onChange={event => setQuery(event.target.value)} />
        <select value={filter} onChange={event => setFilter(event.target.value)} aria-label="Filter entities">
          <option value="">All entities</option>
          <optgroup label="Tags">
            {[...new Set(nodes.flatMap(n => n.tags || []))].sort().map(tag =>
              <option key={tag} value={'tag/' + tag}>{tag === 'UBO' ? 'Beneficial owner' : pretty(tag)}</option>)}
          </optgroup>
          <optgroup label="Risk">
            {values('risk_level').map(level => <option key={level} value={'risk/' + level}>{pretty(level)}</option>)}
          </optgroup>
          <optgroup label="Jurisdiction">
            {values('jurisdiction').map(place => <option key={place} value={'place/' + place}>{place}</option>)}
          </optgroup>
        </select>
        {(filter || query) && <button className="case-link" onClick={() => {setFilter(''); setQuery('');}}>Clear filters</button>}
      </div>
      <div className="case-directory">
        {matches.map(node => (
          <button key={node.id} onClick={() => onPick(node.id)} aria-pressed={selected === node.id}>
            <span aria-hidden="true" className={'case-mark ' + (node.is_target ? 'target' : node.type)}>
              {node.label?.trim().slice(0, 1) || '?'}
            </span>
            <div><strong>{node.label}</strong><small>{[entityRole(node), node.jurisdiction].filter(Boolean).join(' · ')}</small></div>
          </button>
        ))}
        {!matches.length && <p>No entities found.</p>}
      </div>
    </aside>
  );
}
