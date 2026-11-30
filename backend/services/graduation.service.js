const crypto = require('crypto');
const Student = require('../models/Student');
const Counter = require('../models/Counter');
const { Program, CurriculumItem } = require('../models/academic');
const { GraduationRecord, Alumni, Certificate, StudySuspension } = require('../models/lifecycle');
const AppError = require('../utilities/AppError');
const { parsePagination, pageMeta, escapeRegex, withTransaction } = require('../utilities/helpers');
const { studentScope, scoped } = require('./scope.service');
const lifecycle = require('./lifecycle.service');
const workflow = require('./workflow.service');
const finance = require('./finance.service');
const { getSetting } = require('./settings.helper');
const helper = require('./case.helper');
const audit = require('./audit.service');

const DEFAULT_CHECKLIST = ['Library clearance', 'Documents verified', 'Student ID card returned'];
const pad = (n) => String(n).padStart(6, '0');
const code = () => crypto.randomBytes(8).toString('hex').toUpperCase().match(/.{4}/g).join('-');

async function requiredCredits(program) {
  if (program.totalCredits > 0) return program.totalCredits;
  const items = await CurriculumItem.find({ program: program._id }).populate('course', 'creditHours');
  return items.reduce((a, i) => a + (i.course?.creditHours || 0), 0);
}

/**
 * Official graduation eligibility (confirmed policy): all program credits earned, CGPA at least the minimum (default 2.0),
 * no outstanding fees, and every administrative clearance item done. Marks alone never graduate a student.
 */
async function evaluate(student, existing = []) {
  const program = await Program.findById(student.program);
  const [required, minCgpa, requireFees, items] = await Promise.all([
    requiredCredits(program), getSetting('graduation.minCgpa', 2.0), getSetting('graduation.requireFeesCleared', true), getSetting('graduation.checklist', DEFAULT_CHECKLIST),
  ]);
  const outstanding = requireFees ? (await finance.statement(student._id)).totals.balance : 0;
  const earned = student.creditsEarned || 0; const cgpa = student.cgpa ?? null;
  const checklist = items.map((item) => { const e = existing.find((x) => x.item === item); return e ? { item, done: e.done, by: e.by, at: e.at } : { item, done: false }; });
  const reasons = [];
  if (student.status !== 'Active') reasons.push(`Student status is ${student.status}`);
  if (!required) reasons.push('The program has no credit requirement (set its total credits or build its curriculum)');
  else if (earned < required) reasons.push(`Credits earned ${earned} of ${required} required`);
  if (cgpa === null || cgpa < minCgpa) reasons.push(`CGPA ${cgpa ?? 'not available'} is below the minimum ${minCgpa}`);
  if (outstanding > 0) reasons.push(`Outstanding fees of ${(outstanding / 100).toFixed(2)} USD`);
  const open = checklist.filter((c) => !c.done).map((c) => c.item);
  if (open.length) reasons.push(`Administrative clearance incomplete: ${open.join(', ')}`);
  return { requiredCredits: required, creditsEarned: earned, cgpa, minCgpa, outstanding, eligible: reasons.length === 0, reasons, assessedAt: new Date(), checklist };
}

const populate = [{ path: 'program', select: 'name code' }, { path: 'degree', select: 'name' }, { path: 'eligibility.checklist.by', select: 'fullName' }];
const decorate = async (req, d) => ({ ...d.toObject(), nextAction: await helper.actionFor(req, d, 'graduation') });
async function get(req, id) { return decorate(req, await helper.getCase(req, GraduationRecord, id, populate)); }
async function list(req, query) {
  const { items, meta } = await helper.listCases(req, GraduationRecord, query, { populate });
  return { items: await Promise.all(items.map((i) => decorate(req, i))), meta };
}

