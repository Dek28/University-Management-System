const Student = require('../models/Student');
const { Course, CurriculumItem, Semester, Program } = require('../models/academic');
const { Staff, SchoolClass, CourseOffering, Enrollment } = require('../models/operations');
const AppError = require('../utilities/AppError');
const { parsePagination, pageMeta } = require('../utilities/helpers');
const { assignedOfferingIds, studentScope, scoped } = require('./scope.service');
const { getSetting } = require('./settings.helper');
const audit = require('./audit.service');

const OFFERING_POPULATE = [
  { path: 'course', select: 'code title creditHours department' }, { path: 'semester', select: 'name academicYear' },
  { path: 'lecturers', select: 'fullName employeeId' }, { path: 'classGroup', select: 'name' },
];

/** Lecturers must be active lecturers from the course's department (prevents invalid academic assignments). */
async function checkLecturers(course, lecturerIds = []) {
  if (!lecturerIds.length) return;
  const staff = await Staff.find({ _id: { $in: lecturerIds } });
  if (staff.length !== new Set(lecturerIds.map(String)).size) throw AppError.badRequest('Validation failed', [{ field: 'lecturers', message: 'Unknown staff member' }]);
  for (const s of staff) {
    if (s.type !== 'lecturer') throw AppError.businessRule(`${s.fullName} is not a lecturer`);
    if (s.employment?.status !== 'active') throw AppError.businessRule(`${s.fullName} is not an active employee`);
    if (s.employment?.department && String(s.employment.department) !== String(course.department)) {
      throw AppError.businessRule(`${s.fullName} belongs to a different department than this course`, [{ field: 'lecturers', message: 'Department mismatch' }]);
    }
  }
}

async function create(req, data) {
  const course = await Course.findOne({ _id: data.course, active: true });
  if (!course) throw AppError.badRequest('Validation failed', [{ field: 'course', message: 'Course not found or inactive' }]);
  if (!(await Semester.exists({ _id: data.semester }))) throw AppError.badRequest('Validation failed', [{ field: 'semester', message: 'Semester not found' }]);
  if (data.classGroup && !(await SchoolClass.exists({ _id: data.classGroup }))) throw AppError.badRequest('Validation failed', [{ field: 'classGroup', message: 'Class not found' }]);
  await checkLecturers(course, data.lecturers);
  const doc = await CourseOffering.create(data);
  await audit.record(req, { action: 'academic.offering.create', entityType: 'CourseOffering', entityId: doc._id, after: doc });
  return CourseOffering.findById(doc._id).populate(OFFERING_POPULATE);
}

async function update(req, id, data) {
  const doc = await CourseOffering.findById(id);
  if (!doc) throw AppError.notFound('Offering not found');
  const before = doc.toObject();
  if (data.lecturers) { await checkLecturers(await Course.findById(doc.course), data.lecturers); }
  doc.set(data);
  await doc.save();
  await audit.record(req, { action: 'academic.offering.update', entityType: 'CourseOffering', entityId: id, before: { lecturers: before.lecturers, capacity: before.capacity }, after: { lecturers: doc.lecturers, capacity: doc.capacity } });
  return CourseOffering.findById(id).populate(OFFERING_POPULATE);
}

async function list(req, query) {
  const { page, limit, skip, sort } = parsePagination(query, { defaultSort: '-createdAt', allowedSort: ['createdAt'] });
  const filter = {};
  if (query.semester) filter.semester = query.semester;
  if (query.course) filter.course = query.course;
  if (query.lecturer) filter.lecturers = query.lecturer;
  if (req.user.role.scopeType === 'assigned') filter._id = { $in: await assignedOfferingIds(req.user) };
  const [items, total] = await Promise.all([CourseOffering.find(filter).populate(OFFERING_POPULATE).sort(sort).skip(skip).limit(limit), CourseOffering.countDocuments(filter)]);
  return { items, meta: pageMeta(page, limit, total) };
}

// ---- Enrollment ----
const ENROLL_POPULATE = [{ path: 'student', select: 'studentId fullName' }, { path: 'course', select: 'code title creditHours' }, { path: 'semester', select: 'name' }, { path: 'offering', select: 'section' }];

async function assertPrerequisites(student, course) {
  if (!(await getSetting('enrollment.enforcePrerequisites', false)) || !course.prerequisites?.length) return;
  // A prerequisite counts only when the student PASSED it (published result), not merely finished it.
  const { Result } = require('../models/exams');
  const done = await Result.find({ student: student._id, status: 'published', passed: true, course: { $in: course.prerequisites } }).distinct('course');
  const missing = course.prerequisites.filter((p) => !done.map(String).includes(String(p)));
  if (missing.length) throw AppError.businessRule('Prerequisite courses have not been completed', missing.map((m) => ({ field: 'course', message: String(m) })));
}

