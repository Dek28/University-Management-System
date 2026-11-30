const Student = require('../models/Student');
const { AcademicYear, Semester } = require('../models/academic');
const { StudentDropout, StudySuspension } = require('../models/lifecycle');
const AppError = require('../utilities/AppError');
const { withTransaction } = require('../utilities/helpers');
const { studentScope, scoped } = require('./scope.service');
const lifecycle = require('./lifecycle.service');
const workflow = require('./workflow.service');
const finance = require('./finance.service');
const helper = require('./case.helper');
const audit = require('./audit.service');

/**
 * Dropout case. Only an APPROVED case changes the student's status to Dropped Out; academic, financial and document
 * history is untouched, and the outstanding balance is recorded (it stays collectible).
 */
async function apply(req, data) {
  const student = await Student.findOne(scoped({ _id: data.student }, await studentScope(req.user)));
  if (!student) throw AppError.notFound('Student not found');
  if (!['Admitted', 'Active', 'Suspended'].includes(student.status)) throw AppError.businessRule(`A student who is ${student.status} cannot be recorded as dropped out`);
  const bad = [];
  if (data.lastAcademicYear && !(await AcademicYear.exists({ _id: data.lastAcademicYear }))) bad.push({ field: 'lastAcademicYear', message: 'Academic year not found' });
  if (data.lastSemester && !(await Semester.exists({ _id: data.lastSemester }))) bad.push({ field: 'lastSemester', message: 'Semester not found' });
  if (bad.length) throw AppError.badRequest('Validation failed', bad);
  const balance = (await finance.statement(student._id)).totals.balance;
  try {
    const doc = await StudentDropout.create({
      student: student._id, kind: data.kind, reason: data.reason, lastAcademicYear: data.lastAcademicYear, lastSemester: data.lastSemester,
      discontinuationDate: data.discontinuationDate, outstandingBalance: balance, steps: workflow.stepsFor('dropout'), requestedBy: req.user._id,
    });
    await audit.record(req, { action: 'dropout.apply', entityType: 'StudentDropout', entityId: doc._id, after: { student: student.studentId, kind: data.kind, reason: data.reason.category, outstandingBalance: balance } });
    return get(req, doc._id);
  } catch (e) {
    if (e.code === 11000) throw AppError.conflict('This student already has an open dropout case', 'DUPLICATE');
    throw e;
  }
}

const populate = [{ path: 'lastAcademicYear', select: 'label' }, { path: 'lastSemester', select: 'name' }, { path: 'documents', select: 'originalName mime size' }];
async function get(req, id) { const d = await helper.getCase(req, StudentDropout, id, populate); return { ...d.toObject(), nextAction: await helper.actionFor(req, d, 'dropout') }; }
async function list(req, query) {
  const { items, meta } = await helper.listCases(req, StudentDropout, query, { populate });
  return { items: await Promise.all(items.map(async (i) => ({ ...i.toObject(), nextAction: await helper.actionFor(req, i, 'dropout') }))), meta };
}

async function approve(req, id, comment) {
  const check = await helper.getCase(req, StudentDropout, id);
  await withTransaction(async (session) => {
    const doc = await StudentDropout.findById(id).session(session);
    const { done } = await workflow.advance(req, doc, 'dropout', { studentFaculty: check.student.faculty._id, comment });
    if (done) {
      await lifecycle.changeStatus({ studentDocId: doc.student, to: 'DroppedOut', reason: `Approved ${doc.kind.replace('_', ' ')} (${doc.reason.category})`, effectiveDate: doc.discontinuationDate, initiatedBy: { _id: doc.requestedBy }, approvedBy: req.user, sourceType: 'dropout', sourceId: doc._id, req, session });
      await StudySuspension.updateMany({ student: doc.student, kind: 'suspension', status: { $in: ['active', 'approved'] } }, { status: 'completed', completedAt: new Date() }, { session }); // a dropout closes any open suspension
    }
    await doc.save({ session });
    await audit.record(req, { action: done ? 'dropout.approved' : 'dropout.recommended', entityType: 'StudentDropout', entityId: id, after: { status: doc.status }, reason: comment, session });
  });
  return get(req, id);
}

async function reject(req, id, reason) {
  const check = await helper.getCase(req, StudentDropout, id);
  const doc = await StudentDropout.findById(id);
  await workflow.reject(req, doc, 'dropout', { studentFaculty: check.student.faculty._id, reason });
  await doc.save();
  await audit.record(req, { action: 'dropout.rejected', entityType: 'StudentDropout', entityId: id, reason });
  return get(req, id);
}

async function cancel(req, id, canManage) {
  await helper.getCase(req, StudentDropout, id);
  const doc = await StudentDropout.findById(id);
  workflow.cancel(req, doc, { canManage });
  await doc.save();
  await audit.record(req, { action: 'dropout.cancelled', entityType: 'StudentDropout', entityId: id });
  return get(req, id);
}

const addDocument = async (req, id, file, canManage) => { const c = await helper.getCase(req, StudentDropout, id); return helper.addDocument(req, await StudentDropout.findById(c._id), file, { canManage, label: 'StudentDropout' }); };

/** Statistical report: approved dropouts by reason, kind and academic year, plus open cases. */
async function stats(req) {
  const scope = await studentScope(req.user);
  const students = Object.keys(scope).length ? await Student.find(scope).distinct('_id') : null;
  const match = students ? { student: { $in: students } } : {};
  const [byReason, byKind, byYear, open, balance] = await Promise.all([
    StudentDropout.aggregate([{ $match: { ...match, status: 'approved' } }, { $group: { _id: '$reason.category', n: { $sum: 1 } } }, { $sort: { n: -1 } }]),
    StudentDropout.aggregate([{ $match: { ...match, status: 'approved' } }, { $group: { _id: '$kind', n: { $sum: 1 } } }]),
    StudentDropout.aggregate([{ $match: { ...match, status: 'approved' } }, { $group: { _id: '$lastAcademicYear', n: { $sum: 1 } } }, { $lookup: { from: 'academicyears', localField: '_id', foreignField: '_id', as: 'y' } }, { $project: { label: { $arrayElemAt: ['$y.label', 0] }, n: 1 } }]),
    StudentDropout.countDocuments({ ...match, status: { $in: ['submitted', 'in_review'] } }),
    StudentDropout.aggregate([{ $match: { ...match, status: 'approved' } }, { $group: { _id: null, n: { $sum: '$outstandingBalance' } } }]),
  ]);
  return { byReason: byReason.map((r) => ({ reason: r._id, count: r.n })), byKind: byKind.map((r) => ({ kind: r._id, count: r.n })), byYear: byYear.map((r) => ({ year: r.label || 'Not recorded', count: r.n })), openCases: open, outstandingBalance: balance[0]?.n || 0 };
}

module.exports = { apply, get, list, approve, reject, cancel, addDocument, stats };
