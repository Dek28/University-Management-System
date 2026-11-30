const Student = require('../models/Student');
const { Department, Course } = require('../models/academic');
const { CourseOffering, Enrollment } = require('../models/operations');
const { AssessmentComponent, StudentMark, MarkChange, Result, SemesterResult } = require('../models/exams');
const AppError = require('../utilities/AppError');
const { withTransaction } = require('../utilities/helpers');
const { assertOfferingAccess, assignedOfferingIds } = require('./scope.service');
const grading = require('./grading.service');
const audit = require('./audit.service');

async function loadOffering(id) {
  const o = await CourseOffering.findById(id).populate('course', 'code title creditHours department').populate('semester', 'name');
  if (!o) throw AppError.notFound('Course offering not found');
  return o;
}

/** Approvers (HoD / Dean) act only on courses of their own department / faculty; global roles act on all. */
async function assertApprovalScope(user, offering) {
  const type = user.role.scopeType;
  if (type === 'global') return;
  if (type === 'department' && (user.scope?.departmentIds || []).map(String).includes(String(offering.course.department))) return;
  if (type === 'faculty') {
    const dept = await Department.findById(offering.course.department);
    if (dept && (user.scope?.facultyIds || []).map(String).includes(String(dept.faculty))) return;
  }
  throw AppError.forbidden('This course is outside your department/faculty');
}

// ---------- Assessment components ----------
async function getComponents(req, offeringId) {
  await assertOfferingAccess(req.user, offeringId);
  return AssessmentComponent.find({ offering: offeringId }).sort({ createdAt: 1 });
}

/** Replaces the component list (weights must total 100). Locked once any mark exists, so published grades never silently change. */
async function setComponents(req, offeringId, components) {
  await assertOfferingAccess(req.user, offeringId);
  await loadOffering(offeringId);
  const total = components.reduce((a, c) => a + c.weight, 0);
  if (Math.abs(total - 100) > 0.001) throw AppError.businessRule(`Component weights must total 100 (currently ${total})`, [{ field: 'weight', message: `total ${total}` }]);
  if (new Set(components.map((c) => c.name.toLowerCase())).size !== components.length) throw AppError.badRequest('Component names must be unique');
  if (await StudentMark.exists({ offering: offeringId })) throw AppError.conflict('Marks already exist for this course; the assessment structure can no longer be changed', 'MARKS_EXIST');
  await withTransaction(async (session) => {
    await AssessmentComponent.deleteMany({ offering: offeringId }, { session });
    await AssessmentComponent.insertMany(components.map((c) => ({ ...c, offering: offeringId })), { session });
    await audit.record(req, { action: 'exam.components.set', entityType: 'CourseOffering', entityId: offeringId, after: components, session });
  });
  return AssessmentComponent.find({ offering: offeringId }).sort({ createdAt: 1 });
}

// ---------- Results computation ----------
async function recompute(enrollment, session, { scheme } = {}) {
  // Sequential on purpose: operations on one transaction session must not run in parallel.
  const components = await AssessmentComponent.find({ offering: enrollment.offering }).session(session);
  const marks = await StudentMark.find({ enrollment: enrollment._id }).session(session);
  const byComp = new Map(marks.map((m) => [String(m.component), m.mark]));
  const total = grading.computeTotal(components, byComp);
  const active = scheme || (await grading.getActive({ required: false }));
  const g = total === null ? {} : grading.gradeFor(active, total);
  const course = await Course.findById(enrollment.course).session(session);
  const fields = { total, complete: total !== null, letter: g.letter, points: g.points, passed: g.passed, gradingScheme: active?._id };
  let result = await Result.findOne({ enrollment: enrollment._id }).session(session);
  if (!result) {
    [result] = await Result.create([{ enrollment: enrollment._id, student: enrollment.student, offering: enrollment.offering, course: enrollment.course, semester: enrollment.semester, credits: course.creditHours, ...fields }], { session });
  } else { result.set(fields); await result.save({ session }); }
  return result;
}

