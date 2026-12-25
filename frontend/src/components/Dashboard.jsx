import { useEffect, useState } from 'react';
import { fetchInvestigationById, request } from '../api/client';
import './Dashboard.css';

const metrics = {
  all: 'All investigations',
  high: 'High risk',
  pending: 'Pending review',
  sanctions: 'OFAC candidates',
};
const screening = { pending: 'Pending', unavailable: 'Unavailable', potential_match: 'Review', clear: 'No match' };
const date = value => new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const time = value => new Date(value).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

const activityNames = {
  'account.created': 'Account created',
  'account.login': 'Signed in',
  'account.logout': 'Signed out',
  'case.created': 'Investigation saved',
  'case.supplemented': 'Evidence added',
  'case.note': 'Note added',
  'watch.added': 'Monitoring started',
  'watch.removed': 'Monitoring stopped',
  'watch.checked': 'Watchlist checked',
};

function Activity() {
  const [events, setEvents] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    request('/activity')
      .then(data => { if (active) setEvents(data.events); })
      .catch(err => { if (active) setError(err.message); });
    return () => { active = false; };
  }, []);
  return (
    <section className="ws-activity">
      <h2>Recent activity</h2>
      <p>Up to 50 of your latest account, investigation and monitoring events.</p>
      {error && <p role="alert">{error}</p>}
      {!events && !error && <p role="status">Loading activity…</p>}
      {events?.length === 0 && <p>No recent activity.</p>}
      {events?.map(event => (
        <article key={event._id}>
          <strong>{activityNames[event.event] || event.event.replaceAll('.', ' ')}</strong>
          <span>{event.caseId && 'Case ' + event.caseId}</span>
          <time dateTime={event.createdAt}>{time(event.createdAt)}</time>
        </article>
      ))}
    </section>
  );
}