async function enroll(req, { student: studentId, offering: offeringId }) {
  const scope = await studentScope(req.user);
  const student = await Student.findOne(scoped({ _id: studentId }, scope));
  if (!student) throw AppError.notFound('Student not found');
  if (student.status !== 'Active') throw AppError.businessRule(`Only Active students can register for courses (this student is ${student.status})`);

  const offering = await CourseOffering.findById(offeringId);
  if (!offering) throw AppError.notFound('Course offering not found');
  const semester = await Semester.findById(offering.semester);
  if (!semester.registrationOpen) throw AppError.businessRule('Course registration is closed for this semester');
  const course = await Course.findById(offering.course);
  if (!course.active) throw AppError.businessRule('This course is no longer active');

  const inCurriculum = await CurriculumItem.exists({ program: student.program, course: course._id });
  if (!inCurriculum) throw AppError.businessRule(`${course.code} is not part of this student's program curriculum`);
  await assertPrerequisites(student, course);

  const existing = await Enrollment.findOne({ student: student._id, offering: offeringId });
  if (existing && existing.status === 'registered') throw AppError.conflict('Student is already registered for this course', 'DUPLICATE');
  const taken = await Enrollment.countDocuments({ offering: offeringId, status: 'registered' });
  if (taken >= offering.capacity) throw AppError.businessRule('This course offering is full');

  let doc;
  if (existing) { existing.status = 'registered'; existing.droppedAt = undefined; existing.registeredBy = req.user._id; doc = await existing.save(); }
  else doc = await Enrollment.create({ student: student._id, offering: offeringId, course: course._id, semester: semester._id, registeredBy: req.user._id });
  await audit.record(req, { action: 'enrollment.register', entityType: 'Enrollment', entityId: doc._id, after: { student: student.studentId, course: course.code } });
  return Enrollment.findById(doc._id).populate(ENROLL_POPULATE);
}

async function drop(req, id) {
  const e = await Enrollment.findById(id);
  if (!e) throw AppError.notFound('Enrollment not found');
  const scope = await studentScope(req.user);
  if (!(await Student.exists(scoped({ _id: e.student }, scope)))) throw AppError.notFound('Enrollment not found');
  if (e.status !== 'registered') throw AppError.businessRule(`Enrollment is already ${e.status}`);
  e.status = 'dropped'; e.droppedAt = new Date();
  await e.save();
  await audit.record(req, { action: 'enrollment.drop', entityType: 'Enrollment', entityId: id });
  return Enrollment.findById(id).populate(ENROLL_POPULATE);
}

async function listEnrollments(req, query) {
  const { page, limit, skip } = parsePagination(query, { defaultSort: '-createdAt', allowedSort: ['createdAt'] });
  const scope = await studentScope(req.user);
  const allowed = await Student.find(scope).distinct('_id');
  const filter = { student: { $in: allowed } };
  if (query.student) filter.student = { $in: allowed.filter((a) => String(a) === query.student) };
  ['offering', 'semester', 'status'].forEach((f) => { if (query[f]) filter[f] = query[f]; });
  const [items, total] = await Promise.all([Enrollment.find(filter).populate(ENROLL_POPULATE).sort({ createdAt: -1 }).skip(skip).limit(limit), Enrollment.countDocuments(filter)]);
  return { items, meta: pageMeta(page, limit, total) };
}

// ---- Class groups ----
const CLASS_POPULATE = [{ path: 'program', select: 'name code' }, { path: 'academicYear', select: 'label' }, { path: 'advisor', select: 'fullName' }];

async function createClass(req, data) {
  if (!(await Program.exists({ _id: data.program, active: true }))) throw AppError.badRequest('Validation failed', [{ field: 'program', message: 'Program not found or inactive' }]);
  const doc = await SchoolClass.create(data);
  await audit.record(req, { action: 'academic.class.create', entityType: 'SchoolClass', entityId: doc._id, after: doc });
  return SchoolClass.findById(doc._id).populate(CLASS_POPULATE);
}

async function listClasses(query) {
  const { page, limit, skip } = parsePagination(query, { defaultSort: 'name', allowedSort: ['name'] });
  const filter = {};
  ['program', 'academicYear', 'classYear'].forEach((f) => { if (query[f]) filter[f] = query[f]; });
  const [items, total] = await Promise.all([SchoolClass.find(filter).populate(CLASS_POPULATE).sort({ name: 1 }).skip(skip).limit(limit), SchoolClass.countDocuments(filter)]);
  return { items: items.map((c) => ({ ...c.toObject(), studentCount: c.students.length })), meta: pageMeta(page, limit, total) };
}

async function getClass(id) {
  const c = await SchoolClass.findById(id).populate(CLASS_POPULATE).populate('students', 'studentId fullName status');
  if (!c) throw AppError.notFound('Class not found');
  return c;
}

async function setClassStudents(req, id, { add = [], remove = [] }) {
  const cls = await SchoolClass.findById(id);
  if (!cls) throw AppError.notFound('Class not found');
  if (add.length) {
    const students = await Student.find({ _id: { $in: add } });
    if (students.length !== new Set(add).size) throw AppError.badRequest('Validation failed', [{ field: 'add', message: 'Unknown student' }]);
    const bad = students.filter((s) => String(s.program) !== String(cls.program) || s.classYear !== cls.classYear || !['Admitted', 'Active'].includes(s.status));
    if (bad.length) throw AppError.businessRule('Students must be Admitted/Active and belong to the same program and class year as the class', bad.map((s) => ({ field: 'add', message: s.studentId })));
  }
  const set = new Set(cls.students.map(String));
  add.forEach((a) => set.add(String(a)));
  remove.forEach((r) => set.delete(String(r)));
  cls.students = [...set];
  await cls.save();
  await audit.record(req, { action: 'academic.class.students', entityType: 'SchoolClass', entityId: id, after: { added: add.length, removed: remove.length } });
  return getClass(id);
}

module.exports = { create, update, list, enroll, drop, listEnrollments, createClass, listClasses, getClass, setClassStudents, OFFERING_POPULATE };