// ---------- Marks entry ----------
async function getMarks(req, offeringId) {
  await assertOfferingAccess(req.user, offeringId);
  const offering = await loadOffering(offeringId);
  const [components, enrollments] = await Promise.all([
    AssessmentComponent.find({ offering: offeringId }).sort({ createdAt: 1 }),
    Enrollment.find({ offering: offeringId, status: { $in: ['registered', 'completed'] } }).populate('student', 'studentId fullName'),
  ]);
  const [marks, results] = await Promise.all([StudentMark.find({ offering: offeringId }), Result.find({ offering: offeringId })]);
  const mBy = {}; marks.forEach((m) => { (mBy[String(m.student)] ||= {})[String(m.component)] = m.mark; });
  const rBy = Object.fromEntries(results.map((r) => [String(r.student), r]));
  return {
    offering, components,
    students: enrollments.filter((e) => e.student).map((e) => ({
      student: e.student, marks: mBy[String(e.student._id)] || {},
      result: rBy[String(e.student._id)] ? { id: rBy[String(e.student._id)]._id, total: rBy[String(e.student._id)].total, letter: rBy[String(e.student._id)].letter, passed: rBy[String(e.student._id)].passed, status: rBy[String(e.student._id)].status, complete: rBy[String(e.student._id)].complete } : null,
    })).sort((a, b) => a.student.fullName.localeCompare(b.student.fullName)),
  };
}

async function enterMarks(req, offeringId, entries) {
  await assertOfferingAccess(req.user, offeringId);
  await loadOffering(offeringId);
  const components = await AssessmentComponent.find({ offering: offeringId });
  if (!components.length) throw AppError.businessRule('Define the assessment components (with weights) before entering marks');
  const cMap = new Map(components.map((c) => [String(c._id), c]));
  const enrollments = await Enrollment.find({ offering: offeringId, status: 'registered' });
  const eMap = new Map(enrollments.map((e) => [String(e.student), e]));

  const problems = [];
  entries.forEach((e, i) => {
    const comp = cMap.get(String(e.component));
    if (!comp) problems.push({ field: `entries.${i}.component`, message: 'Unknown component for this course' });
    else if (e.mark > comp.maxMark) problems.push({ field: `entries.${i}.mark`, message: `Mark cannot exceed ${comp.maxMark} for ${comp.name}` });
    if (!eMap.has(String(e.student))) problems.push({ field: `entries.${i}.student`, message: 'Student is not registered for this course' });
  });
  if (problems.length) throw AppError.badRequest('Validation failed', problems);

  const locked = await Result.find({ offering: offeringId, student: { $in: [...new Set(entries.map((e) => e.student))] }, status: { $ne: 'draft' } }).populate('student', 'studentId');
  if (locked.length) throw AppError.businessRule('Results for some students are already submitted/approved. Use a result amendment to change them.', locked.map((r) => ({ field: 'student', message: r.student.studentId })));

  let changed = 0;
  await withTransaction(async (session) => {
    const touched = new Set();
    for (const e of entries) {
      const enrollment = eMap.get(String(e.student));
      const existing = await StudentMark.findOne({ enrollment: enrollment._id, component: e.component }).session(session);
      if (existing && existing.mark === e.mark) continue;
      const oldMark = existing?.mark; // read BEFORE overwriting so the history keeps the previous value
      if (existing) { existing.mark = e.mark; existing.enteredBy = req.user._id; await existing.save({ session }); }
      else await StudentMark.create([{ enrollment: enrollment._id, student: enrollment.student, offering: offeringId, component: e.component, mark: e.mark, enteredBy: req.user._id }], { session });
      await MarkChange.create([{ enrollment: enrollment._id, student: enrollment.student, component: e.component, old: oldMark, new: e.mark, changedBy: req.user._id, kind: existing ? 'edit' : 'entry' }], { session });
      touched.add(String(enrollment._id)); changed += 1;
    }
    const byId = new Map(enrollments.map((e) => [String(e._id), e]));
    for (const id of touched) await recompute(byId.get(id), session);
    await audit.record(req, { action: 'exam.marks.enter', entityType: 'CourseOffering', entityId: offeringId, after: { entries: entries.length, changed }, session });
  });
  return getMarks(req, offeringId);
}

// ---------- Workflow: submit -> approve -> publish ----------
async function resultsFor(offeringId, statuses, session) {
  return Result.find({ offering: offeringId, status: { $in: statuses } }).populate('student', 'studentId fullName').session(session || null);
}

