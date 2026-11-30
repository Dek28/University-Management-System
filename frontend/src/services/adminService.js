import api from './api';

const unwrap = (r) => r.data;

export const userService = {
  list: (params) => api.get('/users', { params }).then(unwrap),
  create: (body) => api.post('/users', body).then(unwrap),
  update: (id, body) => api.patch(`/users/${id}`, body).then(unwrap),
  lock: (id) => api.post(`/users/${id}/lock`).then(unwrap),
  unlock: (id) => api.post(`/users/${id}/unlock`).then(unwrap),
  resetPassword: (id, newPassword) => api.post(`/users/${id}/reset-password`, { newPassword }).then(unwrap),
};

export const roleService = {
  list: () => api.get('/roles').then(unwrap),
  create: (body) => api.post('/roles', body).then(unwrap),
  update: (id, body) => api.patch(`/roles/${id}`, body).then(unwrap),
  setPermissions: (id, permissions) => api.put(`/roles/${id}/permissions`, { permissions }).then(unwrap),
  remove: (id) => api.delete(`/roles/${id}`),
  permissions: () => api.get('/permissions').then(unwrap),
};

export const auditService = {
  list: (params) => api.get('/audit-logs', { params }).then(unwrap),
};
