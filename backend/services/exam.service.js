const { Exam, ExamCourse, AssessmentType } = require('../models/exams');
const { AcademicYear, Semester } = require('../models/academic');
const { CourseOffering, Enrollment, Classroom, Staff } = require('../models/operations');
const AppError = require('../utilities/AppError');
const { parsePagination, pageMeta } = require('../utilities/helpers');
const audit = require('./audit.service');

const EXAM_POPULATE = [{ path: 'assessmentType', select: 'code name' }, { path: 'semester', select: 'name' }, { path: 'academicYear', select: 'label' }];
const NEXT = { draft: ['scheduled'], scheduled: ['ongoing', 'draft'], ongoing: ['closed'], closed: [] };

const listTypes = () => AssessmentType.find({ active: true }).sort({ name: 1 });

async function create(req, data) {
  const [type, year, semester] = await Promise.all([AssessmentType.findOne({ _id: data.assessmentType, active: true }), AcademicYear.findById(data.academicYear), Semester.findById(data.semester)]);
  const bad = [];
  if (!type) bad.push({ field: 'assessmentType', message: 'Unknown assessment type' });
  if (!year) bad.push({ field: 'academicYear', message: 'Academic year not found' });
  if (!semester) bad.push({ field: 'semester', message: 'Semester not found' });
  else if (year && String(semester.academicYear) !== String(year._id)) bad.push({ field: 'semester', message: 'Semester does not belong to the academic year' });
  if (bad.length) throw AppError.badRequest('Validation failed', bad);
  const exam = await Exam.create({ ...data, createdBy: req.user._id });
  await audit.record(req, { action: 'exam.period.create', entityType: 'Exam', entityId: exam._id, after: exam });
  return Exam.findById(exam._id).populate(EXAM_POPULATE);
}

async function list(query) {
  const { page, limit, skip } = parsePagination(query, { defaultSort: '-startDate', allowedSort: ['startDate'] });
  const filter = {};
  ['semester', 'assessmentType', 'status', 'academicYear'].forEach((f) => { if (query[f]) filter[f] = query[f]; });
  const [items, total] = await Promise.all([Exam.find(filter).populate(EXAM_POPULATE).sort({ startDate: -1 }).skip(skip).limit(limit), Exam.countDocuments(filter)]);
  return { items, meta: pageMeta(page, limit, total) };
}

async function get(id) {
  const e = await Exam.findById(id).populate(EXAM_POPULATE);
  if (!e) throw AppError.notFound('Examination period not found');
  return e;
}

async function update(req, id, data) {
  const e = await Exam.findById(id);
  if (!e) throw AppError.notFound('Examination period not found');
  if (e.status === 'closed') throw AppError.businessRule('A closed examination period cannot be changed');
  const before = e.toObject();
  e.set(data);
  await e.save();
  await audit.record(req, { action: 'exam.period.update', entityType: 'Exam', entityId: id, before: { name: before.name, startDate: before.startDate, endDate: before.endDate }, after: { name: e.name, startDate: e.startDate, endDate: e.endDate } });
  return get(id);
}

async function setStatus(req, id, status) {
  const e = await Exam.findById(id);
  if (!e) throw AppError.notFound('Examination period not found');
  if (!NEXT[e.status].includes(status)) throw AppError.conflict(`Cannot change from ${e.status} to ${status}`, 'INVALID_STATE');
  if (status === 'scheduled' && !(await ExamCourse.exists({ exam: id }))) throw AppError.businessRule('Add at least one course before scheduling the examination period');
  const from = e.status;
  e.status = status;
  await e.save();
  await audit.record(req, { action: 'exam.period.status', entityType: 'Exam', entityId: id, before: { status: from }, after: { status } });
  return get(id);
}

const COURSE_POPULATE = [{ path: 'offering', select: 'section course', populate: { path: 'course', select: 'code title' } }, { path: 'schedule.room', select: 'code building' }, { path: 'schedule.invigilators', select: 'fullName' }];