async function submit(req, offeringId) {
  await assertOfferingAccess(req.user, offeringId);
  await loadOffering(offeringId);
  const scheme = await grading.getActive();
  const enrollments = await Enrollment.find({ offering: offeringId, status: 'registered' }).populate('student', 'studentId');
  if (!enrollments.length) throw AppError.businessRule('No registered students in this course');
  await withTransaction(async (session) => {
    const missing = [];
    for (const e of enrollments) {
      const r = await recompute(e, session, { scheme });
      if (!r.complete) missing.push({ field: 'student', message: `${e.student.studentId} has incomplete marks` });
    }
    if (missing.length) throw AppError.businessRule('All components must have marks for every student before submitting', missing);
    const existing = await Result.find({ offering: offeringId, student: { $in: enrollments.map((e) => e.student._id) } }).session(session);
    if (existing.some((r) => r.status !== 'draft')) throw AppError.conflict('Results were already submitted', 'INVALID_STATE');
    await Result.updateMany({ offering: offeringId, status: 'draft' }, { status: 'submitted', submittedBy: req.user._id, submittedAt: new Date(), $unset: { rejection: 1 } }, { session });
    await audit.record(req, { action: 'exam.results.submit', entityType: 'CourseOffering', entityId: offeringId, after: { students: enrollments.length }, session });
  });
  return { submitted: enrollments.length };
}

async function reject(req, offeringId, reason) {
  const offering = await loadOffering(offeringId);
  await assertApprovalScope(req.user, offering);
  const rs = await Result.updateMany({ offering: offeringId, status: 'submitted' }, { status: 'draft', rejection: { by: req.user._id, reason, at: new Date() } });
  if (!rs.modifiedCount) throw AppError.conflict('There are no submitted results to return', 'INVALID_STATE');
  await audit.record(req, { action: 'exam.results.reject', entityType: 'CourseOffering', entityId: offeringId, reason });
  return { returned: rs.modifiedCount };
}

async function approve(req, offeringId) {
  const offering = await loadOffering(offeringId);
  await assertApprovalScope(req.user, offering);
  const rs = await Result.updateMany({ offering: offeringId, status: 'submitted' }, { status: 'approved', approvedBy: req.user._id, approvedAt: new Date() });
  if (!rs.modifiedCount) throw AppError.conflict('There are no submitted results to approve', 'INVALID_STATE');
  await audit.record(req, { action: 'exam.results.approve', entityType: 'CourseOffering', entityId: offeringId, after: { students: rs.modifiedCount } });
  return { approved: rs.modifiedCount };
}

/** Recomputes a student's per-semester GPA snapshots, CGPA and credits earned from PUBLISHED results (retake policy applied for the CGPA). */
async function recomputeStudentGpa(studentId, session) {
  const scheme = await grading.getActive({ required: false });
  const policy = scheme?.retakePolicy || 'latest';
  const published = await Result.find({ student: studentId, status: 'published' }).session(session);
  const bySem = {};
  published.forEach((r) => { (bySem[String(r.semester)] ||= []).push(r); });
  const byCourse = {};
  published.forEach((r) => { (byCourse[String(r.course)] ||= []).push(r); });
  const counted = Object.values(byCourse).map((attempts) => (policy === 'best'
    ? attempts.reduce((a, b) => (b.points > a.points ? b : a))
    : attempts.reduce((a, b) => (b.publishedAt > a.publishedAt ? b : a))));
  const cgpa = grading.gpa(counted);
  const creditsEarned = counted.filter((r) => r.passed).reduce((a, r) => a + r.credits, 0);
  for (const [semester, rs] of Object.entries(bySem)) {
    await SemesterResult.updateOne({ student: studentId, semester }, { $set: { gpa: grading.gpa(rs), cgpa, credits: rs.reduce((a, r) => a + r.credits, 0), creditsEarned: rs.filter((r) => r.passed).reduce((a, r) => a + r.credits, 0) } }, { upsert: true, session });
  }
  await Student.updateOne({ _id: studentId }, { $set: { cgpa: cgpa ?? undefined, creditsEarned } }, { session });
  return { cgpa, creditsEarned };
}

