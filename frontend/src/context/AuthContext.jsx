import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { authService } from '../services/authService';
import { setSessionExpiredHandler } from '../services/api';
import { hasAny, hasPermission } from '../utils/permissions';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [status, setStatus] = useState('loading'); // loading | authenticated | anonymous

  useEffect(() => {
    let active = true;
    setSessionExpiredHandler(() => { setUser(null); setStatus('anonymous'); });
    authService
      .restore()
      .then((u) => { if (active) { setUser(u); setStatus('authenticated'); } })
      .catch(() => { if (active) setStatus('anonymous'); });
    return () => { active = false; };
  }, []);

  const login = useCallback(async (username, password) => {
    const u = await authService.login(username, password);
    setUser(u);
    setStatus('authenticated');
    return u;
  }, []);

  const logout = useCallback(async () => {
    try { await authService.logout(); } catch { /* session is cleared locally regardless */ }
    setUser(null);
    setStatus('anonymous');
  }, []);

  const changePassword = useCallback(async (current, next) => {
    await authService.changePassword(current, next);
    setUser(null);
    setStatus('anonymous');
  }, []);

  const value = useMemo(() => {
    const permissions = user?.permissions || [];
    return {
      user, status, login, logout, changePassword,
      permissions,
      can: (key) => hasPermission(permissions, key),
      canAny: (keys) => hasAny(permissions, keys),
    };
  }, [user, status, login, logout, changePassword]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
};
