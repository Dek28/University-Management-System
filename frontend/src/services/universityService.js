import api from './api';

const unwrap = (r) => r.data;
const clean = (params = {}) => Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null));

export const academicService = {
  list: (slug, params) => api.get(`/academic/${slug}`, { params: clean(params) }).then(unwrap),
  create: (slug, body) => api.post(`/academic/${slug}`, body).then(unwrap),
  update: (slug, id, body) => api.patch(`/academic/${slug}/${id}`, body).then(unwrap),
  remove: (slug, id) => api.delete(`/academic/${slug}/${id}`),
  curriculum: (programId) => api.get(`/programs/${programId}/curriculum`).then(unwrap),
  addCurriculum: (programId, body) => api.post(`/programs/${programId}/curriculum`, body).then(unwrap),
  removeCurriculum: (programId, itemId) => api.delete(`/programs/${programId}/curriculum/${itemId}`),
};

export const lookupService = {
  list: (type, all = false) => api.get('/lookups', { params: clean({ type, all: all ? 'true' : undefined }) }).then(unwrap),
  create: (type, label) => api.post('/lookups', { type, label }).then(unwrap),
  update: (id, body) => api.patch(`/lookups/${id}`, body).then(unwrap),
};

export const studentService = {
  list: (params) => api.get('/students', { params: clean(params) }).then(unwrap),
  get: (id) => api.get(`/students/${id}`).then(unwrap),
  create: (body) => api.post('/students', body).then(unwrap),
  update: (id, body) => api.patch(`/students/${id}`, body).then(unwrap),
  checkDuplicate: (body) => api.post('/students/check-duplicate', body).then(unwrap),
  admit: (id, reason) => api.post(`/students/${id}/admit`, { reason }).then(unwrap),
  activate: (id, reason) => api.post(`/students/${id}/activate`, { reason }).then(unwrap),
  history: (id) => api.get(`/students/${id}/status-history`).then(unwrap),
  summary: (id) => api.get(`/students/${id}/summary`).then(unwrap),
  documents: (id) => api.get(`/students/${id}/documents`).then(unwrap),
  uploadPhoto: (id, file) => { const f = new FormData(); f.append('file', file); return api.post(`/students/${id}/photo`, f).then(unwrap); },
  uploadDocument: (id, file, meta) => {
    const f = new FormData();
    Object.entries(meta).forEach(([k, v]) => v !== undefined && f.append(k, String(v)));
    f.append('file', file); // fields first so the server can read them before the file part
    return api.post(`/students/${id}/documents`, f).then(unwrap);
  },
  removeDocument: (id, docId) => api.delete(`/students/${id}/documents/${docId}`),
  createAccount: (id, password) => api.post(`/students/${id}/account`, { password }).then(unwrap),
  importDryRun: (file) => { const f = new FormData(); f.append('file', file); return api.post('/students/import/dry-run', f).then(unwrap); },
  importCommit: (file) => { const f = new FormData(); f.append('file', file); return api.post('/students/import', f).then(unwrap); },
  // Authenticated downloads are fetched as blobs (the access token is not in a URL).
  blob: (url, params) => api.get(url, { params: clean(params), responseType: 'blob' }).then((r) => r.data),
};

export const staffService = {
  list: (params) => api.get('/staff', { params: clean(params) }).then(unwrap),
  get: (id) => api.get(`/staff/${id}`).then(unwrap),
  create: (body) => api.post('/staff', body).then(unwrap),
  update: (id, body) => api.patch(`/staff/${id}`, body).then(unwrap),
  workload: (id, semester) => api.get(`/staff/${id}/workload`, { params: clean({ semester }) }).then(unwrap),
  createAccount: (id, body) => api.post(`/staff/${id}/account`, body).then(unwrap),
};

export const opsService = {
  offerings: (params) => api.get('/offerings', { params: clean(params) }).then(unwrap),
  createOffering: (body) => api.post('/offerings', body).then(unwrap),
  updateOffering: (id, body) => api.patch(`/offerings/${id}`, body).then(unwrap),
  enrollments: (params) => api.get('/enrollments', { params: clean(params) }).then(unwrap),
  enroll: (body) => api.post('/enrollments', body).then(unwrap),
  enrollBulk: (body) => api.post('/enrollments/bulk', body).then(unwrap),
  drop: (id) => api.post(`/enrollments/${id}/drop`).then(unwrap),
  classes: (params) => api.get('/classes', { params: clean(params) }).then(unwrap),
  getClass: (id) => api.get(`/classes/${id}`).then(unwrap),
  createClass: (body) => api.post('/classes', body).then(unwrap),
  classStudents: (id, body) => api.post(`/classes/${id}/students`, body).then(unwrap),
  timetable: (params) => api.get('/timetable', { params: clean(params) }).then(unwrap),
  createSlot: (body) => api.post('/timetable/slots', body).then(unwrap),
  updateSlot: (id, body) => api.patch(`/timetable/slots/${id}`, body).then(unwrap),
  removeSlot: (id) => api.delete(`/timetable/slots/${id}`),
  createSession: (body) => api.post('/attendance/sessions', body).then(unwrap),
  sessions: (params) => api.get('/attendance/sessions', { params: clean(params) }).then(unwrap),
  roster: (id) => api.get(`/attendance/sessions/${id}`).then(unwrap),
  saveAttendance: (id, records) => api.put(`/attendance/sessions/${id}/records`, { records }).then(unwrap),
  attendanceSummary: (params) => api.get('/attendance/summary', { params: clean(params) }).then(unwrap),
};

export const dashboardService = { summary: () => api.get('/dashboard/summary').then(unwrap) };

export const portalService = {
  me: () => api.get('/portal/me').then(unwrap),
  updateContact: (body) => api.patch('/portal/me/contact', body).then(unwrap),
  courses: () => api.get('/portal/courses').then(unwrap),
  timetable: () => api.get('/portal/timetable').then(unwrap),
  attendance: () => api.get('/portal/attendance').then(unwrap),
};
