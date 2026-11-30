const crypto = require('crypto');
const Student = require('../models/Student');
const env = require('../config/env');
const Counter = require('../models/Counter');
const { Semester, AcademicYear } = require('../models/academic');
const { Enrollment, StudentAttendance } = require('../models/operations');
const { Exam, ExamCourse, EligibilityOverride } = require('../models/exams');
const { Invoice, PaymentAllocation, FinancialExemption, ClearanceType, ClearancePolicy, ExaminationClearance, ClearanceApproval } = require('../models/finance');
const AppError = require('../utilities/AppError');
const { parsePagination, pageMeta, escapeRegex, withTransaction } = require('../utilities/helpers');
const { assertOfferingAccess } = require('./scope.service');
const { getSetting } = require('./settings.helper');
const { percentage } = require('./attendance.service');
const audit = require('./audit.service');

const pad = (n) => String(n).padStart(6, '0');
const PUBLIC_URL = process.env.PUBLIC_APP_URL || 'http://localhost:5173';
const qrSignature = (no) => crypto.createHmac('sha256', `${env.JWT_ACCESS_SECRET}:clearance`).update(no).digest('hex').slice(0, 16);
const verifyUrl = (no) => `${PUBLIC_URL}/verify/${no}?s=${qrSignature(no)}`;

// ---------- Configuration ----------
const listTypes = () => ClearanceType.find().populate('assessmentType', 'name').sort({ name: 1 });
const listPolicies = () => ClearancePolicy.find().populate({ path: 'clearanceType', select: 'code name' }).sort({ createdAt: 1 });

async function updatePolicy(req, id, data) {
  const p = await ClearancePolicy.findById(id);
  if (!p) throw AppError.notFound('Clearance policy not found');
  const before = p.toObject();
  p.set(data); p.version += 1; p.updatedBy = req.user._id;
  await p.save();
  await audit.record(req, { action: 'clearance.policy.update', entityType: 'ClearancePolicy', entityId: id, before: { requiredPercent: before.requiredPercent, countScholarshipAsPaid: before.countScholarshipAsPaid, requireVerifiedPayment: before.requireVerifiedPayment, allowExemptions: before.allowExemptions }, after: { requiredPercent: p.requiredPercent, countScholarshipAsPaid: p.countScholarshipAsPaid, requireVerifiedPayment: p.requireVerifiedPayment, allowExemptions: p.allowExemptions } });
  return p.populate('clearanceType', 'code name');
}

async function policyForExam(exam) {
  const type = await ClearanceType.findOne({ assessmentType: exam.assessmentType, active: true });
  const policy = type && await ClearancePolicy.findOne({ clearanceType: type._id, isActive: true });
  if (!type || !policy) throw AppError.businessRule('No clearance policy is configured for this type of examination. Configure it under Finance → Clearance policy.');
  return { type, policy };
}

// ---------- Evaluation ----------
async function registeredStudentIds(examId) {
  const offerings = await ExamCourse.find({ exam: examId }).distinct('offering');
  return Enrollment.find({ offering: { $in: offerings }, status: { $in: ['registered', 'completed'] } }).distinct('student');
}

