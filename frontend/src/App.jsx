import { useState, lazy, Suspense } from 'react';
import { addWatch, investigate } from './api/client';
import DualEntryGateway from './components/DualEntryGateway';
import LoadingScreen from './components/LoadingScreen';
import AuthModal from './components/AuthModal';
import { AuthProvider, useAuth } from './context/AuthContext';
import { CaseContext } from './context/CaseContext';

const Dashboard = lazy(() => import('./components/Dashboard'));
const InvestigationView = lazy(() => import('./components/InvestigationView'));

function Workspace() {
  const { user, logout, isAuthModalOpen, closeAuthModal } = useAuth();
  const [screen, setScreen] = useState(user ? 'dashboard' : 'gateway');
  const [data, setData] = useState(null);
  const [job, setJob] = useState(null);
  const [notice, setNotice] = useState('');

  function navigate(next, result = null) {
    setNotice('');
    setData(result);
    setScreen(next);
  }

  function open(result) {
    navigate('results', result);
  }

  async function run(input, parentId) {
    const id = crypto.randomUUID();
    setJob({ id, label: input instanceof File ? input.name : input });
    setNotice('');
    try {
      open(await investigate(input, id, parentId));
    } catch (error) {
      setNotice(error.message);
    } finally {
      setJob(null);
    }
  }

  async function watch(crn) {
    try {
      await addWatch(crn);
      setNotice(crn + ' is on your watchlist. Changes appear on your dashboard.');
    } catch (error) {
      setNotice(error.message);
    }
  }

  const dashboard = user ? () => navigate('dashboard') : undefined;
  const create = () => navigate('gateway');
  if (job) return <LoadingScreen job={job} />;
  return (
    <Suspense fallback={<div role="status">Loading workspace…</div>}>
      {isAuthModalOpen && <AuthModal isOpen onClose={closeAuthModal} />}
      {notice && <button className="case-notice" onClick={() => setNotice('')}><span role="status">{notice}</span> ×</button>}
      {screen === 'dashboard' && <Dashboard user={user} onNew={create} onOpen={open} onRun={run} onLogout={logout} />}
      {screen === 'gateway' && <DualEntryGateway onInvestigateAPI={run} onInvestigateDocument={run}
        onDashboard={dashboard} onLoadHistory={open} />}
      {screen === 'results' && <CaseContext.Provider value={setData}>
        <InvestigationView key={data.thread_id} data={data} crn={data.crn} onReset={create}
          onDashboard={dashboard} onWatch={user && data.saved_id && data.source === 'api' ? watch : undefined}
          onSupplement={user && data.saved_id && data.is_dead_end ? file => run(file, data.saved_id) : undefined} />
      </CaseContext.Provider>}
    </Suspense>
  );
}

// Reset all case and navigation state across sign-in, expiration and logout.
function Session() {
  const { user, loading } = useAuth();
  if (loading) return <div role="status">Checking session…</div>;
  return <Workspace key={user?.id ?? 'guest'} />;
}

export default function App() {
  return <AuthProvider><Session /></AuthProvider>;
}
