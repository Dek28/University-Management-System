const exams = require('../services/exam.service');
const marks = require('../services/marks.service');
const grading = require('../services/grading.service');
const finance = require('../services/finance.service');
const clearance = require('../services/clearance.service');
const docs = require('../services/documents.service');
const studentService = require('../services/student.service');
const examSvc = exams;
const { Exam } = require('../models/exams');
const { asyncHandler } = require('../utilities/helpers');

const ok = (res, data, meta, status = 200) => res.status(status).json({ success: true, data, ...(meta && { meta }) });
const pdf = (res, { buffer, name }, disposition = 'inline') => {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${disposition}; filename="${name}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(buffer);
};
const studentOf = (req) => req.user.studentId;

// ---- Exams ----
const E = {
  types: asyncHandler(async (_req, res) => ok(res, await exams.listTypes())),
  list: asyncHandler(async (req, res) => { const { items, meta } = await exams.list(req.query); ok(res, items, meta); }),
  get: asyncHandler(async (req, res) => ok(res, { exam: await exams.get(req.params.id), courses: await exams.listCourses(req.params.id) })),
  create: asyncHandler(async (req, res) => ok(res, await exams.create(req, req.body), null, 201)),
  update: asyncHandler(async (req, res) => ok(res, await exams.update(req, req.params.id, req.body))),
  status: asyncHandler(async (req, res) => ok(res, await exams.setStatus(req, req.params.id, req.body.status))),
  addCourse: asyncHandler(async (req, res) => ok(res, await exams.addCourse(req, req.params.id, req.body), null, 201)),
  updateCourse: asyncHandler(async (req, res) => ok(res, await exams.updateCourse(req, req.params.id, req.params.cid, req.body.schedule))),
  removeCourse: asyncHandler(async (req, res) => { await exams.removeCourse(req, req.params.id, req.params.cid); res.status(204).end(); }),
  students: asyncHandler(async (req, res) => ok(res, await exams.studentLists(req.params.id))),
};

// ---- Marks & results ----
const M = {
  components: asyncHandler(async (req, res) => ok(res, await marks.getComponents(req, req.params.id))),
  setComponents: asyncHandler(async (req, res) => ok(res, await marks.setComponents(req, req.params.id, req.body.components))),
  get: asyncHandler(async (req, res) => ok(res, await marks.getMarks(req, req.params.id))),
  enter: asyncHandler(async (req, res) => ok(res, await marks.enterMarks(req, req.params.id, req.body.entries))),
  submit: asyncHandler(async (req, res) => ok(res, await marks.submit(req, req.params.id))),
  reject: asyncHandler(async (req, res) => ok(res, await marks.reject(req, req.params.id, req.body.reason))),
  approve: asyncHandler(async (req, res) => ok(res, await marks.approve(req, req.params.id))),
  publish: asyncHandler(async (req, res) => ok(res, await marks.publish(req, req.params.id))),
  amend: asyncHandler(async (req, res) => ok(res, await marks.amend(req, req.params.id, req.body))),
  results: asyncHandler(async (req, res) => ok(res, await marks.listResults(req, req.query))),
  studentResults: asyncHandler(async (req, res) => { await studentService.getDoc(req, req.params.id, []); ok(res, await marks.studentResults(req.params.id, { publishedOnly: false })); }),
  transcript: asyncHandler(async (req, res) => { await studentService.getDoc(req, req.params.id, []); pdf(res, await docs.transcript(req, req.params.id, { purpose: 'Issued by registry' })); }),
};

const G = {
  list: asyncHandler(async (_req, res) => ok(res, await grading.list())),
  create: asyncHandler(async (req, res) => ok(res, await grading.create(req, req.body), null, 201)),
  activate: asyncHandler(async (req, res) => ok(res, await grading.activate(req, req.params.id))),
};

