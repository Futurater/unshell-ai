import { createContext, useContext, useState, useEffect } from 'react';
import { request } from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [isAuthModalOpen, setAuthModalOpen] = useState(false);
  const [loading, setLoading] = useState(() => Boolean(sessionStorage.getItem('unshell_token')));

  useEffect(() => {
    localStorage.removeItem('unshell_token');
    localStorage.removeItem('unshell_user');
    let active = true;
    function clear() {
      sessionStorage.removeItem('unshell_token');
      setUser(null);
    }
    window.addEventListener('unshell-expired', clear);
    if (sessionStorage.getItem('unshell_token')) {
      request('/auth/me').then(data => {
        if (active) setUser(data.user);
      }).catch(() => {
        if (active) clear();
      }).finally(() => {
        if (active) setLoading(false);
      });
    }
    return () => {
      active = false;
      window.removeEventListener('unshell-expired', clear);
    };
  }, []);

  async function authenticate(mode, body) {
    const data = await request('/auth/' + mode, { method: 'POST', body: JSON.stringify(body) });
    sessionStorage.setItem('unshell_token', data.token);
    setUser(data.user);
    setAuthModalOpen(false);
  }

  function logout() {
    request('/auth/logout', { method: 'POST' }).catch(() => {
      console.warn('Signed out locally. Server session could not be revoked.');
    });
    sessionStorage.removeItem('unshell_token');
    setUser(null);
  }

  return (
    <AuthContext.Provider value={{
      user, loading, logout, isAuthModalOpen,
      login: (email, password) => authenticate('login', { email, password }),
      register: (name, email, password) => authenticate('register', { name, email, password }),
      openAuthModal: () => setAuthModalOpen(true),
      closeAuthModal: () => setAuthModalOpen(false),
    }}>
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  return useContext(AuthContext);
}
