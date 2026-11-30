const mongoose = require('mongoose');
const Student = require('../models/Student');
const { CourseOffering, Enrollment, AttendanceSession, StudentAttendance } = require('../models/operations');
const AppError = require('../utilities/AppError');
const { parsePagination, pageMeta } = require('../utilities/helpers');
const { assertOfferingAccess, assignedOfferingIds, studentScope } = require('./scope.service');
const { getSetting } = require('./settings.helper');
const { hasPermission } = require('./permission.service');
const audit = require('./audit.service');

const dayStart = (d) => { const x = new Date(d); x.setUTCHours(0, 0, 0, 0); return x; };

/**
 * Attendance percentage: (Present + Late) / (Present + Late + Absent). Excused sessions are excluded from the
 * denominator. (Late weighting becomes configurable once the university confirms its policy.)
 */
function percentage(counts) {
  const attended = (counts.Present || 0) + (counts.Late || 0);
  const total = attended + (counts.Absent || 0);
  return total ? Math.round((attended / total) * 1000) / 10 : null;
}

async function createSession(req, { offering, date, slotLabel = '', topic }) {
  await assertOfferingAccess(req.user, offering);
  const off = await CourseOffering.findById(offering);
  if (!off) throw AppError.notFound('Course offering not found');
  const d = dayStart(date);
  if (d.getTime() > dayStart(new Date()).getTime()) throw AppError.businessRule('Attendance cannot be recorded for a future date');
  const existing = await AttendanceSession.findOne({ offering, date: d, slotLabel });
  if (existing) return existing;
  const s = await AttendanceSession.create({ offering, date: d, slotLabel, topic, takenBy: req.user._id });
  await audit.record(req, { action: 'attendance.session.create', entityType: 'AttendanceSession', entityId: s._id, after: { offering, date: d } });
  return s;
}

async function roster(req, sessionId) {
  const session = await AttendanceSession.findById(sessionId).populate({ path: 'offering', select: 'section course', populate: { path: 'course', select: 'code title' } });
  if (!session) throw AppError.notFound('Session not found');
  await assertOfferingAccess(req.user, session.offering._id);
  const enrolled = await Enrollment.find({ offering: session.offering._id, status: 'registered' }).populate('student', 'studentId fullName status');
  const records = await StudentAttendance.find({ session: sessionId });
  const byStudent = Object.fromEntries(records.map((r) => [String(r.student), r]));
  return {
    session,
    students: enrolled.filter((e) => e.student).map((e) => ({ student: e.student, status: byStudent[String(e.student._id)]?.status || null, note: byStudent[String(e.student._id)]?.note || '' }))
      .sort((a, b) => a.student.fullName.localeCompare(b.student.fullName)),
  };
}

async function saveRecords(req, sessionId, records) {
  const session = await AttendanceSession.findById(sessionId);
  if (!session) throw AppError.notFound('Session not found');
  await assertOfferingAccess(req.user, session.offering);

  const windowDays = await getSetting('attendance.editWindowDays', 7);
  const ageDays = (Date.now() - session.date.getTime()) / 86400000;
  if (ageDays > windowDays && !hasPermission(req.permissions, 'timetable.manage')) {
    throw AppError.businessRule(`Attendance can only be changed within ${windowDays} days. Ask the Academic Affairs office to amend it.`);
  }
  const enrolled = new Set((await Enrollment.find({ offering: session.offering, status: 'registered' }).distinct('student')).map(String));
  const outsiders = records.filter((r) => !enrolled.has(String(r.student)));
  if (outsiders.length) throw AppError.businessRule('Some students are not registered for this course', outsiders.map((o) => ({ field: 'student', message: String(o.student) })));

  await StudentAttendance.bulkWrite(records.map((r) => ({
    updateOne: {
      filter: { session: session._id, student: new mongoose.Types.ObjectId(String(r.student)) },
      update: { $set: { status: r.status, note: r.note, recordedBy: req.user._id, offering: session.offering, date: session.date } },
      upsert: true,
    },
  })));
  const tally = records.reduce((a, r) => ({ ...a, [r.status]: (a[r.status] || 0) + 1 }), {});
  await audit.record(req, { action: 'attendance.record', entityType: 'AttendanceSession', entityId: sessionId, after: tally });
  return roster(req, sessionId);
}

async function listSessions(req, query) {
  const { page, limit, skip } = parsePagination(query, { defaultSort: '-date', allowedSort: ['date'] });
  const filter = {};
  if (query.offering) filter.offering = query.offering;
  if (req.user.role.scopeType === 'assigned') {
    const mine = await assignedOfferingIds(req.user);
    filter.offering = { $in: query.offering ? mine.filter((i) => String(i) === query.offering) : mine };
  }
  if (query.from || query.to) filter.date = { ...(query.from && { $gte: dayStart(query.from) }), ...(query.to && { $lte: dayStart(query.to) }) };
  const [items, total] = await Promise.all([
    AttendanceSession.find(filter).populate({ path: 'offering', select: 'section course', populate: { path: 'course', select: 'code title' } }).sort({ date: -1 }).skip(skip).limit(limit),
    AttendanceSession.countDocuments(filter),
  ]);
  return { items, meta: pageMeta(page, limit, total) };
}

/** Per-student attendance summary for an offering (or for one student across offerings). */
async function summary(req, { offering, student }) {
  const match = {};
  if (offering) { await assertOfferingAccess(req.user, offering); match.offering = new mongoose.Types.ObjectId(offering); }
  const scope = await studentScope(req.user);
  const allowed = await Student.find(scope).distinct('_id');
  match.student = { $in: student ? allowed.filter((a) => String(a) === student) : allowed };
  const rows = await StudentAttendance.aggregate([
    { $match: match }, { $group: { _id: { student: '$student', offering: '$offering', status: '$status' }, n: { $sum: 1 } } },
  ]);
  const map = {};
  rows.forEach((r) => {
    const k = `${r._id.student}:${r._id.offering}`;
    map[k] ||= { student: r._id.student, offering: r._id.offering, counts: {} };
    map[k].counts[r._id.status] = r.n;
  });
  const out = Object.values(map).map((m) => ({ ...m, percentage: percentage(m.counts) }));
  const students = await Student.find({ _id: { $in: out.map((o) => o.student) } }).select('studentId fullName');
  const sMap = Object.fromEntries(students.map((s) => [String(s._id), s]));
  return out.map((o) => ({ ...o, student: sMap[String(o.student)] })).sort((a, b) => (a.student?.fullName || '').localeCompare(b.student?.fullName || ''));
}

module.exports = { createSession, roster, saveRecords, listSessions, summary, percentage };
