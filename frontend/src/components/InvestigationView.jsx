import { useEffect, useMemo, useRef, useState } from 'react';
import GraphCanvas from './GraphCanvas';
import EvidencePanel from './EvidencePanel';
import RiskScoreboard from './RiskScoreboard';
import EntitySidebar from './EntitySidebar';
import CaseAssistant from './CaseAssistant';
import CaseReport, { ReportGraph } from './CaseReport';
import { entityRole, graphModel, pretty } from './caseGraph';
import './case.css';

export default function InvestigationView({ data, crn, onReset, onDashboard, onWatch, onSupplement }) {
  const model = useMemo(() => graphModel(data.graph), [data.graph]);
  const [selected, setSelected] = useState(null);
  const [selectedEdge, setEdge] = useState(null);
  const [collapsed, setCollapsed] = useState(new Set());
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('');
  const [showReport, setReport] = useState(false);
  const [mobileList, setMobileList] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const graphImage = useRef(null);
  const subject = model.target?.label || data.companyName || 'Investigation';
  const reference = data.crn || crn || '';
  const watchable = onWatch && (data.saved_id || data._id) && data.source !== 'document' && /^[A-Z0-9]{8}$/.test(reference);
  const flags = [...(data.fatal_flags ?? []), ...(data.cumulative_vectors ?? [])];
  const ubo = model.nodes.find(n => n.tags?.includes('UBO')) ||
    model.nodes.find(n => n.label === data.resolved_ubo);
  const matches = model.nodes.filter(node => {
    const search = [node.label, entityRole(node)].join(' ').toLowerCase();
    const values = ['risk/' + node.risk_level, 'place/' + node.jurisdiction, ...(node.tags || []).map(t => 'tag/' + t)];
    return search.includes(query.trim().toLowerCase()) && (!filter || values.includes(filter));
  });

  useEffect(() => {
    function escape(event) {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) {
        setExpanded(false);
        setMobileList(false);
        setSelected(null);
        setEdge(null);
      }
    }
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, []);

  function select(id, edge = null) {
    if (id && !model.ancestors(model.target?.id, collapsed).has(id)) setCollapsed(new Set());
    setMobileList(false);
    setSelected(id);
    setEdge(edge);
  }
  function toggle(id) {
    const next = new Set(collapsed);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setCollapsed(next);
    select(null);
  }

  function exportGraph() {
    const link = document.createElement('a');
    const xml = new XMLSerializer().serializeToString(graphImage.current);
    const url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml' }));
    link.href = url;
    link.download = `unshell-${reference || 'graph'}.svg`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  }

  return (
    <main className={`case-shell ${expanded ? 'case-expanded' : ''}`}>
      <nav className="case-nav">
        <div className="case-brand"><span>U</span> UNSHELL</div>
        {onDashboard && <button className="case-link" onClick={onDashboard}>Dashboard</button>}
        <button className="case-link" onClick={onReset}>New investigation</button>
        <div className="case-actions">
          {watchable && <button onClick={() => onWatch(reference)}>+ Watch</button>}
          <button className="case-primary" onClick={() => setReport(true)}>Export report</button>
        </div>
      </nav>
      <section className="case-heading">
        <div className="case-subject">
          <span>{data.source === 'document' ? 'Document' : 'Case'} · {reference || 'Unnumbered'}</span>
          <h1 title={subject}>{subject}</h1>
        </div>
        <RiskScoreboard data={data} />
      </section>
      {(data.is_dead_end || data.warnings?.length > 0 || flags.length > 0 || data.sanctions_status === 'potential_match') &&
        <div className="case-alert">
          {data.is_dead_end && <strong>Incomplete ownership chain</strong>}
          {data.is_dead_end && onSupplement && <label>Attach PDF
            <input type="file" accept="application/pdf" aria-label="Attach PDF" onChange={e => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) onSupplement(file);
            }} />
          </label>}
          {data.sanctions_status === 'potential_match' && <span>{data.sanctions_detail || 'Review OFAC candidate'}</span>}
          {data.warnings?.map((warning, i) => <span key={'w' + i}>{warning}</span>)}
          {flags.map((flag, i) => <span key={i}>{pretty(flag)}</span>)}
        </div>}
      <div className={`case-workspace ${mobileList ? 'case-show-list' : ''}`}>
        <EntitySidebar model={model} matches={matches} query={query} setQuery={setQuery} filter={filter}
          setFilter={setFilter} selected={selected} onPick={select} onClose={() => setMobileList(false)} />
        <div className="case-canvas">
          <header>
            <button className="case-mobile" onClick={() => {select(null); setMobileList(true);}}>Entities</button>
            <h2>Ownership map</h2>
            <div className="case-actions">
              {ubo && <button onClick={() => {setExpanded(false); select(ubo.id);}}>Owner path</button>}
              {!!collapsed.size && <button onClick={() => setCollapsed(new Set())}>Expand all</button>}
              <button onClick={exportGraph} disabled={!model.nodes.length} title="Download the full graph as SVG">Save SVG</button>
              <button aria-pressed={expanded} onClick={() => {select(null); setExpanded(!expanded);}}>
                {expanded ? 'Exit full screen' : 'Full screen'}
              </button>
            </div>
          </header>
          <div className="case-flow">
            <GraphCanvas model={model} collapsed={collapsed} toggle={toggle} selected={selected}
              selectedEdge={selectedEdge} highlight={!!selected} expanded={expanded}
              matches={new Set(matches.map(n => n.id))} onPick={id => select(id)}
              onEdge={edge => select(edge.source, edge)} clear={() => select(null)} />
          </div>
          <footer>Choose a relationship to inspect evidence. {model.loops.size > 0 && 'Red lines show cycles.'}</footer>
        </div>
        <EvidencePanel model={model} selected={selected} selectedEdge={selectedEdge} crn={reference}
          onClose={() => select(null)} onEdge={edge => setEdge(edge)} />
      </div>
      {!expanded && <CaseAssistant data={data} />}
      <div hidden><ReportGraph model={model} svgRef={graphImage} /></div>
      {showReport && <CaseReport model={model} data={data} subject={subject} reference={reference}
        onClose={() => setReport(false)} />}
    </main>
  );
}
