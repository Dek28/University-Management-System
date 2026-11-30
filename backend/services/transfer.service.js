const Student = require('../models/Student');
const Counter = require('../models/Counter');
const { Faculty, Department, Program } = require('../models/academic');
const { StudentTransfer, StudySuspension } = require('../models/lifecycle');
const { TranscriptIssue } = require('../models/exams');
const AppError = require('../utilities/AppError');
const { withTransaction } = require('../utilities/helpers');
const { studentScope, scoped } = require('./scope.service');
const lifecycle = require('./lifecycle.service');
const workflow = require('./workflow.service');
const studentService = require('./student.service');
const finance = require('./finance.service');
const marks = require('./marks.service');
const helper = require('./case.helper');
const audit = require('./audit.service');

const id = (v) => String(v?._id || v || '');
const populate = [{ path: 'documents', select: 'originalName mime size' }, { path: 'internal.from.faculty internal.to.faculty', select: 'name' }, { path: 'internal.from.department internal.to.department', select: 'name' }, { path: 'internal.from.program internal.to.program', select: 'name' }];

async function loadStudent(req, studentId, { portal } = {}) {
  const s = portal ? await Student.findById(studentId) : await Student.findOne(scoped({ _id: studentId }, await studentScope(req.user)));
  if (!s) throw AppError.notFound('Student not found');
  return s;
}

/** External transfers leave the university (status Transferred); internal transfers move the student between faculties, departments or programs and change NO status. */
async function apply(req, data, { portal = false } = {}) {
  const student = await loadStudent(req, portal ? req.user.studentId : data.student, { portal });
  const base = { student: student._id, type: data.type, reason: data.reason, effectiveDate: data.effectiveDate, requestedBy: req.user._id, requestedVia: portal ? 'student' : 'staff' };
  let doc;
  if (data.type === 'external') {
    if (!['Active', 'Suspended'].includes(student.status)) throw AppError.businessRule(`An external transfer needs an Active or Suspended student (this student is ${student.status})`);
    doc = { ...base, steps: workflow.stepsFor('transfer_external'), external: { destinationInstitution: data.destinationInstitution } };
  } else {
    if (student.status !== 'Active') throw AppError.businessRule(`An internal transfer needs an Active student (this student is ${student.status})`);
    const to = await validateDestination(student, data.to);
    const kind = id(to.faculty) !== id(student.faculty) ? 'faculty' : id(to.department) !== id(student.department) ? 'department' : 'program';
    doc = { ...base, steps: workflow.stepsFor('transfer_internal', { sameFaculty: id(to.faculty) === id(student.faculty) }),
      internal: { kind, from: { faculty: student.faculty, department: student.department, program: student.program, classYear: student.classYear }, to } };
  }
  try {
    const created = await StudentTransfer.create(doc);
    await audit.record(req, { action: 'transfer.apply', entityType: 'StudentTransfer', entityId: created._id, after: { student: student.studentId, type: data.type, to: data.destinationInstitution || data.to } });
    return get(req, created._id);
  } catch (e) {
    if (e.code === 11000) throw AppError.conflict('This student already has an open transfer case', 'DUPLICATE');
    throw e;
  }
}

/** Destination must be a consistent faculty → department → program and different from where the student already is. */
async function validateDestination(student, to) {
  const [faculty, department, program] = await Promise.all([Faculty.findOne({ _id: to.faculty, active: true }), Department.findOne({ _id: to.department, active: true }), Program.findOne({ _id: to.program, active: true })]);
  const bad = [];
  if (!faculty) bad.push({ field: 'to.faculty', message: 'Faculty not found or inactive' });
  if (!department) bad.push({ field: 'to.department', message: 'Department not found or inactive' });
  if (!program) bad.push({ field: 'to.program', message: 'Program not found or inactive' });
  if (!bad.length) {
    if (id(department.faculty) !== id(faculty)) bad.push({ field: 'to.department', message: 'Department does not belong to the faculty' });
    if (id(program.department) !== id(department)) bad.push({ field: 'to.program', message: 'Program does not belong to the department' });
    if (program.classYears.length && !program.classYears.includes(to.classYear || student.classYear)) bad.push({ field: 'to.classYear', message: `Class year must be one of: ${program.classYears.join(', ')}` });
    if (id(program) === id(student.program)) bad.push({ field: 'to.program', message: 'The student is already in this program' });
  }
  if (bad.length) throw AppError.badRequest('Validation failed', bad);
  return { faculty: faculty._id, department: department._id, program: program._id, classYear: to.classYear || student.classYear };
}

const decorate = async (req, d) => ({ ...d.toObject(), nextAction: await helper.actionFor(req, d, d.type === 'internal' ? 'transfer_internal' : 'transfer_external') });
async function get(req, tid) { return decorate(req, await helper.getCase(req, StudentTransfer, tid, populate)); }
async function list(req, query) {
  const { items, meta } = await helper.listCases(req, StudentTransfer, query, { populate });
  return { items: await Promise.all(items.map((i) => decorate(req, i))), meta };
}

/** Financial clearance check for an external transfer: no outstanding balance unless the Finance Officer documents a waiver. */
async function clearanceCheck(studentId, doc) {
  const balance = (await finance.statement(studentId)).totals.balance;
  const waived = !!doc.external?.financialClearance?.waivedBy;
  return { balance, ok: balance === 0 || waived, waived };
}

