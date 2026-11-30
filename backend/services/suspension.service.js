const Student = require('../models/Student');
const { StudySuspension, StudyResumption } = require('../models/lifecycle');
const AppError = require('../utilities/AppError');
const { withTransaction } = require('../utilities/helpers');
const { studentScope, scoped } = require('./scope.service');
const lifecycle = require('./lifecycle.service');
const workflow = require('./workflow.service');
const { getSetting } = require('./settings.helper');
const helper = require('./case.helper');
const audit = require('./audit.service');

const startOfDay = (d = new Date()) => { const x = new Date(d); x.setUTCHours(0, 0, 0, 0); return x; };
const addMonths = (d, n) => { const x = new Date(d); x.setUTCMonth(x.getUTCMonth() + n); return x; };

async function loadStudent(req, id, { portal } = {}) {
  const student = portal ? await Student.findById(id) : await Student.findOne(scoped({ _id: id }, await studentScope(req.user)));
  if (!student) throw AppError.notFound('Student not found');
  return student;
}

async function checkDates({ startDate, expectedReturnDate }, { allowPast = false } = {}) {
  const start = startOfDay(startDate); const ret = startOfDay(expectedReturnDate);
  if (!allowPast && start < startOfDay()) throw AppError.businessRule('The suspension cannot start in the past', [{ field: 'startDate', message: 'use today or a later date' }]);
  if (ret <= start) throw AppError.businessRule('The expected return date must be after the start date', [{ field: 'expectedReturnDate', message: 'must be after the start' }]);
  const max = await getSetting('suspension.maxMonths', 24);
  if (ret > addMonths(start, max)) throw AppError.businessRule(`A suspension can last at most ${max} months`, [{ field: 'expectedReturnDate', message: `latest allowed: ${addMonths(start, max).toISOString().slice(0, 10)}` }]);
  return { start, ret };
}

/** Application by staff (suspension.manage) or by the student through the portal. */
async function apply(req, data, { portal = false } = {}) {
  const studentId = portal ? req.user.studentId : data.student;
  const student = await loadStudent(req, studentId, { portal });
  if (student.status !== 'Active') throw AppError.businessRule(`Only Active students can suspend their studies (this student is ${student.status})`);
  const { start, ret } = await checkDates(data);
  try {
    const doc = await StudySuspension.create({
      student: student._id, kind: 'suspension', reason: data.reason, startDate: start, expectedReturnDate: ret, originalExpectedReturnDate: ret,
      steps: workflow.stepsFor('suspension'), requestedBy: req.user._id, requestedVia: portal ? 'student' : 'staff',
    });
    await audit.record(req, { action: 'suspension.apply', entityType: 'StudySuspension', entityId: doc._id, after: { student: student.studentId, start, ret, reason: data.reason.category } });
    return get(req, doc._id);
  } catch (e) {
    if (e.code === 11000) throw AppError.conflict('This student already has an open suspension case', 'DUPLICATE');
    throw e;
  }
}

/** Extension of an active suspension: approved exactly like a new suspension (Dean, then Registrar). */
async function extend(req, id, { newExpectedReturnDate, reason }, { portal = false } = {}) {
  const parent = await StudySuspension.findOne({ _id: id, kind: 'suspension' });
  if (!parent) throw AppError.notFound('Suspension not found');
  if (portal && String(parent.student) !== String(req.user.studentId)) throw AppError.notFound('Suspension not found');
  if (!portal) await loadStudent(req, parent.student);
  if (!['approved', 'active'].includes(parent.status)) throw AppError.businessRule('Only an approved or active suspension can be extended');
  if (startOfDay(newExpectedReturnDate) <= startOfDay(parent.expectedReturnDate)) throw AppError.businessRule('The new return date must be later than the current one');
  await checkDates({ startDate: parent.startDate, expectedReturnDate: newExpectedReturnDate }, { allowPast: true });
  try {
    const doc = await StudySuspension.create({
      student: parent.student, kind: 'extension', extends: parent._id, reason: { category: 'other', notes: reason }, startDate: parent.startDate, expectedReturnDate: startOfDay(newExpectedReturnDate),
      originalExpectedReturnDate: parent.expectedReturnDate, steps: workflow.stepsFor('extension'), requestedBy: req.user._id, requestedVia: portal ? 'student' : 'staff',
    });
    await audit.record(req, { action: 'suspension.extension.apply', entityType: 'StudySuspension', entityId: doc._id, after: { extends: parent._id, newExpectedReturnDate }, reason });
    return helper.getCase(req, StudySuspension, doc._id);
  } catch (e) {
    if (e.code === 11000) throw AppError.conflict('An extension request is already open for this suspension', 'DUPLICATE');
    throw e;
  }
}

