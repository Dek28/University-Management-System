import axios from 'axios';

const baseURL = import.meta.env.VITE_API_BASE || '/api/v1';

// The access token lives only in memory (never localStorage); the refresh token is an httpOnly cookie.
let accessToken = null;
let onSessionExpired = () => {};

export const setAccessToken = (t) => { accessToken = t; };
export const getAccessToken = () => accessToken;
export const setSessionExpiredHandler = (fn) => { onSessionExpired = fn; };

const api = axios.create({ baseURL, withCredentials: true, timeout: 30000 });

api.interceptors.request.use((config) => {
  if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`;
  return config;
});

let refreshing = null;
export function refreshSession() {
  // Single-flight: concurrent 401s share one refresh request (tokens rotate, so parallel calls would trip reuse detection).
  refreshing ||= axios
    .post(`${baseURL}/auth/refresh`, null, { withCredentials: true })
    .then((r) => {
      accessToken = r.data.data.accessToken;
      return r.data.data;
    })
    .finally(() => { refreshing = null; });
  return refreshing;
}

api.interceptors.response.use(
  (r) => r,
  async (error) => {
    const { config, response } = error;
    const isAuthCall = config?.url?.startsWith('/auth/');
    if (response?.status === 401 && config && !config._retried && !isAuthCall) {
      config._retried = true;
      try {
        await refreshSession();
        config.headers.Authorization = `Bearer ${accessToken}`;
        return api(config);
      } catch {
        accessToken = null;
        onSessionExpired();
      }
    }
    return Promise.reject(error);
  },
);

/** Normalises backend errors to { status, code, message, details }. */
export function toApiError(error) {
  const e = error?.response?.data?.error;
  if (e) return { status: error.response.status, code: e.code, message: e.message, details: e.details || [], requestId: error.response.data.requestId || e.requestId };
  if (error?.code === 'ECONNABORTED') return { status: 0, code: 'TIMEOUT', message: 'The server took too long to respond.', details: [] };
  if (error?.request) return { status: 0, code: 'NETWORK_ERROR', message: 'Cannot reach the server. Check your connection.', details: [] };
  return { status: 0, code: 'UNKNOWN', message: error?.message || 'Unexpected error', details: [] };
}

export default api;