export default function Dashboard({ user, onNew, onOpen, onRun, onLogout }) {
  const [activity, setActivity] = useState(false);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [revision, refresh] = useState(0);
  const reload = () => refresh(n => n + 1);

  useEffect(() => {
    let active = true;
    request(`/workspace?filter=${filter}&page=${page}`)
      .then(result => {
        if (active) setData(result);
      })
      .catch(err => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [filter, page, revision]);

  function select(key, number = 1) {
    setError('');
    setFilter(key);
    setPage(number);
    if (key !== filter || number !== page) setData(prev => ({ ...prev, rows: null }));
  }

  async function run(label, task) {
    setBusy(label);
    setError('');
    try {
      await task();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  function watch(crn, operation) {
    if (operation === 'remove' && !window.confirm(`Stop monitoring ${crn}? Its alerts will be removed. Saved cases will remain.`)) return;
    const action = {
      add: ['', { method: 'POST', body: JSON.stringify({ crn }) }],
      check: [`/${crn}/check`, { method: 'POST' }],
      remove: [`/${crn}`, { method: 'DELETE' }],
    }[operation];
    return run(crn, async () => {
      try {
        await request('/workspace/watch' + action[0], action[1]);
      } finally {
        reload();
      }
    });
  }

  const open = id => run(id, async () => onOpen(await fetchInvestigationById(id)));
  const watches = data?.watches || [];
  const total = data?.counts[filter] || 0;
  const pages = data ? Math.max(1, Math.ceil(total / data.limit)) : 1;

  return (
    <div className="workspace">
      <header className="ws-nav">
        <div>
          <strong><span>U</span> UNSHELL</strong>
          <nav aria-label="Workspace">
            <button aria-pressed={!activity} onClick={() => setActivity(false)}>Cases</button>
            <button aria-pressed={activity} onClick={() => setActivity(true)}>Activity</button>
          </nav>
          <span className="ws-user">{user.name || user.email}</span>
          <button onClick={onLogout}>Sign out</button>
        </div>
      </header>

      <main>
        <div className="ws-heading">
          <div>
            <small>Analyst workspace</small>
            <h1>Investigations</h1>
          </div>
          <button className="ws-primary" onClick={onNew}>＋ New investigation</button>
        </div>

        {activity ? <Activity /> : <>
        {error && <div role="alert">{error} <button onClick={() => { setError(''); reload(); }}>Retry loading</button></div>}

        <div className="ws-metrics" role="group" aria-label="Filter investigations">
          {Object.entries(metrics).map(([key, title]) => (
            <button key={key} aria-pressed={filter === key} onClick={() => select(key)}>
              <span>{title}</span>
              <strong>{data?.counts[key] ?? '—'}</strong>
            </button>
          ))}
        </div>

        <div className="ws-grid">
          <section aria-label="Saved cases">
            <header>
              <h2>{filter === 'all' ? 'Recent cases' : metrics[filter]}</h2>
              <button disabled={!!busy} onClick={() => { setError(''); reload(); }}>Refresh</button>
            </header>
            {!data?.rows && !error && <p role="status">Loading cases…</p>}
            {data?.rows?.length === 0 && (
              <p>{filter === 'all' ? 'Start an investigation to save your first case here.' : 'No cases match this filter.'}</p>
            )}
            {data?.rows?.map(row => {
              const watched = watches.some(w => w.crn === row.crn);
              const status = row.sanctionsStatus ?? (row.sanctionsHit ? 'potential_match' : 'unavailable');
              return (
                <article key={row._id} className="ws-case">
                  <button className="ws-open" disabled={!!busy} onClick={() => open(row._id)}>
                    <strong>{busy === row._id ? 'Opening…' : row.companyName || row.crn}</strong>
                    <span>{row.source === 'document' ? 'PDF' : row.crn} · {date(row.createdAt)}</span>
                  </button>
                  <div className="ws-signal">
                    <strong className={row.riskScore >= 65 ? 'ws-danger' : ''}>{row.riskScore ?? '—'}<span>/100</span></strong>
                    <span className={status === 'potential_match' ? 'ws-danger' : ''}>OFAC · {screening[status]}</span>
                  </div>
                  {row.source === 'document' ? <small>PDF</small> : (
                    <button disabled={!!busy || watched} onClick={() => watch(row.crn, 'add')}
                      title="Check this company daily and save changed results">
                      {watched ? 'Watching' : 'Watch'}
                    </button>
                  )}
                </article>
              );
            })}
            {pages > 1 && <footer>
              <button disabled={page <= 1} onClick={() => select(filter, page - 1)}>Previous</button>
              <span>Page {page} of {pages}</span>
              <button disabled={page >= pages} onClick={() => select(filter, page + 1)}>Next</button>
            </footer>}
          </section>

          <section aria-label="Watchlist">
            <header><h2>Watchlist</h2><small>{watches.length} {watches.length === 1 ? 'company' : 'companies'}</small></header>
            <p>Daily checks track changes in control, risk scores and OFAC screening. Changed results become new cases.</p>
            {data && !watches.length && <p>Select Watch on a registry case to start monitoring.</p>}
            {watches.map(w => (
              <article key={w.crn} className="ws-watch">
                <button className="ws-open" disabled={!!busy} onClick={() => open(w.caseId)}>
                  <strong>{w.companyName || w.crn}</strong>
                  <span>{w.crn} · Checked {time(w.checkedAt)}</span>
                </button>
                {w.failed && <div className="ws-danger">Last check failed. Showing the previous result.</div>}
                {w.changes.length > 0 && (
                  <details>
                    <summary>{w.changes.length} {w.changes.length === 1 ? 'change' : 'changes'} · {date(w.changes.at(-1).at)}</summary>
                    {w.changes.slice().reverse().map(change => (
                      <button className="ws-open" key={change._id} onClick={() => open(change.caseId)} disabled={!!busy}>
                        <strong>{change.summary.join(' · ')}</strong>
                        <span>Open case · {time(change.at)}</span>
                      </button>
                    ))}
                  </details>
                )}
                <div className="ws-actions">
                  <button disabled={!!busy} onClick={() => watch(w.crn, 'check')}>{busy === w.crn ? 'Updating…' : 'Check now'}</button>
                  <button disabled={!!busy} onClick={() => onRun(w.crn)}>Investigate</button>
                  <button disabled={!!busy} onClick={() => watch(w.crn, 'remove')}>Remove</button>
                </div>
              </article>
            ))}
          </section>
        </div>
        </>}
      </main>
    </div>
  );
}