/** Active students who have reached the credit requirement and CGPA threshold and are not yet in a graduation case. */
async function candidates(req, query) {
  const { page, limit, skip } = parsePagination(query, { defaultSort: 'fullName', allowedSort: ['fullName'] });
  const scope = await studentScope(req.user);
  const min = await getSetting('graduation.minCgpa', 2.0);
  const requestedFilter = { status: 'Active', creditsEarned: { $gt: 0 }, cgpa: { $gte: min } };
  if (query.program) requestedFilter.program = query.program;
  if (query.q) requestedFilter.searchKey = new RegExp(escapeRegex(query.q.toLowerCase()));
  const students = await Student.find(scoped(requestedFilter, scope)).populate('program', 'name totalCredits').sort({ fullName: 1 }).limit(500);
  const inCase = new Set((await GraduationRecord.find({ student: { $in: students.map((s) => s._id) }, status: { $in: ['candidate', 'submitted', 'in_review', 'approved'] } }).distinct('student')).map(String));
  const cache = new Map(); const rows = [];
  for (const s of students) {
    const key = String(s.program._id);
    if (!cache.has(key)) cache.set(key, await requiredCredits(await Program.findById(s.program._id)));
    if (inCase.has(String(s._id)) || s.creditsEarned < cache.get(key)) continue;
    rows.push({ _id: s._id, studentId: s.studentId, fullName: s.fullName, program: s.program.name, creditsEarned: s.creditsEarned, requiredCredits: cache.get(key), cgpa: s.cgpa });
  }
  return { items: rows.slice(skip, skip + limit), meta: pageMeta(page, limit, rows.length) };
}

/** Creates (or refreshes) the candidate record with a fresh eligibility snapshot. Nothing changes for the student yet. */
async function assess(req, studentId) {
  const student = await Student.findOne(scoped({ _id: studentId }, await studentScope(req.user)));
  if (!student) throw AppError.notFound('Student not found');
  if (student.status !== 'Active') throw AppError.businessRule(`Only Active students can be assessed for graduation (this student is ${student.status})`);
  const open = await GraduationRecord.findOne({ student: student._id, status: { $in: ['candidate', 'submitted', 'in_review', 'approved'] } });
  if (open && open.status !== 'candidate') throw AppError.conflict(`A graduation case is already ${open.status.replace('_', ' ')} for this student`, 'DUPLICATE');
  const eligibility = await evaluate(student, open?.eligibility?.checklist);
  let rec = open;
  if (rec) { rec.eligibility = eligibility; await rec.save(); } else {
    try { rec = await GraduationRecord.create({ student: student._id, program: student.program, degree: student.degree, eligibility, requestedBy: req.user._id }); }
    catch (e) { if (e.code === 11000) throw AppError.conflict('A graduation case already exists for this student', 'DUPLICATE'); throw e; }
  }
  await audit.record(req, { action: 'graduation.assess', entityType: 'GraduationRecord', entityId: rec._id, after: { student: student.studentId, eligible: eligibility.eligible, reasons: eligibility.reasons } });
  return get(req, rec._id);
}

async function setChecklist(req, id, { item, done }) {
  const check = await helper.getCase(req, GraduationRecord, id);
  const rec = await GraduationRecord.findById(id);
  if (!['candidate', 'submitted'].includes(rec.status)) throw AppError.conflict(`The case is ${rec.status.replace('_', ' ')}; the checklist is locked`, 'INVALID_STATE');
  const entry = rec.eligibility.checklist.find((c) => c.item === item);
  if (!entry) throw AppError.badRequest('Validation failed', [{ field: 'item', message: 'Unknown checklist item' }]);
  entry.done = done; entry.by = req.user._id; entry.at = new Date();
  const student = await Student.findById(check.student._id);
  rec.eligibility = await evaluate(student, rec.eligibility.checklist);
  await rec.save();
  await audit.record(req, { action: 'graduation.checklist', entityType: 'GraduationRecord', entityId: id, after: { item, done } });
  return get(req, id);
}

