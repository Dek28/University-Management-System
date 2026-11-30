import api from './api';

const unwrap = (r) => r.data;
const clean = (p = {}) => Object.fromEntries(Object.entries(p).filter(([, v]) => v !== '' && v !== undefined && v !== null));

export const examService = {
  types: () => api.get('/assessment-types').then(unwrap),
  list: (params) => api.get('/exams', { params: clean(params) }).then(unwrap),
  get: (id) => api.get(`/exams/${id}`).then(unwrap),
  create: (body) => api.post('/exams', body).then(unwrap),
  update: (id, body) => api.patch(`/exams/${id}`, body).then(unwrap),
  setStatus: (id, status) => api.post(`/exams/${id}/status`, { status }).then(unwrap),
  addCourse: (id, body) => api.post(`/exams/${id}/courses`, body).then(unwrap),
  updateCourse: (id, cid, schedule) => api.patch(`/exams/${id}/courses/${cid}`, { schedule }).then(unwrap),
  removeCourse: (id, cid) => api.delete(`/exams/${id}/courses/${cid}`),
  students: (id) => api.get(`/exams/${id}/students`).then(unwrap),
};

export const marksService = {
  components: (offering) => api.get(`/offerings/${offering}/components`).then(unwrap),
  setComponents: (offering, components) => api.put(`/offerings/${offering}/components`, { components }).then(unwrap),
  get: (offering) => api.get(`/offerings/${offering}/marks`).then(unwrap),
  enter: (offering, entries) => api.put(`/offerings/${offering}/marks`, { entries }).then(unwrap),
  submit: (offering) => api.post(`/offerings/${offering}/results/submit`).then(unwrap),
  reject: (offering, reason) => api.post(`/offerings/${offering}/results/reject`, { reason }).then(unwrap),
  approve: (offering) => api.post(`/offerings/${offering}/results/approve`).then(unwrap),
  publish: (offering) => api.post(`/offerings/${offering}/results/publish`).then(unwrap),
  amend: (resultId, body) => api.post(`/results/${resultId}/amendments`, body).then(unwrap),
  studentResults: (id) => api.get(`/students/${id}/results`).then(unwrap),
};

export const gradingService = {
  list: () => api.get('/grading/schemes').then(unwrap),
  create: (body) => api.post('/grading/schemes', body).then(unwrap),
  activate: (id) => api.post(`/grading/schemes/${id}/activate`).then(unwrap),
};

export const financeService = {
  dashboard: () => api.get('/finance/dashboard').then(unwrap),
  categories: () => api.get('/finance/categories').then(unwrap),
  createCategory: (body) => api.post('/finance/categories', body).then(unwrap),
  updateCategory: (id, body) => api.patch(`/finance/categories/${id}`, body).then(unwrap),
  structures: (params) => api.get('/finance/structures', { params: clean(params) }).then(unwrap),
  createStructure: (body) => api.post('/finance/structures', body).then(unwrap),
  invoices: (params) => api.get('/finance/invoices', { params: clean(params) }).then(unwrap),
  invoice: (id) => api.get(`/finance/invoices/${id}`).then(unwrap),
  createInvoice: (body) => api.post('/finance/invoices', body).then(unwrap),
  generate: (body) => api.post('/finance/invoices/generate', body).then(unwrap),
  cancelInvoice: (id, reason) => api.post(`/finance/invoices/${id}/cancel`, { reason }).then(unwrap),
  payments: (params) => api.get('/finance/payments', { params: clean(params) }).then(unwrap),
  record: (body, key) => api.post('/finance/payments', body, { headers: key ? { 'Idempotency-Key': key } : {} }).then(unwrap),
  verify: (id) => api.post(`/finance/payments/${id}/verify`).then(unwrap),
  reverse: (id, reason) => api.post(`/finance/payments/${id}/reverse`, { reason }).then(unwrap),
  statement: (studentId) => api.get(`/students/${studentId}/statement`).then(unwrap),
  scholarships: () => api.get('/finance/scholarships').then(unwrap),
  createScholarship: (body) => api.post('/finance/scholarships', body).then(unwrap),
  awards: (student) => api.get('/finance/awards', { params: clean({ student }) }).then(unwrap),
  award: (body) => api.post('/finance/awards', body).then(unwrap),
  endAward: (id) => api.post(`/finance/awards/${id}/end`).then(unwrap),
  exemptions: (student) => api.get('/finance/exemptions', { params: clean({ student }) }).then(unwrap),
  createExemption: (body) => api.post('/finance/exemptions', body).then(unwrap),
  revokeExemption: (id) => api.post(`/finance/exemptions/${id}/revoke`).then(unwrap),
};

export const clearanceService = {
  policies: () => api.get('/clearance/policies').then(unwrap),
  updatePolicy: (id, body) => api.patch(`/clearance/policies/${id}`, body).then(unwrap),
  run: (exam) => api.post('/clearance/runs', { exam }).then(unwrap),
  approve: (exam, students) => api.post('/clearance/approve', { exam, students }).then(unwrap),
  exception: (body) => api.post('/clearance/exceptions', body).then(unwrap),
  list: (params) => api.get('/clearance', { params: clean(params) }).then(unwrap),
  revoke: (id, reason) => api.post(`/clearance/${id}/revoke`, { reason }).then(unwrap),
  reissue: (id) => api.post(`/clearance/${id}/reissue`).then(unwrap),
  check: (body) => api.post('/exam-admission/check', body).then(unwrap),
  override: (body) => api.post('/exam-admission/override', body).then(unwrap),
  verifyPublic: (no, sig) => api.get(`/verify/clearance/${encodeURIComponent(no)}`, { params: clean({ s: sig }) }).then(unwrap),
};

export const portalFinanceService = {
  results: () => api.get('/portal/results').then(unwrap),
  exams: () => api.get('/portal/exams').then(unwrap),
  finance: () => api.get('/portal/finance').then(unwrap),
  clearance: () => api.get('/portal/clearance').then(unwrap),
};

/** Money is kept in whole cents everywhere; these helpers convert for display and input. */
export const money = (cents = 0) => `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** "123.45" -> 12345 (null when not a valid non-negative amount with at most 2 decimals). */
export const toCents = (text) => {
  const t = String(text ?? '').trim().replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(parseFloat(t) * 100);
};
