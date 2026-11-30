import api from './api';

const unwrap = (r) => r.data;

export const reportService = {
  catalog: () => api.get('/reports').then(unwrap),
  run: (key, params) => api.get(`/reports/${key}`, { params }).then(unwrap),
  file: (key, format, params) => api.get(`/reports/${key}`, { params: { ...params, format }, responseType: 'blob' }).then((r) => r.data),
};

export const notificationService = {
  list: (params) => api.get('/notifications', { params }).then(unwrap),
  unread: () => api.get('/notifications/unread-count').then(unwrap),
  read: (id) => api.post(`/notifications/${id}/read`).then(unwrap),
  readAll: () => api.post('/notifications/read-all').then(unwrap),
};