async function publish(req, offeringId) {
  await loadOffering(offeringId);
  const approved = await Result.find({ offering: offeringId, status: 'approved' });
  if (!approved.length) throw AppError.conflict('There are no approved results to publish', 'INVALID_STATE');
  await withTransaction(async (session) => {
    await Result.updateMany({ offering: offeringId, status: 'approved' }, { status: 'published', publishedBy: req.user._id, publishedAt: new Date() }, { session });
    await Enrollment.updateMany({ _id: { $in: approved.map((r) => r.enrollment) } }, { status: 'completed' }, { session });
    for (const r of approved) await recomputeStudentGpa(r.student, session);
    await audit.record(req, { action: 'exam.results.publish', entityType: 'CourseOffering', entityId: offeringId, after: { students: approved.length }, session });
  });
  return { published: approved.length };
}

/** Correction after approval: always needs a reason, keeps the old value in the immutable mark history, recomputes GPA when published. */
async function amend(req, resultId, { marks, reason }) {
  const result = await Result.findById(resultId);
  if (!result) throw AppError.notFound('Result not found');
  if (!['approved', 'published'].includes(result.status)) throw AppError.businessRule('Only approved or published results need an amendment; edit draft marks directly');
  const offering = await loadOffering(result.offering);
  await assertApprovalScope(req.user, offering);
  const components = await AssessmentComponent.find({ offering: result.offering });
  const cMap = new Map(components.map((c) => [String(c._id), c]));
  const bad = marks.filter((m) => !cMap.has(String(m.component)) || m.mark > cMap.get(String(m.component)).maxMark);
  if (bad.length) throw AppError.badRequest('Validation failed', bad.map((b) => ({ field: 'marks', message: `Invalid mark for component ${b.component}` })));

  await withTransaction(async (session) => {
    const enrollment = await Enrollment.findById(result.enrollment).session(session);
    for (const m of marks) {
      const existing = await StudentMark.findOne({ enrollment: enrollment._id, component: m.component }).session(session);
      if (existing?.mark === m.mark) continue;
      const oldMark = existing?.mark;
      if (existing) { existing.mark = m.mark; await existing.save({ session }); }
      else await StudentMark.create([{ enrollment: enrollment._id, student: enrollment.student, offering: enrollment.offering, component: m.component, mark: m.mark, enteredBy: req.user._id }], { session });
      await MarkChange.create([{ enrollment: enrollment._id, student: enrollment.student, component: m.component, old: oldMark, new: m.mark, reason, changedBy: req.user._id, approvedBy: req.user._id, kind: 'amendment' }], { session });
    }
    const scheme = result.gradingScheme ? await require('../models/exams').GradingScheme.findById(result.gradingScheme).session(session) : null;
    const updated = await recompute(enrollment, session, { scheme });
    if (result.status === 'published') await recomputeStudentGpa(result.student, session);
    await audit.record(req, { action: 'exam.result.amend', entityType: 'Result', entityId: resultId, before: { total: result.total, letter: result.letter }, after: { total: updated.total, letter: updated.letter }, reason, session });
  });
  return Result.findById(resultId);
}

// ---------- Queries ----------
const RESULT_POPULATE = [{ path: 'course', select: 'code title creditHours' }, { path: 'semester', select: 'name' }, { path: 'student', select: 'studentId fullName' }];

async function listResults(req, { offering, student, semester, status }) {
  const filter = {};
  if (offering) filter.offering = offering;
  if (student) filter.student = student;
  if (semester) filter.semester = semester;
  if (status) filter.status = status;
  if (req.user.role.scopeType === 'assigned') filter.offering = { $in: (await assignedOfferingIds(req.user)).filter((i) => !offering || String(i) === offering) };
  return Result.find(filter).populate(RESULT_POPULATE).sort({ createdAt: -1 }).limit(500);
}

async function studentResults(studentId, { publishedOnly }) {
  const results = await Result.find({ student: studentId, ...(publishedOnly ? { status: 'published' } : {}) }).populate(RESULT_POPULATE).sort({ createdAt: 1 });
  const sems = await SemesterResult.find({ student: studentId }).populate('semester', 'name startDate').sort({ createdAt: 1 });
  const student = await Student.findById(studentId).select('cgpa creditsEarned studentId fullName');
  return { results, semesters: sems, cgpa: student?.cgpa ?? null, creditsEarned: student?.creditsEarned ?? 0 };
}

module.exports = { getComponents, setComponents, getMarks, enterMarks, submit, reject, approve, publish, amend, listResults, studentResults, recomputeStudentGpa, loadOffering, assertApprovalScope };