const decorate = async (req, doc) => {
  const o = doc.toObject();
  o.overdue = o.kind === 'suspension' && o.status === 'active' && new Date(o.expectedReturnDate) < new Date();
  o.nextAction = await helper.actionFor(req, doc, o.kind === 'extension' ? 'extension' : 'suspension');
  return o;
};

async function list(req, query) {
  const extra = query.overdue === 'true' ? { kind: 'suspension', status: 'active', expectedReturnDate: { $lt: new Date() } } : {};
  const { items, meta } = await helper.listCases(req, StudySuspension, query, { extra, populate: [{ path: 'extends', select: 'expectedReturnDate startDate' }] });
  return { items: await Promise.all(items.map((i) => decorate(req, i))), meta };
}
async function get(req, id) { return decorate(req, await helper.getCase(req, StudySuspension, id, [{ path: 'documents', select: 'originalName mime size' }])); }

/** Makes the suspension effective: student becomes Suspended (status history + audit in the same transaction). */
async function activate(req, doc, session) {
  await lifecycle.changeStatus({
    studentDocId: doc.student, to: 'Suspended', reason: `Approved temporary suspension (${doc.reason.category})`, effectiveDate: doc.startDate,
    initiatedBy: { _id: doc.requestedBy }, approvedBy: req.user, sourceType: 'suspension', sourceId: doc._id, req, session,
  });
  doc.status = 'active'; doc.activatedAt = new Date();
  await doc.save({ session });
}

async function approve(req, id, comment) {
  const check = await helper.getCase(req, StudySuspension, id); // scope check + 404
  const kind = check.kind === 'extension' ? 'extension' : 'suspension';
  await withTransaction(async (session) => {
    const doc = await StudySuspension.findById(id).session(session);
    const student = await Student.findById(doc.student).session(session);
    const { done } = await workflow.advance(req, doc, kind, { studentFaculty: student.faculty, comment });
    if (done) {
      doc.approvedAt = new Date();
      if (kind === 'extension') {
        await StudySuspension.updateOne({ _id: doc.extends }, { expectedReturnDate: doc.expectedReturnDate }, { session });
      } else if (doc.startDate <= new Date()) await activate(req, doc, session);
    }
    await doc.save({ session });
    await audit.record(req, { action: done ? `suspension.${kind}.approved` : `suspension.${kind}.recommended`, entityType: 'StudySuspension', entityId: id, after: { status: doc.status, step: doc.approvals[doc.approvals.length - 1].step }, reason: comment, session });
  });
  return get(req, id);
}

async function reject(req, id, reason) {
  const check = await helper.getCase(req, StudySuspension, id);
  const doc = await StudySuspension.findById(id);
  await workflow.reject(req, doc, check.kind, { studentFaculty: check.student.faculty._id, reason });
  await doc.save();
  await audit.record(req, { action: 'suspension.rejected', entityType: 'StudySuspension', entityId: id, reason });
  return get(req, id);
}

async function cancel(req, id, { canManage }) {
  await helper.getCase(req, StudySuspension, id);
  const doc = await StudySuspension.findById(id);
  workflow.cancel(req, doc, { canManage });
  await doc.save();
  await audit.record(req, { action: 'suspension.cancelled', entityType: 'StudySuspension', entityId: id });
  return get(req, id);
}

const addDocument = async (req, id, file, canManage) => { const c = await helper.getCase(req, StudySuspension, id); return helper.addDocument(req, await StudySuspension.findById(c._id), file, { canManage, label: 'StudySuspension' }); };

/** Approved suspensions whose start date has arrived become effective (run hourly and on demand; idempotent). */
async function activateDue(req) {
  const due = await StudySuspension.find({ kind: 'suspension', status: 'approved', startDate: { $lte: new Date() } });
  let activated = 0;
  for (const s of due) {
    // Scheduler runs act on behalf of the final approver recorded on the case, so the history names a real person.
    const approver = s.approvals[s.approvals.length - 1]?.by;
    const jobReq = req?.user ? req : { user: { _id: approver, username: 'scheduler' }, ip: 'scheduler', id: 'job' };
    try { await withTransaction(async (session) => { const doc = await StudySuspension.findById(s._id).session(session); if (doc.status !== 'approved') return; await activate(jobReq, doc, session); activated += 1; }); }
    catch { /* the student may have changed status meanwhile; the case stays approved for review */ }
  }
  return { activated };
}