async function submit(req, id) {
  const check = await helper.getCase(req, GraduationRecord, id);
  const rec = await GraduationRecord.findById(id);
  if (rec.status !== 'candidate') throw AppError.conflict(`The case is ${rec.status.replace('_', ' ')}`, 'INVALID_STATE');
  const student = await Student.findById(check.student._id);
  rec.eligibility = await evaluate(student, rec.eligibility.checklist);
  if (!rec.eligibility.eligible) { await rec.save(); throw AppError.businessRule('The student does not meet the graduation requirements', rec.eligibility.reasons.map((message) => ({ field: 'eligibility', message }))); }
  rec.status = 'submitted'; rec.steps = workflow.stepsFor('graduation'); rec.requestedBy = req.user._id;
  await rec.save();
  await audit.record(req, { action: 'graduation.submit', entityType: 'GraduationRecord', entityId: id });
  return get(req, id);
}

async function approve(req, id, comment) {
  const check = await helper.getCase(req, GraduationRecord, id);
  await withTransaction(async (session) => {
    const rec = await GraduationRecord.findById(id).session(session);
    const student = await Student.findById(rec.student).session(session);
    const { done } = await workflow.advance(req, rec, 'graduation', { studentFaculty: student.faculty, comment });
    if (done) {
      const eligibility = await evaluate(student, rec.eligibility.checklist); // re-checked at the moment of approval (fees may have changed)
      if (!eligibility.eligible) throw AppError.businessRule('The student no longer meets the graduation requirements', eligibility.reasons.map((message) => ({ field: 'eligibility', message })));
      const year = new Date().getUTCFullYear();
      rec.eligibility = eligibility; rec.graduationDate = new Date();
      rec.degreeNo = `DEG-${year}-${pad(await Counter.next(`degree:${year}`, session))}`;
      await lifecycle.changeStatus({ studentDocId: student._id, to: 'Graduated', reason: 'Official graduation approval', effectiveDate: rec.graduationDate, initiatedBy: { _id: rec.requestedBy }, approvedBy: req.user, sourceType: 'graduation', sourceId: rec._id, req, session });
      await StudySuspension.updateMany({ student: student._id, kind: 'suspension', status: { $in: ['active', 'approved'] } }, { status: 'completed', completedAt: new Date() }, { session });
      const populated = await Student.findById(student._id).populate('faculty department program degree', 'name').session(session);
      await Alumni.create([{ // unique per student: a retry can never create a second alumnus
        student: student._id, studentId: student.studentId, graduationRecord: rec._id,
        snapshot: { fullName: student.fullName, email: student.email, phone: student.phone, faculty: populated.faculty.name, department: populated.department.name, program: populated.program.name, degree: populated.degree.name, graduationDate: rec.graduationDate, graduationYear: rec.graduationDate.getUTCFullYear() },
      }], { session });
      const nums = [];
      for (const type of ['degree', 'certificate']) {
        nums.push(`CRT-${year}-${pad(await Counter.next(`certificate:${year}`, session))}`);
        await Certificate.create([{ type, student: student._id, graduationRecord: rec._id, number: nums[nums.length - 1], verificationCode: code() }], { session });
      }
    }
    await rec.save({ session });
    await audit.record(req, { action: done ? 'graduation.approved' : 'graduation.recommended', entityType: 'GraduationRecord', entityId: id, after: { status: rec.status, degreeNo: rec.degreeNo }, reason: comment, session });
  });
  return get(req, id);
}

async function reject(req, id, reason) {
  const check = await helper.getCase(req, GraduationRecord, id);
  const rec = await GraduationRecord.findById(id);
  await workflow.reject(req, rec, 'graduation', { studentFaculty: check.student.faculty._id, reason });
  await rec.save();
  await audit.record(req, { action: 'graduation.rejected', entityType: 'GraduationRecord', entityId: id, reason });
  return get(req, id);
}

async function cancel(req, id, canManage) {
  await helper.getCase(req, GraduationRecord, id);
  const rec = await GraduationRecord.findById(id);
  workflow.cancel(req, rec, { canManage });
  await rec.save();
  await audit.record(req, { action: 'graduation.cancelled', entityType: 'GraduationRecord', entityId: id });
  return get(req, id);
}