async function waiveBalance(req, tid, reason) {
  const check = await helper.getCase(req, StudentTransfer, tid);
  if (check.type !== 'external') throw AppError.businessRule('Only external transfers need financial clearance');
  const doc = await StudentTransfer.findById(tid);
  if (!workflow.OPEN.includes(doc.status)) throw AppError.conflict('The case is no longer open', 'INVALID_STATE');
  doc.external.financialClearance = { ...(doc.external.financialClearance?.toObject?.() || {}), waivedBy: req.user._id, waiverReason: reason };
  await doc.save();
  await audit.record(req, { action: 'transfer.balance.waive', entityType: 'StudentTransfer', entityId: tid, reason });
  return get(req, tid);
}

async function issueTranscript(studentId, userId, session) {
  const year = new Date().getUTCFullYear();
  const published = await marks.studentResults(studentId, { publishedOnly: true });
  const [issue] = await TranscriptIssue.create([{ issueNo: `TR-${year}-${String(await Counter.next(`transcript:${year}`, session)).padStart(6, '0')}`, student: studentId, issuedBy: userId, purpose: 'External transfer', snapshot: { cgpa: published.cgpa, creditsEarned: published.creditsEarned, courses: published.results.length } }], { session });
  return issue.issueNo;
}

async function applyInternal(req, doc, session) {
  const student = await Student.findById(doc.student).session(session);
  const to = doc.internal.to;
  const program = await Program.findById(to.program).session(session);
  const merged = { faculty: to.faculty, department: to.department, program: to.program, degree: program.degree, academicYear: student.academicYear, semester: student.semester, classYear: to.classYear };
  const { university } = await studentService.validatePlacement(merged); // re-validated at the moment of the move
  const last = student.placements[student.placements.length - 1];
  const at = doc.effectiveDate || new Date();
  if (last && !last.to) last.to = at;
  Object.assign(student, { faculty: to.faculty, department: to.department, program: to.program, degree: program.degree, classYear: to.classYear, university });
  student.placements.push({ faculty: to.faculty, department: to.department, program: to.program, classYear: to.classYear, academicYear: student.academicYear, semester: student.semester, from: at, reason: `Internal transfer (${doc.internal.kind})`, transferId: doc._id });
  student.updatedBy = req.user._id;
  await student.save({ session }); // status is NOT touched: an internal transfer never means leaving the university
}

async function approve(req, tid, comment) {
  const check = await helper.getCase(req, StudentTransfer, tid);
  await withTransaction(async (session) => {
    const doc = await StudentTransfer.findById(tid).session(session);
    const kind = doc.type === 'internal' ? 'transfer_internal' : 'transfer_external';
    const next = workflow.nextStep(doc);
    if (next === 'registrar' && doc.type === 'external') {
      const c = await clearanceCheck(doc.student, doc);
      if (!c.ok) throw AppError.businessRule(`Financial clearance is required: the student owes ${(c.balance / 100).toFixed(2)} USD. Settle it or ask the Finance Officer to document a waiver.`, [{ field: 'financialClearance', message: 'outstanding balance' }]);
      doc.external.financialClearance = { ...(doc.external.financialClearance?.toObject?.() || {}), ok: true, balance: c.balance };
    }
    const { done } = await workflow.advance(req, doc, kind, { studentFaculty: check.student.faculty._id, destinationFaculty: doc.internal?.to?.faculty, comment });
    if (done && doc.type === 'external') {
      doc.external.transcriptIssueNo = await issueTranscript(doc.student, req.user._id, session);
      await lifecycle.changeStatus({ studentDocId: doc.student, to: 'Transferred', reason: `Approved external transfer to ${doc.external.destinationInstitution}`, effectiveDate: doc.effectiveDate || new Date(), initiatedBy: { _id: doc.requestedBy }, approvedBy: req.user, sourceType: 'transfer', sourceId: doc._id, req, session });
      await StudySuspension.updateMany({ student: doc.student, kind: 'suspension', status: { $in: ['active', 'approved'] } }, { status: 'completed', completedAt: new Date() }, { session });
    } else if (done) await applyInternal(req, doc, session);
    await doc.save({ session });
    await audit.record(req, { action: done ? 'transfer.approved' : 'transfer.step', entityType: 'StudentTransfer', entityId: tid, after: { status: doc.status, step: doc.approvals[doc.approvals.length - 1].step, type: doc.type }, reason: comment, session });
  });
  return get(req, tid);
}

async function reject(req, tid, reason) {
  const check = await helper.getCase(req, StudentTransfer, tid);
  const doc = await StudentTransfer.findById(tid);
  await workflow.reject(req, doc, doc.type === 'internal' ? 'transfer_internal' : 'transfer_external', { studentFaculty: check.student.faculty._id, destinationFaculty: doc.internal?.to?.faculty, reason });
  await doc.save();
  await audit.record(req, { action: 'transfer.rejected', entityType: 'StudentTransfer', entityId: tid, reason });
  return get(req, tid);
}

async function cancel(req, tid, canManage) {
  await helper.getCase(req, StudentTransfer, tid);
  const doc = await StudentTransfer.findById(tid);
  workflow.cancel(req, doc, { canManage });
  await doc.save();
  await audit.record(req, { action: 'transfer.cancelled', entityType: 'StudentTransfer', entityId: tid });
  return get(req, tid);
}

const addDocument = async (req, tid, file, canManage) => { const c = await helper.getCase(req, StudentTransfer, tid); return helper.addDocument(req, await StudentTransfer.findById(c._id), file, { canManage, label: 'StudentTransfer' }); };
const mine = (req) => StudentTransfer.find({ student: req.user.studentId }).sort({ createdAt: -1 }).populate(populate);

module.exports = { apply, get, list, approve, reject, cancel, waiveBalance, addDocument, mine };