/** Financial evaluation against the policy. Clearance is purely financial; academic eligibility is checked separately at the exam hall. */
async function evaluate(studentId, exam, policy) {
  const examSem = await Semester.findById(exam.semester);
  const invoices = await Invoice.find({ student: studentId, status: { $ne: 'cancelled' } }).populate('semester', 'startDate').populate('academicYear', 'startDate');
  const due = invoices.filter((i) => { const start = i.semester?.startDate || i.academicYear?.startDate; return !start || start <= examSem.startDate; });
  const grossDue = due.reduce((a, i) => a + i.gross, 0);
  const credits = due.reduce((a, i) => a + i.creditTotal, 0);
  const allocations = await PaymentAllocation.find({ invoice: { $in: due.map((i) => i._id) }, reversedAt: null }).populate('payment', 'status');
  const paid = allocations.filter((a) => a.payment && (policy.requireVerifiedPayment ? a.payment.status === 'verified' : a.payment.status !== 'reversed')).reduce((x, a) => x + a.amount, 0);
  const counted = paid + (policy.countScholarshipAsPaid ? credits : 0);
  const paidPercent = grossDue > 0 ? Math.min(100, Math.round((counted / grossDue) * 10000) / 100) : 100;
  const meets = grossDue === 0 || counted * 100 >= policy.requiredPercent * grossDue;
  const now = new Date();
  const exemption = policy.allowExemptions
    ? await FinancialExemption.findOne({ student: studentId, scope: 'clearance', status: 'active', validFrom: { $lte: now }, $and: [{ $or: [{ exam: null }, { exam: exam._id }] }, { $or: [{ validTo: null }, { validTo: { $gte: now } }] }] })
    : null;
  const reasons = [];
  if (!meets) reasons.push(`Paid ${paidPercent}% but ${policy.requiredPercent}% is required`);
  return { grossDue, paid, credits, paidPercent, requiredPercent: policy.requiredPercent, outstanding: Math.max(0, grossDue - counted), meets, exemption: exemption?._id, reasons, unverifiedHint: !policy.requireVerifiedPayment ? undefined : undefined };
}

async function run(examId) {
  const exam = await Exam.findById(examId).populate('assessmentType', 'name');
  if (!exam) throw AppError.notFound('Examination period not found');
  const { type, policy } = await policyForExam(exam);
  const ids = await registeredStudentIds(examId);
  const students = await Student.find({ _id: { $in: ids } }).select('studentId fullName status program classYear').populate('program', 'name').sort({ fullName: 1 });
  const active = await ExaminationClearance.find({ exam: examId, status: { $in: ['Cleared', 'ClearedByException'] } });
  const byStudent = Object.fromEntries(active.map((c) => [String(c.student), c]));
  const rows = [];
  for (const s of students) {
    const ev = await evaluate(s._id, exam, policy);
    const c = byStudent[String(s._id)];
    rows.push({ student: s, evaluation: ev, eligible: ev.meets || !!ev.exemption, byExemption: !ev.meets && !!ev.exemption, clearance: c ? { _id: c._id, status: c.status, verificationNo: c.verificationNo } : null });
  }
  return { exam, clearanceType: type, policy, rows, summary: { registered: rows.length, eligible: rows.filter((r) => r.eligible).length, cleared: rows.filter((r) => r.clearance).length } };
}

// ---------- Issue / exception / revoke / reissue ----------
async function issue(req, { exam, student, evaluation, policy, type, status, exceptionReason, supersedes, action = 'approve' }, session) {
  const year = new Date().getUTCFullYear();
  const verificationNo = `EXC-${year}-${pad(await Counter.next(`clearance:${year}`, session))}`;
  const [c] = await ExaminationClearance.create([{
    student: student._id, exam: exam._id, clearanceType: type._id, status, evaluation: { grossDue: evaluation.grossDue, paid: evaluation.paid, credits: evaluation.credits, paidPercent: evaluation.paidPercent, requiredPercent: evaluation.requiredPercent, outstanding: evaluation.outstanding, reasons: evaluation.reasons, exemption: evaluation.exemption },
    policy: policy._id, verificationNo, issuedBy: req.user._id, exceptionReason, supersedes,
  }], { session });
  await ClearanceApproval.create([{ clearance: c._id, action, by: req.user._id, reason: exceptionReason }], { session });
  await audit.record(req, { action: `clearance.${action}`, entityType: 'ExaminationClearance', entityId: c._id, after: { verificationNo, student: student.studentId, status, paidPercent: evaluation.paidPercent }, reason: exceptionReason, session });
  return c;
}

