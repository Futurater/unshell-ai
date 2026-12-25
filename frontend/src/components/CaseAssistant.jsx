import { useContext, useRef, useState } from 'react';
import { request } from '../api/client';
import { CaseContext } from '../context/CaseContext';
import { graphModel, pretty, relationship, screeningLabel, sourceName } from './caseGraph';
import './assistant.css';

function search(data, question) {
  const model = graphModel(data.graph);
  const q = question.toLowerCase();
  const flags = [...data.fatal_flags ?? [], ...data.cumulative_vectors ?? []].map(pretty);
  const risk = { source: 'Risk engine', text: [data.risk_score == null ? 'Unrated' : data.risk_score + '/100',
    data.action_required, ...flags].filter(Boolean).join(' · ') };
  const owner = { source: 'Ownership analysis', text: data.resolved_ubo || 'Owner unresolved' };
  const screening = { source: 'Local OFAC screening', text: [screeningLabel(data), data.sanctions_detail].filter(Boolean).join(' · ') };
  const edges = list => [...new Set(list)].slice(0, 12).map(edge => ({
    text: [model.byId.get(edge.source)?.label, relationship(edge), model.byId.get(edge.target)?.label, edge.evidence_snippet]
      .filter(Boolean).join(' · '), source: sourceName(edge),
  }));
  if (/offshore|foreign|overseas/.test(q)) {
    return edges(model.nodes.filter(n => n.tags?.includes('OFFSHORE') || n.is_offshore).flatMap(n => model.path(n.id)));
  }
  if (/sanction|ofac|screen/.test(q)) return [screening];
  if (/risk|why|scor|flag/.test(q)) return [risk, screening];
  if (/loop|cycle|circular/.test(q)) return edges(model.edges.filter(e => model.loops.has(e.id)));
  if (/summar|overview/.test(q)) return [owner, risk, screening];
  if (/director|officer/.test(q)) return edges(model.edges.filter(e => /director|officer/i.test(e.label + ' ' + e.relationship)));
  const terms = q.match(/[\p{L}\d]{4,}/gu)?.filter(word => !['what','does','show','have','that','this','owns','owner','company'].includes(word)) ?? [];
  const ids = new Set(model.nodes.filter(n => terms.some(t => (n.label + ' ' + n.jurisdiction).toLowerCase().includes(t))).map(n => n.id));
  if (ids.size) return edges(model.edges.filter(e => ids.has(e.source) || ids.has(e.target)));
  if (/control|own|ubo|beneficial/.test(q)) return [owner, ...edges(model.edges.filter(e => e.relationship !== 'officer'))];
  return [];
}

export default function CaseAssistant({ data }) {
  const ref = useRef(null);
  const update = useContext(CaseContext);
  const [review, setReview] = useState(false);
  const [available, setAvailable] = useState(false);
  const [cloud, setCloud] = useState(false);
  const [query, setQuery] = useState('');
  const [answer, setAnswer] = useState(() => search(data, 'overview'));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const canApprove = data.sanctions_status === 'clear' && !data.sanctions_hit && !data.is_dead_end;
  const base = '/history/' + data.saved_id;
  function open() {
    ref.current.showModal();
    if (data.saved_id) request('/health').then(res => setAvailable(res.assistant)).catch(() => setAvailable(false));
  }
  async function ask(question) {
    if (!question.trim()) return;
    setQuery(question);
    setError('');
    if (!cloud) return setAnswer(search(data, question));
    setBusy(true);
    try {
      const response = await request(base + '/ask', { method: 'POST', body: JSON.stringify({ question }) });
      setAnswer(response.facts);
    } catch (err) {
      setAnswer(search(data, question));
      setError(err.message + ' Showing local evidence.');
    } finally { setBusy(false); }
  }
  async function save(event) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setError('');
    try {
      update(await request(base + '/reviews', {
        method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(form))),
      }));
      form.reset();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  return <>
    <button className="ask-launch" onClick={open}>Ask / Review</button>
    <dialog className="ask-panel" aria-label="Case assistant" ref={ref}>
      <header>
        <button aria-pressed={!review} onClick={() => setReview(false)}>Case assistant</button>
        <button aria-pressed={review} onClick={() => setReview(true)}>Review</button>
        <button onClick={() => ref.current.close()} aria-label="Close assistant">×</button>
      </header>
      {error && <p role="alert">{error}</p>}
      {!review ? <>
        <p>Search this case’s recorded evidence. Results are limited to the available graph and screening data.</p>
        <form onSubmit={e => { e.preventDefault(); ask(query); }}>
          <input aria-label="Question" placeholder="Who controls this company?" maxLength={500} value={query} onChange={e => setQuery(e.target.value)} />
          {available && <label><input type="checkbox" checked={cloud} onChange={e => setCloud(e.target.checked)} /> Send question and case facts to Gemini for evidence selection</label>}
          <button className="ask-submit" disabled={busy}>{busy ? 'Searching…' : cloud ? 'Ask Gemini' : 'Search case'}</button>
        </form>
        <div className="ask-chips">{['Ownership', 'Risk factors', 'Offshore paths', 'Sanctions'].map(term =>
          <button key={term} disabled={busy} onClick={() => ask(term)}>{term}</button>)}</div>
        <div aria-live="polite">
          {!answer.length && <p>No supporting evidence found. Try an entity name or another question.</p>}
          {answer.map((fact, i) => <section key={i}><small>{fact.source}</small>{fact.text}</section>)}
        </div>
      </> : !data.saved_id ? <p>Sign in before running a case to save notes and decisions.</p> : <>
        <p>Analyst decision · <strong>{data.reviewStatus || 'pending'}</strong></p>
        <form onSubmit={save}>
          <select name="decision" aria-label="Decision">
            <option value="note">Add note</option><option value="escalated">Escalate</option>
            <option value="rejected">Reject</option><option value="approved" disabled={!canApprove}>Approve</option>
          </select>
          {!canApprove && <small>Approval requires a resolved chain and a clear screen.</small>}
          <textarea name="text" required maxLength={2000} rows={4} aria-label="Review notes" placeholder="Record the evidence and reasoning for this decision…" />
          <button className="ask-submit" disabled={busy}>Save review</button>
        </form>
        {data.reviews?.slice().reverse().map(item => <section key={item._id}><small>{item.decision} · {new Date(item.createdAt).toLocaleString()}</small>{item.text}</section>)}
      </>}
    </dialog>
  </>;
}
