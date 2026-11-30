import {
  LayoutDashboard, Users, UserPlus, Building2, BookOpen, Briefcase, CalendarClock, ClipboardCheck, FileText,
  Wallet, HeartHandshake, CalendarDays, GraduationCap, ArrowLeftRight, UserMinus, PauseCircle, Award,
  BarChart3, Bell, ShieldCheck, Settings,
} from 'lucide-react';

/**
 * Single registry for admin navigation AND route guards.
 * `any` = user needs at least one of these permissions. `ready` = page implemented in the current phase.
 * `phase` is shown on not-yet-built modules so nothing pretends to work.
 */
export const NAV_ITEMS = [
  { path: '/', label: 'Dashboard', icon: LayoutDashboard, any: ['dashboard.view'], ready: true, end: true },
  { path: '/students', label: 'Student Management', icon: Users, any: ['student.record.view'], ready: true },
  { path: '/admissions', label: 'Admissions & Registration', icon: UserPlus, any: ['student.record.create'], ready: true },
  { path: '/faculties', label: 'Faculties & Departments', icon: Building2, any: ['academic.structure.view'], ready: true },
  { path: '/academic', label: 'Academic Management', icon: BookOpen, any: ['academic.structure.view', 'enrollment.view'], ready: true },
  { path: '/staff', label: 'Lecturer & Staff Management', icon: Briefcase, any: ['staff.record.view'], ready: true },
  { path: '/timetables', label: 'Classes & Timetables', icon: CalendarClock, any: ['timetable.view'], ready: true },
  { path: '/attendance', label: 'Attendance', icon: ClipboardCheck, any: ['attendance.view', 'attendance.record'], ready: true },
  { path: '/exams', label: 'Examinations & Results', icon: FileText, any: ['exam.period.manage', 'exam.marks.enter', 'exam.result.view'], ready: true },
  { path: '/finance', label: 'Finance & Clearance Cards', icon: Wallet, any: ['finance.invoice.view', 'finance.payment.view', 'clearance.view', 'clearance.run'], ready: true },
  { path: '/affairs', label: 'Student Affairs', icon: HeartHandshake, any: ['affairs.case.view', 'affairs.case.manage'], ready: true },
  { path: '/events', label: 'Events', icon: CalendarDays, any: ['event.view', 'event.manage'], ready: true },
  { path: '/alumni', label: 'Alumni', icon: GraduationCap, any: ['alumni.view'], ready: true },
  { path: '/transfers', label: 'Student Transfers', icon: ArrowLeftRight, any: ['transfer.apply', 'transfer.approve'], ready: true },
  { path: '/dropouts', label: 'Dropped-Out Students', icon: UserMinus, any: ['dropout.manage', 'dropout.approve'], ready: true },
  { path: '/suspensions', label: 'Suspended Students', icon: PauseCircle, any: ['suspension.manage', 'suspension.approve'], ready: true },
  { path: '/graduation', label: 'Graduation & Certification', icon: Award, any: ['graduation.assess', 'graduation.approve'], ready: true },
  { path: '/reports', label: 'Reports & Analytics', icon: BarChart3, any: ['report.student.view', 'report.academic.view', 'report.financial.view', 'report.institutional.view'], ready: true },
  { path: '/notifications', label: 'Notifications', icon: Bell, any: ['notification.view'], ready: true },
  {
    path: '/users', label: 'User & Role Management', icon: ShieldCheck, any: ['auth.user.view', 'auth.role.view', 'audit.log.view'], ready: true,
    children: [
      { path: '/users', label: 'Users', any: ['auth.user.view'] },
      { path: '/roles', label: 'Roles & Permissions', any: ['auth.role.view'] },
      { path: '/audit-logs', label: 'Audit Log', any: ['audit.log.view'] },
    ],
  },
  { path: '/settings', label: 'Settings', icon: Settings, any: ['settings.view'], ready: true },
];

/** Where the first visible child of a grouped item leads. */
export function resolveItemPath(item, permissions, check) {
  if (!item.children) return item.path;
  const child = item.children.find((c) => check(permissions, c.any));
  return child ? child.path : item.path;
}

export const PORTAL_ITEMS = [
  { path: '/portal', label: 'My Dashboard', end: true },
  { path: '/portal/profile', label: 'My Profile', ready: true },
  { path: '/portal/courses', label: 'My Courses', ready: true },
  { path: '/portal/timetable', label: 'My Timetable', ready: true },
  { path: '/portal/attendance', label: 'My Attendance', ready: true },
  { path: '/portal/exams', label: 'Exam Schedule', ready: true },
  { path: '/portal/results', label: 'My Results', ready: true },
  { path: '/portal/payments', label: 'My Payments', ready: true },
  { path: '/portal/clearance', label: 'Clearance Cards', ready: true },
  { path: '/portal/events', label: 'Events', ready: true },
  { path: '/portal/support', label: 'Support', ready: true },
];