/** Approves (and issues cards for) eligible students. One transaction per student, so a failure never blocks the rest and a retry is safe. */
async function approve(req, examId, studentIds) {
  const exam = await Exam.findById(examId);
  if (!exam) throw AppError.notFound('Examination period not found');
  const { type, policy } = await policyForExam(exam);
  const registered = new Set((await registeredStudentIds(examId)).map(String));
  const results = [];
  for (const id of studentIds) {
    const student = await Student.findById(id);
    if (!student) { results.push({ student: id, result: 'skipped', code: 'NOT_FOUND', message: 'Student not found' }); continue; }
    const entry = { student: student.studentId };
    if (!registered.has(String(student._id))) { results.push({ ...entry, result: 'skipped', code: 'NOT_REGISTERED', message: 'Student is not registered for this examination' }); continue; }
    if (student.status !== 'Active') { results.push({ ...entry, result: 'skipped', code: 'NOT_ACTIVE', message: `Student is ${student.status}` }); continue; }
    try {
      const c = await withTransaction(async (session) => {
        if (await ExaminationClearance.exists({ student: student._id, exam: exam._id, status: { $in: ['Cleared', 'ClearedByException'] } }).session(session)) return null;
        const ev = await evaluate(student._id, exam, policy);
        if (!ev.meets && !ev.exemption) throw Object.assign(new Error(ev.reasons.join('; ')), { skipCode: 'NOT_ELIGIBLE' });
        return issue(req, { exam, student, evaluation: ev, policy, type, status: ev.meets ? 'Cleared' : 'ClearedByException', exceptionReason: ev.meets ? undefined : 'Approved financial exemption' }, session);
      });
      results.push(c ? { ...entry, result: 'cleared', verificationNo: c.verificationNo, status: c.status } : { ...entry, result: 'skipped', code: 'ALREADY_CLEARED', message: 'Already cleared' });
    } catch (e) {
      if (e.skipCode) results.push({ ...entry, result: 'skipped', code: e.skipCode, message: e.message });
      else if (e.code === 11000) results.push({ ...entry, result: 'skipped', code: 'ALREADY_CLEARED', message: 'Already cleared' });
      else throw e;
    }
  }
  return { results, cleared: results.filter((r) => r.result === 'cleared').length };
}

/** Special financial approval for a student who does not meet the policy. Needs a documented reason; audited. */
async function exception(req, { student: studentId, exam: examId, reason }) {
  const [student, exam] = await Promise.all([Student.findById(studentId), Exam.findById(examId)]);
  if (!student || !exam) throw AppError.notFound('Student or examination period not found');
  if (student.status !== 'Active') throw AppError.businessRule(`Student is ${student.status}`);
  if (!(await registeredStudentIds(examId)).some((i) => String(i) === String(student._id))) throw AppError.businessRule('Student is not registered for this examination');
  const { type, policy } = await policyForExam(exam);
  try {
    const c = await withTransaction(async (session) => {
      if (await ExaminationClearance.exists({ student: student._id, exam: exam._id, status: { $in: ['Cleared', 'ClearedByException'] } }).session(session)) throw AppError.conflict('This student already has a valid clearance for this examination', 'DUPLICATE');
      const ev = await evaluate(student._id, exam, policy);
      return issue(req, { exam, student, evaluation: ev, policy, type, status: 'ClearedByException', exceptionReason: reason, action: 'exception' }, session);
    });
    return getClearance(c._id);
  } catch (e) {
    if (e.code === 11000) throw AppError.conflict('This student already has a valid clearance for this examination', 'DUPLICATE');
    throw e;
  }
}

async function revoke(req, id, reason) {
  const c = await ExaminationClearance.findById(id);
  if (!c) throw AppError.notFound('Clearance not found');
  if (c.status === 'Revoked') throw AppError.conflict('Clearance is already revoked', 'INVALID_STATE');
  await withTransaction(async (session) => {
    await ExaminationClearance.updateOne({ _id: id }, { status: 'Revoked', revoked: { by: req.user._id, reason, at: new Date() } }, { session });
    await ClearanceApproval.create([{ clearance: id, action: 'revoke', by: req.user._id, reason }], { session });
    await audit.record(req, { action: 'clearance.revoke', entityType: 'ExaminationClearance', entityId: id, before: { status: c.status }, after: { status: 'Revoked' }, reason, session });
  });
  return getClearance(id);
}

