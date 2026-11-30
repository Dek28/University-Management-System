import api, { refreshSession, setAccessToken } from './api';

export const authService = {
  async login(username, password) {
    const { data } = await api.post('/auth/login', { username, password });
    setAccessToken(data.data.accessToken);
    return data.data.user;
  },
  async restore() {
    const data = await refreshSession();
    return data.user;
  },
  async logout() {
    try { await api.post('/auth/logout'); } finally { setAccessToken(null); }
  },
  async changePassword(currentPassword, newPassword) {
    await api.post('/auth/change-password', { currentPassword, newPassword });
    setAccessToken(null);
  },
  async me() {
    const { data } = await api.get('/auth/me');
    return data.data;
  },
};