// ---- Finance ----
const F = {
  dashboard: asyncHandler(async (_req, res) => ok(res, await finance.dashboard())),
  categories: asyncHandler(async (_req, res) => ok(res, await finance.listCategories())),
  createCategory: asyncHandler(async (req, res) => ok(res, await finance.createCategory(req, req.body), null, 201)),
  updateCategory: asyncHandler(async (req, res) => ok(res, await finance.updateCategory(req, req.params.id, req.body))),
  structures: asyncHandler(async (req, res) => ok(res, await finance.listStructures(req.query))),
  createStructure: asyncHandler(async (req, res) => ok(res, await finance.createStructure(req, req.body), null, 201)),
  updateStructure: asyncHandler(async (req, res) => ok(res, await finance.updateStructure(req, req.params.id, req.body))),
  invoices: asyncHandler(async (req, res) => { const { items, meta } = await finance.listInvoices(req.query); ok(res, items, meta); }),
  invoice: asyncHandler(async (req, res) => ok(res, await finance.getInvoice(req.params.id))),
  createInvoice: asyncHandler(async (req, res) => ok(res, await finance.createInvoice(req, req.body), null, 201)),
  generate: asyncHandler(async (req, res) => ok(res, await finance.generateInvoices(req, req.body))),
  cancelInvoice: asyncHandler(async (req, res) => ok(res, await finance.cancelInvoice(req, req.params.id, req.body.reason))),
  payments: asyncHandler(async (req, res) => { const { items, meta } = await finance.listPayments(req.query); ok(res, items, meta); }),
  payment: asyncHandler(async (req, res) => ok(res, await finance.getPayment(req.params.id))),
  record: asyncHandler(async (req, res) => { const r = await finance.recordPayment(req, req.body, req.get('idempotency-key')); ok(res, { ...r.payment.toObject(), replayed: r.replayed }, null, r.replayed ? 200 : 201); }),
  verify: asyncHandler(async (req, res) => ok(res, await finance.verifyPayment(req, req.params.id))),
  reverse: asyncHandler(async (req, res) => ok(res, await finance.reversePayment(req, req.params.id, req.body.reason))),
  receipt: asyncHandler(async (req, res) => pdf(res, await docs.receipt(req.params.id))),
  statement: asyncHandler(async (req, res) => ok(res, await finance.statement(req.params.id))),
  scholarships: asyncHandler(async (_req, res) => ok(res, await finance.listScholarships())),
  createScholarship: asyncHandler(async (req, res) => ok(res, await finance.createScholarship(req, req.body), null, 201)),
  awards: asyncHandler(async (req, res) => ok(res, await finance.listAwards(req.query.student))),
  award: asyncHandler(async (req, res) => ok(res, await finance.awardScholarship(req, req.body), null, 201)),
  endAward: asyncHandler(async (req, res) => ok(res, await finance.endAward(req, req.params.id))),
  exemptions: asyncHandler(async (req, res) => ok(res, await finance.listExemptions(req.query.student))),
  createExemption: asyncHandler(async (req, res) => ok(res, await finance.createExemption(req, req.body), null, 201)),
  revokeExemption: asyncHandler(async (req, res) => ok(res, await finance.revokeExemption(req, req.params.id))),
};

// ---- Clearance ----
const C = {
  types: asyncHandler(async (_req, res) => ok(res, await clearance.listTypes())),
  policies: asyncHandler(async (_req, res) => ok(res, await clearance.listPolicies())),
  updatePolicy: asyncHandler(async (req, res) => ok(res, await clearance.updatePolicy(req, req.params.id, req.body))),
  run: asyncHandler(async (req, res) => ok(res, await clearance.run(req.body.exam))),
  approve: asyncHandler(async (req, res) => ok(res, await clearance.approve(req, req.body.exam, req.body.students))),
  exception: asyncHandler(async (req, res) => ok(res, await clearance.exception(req, req.body), null, 201)),
  revoke: asyncHandler(async (req, res) => ok(res, await clearance.revoke(req, req.params.id, req.body.reason))),
  reissue: asyncHandler(async (req, res) => ok(res, await clearance.reissue(req, req.params.id), null, 201)),
  list: asyncHandler(async (req, res) => { const { items, meta } = await clearance.list(req.query); ok(res, items, meta); }),
  get: asyncHandler(async (req, res) => ok(res, await clearance.getClearance(req.params.id))),
  card: asyncHandler(async (req, res) => pdf(res, await docs.clearanceCard(req.params.id))),
  verifyPublic: asyncHandler(async (req, res) => ok(res, await clearance.verifyPublic(req.params.no, req.query.s))),
  check: asyncHandler(async (req, res) => ok(res, await clearance.checkAdmission(req, req.body))),
  override: asyncHandler(async (req, res) => ok(res, await clearance.overrideEligibility(req, req.body), null, 201)),
};

// ---- Student portal (identity from the token only) ----
const P = {
  results: asyncHandler(async (req, res) => ok(res, await marks.studentResults(studentOf(req), { publishedOnly: true }))),
  exams: asyncHandler(async (req, res) => ok(res, await examSvc.scheduleForStudent(studentOf(req)))),
  finance: asyncHandler(async (req, res) => ok(res, await finance.statement(studentOf(req)))),
  receipt: asyncHandler(async (req, res) => {
    const { payment } = await finance.getPayment(req.params.id);
    if (String(payment.student._id) !== String(studentOf(req))) return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Payment not found' } });
    return pdf(res, await docs.receipt(req.params.id));
  }),
  clearance: asyncHandler(async (req, res) => ok(res, await clearance.forStudent(studentOf(req)))),
  card: asyncHandler(async (req, res) => {
    const c = await clearance.getClearance(req.params.id);
    if (String(c.student._id) !== String(studentOf(req))) return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Clearance not found' } });
    return pdf(res, await docs.clearanceCard(req.params.id));
  }),
  transcript: asyncHandler(async (req, res) => pdf(res, await docs.transcript(req, studentOf(req), { purpose: 'Student portal download' }))),
};

module.exports = { E, M, G, F, C, P, Exam };