async function checkSchedule(examId, ecId, s) {
  if (!s) return;
  if (s.endMin <= s.startMin) throw AppError.badRequest('Validation failed', [{ field: 'schedule.endMin', message: 'End must be after start' }]);
  const exam = await Exam.findById(examId);
  if (s.date < exam.startDate || s.date > exam.endDate) throw AppError.businessRule('The exam date must fall within the examination period', [{ field: 'schedule.date', message: 'outside the period' }]);
  if (s.room) {
    if (!(await Classroom.exists({ _id: s.room, active: true }))) throw AppError.badRequest('Validation failed', [{ field: 'schedule.room', message: 'Room not found or inactive' }]);
    const clash = await ExamCourse.findOne({ _id: { $ne: ecId }, 'schedule.date': s.date, 'schedule.room': s.room, 'schedule.startMin': { $lt: s.endMin }, 'schedule.endMin': { $gt: s.startMin } }).populate('offering', 'course');
    if (clash) throw AppError.conflict('That room is already used for another examination at this time', 'SCHEDULE_CONFLICT', [{ field: 'schedule.room', message: 'room is booked' }]);
  }
  if (s.invigilators?.length && (await Staff.countDocuments({ _id: { $in: s.invigilators } })) !== new Set(s.invigilators.map(String)).size) {
    throw AppError.badRequest('Validation failed', [{ field: 'schedule.invigilators', message: 'Unknown staff member' }]);
  }
}

async function addCourse(req, examId, { offering, schedule }) {
  const exam = await Exam.findById(examId);
  if (!exam) throw AppError.notFound('Examination period not found');
  if (exam.status === 'closed') throw AppError.businessRule('A closed examination period cannot be changed');
  const off = await CourseOffering.findById(offering);
  if (!off) throw AppError.badRequest('Validation failed', [{ field: 'offering', message: 'Course offering not found' }]);
  if (String(off.semester) !== String(exam.semester)) throw AppError.businessRule('The course offering belongs to a different semester than this examination period');
  await checkSchedule(examId, null, schedule);
  const doc = await ExamCourse.create({ exam: examId, offering, schedule });
  await audit.record(req, { action: 'exam.course.add', entityType: 'Exam', entityId: examId, after: { offering } });
  return ExamCourse.findById(doc._id).populate(COURSE_POPULATE);
}

async function updateCourse(req, examId, ecId, schedule) {
  const ec = await ExamCourse.findOne({ _id: ecId, exam: examId });
  if (!ec) throw AppError.notFound('Exam course not found');
  await checkSchedule(examId, ecId, schedule);
  ec.schedule = schedule;
  await ec.save();
  await audit.record(req, { action: 'exam.course.schedule', entityType: 'ExamCourse', entityId: ecId, after: schedule });
  return ExamCourse.findById(ecId).populate(COURSE_POPULATE);
}

async function removeCourse(req, examId, ecId) {
  const ec = await ExamCourse.findOne({ _id: ecId, exam: examId });
  if (!ec) throw AppError.notFound('Exam course not found');
  await ec.deleteOne();
  await audit.record(req, { action: 'exam.course.remove', entityType: 'ExamCourse', entityId: ecId });
}

const listCourses = (examId) => ExamCourse.find({ exam: examId }).populate(COURSE_POPULATE).sort({ 'schedule.date': 1, 'schedule.startMin': 1 });

/** Student examination lists: who is registered for each exam course. */
async function studentLists(examId) {
  const courses = await listCourses(examId);
  const out = [];
  for (const c of courses) {
    const enrollments = await Enrollment.find({ offering: c.offering._id, status: { $in: ['registered', 'completed'] } }).populate('student', 'studentId fullName');
    out.push({ examCourse: c, students: enrollments.filter((e) => e.student).map((e) => e.student) });
  }
  return out;
}

/** Student portal: exam timetable for the student's registered courses (published periods only). */
async function scheduleForStudent(studentId) {
  const offerings = await Enrollment.find({ student: studentId, status: 'registered' }).distinct('offering');
  const exams = await Exam.find({ status: { $in: ['scheduled', 'ongoing'] } }).select('_id');
  return ExamCourse.find({ exam: { $in: exams.map((e) => e._id) }, offering: { $in: offerings } })
    .populate([{ path: 'exam', select: 'name startDate endDate', populate: { path: 'assessmentType', select: 'name' } }, ...COURSE_POPULATE]).sort({ 'schedule.date': 1 });
}

module.exports = { listTypes, create, list, get, update, setStatus, addCourse, updateCourse, removeCourse, listCourses, studentLists, scheduleForStudent };