/** Reissue after revocation: a NEW card (new reference number) that supersedes the revoked one; re-evaluated unless the original was an exception. */
async function reissue(req, id) {
  const old = await ExaminationClearance.findById(id);
  if (!old) throw AppError.notFound('Clearance not found');
  if (old.status !== 'Revoked') throw AppError.conflict('Only a revoked clearance can be reissued', 'INVALID_STATE');
  const [student, exam] = await Promise.all([Student.findById(old.student), Exam.findById(old.exam)]);
  const { type, policy } = await policyForExam(exam);
  const wasException = !!old.exceptionReason && old.exceptionReason !== 'Approved financial exemption';
  try {
    const c = await withTransaction(async (session) => {
      const ev = await evaluate(student._id, exam, policy);
      if (!ev.meets && !ev.exemption && !wasException) throw AppError.businessRule(`Student no longer meets the clearance policy: ${ev.reasons.join('; ')}`);
      return issue(req, { exam, student, evaluation: ev, policy, type, status: ev.meets ? 'Cleared' : 'ClearedByException', exceptionReason: ev.meets ? undefined : old.exceptionReason || 'Approved financial exemption', supersedes: old._id, action: 'reissue' }, session);
    });
    return getClearance(c._id);
  } catch (e) {
    if (e.code === 11000) throw AppError.conflict('An active clearance already exists for this student and examination', 'DUPLICATE');
    throw e;
  }
}

// ---------- Queries ----------
const POPULATE = [
  { path: 'student', select: 'studentId fullName status photo classYear', populate: [{ path: 'program', select: 'name' }, { path: 'department', select: 'name' }, { path: 'faculty', select: 'name' }] },
  { path: 'exam', select: 'name startDate endDate', populate: [{ path: 'assessmentType', select: 'name' }, { path: 'semester', select: 'name' }, { path: 'academicYear', select: 'label' }] },
  { path: 'clearanceType', select: 'code name' }, { path: 'issuedBy', select: 'fullName' },
];

async function getClearance(id) {
  const c = await ExaminationClearance.findById(id).populate(POPULATE);
  if (!c) throw AppError.notFound('Clearance not found');
  const approvals = await ClearanceApproval.find({ clearance: id }).populate('by', 'fullName').sort({ at: 1 });
  return { ...c.toObject(), approvals, qrUrl: verifyUrl(c.verificationNo) };
}

async function list(query) {
  const { page, limit, skip } = parsePagination(query, { defaultSort: '-createdAt', allowedSort: ['createdAt'] });
  const filter = {};
  ['exam', 'status', 'student'].forEach((f) => { if (query[f]) filter[f] = query[f]; });
  if (query.q) {
    const ids = await Student.find({ $or: [{ studentId: new RegExp(escapeRegex(query.q), 'i') }, { searchKey: new RegExp(escapeRegex(query.q.toLowerCase()), 'i') }] }).distinct('_id');
    filter.$or = [{ verificationNo: new RegExp(escapeRegex(query.q), 'i') }, { student: { $in: ids } }];
  }
  const [items, total] = await Promise.all([ExaminationClearance.find(filter).populate(POPULATE).sort({ createdAt: -1 }).skip(skip).limit(limit), ExaminationClearance.countDocuments(filter)]);
  return { items, meta: pageMeta(page, limit, total) };
}

/** A student's own cards (portal). */
const forStudent = (studentId) => ExaminationClearance.find({ student: studentId }).populate(POPULATE).sort({ createdAt: -1 });

/** Public verification: confirms authenticity and status with the minimum personal data (no student number, phone or photo). */
async function verifyPublic(no, sig) {
  const c = await ExaminationClearance.findOne({ verificationNo: String(no).toUpperCase() }).populate(POPULATE);
  if (!c || (sig && sig !== qrSignature(c.verificationNo))) return { valid: false, message: 'No clearance card matches this reference.' };
  const valid = ['Cleared', 'ClearedByException'].includes(c.status);
  return {
    valid, status: valid ? 'Cleared' : 'Revoked', verificationNo: c.verificationNo, studentName: c.student.fullName,
    examination: `${c.exam.assessmentType?.name || 'Examination'} — ${c.exam.name}`, academicYear: c.exam.academicYear?.label, semester: c.exam.semester?.name, issueDate: c.issueDate,
  };
}