// ---------- Resumption ----------
async function applyResumption(req, { suspension: id, requestedDate, notes }, { portal = false } = {}) {
  const susp = await StudySuspension.findOne({ _id: id, kind: 'suspension' });
  if (!susp) throw AppError.notFound('Suspension not found');
  if (portal && String(susp.student) !== String(req.user.studentId)) throw AppError.notFound('Suspension not found');
  if (!portal) await loadStudent(req, susp.student);
  if (susp.status !== 'active') throw AppError.businessRule('Only a student whose suspension is active can apply to resume');
  if (startOfDay(requestedDate) < startOfDay(susp.startDate)) throw AppError.businessRule('The resumption date cannot be before the suspension started');
  try {
    const doc = await StudyResumption.create({ student: susp.student, suspension: susp._id, requestedDate: startOfDay(requestedDate), notes, steps: workflow.stepsFor('resumption'), requestedBy: req.user._id, requestedVia: portal ? 'student' : 'staff' });
    await audit.record(req, { action: 'resumption.apply', entityType: 'StudyResumption', entityId: doc._id, after: { suspension: susp._id, requestedDate } });
    return helper.getCase(req, StudyResumption, doc._id);
  } catch (e) {
    if (e.code === 11000) throw AppError.conflict('A resumption application is already open for this suspension', 'DUPLICATE');
    throw e;
  }
}

async function listResumptions(req, query) {
  const { items, meta } = await helper.listCases(req, StudyResumption, query, { populate: [{ path: 'suspension', select: 'startDate expectedReturnDate status' }] });
  return { items: await Promise.all(items.map(async (i) => ({ ...i.toObject(), nextAction: await helper.actionFor(req, i, 'resumption') }))), meta };
}

async function approveResumption(req, id, comment) {
  const check = await helper.getCase(req, StudyResumption, id);
  await withTransaction(async (session) => {
    const doc = await StudyResumption.findById(id).session(session);
    const { done } = await workflow.advance(req, doc, 'resumption', { studentFaculty: check.student.faculty._id, comment });
    if (done) {
      const actual = doc.requestedDate > new Date() ? startOfDay() : doc.requestedDate; // a resumption cannot be dated in the future
      await lifecycle.changeStatus({ studentDocId: doc.student, to: 'Active', reason: 'Approved resumption of studies', effectiveDate: actual, initiatedBy: { _id: doc.requestedBy }, approvedBy: req.user, sourceType: 'resumption', sourceId: doc._id, req, session });
      doc.actualResumptionDate = actual;
      await StudySuspension.updateOne({ _id: doc.suspension }, { status: 'completed', completedAt: new Date(), actualResumptionDate: actual }, { session });
    }
    await doc.save({ session });
    await audit.record(req, { action: done ? 'resumption.approved' : 'resumption.recommended', entityType: 'StudyResumption', entityId: id, after: { status: doc.status }, reason: comment, session });
  });
  return helper.getCase(req, StudyResumption, id);
}

async function rejectResumption(req, id, reason) {
  const check = await helper.getCase(req, StudyResumption, id);
  const doc = await StudyResumption.findById(id);
  await workflow.reject(req, doc, 'resumption', { studentFaculty: check.student.faculty._id, reason });
  await doc.save();
  await audit.record(req, { action: 'resumption.rejected', entityType: 'StudyResumption', entityId: id, reason });
  return helper.getCase(req, StudyResumption, id);
}

/** Portal helper: the student's own cases. */
async function mine(req) {
  const [suspensions, resumptions] = await Promise.all([
    StudySuspension.find({ student: req.user.studentId }).sort({ createdAt: -1 }).populate('approvals.by', 'fullName'),
    StudyResumption.find({ student: req.user.studentId }).sort({ createdAt: -1 }),
  ]);
  return { suspensions: suspensions.map((s) => ({ ...s.toObject(), overdue: s.kind === 'suspension' && s.status === 'active' && s.expectedReturnDate < new Date() })), resumptions };
}

const overdueCount = (filter = {}) => StudySuspension.countDocuments({ kind: 'suspension', status: 'active', expectedReturnDate: { $lt: new Date() }, ...filter });

module.exports = { apply, extend, list, get, approve, reject, cancel, addDocument, activateDue, applyResumption, listResumptions, approveResumption, rejectResumption, mine, overdueCount };
