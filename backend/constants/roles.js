/**
 * Default role seeds (editable by Super Administrator in the UI).
 * Derived from documentation/USER_ROLES_AND_PERMISSIONS.md. Later phases extend these lists
 * as their permission keys come into use.
 */
const common = ['dashboard.view', 'notification.view'];

const ROLES = [
  { key: 'super_admin', name: 'Super Administrator', scopeType: 'global', permissions: ['*'] },
  {
    key: 'university_management', name: 'University Management', scopeType: 'global',
    permissions: [...common, 'student.record.view', 'academic.structure.view', 'staff.record.view', 'timetable.view',
      'attendance.view', 'exam.result.view', 'finance.invoice.view', 'finance.payment.view', 'finance.exemption.approve',
      'clearance.policy.manage', 'clearance.view', 'clearance.exception', 'event.view', 'alumni.view', 'transfer.approve',
      'suspension.approve', 'report.student.view', 'report.academic.view', 'report.financial.view',
      'report.institutional.view', 'report.export', 'audit.log.view', 'settings.view', 'auth.user.view', 'auth.role.view'],
  },
  {
    key: 'registrar', name: 'Registrar', scopeType: 'global',
    permissions: [...common, 'student.record.view', 'student.record.create', 'student.record.update', 'student.record.export',
      'student.status.change', 'student.admission.approve', 'student.import', 'student.document.view', 'student.document.manage', 'academic.structure.view',
      'enrollment.view', 'enrollment.register', 'staff.record.view', 'timetable.view', 'attendance.view',
      'exam.result.view', 'exam.result.publish', 'alumni.view', 'alumni.manage', 'transfer.apply', 'transfer.approve',
      'dropout.approve', 'suspension.manage', 'suspension.approve', 'graduation.assess', 'graduation.approve',
      'report.student.view', 'report.export', 'settings.view', 'settings.manage', 'event.view'],
  },
  {
    key: 'admissions_officer', name: 'Admissions Officer', scopeType: 'global',
    permissions: [...common, 'student.record.view', 'student.record.create', 'student.record.update',
      'student.admission.approve', 'student.import', 'student.document.view', 'student.document.manage',
      'academic.structure.view', 'transfer.apply', 'settings.view',
      'report.student.view'],
  },
  {
    key: 'academic_affairs_officer', name: 'Academic Affairs Officer', scopeType: 'global',
    permissions: [...common, 'student.record.view', 'academic.structure.view', 'academic.structure.manage',
      'enrollment.view', 'enrollment.register', 'staff.record.view', 'timetable.view', 'timetable.manage',
      'attendance.view', 'attendance.record', 'exam.result.view', 'exam.grading.configure', 'graduation.assess',
      'report.academic.view', 'report.export', 'event.view'],
  },
  {
    key: 'dean', name: 'Dean', scopeType: 'faculty',
    permissions: [...common, 'student.record.view', 'academic.structure.view', 'enrollment.view', 'staff.record.view',
      'timetable.view', 'attendance.view', 'exam.result.view', 'exam.result.approve', 'clearance.exception',
      'suspension.approve', 'transfer.approve', 'graduation.approve', 'workflow.recommend', 'dropout.approve', 'alumni.view', 'event.view',
      'report.student.view', 'report.academic.view', 'report.export'],
  },
  {
    key: 'head_of_department', name: 'Head of Department', scopeType: 'department',
    permissions: [...common, 'student.record.view', 'academic.structure.view', 'enrollment.view', 'staff.record.view',
      'timetable.view', 'timetable.manage', 'attendance.view', 'exam.result.view', 'exam.result.approve',
      'transfer.approve', 'event.view', 'report.student.view', 'report.academic.view', 'report.export'],
  },
  {
    key: 'examination_officer', name: 'Examination Officer', scopeType: 'global',
    permissions: [...common, 'student.record.view', 'academic.structure.view', 'enrollment.view', 'timetable.view',
      'attendance.view', 'exam.period.manage', 'exam.result.view', 'exam.result.approve', 'exam.result.publish',
      'exam.grading.configure', 'exam.admission.check', 'clearance.view', 'clearance.run', 'graduation.assess',
      'report.academic.view', 'report.export', 'event.view'],
  },
  {
    key: 'finance_officer', name: 'Finance Officer', scopeType: 'global',
    permissions: [...common, 'student.record.view', 'finance.fee.manage', 'finance.invoice.view', 'finance.invoice.create',
      'finance.payment.view', 'finance.payment.record', 'finance.payment.verify', 'finance.payment.reverse',
      'finance.scholarship.manage', 'finance.exemption.approve', 'clearance.policy.manage', 'clearance.view',
      'clearance.run', 'clearance.approve', 'clearance.exception', 'clearance.revoke', 'report.financial.view',
      'report.export', 'event.view'],
  },
  {
    key: 'student_affairs_officer', name: 'Student Affairs Officer', scopeType: 'global',
    permissions: [...common, 'student.record.view', 'affairs.case.view', 'affairs.case.manage', 'affairs.counseling.view', 'affairs.counseling.manage', 'event.view',
      'suspension.manage', 'dropout.manage', 'report.student.view', 'report.institutional.view', 'report.export'],
  },
  {
    key: 'event_manager', name: 'Event Manager', scopeType: 'global',
    permissions: [...common, 'event.view', 'event.manage', 'alumni.view', 'report.institutional.view'],
  },
  {
    key: 'lecturer', name: 'Lecturer', scopeType: 'assigned',
    permissions: [...common, 'student.record.view', 'academic.structure.view', 'enrollment.view', 'timetable.view',
      'attendance.view', 'attendance.record', 'exam.marks.enter', 'exam.result.view', 'exam.admission.check', 'event.view'],
  },
  { key: 'student', name: 'Student', scopeType: 'self', permissions: ['notification.view', 'event.view'] },
];

module.exports = { ROLES };

