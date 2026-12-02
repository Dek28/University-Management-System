import api from './api';

const unwrap = (r) => r.data;
const clean = (p = {}) => Object.fromEntries(Object.entries(p).filter(([, v]) => v !== '' && v !== undefined && v !== null));
const upload = (url, file) => { const f = new FormData(); f.append('file', file); return api.post(url, f).then(unwrap); };

/** Same endpoint shape for every approval workflow: list, get, create, approve (next step), reject, cancel, documents. */
const workflow = (base) => ({
  list: (params) => api.get(`/${base}`, { params: clean(params) }).then(unwrap),
  get: (id) => api.get(`/${base}/${id}`).then(unwrap),
  create: (body) => api.post(`/${base}`, body).then(unwrap),
  approve: (id, comment) => api.post(`/${base}/${id}/approve`, { comment: comment || undefined }).then(unwrap),
  reject: (id, reason) => api.post(`/${base}/${id}/reject`, { reason }).then(unwrap),
  cancel: (id) => api.post(`/${base}/${id}/cancel`).then(unwrap),
  addDocument: (id, file) => upload(`/${base}/${id}/documents`, file),
});

export const suspensionService = {
  ...workflow('suspensions'),
  extend: (id, body) => api.post(`/suspensions/${id}/extend`, body).then(unwrap),
  runDue: () => api.post('/suspensions/run-due').then(unwrap),
};
export const resumptionService = { list: (p) => api.get('/resumptions', { params: clean(p) }).then(unwrap), create: (body) => api.post('/resumptions', body).then(unwrap),
  approve: (id, comment) => api.post(`/resumptions/${id}/approve`, { comment: comment || undefined }).then(unwrap), reject: (id, reason) => api.post(`/resumptions/${id}/reject`, { reason }).then(unwrap) };
export const dropoutService = { ...workflow('dropouts'), stats: () => api.get('/dropouts/stats').then(unwrap) };
export const transferService = { ...workflow('transfers'), waive: (id, reason) => api.post(`/transfers/${id}/waive-balance`, { reason }).then(unwrap) };

export const graduationService = {
  ...workflow('graduation'),
  candidates: (p) => api.get('/graduation/candidates', { params: clean(p) }).then(unwrap),
  assess: (student) => api.post('/graduation/assess', { student }).then(unwrap),
  checklist: (id, item, done) => api.put(`/graduation/${id}/checklist`, { item, done }).then(unwrap),
  submit: (id) => api.post(`/graduation/${id}/submit`).then(unwrap),
};
export const alumniService = {
  list: (p) => api.get('/alumni', { params: clean(p) }).then(unwrap), get: (id) => api.get(`/alumni/${id}`).then(unwrap), update: (id, body) => api.patch(`/alumni/${id}`, body).then(unwrap),
  revoke: (certId, reason) => api.post(`/certificates/${certId}/revoke`, { reason }).then(unwrap),
  verify: (code) => api.get(`/verify/certificate/${encodeURIComponent(code)}`).then(unwrap),
};

export const affairsService = {
  report: () => api.get('/affairs/report').then(unwrap),
  cases: (p) => api.get('/affairs/cases', { params: clean(p) }).then(unwrap), getCase: (id) => api.get(`/affairs/cases/${id}`).then(unwrap),
  createCase: (body) => api.post('/affairs/cases', body).then(unwrap), updateCase: (id, body) => api.patch(`/affairs/cases/${id}`, body).then(unwrap),
  addNote: (id, body) => api.post(`/affairs/cases/${id}/notes`, body).then(unwrap),
  counseling: (id) => api.get(`/affairs/cases/${id}/counseling`).then(unwrap), addCounseling: (id, text) => api.post(`/affairs/cases/${id}/counseling`, { text }).then(unwrap),
  disciplinary: (student) => api.get('/affairs/disciplinary', { params: clean({ student }) }).then(unwrap), addDisciplinary: (body) => api.post('/affairs/disciplinary', body).then(unwrap),
  clubs: () => api.get('/affairs/clubs').then(unwrap), createClub: (body) => api.post('/affairs/clubs', body).then(unwrap), updateClub: (id, body) => api.patch(`/affairs/clubs/${id}`, body).then(unwrap),
  members: (id) => api.get(`/affairs/clubs/${id}/members`).then(unwrap), join: (id, student) => api.post(`/affairs/clubs/${id}/members`, { student }).then(unwrap),
  leave: (id, student) => api.delete(`/affairs/clubs/${id}/members/${student}`), setLeader: (id, body) => api.post(`/affairs/clubs/${id}/leaders`, body).then(unwrap),
  myIdCards: () => api.get('/portal/id-card').then(unwrap),
  verifyIdCard: (no, sig) => api.get(`/verify/idcard/${encodeURIComponent(no)}`, { params: clean({ s: sig }) }).then(unwrap),
  idCards: (student) => api.get('/affairs/id-cards', { params: clean({ student }) }).then(unwrap), issueIdCard: (student, reason) => api.post(`/affairs/id-cards/${student}`, { reason: reason || undefined }).then(unwrap),
};

export const eventService = {
  list: (p) => api.get('/events', { params: clean(p) }).then(unwrap), open: () => api.get('/events/open').then(unwrap),
  create: (body) => api.post('/events', body).then(unwrap), update: (id, body) => api.patch(`/events/${id}`, body).then(unwrap),
  setStatus: (id, status, reason) => api.post(`/events/${id}/status`, { status, reason: reason || undefined }).then(unwrap),
  register: (id) => api.post(`/events/${id}/register`).then(unwrap), unregister: (id) => api.delete(`/events/${id}/register`).then(unwrap),
  participants: (id) => api.get(`/events/${id}/participants`).then(unwrap), checkIn: (id, rid, attended = true) => api.post(`/events/${id}/attendance/${rid}`, { attended }).then(unwrap),
  report: (id) => api.get(`/events/${id}/report`).then(unwrap),
  announcements: () => api.get('/announcements').then(unwrap), createAnnouncement: (body) => api.post('/announcements', body).then(unwrap),
};

export const portalCases = {
  suspensions: () => api.get('/portal/suspensions').then(unwrap), applySuspension: (body) => api.post('/portal/suspensions', body).then(unwrap),
  extend: (id, body) => api.post(`/portal/suspensions/${id}/extend`, body).then(unwrap), uploadSuspensionDoc: (id, file) => upload(`/portal/suspensions/${id}/documents`, file),
  applyResumption: (body) => api.post('/portal/resumptions', body).then(unwrap),
  transfers: () => api.get('/portal/transfers').then(unwrap), applyTransfer: (body) => api.post('/portal/transfers', body).then(unwrap), uploadTransferDoc: (id, file) => upload(`/portal/transfers/${id}/documents`, file),
  affairs: () => api.get('/portal/affairs/cases').then(unwrap), createAffairs: (body) => api.post('/portal/affairs/cases', body).then(unwrap),
  announcements: () => api.get('/portal/announcements').then(unwrap),
};