// ---------- Alumni ----------
async function listAlumni(req, query) {
  const { page, limit, skip } = parsePagination(query, { defaultSort: '-createdAt', allowedSort: ['createdAt'] });
  const filter = {};
  if (query.year) filter['snapshot.graduationYear'] = Number(query.year);
  if (query.membership) filter.membershipStatus = query.membership;
  if (query.q) { const rx = new RegExp(escapeRegex(query.q), 'i'); filter.$or = [{ studentId: rx }, { 'snapshot.fullName': rx }, { 'snapshot.program': rx }]; }
  const scope = await studentScope(req.user);
  if (Object.keys(scope).length) filter.student = { $in: await Student.find(scope).distinct('_id') };
  const [items, total] = await Promise.all([Alumni.find(filter).sort({ 'snapshot.graduationDate': -1 }).skip(skip).limit(limit), Alumni.countDocuments(filter)]);
  return { items, meta: pageMeta(page, limit, total) };
}

async function getAlumni(req, id) {
  const a = await Alumni.findById(id);
  if (!a || !(await Student.exists(scoped({ _id: a.student }, await studentScope(req.user))))) throw AppError.notFound('Alumnus not found');
  const certificates = await Certificate.find({ student: a.student }).sort({ type: 1 });
  return { ...a.toObject(), certificates };
}

async function updateAlumni(req, id, data) {
  const a = await Alumni.findById(id);
  if (!a) throw AppError.notFound('Alumnus not found');
  const before = { employment: a.employment, membershipStatus: a.membershipStatus };
  if (data.employment) a.employment = { ...(a.employment?.toObject?.() || {}), ...data.employment };
  if (data.membershipStatus) a.membershipStatus = data.membershipStatus;
  await a.save();
  await audit.record(req, { action: 'alumni.update', entityType: 'Alumni', entityId: id, before, after: { employment: a.employment, membershipStatus: a.membershipStatus } });
  return getAlumni(req, id);
}

// ---------- Certificates ----------
async function certificatesFor(req, studentId) {
  await studentScopeCheck(req, studentId);
  return Certificate.find({ student: studentId }).sort({ type: 1 });
}
async function studentScopeCheck(req, studentId) {
  if (!(await Student.exists(scoped({ _id: studentId }, await studentScope(req.user))))) throw AppError.notFound('Student not found');
}

async function revokeCertificate(req, id, reason) {
  const c = await Certificate.findById(id);
  if (!c) throw AppError.notFound('Certificate not found');
  if (c.revokedAt) throw AppError.conflict('Certificate is already revoked', 'INVALID_STATE');
  c.revokedAt = new Date(); c.revokedReason = reason;
  await c.save();
  await audit.record(req, { action: 'certificate.revoke', entityType: 'Certificate', entityId: id, reason });
  return c;
}

/** Public check: confirms a degree/certificate is genuine without exposing contact details. */
async function verifyPublic(codeValue) {
  const c = await Certificate.findOne({ verificationCode: String(codeValue).toUpperCase() });
  if (!c) return { valid: false, message: 'No certificate matches this code.' };
  const [rec, a] = await Promise.all([GraduationRecord.findById(c.graduationRecord), Alumni.findOne({ student: c.student })]);
  return { valid: !c.revokedAt, status: c.revokedAt ? 'Revoked' : 'Valid', type: c.type, number: c.number, studentName: a?.snapshot.fullName, program: a?.snapshot.program, degree: a?.snapshot.degree, graduationDate: rec?.graduationDate, issuedAt: c.issuedAt };
}

module.exports = { evaluate, get, list, candidates, assess, setChecklist, submit, approve, reject, cancel, listAlumni, getAlumni, updateAlumni, certificatesFor, revokeCertificate, verifyPublic, DEFAULT_CHECKLIST };
