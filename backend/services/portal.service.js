const Student = require('../models/Student');
const { Enrollment, StudentAttendance } = require('../models/operations');
const AppError = require('../utilities/AppError');
const lookups = require('./lookup.service');
const timetable = require('./timetable.service');
const { percentage } = require('./attendance.service');
const audit = require('./audit.service');

/**
 * Student Portal data. The student is ALWAYS taken from the authenticated user's link (user.studentId);
 * there is no id parameter, so a student can never request another student's records.
 */
function currentStudentId(req) {
  if (!req.user.studentId) throw AppError.forbidden('This account is not linked to a student record');
  return req.user.studentId;
}

async function me(req) {
  const s = await Student.findById(currentStudentId(req))
    .select('-searchKey -placements -createdBy -updatedBy -admission.verifiedBy -admission.verifiedByText')
    .populate([{ path: 'faculty', select: 'name' }, { path: 'department', select: 'name' }, { path: 'program', select: 'name' }, { path: 'degree', select: 'name' }, { path: 'academicYear', select: 'label' }, { path: 'semester', select: 'name' }, { path: 'university', select: 'name code' }]);
  if (!s) throw AppError.notFound('Student record not found');
  return s;
}

/** Students may change only how they can be reached. Everything else goes through the registry. */
async function updateContact(req, { phone, email, street, district }) {
  const s = await Student.findById(currentStudentId(req));
  const before = { phone: s.phone, email: s.email, address: s.address };
  if (district !== undefined) await lookups.assertValue('district', district, 'district');
  if (phone !== undefined) s.phone = phone;
  if (email !== undefined) s.email = email;
  if (street !== undefined) s.set('address.street', street);
  if (district !== undefined) s.set('address.district', district);
  await s.save();
  await audit.record(req, { action: 'portal.contact.update', entityType: 'Student', entityId: s._id, before, after: { phone: s.phone, email: s.email, address: s.address } });
  return me(req);
}

const courses = async (req) => Enrollment.find({ student: currentStudentId(req), status: 'registered' })
  .populate([{ path: 'course', select: 'code title creditHours' }, { path: 'semester', select: 'name' }, { path: 'offering', select: 'section lecturers', populate: { path: 'lecturers', select: 'fullName' } }]);

async function myTimetable(req) {
  const offerings = await Enrollment.find({ student: currentStudentId(req), status: 'registered' }).distinct('offering');
  return timetable.forOfferings(offerings);
}

async function attendance(req) {
  const id = currentStudentId(req);
  const rows = await StudentAttendance.aggregate([
    { $match: { student: id } }, { $group: { _id: { offering: '$offering', status: '$status' }, n: { $sum: 1 } } },
  ]);
  const by = {};
  rows.forEach((r) => { (by[String(r._id.offering)] ||= {})[r._id.status] = r.n; });
  const enrolls = await Enrollment.find({ student: id, status: 'registered' }).populate('course', 'code title');
  return enrolls.map((e) => ({ course: e.course, counts: by[String(e.offering)] || {}, percentage: percentage(by[String(e.offering)] || {}) }));
}

module.exports = { me, updateContact, courses, myTimetable, attendance };