// ---------- Exam-hall admission (backend is the authority; the card alone is never trusted) ----------
async function checkAdmission(req, { verificationNo, studentId, exam: examId, examCourse: examCourseId }) {
  let clearance = null; let student; let ec = null;
  if (examCourseId) { ec = await ExamCourse.findById(examCourseId).populate('offering'); if (!ec) throw AppError.notFound('Exam course not found'); await assertOfferingAccess(req.user, ec.offering._id); }
  if (verificationNo) {
    clearance = await ExaminationClearance.findOne({ verificationNo: String(verificationNo).toUpperCase() });
    if (!clearance) return { admitted: false, reasons: ['Unknown clearance reference'], checks: {} };
    student = await Student.findById(clearance.student).populate('program', 'name');
  } else {
    student = await Student.findOne({ studentId: String(studentId).toUpperCase() }).populate('program', 'name');
    if (!student) throw AppError.notFound('Student not found');
  }
  const exam = ec ? await Exam.findById(ec.exam) : await Exam.findById(clearance?.exam || examId);
  if (!exam) throw AppError.badRequest('Validation failed', [{ field: 'exam', message: 'Specify the examination (or an exam course)' }]);
  if (ec && String(ec.exam) !== String(exam._id)) throw AppError.badRequest('Exam course does not belong to the examination');
  if (!clearance || String(clearance.exam) !== String(exam._id)) clearance = await ExaminationClearance.findOne({ student: student._id, exam: exam._id, status: { $in: ['Cleared', 'ClearedByException'] } });

  const reasons = []; const checks = {};
  checks.active = student.status === 'Active';
  if (!checks.active) reasons.push(`Student status is ${student.status}`);

  const offerings = ec ? [ec.offering._id] : await ExamCourse.find({ exam: exam._id }).distinct('offering');
  checks.registered = !!(await Enrollment.exists({ student: student._id, offering: { $in: offerings }, status: { $in: ['registered', 'completed'] } }));
  if (!checks.registered) reasons.push('Student is not registered for this examination');

  const min = await getSetting('exam.minAttendancePercent', 75);
  let attendance = { required: min, percentage: null, ok: true, overridden: false };
  if (ec && min > 0) {
    const counts = {};
    (await StudentAttendance.aggregate([{ $match: { student: student._id, offering: ec.offering._id } }, { $group: { _id: '$status', n: { $sum: 1 } } }])).forEach((r) => { counts[r._id] = r.n; });
    attendance.percentage = percentage(counts);
    attendance.ok = attendance.percentage === null || attendance.percentage >= min;
    if (!attendance.ok && (await EligibilityOverride.exists({ student: student._id, examCourse: ec._id }))) { attendance.ok = true; attendance.overridden = true; }
    if (!attendance.ok) reasons.push(`Attendance ${attendance.percentage}% is below the required ${min}%`);
  }
  checks.attendance = attendance;

  checks.clearance = clearance ? clearance.status : 'None';
  if (!clearance || !['Cleared', 'ClearedByException'].includes(clearance.status)) reasons.push(clearance?.status === 'Revoked' ? 'Clearance card was revoked' : 'No valid examination clearance');
  const admitted = reasons.length === 0;
  await audit.record(req, { action: 'exam.admission.check', entityType: 'Student', entityId: student._id, after: { exam: exam.name, admitted, reasons }, outcome: admitted ? 'success' : 'failure' });
  return { admitted, reasons, checks, student: { _id: student._id, studentId: student.studentId, fullName: student.fullName, program: student.program?.name }, exam: { _id: exam._id, name: exam.name }, verificationNo: clearance?.verificationNo };
}

async function overrideEligibility(req, { student, examCourse, reason }) {
  const [st, ec] = await Promise.all([Student.findById(student), ExamCourse.findById(examCourse)]);
  if (!st || !ec) throw AppError.notFound('Student or exam course not found');
  const o = await EligibilityOverride.create({ student, examCourse, reason, by: req.user._id });
  await audit.record(req, { action: 'exam.eligibility.override', entityType: 'Student', entityId: student, after: { examCourse }, reason });
  return o;
}

module.exports = { listTypes, listPolicies, updatePolicy, run, approve, exception, revoke, reissue, getClearance, list, forStudent, verifyPublic, checkAdmission, overrideEligibility, verifyUrl, qrSignature, evaluate };

