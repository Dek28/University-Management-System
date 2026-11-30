const Student = require('../models/Student');
const { Faculty, Department, Program, Course } = require('../models/academic');
const { Staff, CourseOffering } = require('../models/operations');
const { studentScope, scoped } = require('./scope.service');
const { hasPermission } = require('./permission.service');
const { getSetting } = require('./settings.helper');

/**
 * Every figure is calculated from the database and limited to what the user may see:
 * a section is only returned when the role holds the matching permission, and student numbers
 * respect the same data scope as the student list (faculty/department/assigned/self).
 * Finance, examination and event figures are added by their modules in later phases.
 */
async function summary(req) {
  const can = (k) => hasPermission(req.permissions, k);
  const out = {};

  if (can('student.record.view')) {
    const scope = await studentScope(req.user);
    const days = await getSetting('dashboard.newAdmissionDays', 30);
    const since = new Date(Date.now() - days * 86400000);
    const [byStatus, newlyAdmitted, byYearSex, byFaculty] = await Promise.all([
      Student.aggregate([{ $match: scope }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
      Student.countDocuments(scoped({ 'admission.enrollmentDate': { $gte: since } }, scope)),
      Student.aggregate([{ $match: scope }, { $group: { _id: { classYear: '$classYear', sex: '$sex' }, n: { $sum: 1 } } }]),
      Student.aggregate([{ $match: scope }, { $group: { _id: '$faculty', n: { $sum: 1 } } }, { $lookup: { from: 'faculties', localField: '_id', foreignField: '_id', as: 'f' } }, { $project: { name: { $arrayElemAt: ['$f.name', 0] }, n: 1 } }]),
    ]);
    const status = Object.fromEntries(['Applicant', 'Admitted', 'Active', 'Suspended', 'Graduated', 'Transferred', 'DroppedOut'].map((s) => [s, 0]));
    byStatus.forEach((b) => { status[b._id] = b.n; });
    const classYears = [...new Set(byYearSex.map((x) => x._id.classYear))];
    out.students = {
      total: Object.values(status).reduce((a, b) => a + b, 0), byStatus: status, newlyAdmitted, newAdmissionDays: days,
      byClassYearAndSex: classYears.map((cy) => ({ classYear: cy, Male: byYearSex.find((x) => x._id.classYear === cy && x._id.sex === 'Male')?.n || 0, Female: byYearSex.find((x) => x._id.classYear === cy && x._id.sex === 'Female')?.n || 0 })),
      byFaculty: byFaculty.map((f) => ({ name: f.name || 'Unknown', count: f.n })),
    };
  }
  if (can('staff.record.view')) {
    const [total, lecturers] = await Promise.all([Staff.countDocuments({ 'employment.status': 'active' }), Staff.countDocuments({ 'employment.status': 'active', type: 'lecturer' })]);
    out.staff = { total, lecturers, administrative: total - lecturers };
  }
  if (can('academic.structure.view')) {
    const [faculties, departments, programs, courses, offerings] = await Promise.all([
      Faculty.countDocuments({ active: true }), Department.countDocuments({ active: true }), Program.countDocuments({ active: true }),
      Course.countDocuments({ active: true }), CourseOffering.countDocuments(),
    ]);
    out.academic = { faculties, departments, programs, courses, offerings };
  }
  if (can('suspension.manage') || can('suspension.approve') || can('workflow.recommend') || can('dropout.manage') || can('transfer.apply') || can('graduation.assess')) {
    const { StudySuspension, StudentDropout, StudentTransfer, GraduationRecord, Alumni } = require('../models/lifecycle');
    const open = { $in: ['submitted', 'in_review'] };
    const [suspensions, dropouts, transfers, graduation, overdue, alumni] = await Promise.all([
      StudySuspension.countDocuments({ status: open }), StudentDropout.countDocuments({ status: open }), StudentTransfer.countDocuments({ status: open }),
      GraduationRecord.countDocuments({ status: open }), StudySuspension.countDocuments({ kind: 'suspension', status: 'active', expectedReturnDate: { $lt: new Date() } }), Alumni.countDocuments(),
    ]);
    out.workflows = { pendingSuspensions: suspensions, pendingDropouts: dropouts, pendingTransfers: transfers, pendingGraduations: graduation, overdueReturns: overdue, alumni };
  }
  if (can('event.view')) out.upcomingEvents = await require('./event.service').upcoming(5);
  return out;
}

module.exports = { summary };
