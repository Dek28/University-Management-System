import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import ProtectedRoute from './components/ProtectedRoute';
import AdminLayout from './layouts/AdminLayout';
import PortalLayout from './layouts/PortalLayout';
import LoginPage from './pages/LoginPage';
import ChangePasswordPage from './pages/ChangePasswordPage';
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
import PortalHomePage from './pages/PortalHomePage';
import { ForbiddenPage, NotFoundPage } from './pages/StatusPages';
import { Spinner } from './components/ui';
import { NAV_ITEMS } from './utils/navigation';

// Route-level code splitting: each module is downloaded only when first opened.
const named = (loader, name) => lazy(() => loader().then((m) => ({ default: m[name] })));
const UsersPage = lazy(() => import('./modules/users/UsersPage'));
const RolesPage = lazy(() => import('./modules/users/RolesPage'));
const AuditLogPage = lazy(() => import('./modules/users/AuditLogPage'));
const StudentsPage = lazy(() => import('./modules/students/StudentsPage'));
const StudentProfilePage = lazy(() => import('./modules/students/StudentProfilePage'));
const AdmissionPage = lazy(() => import('./modules/students/AdmissionPage'));
const AcademicPage = named(() => import('./modules/academic/AcademicPages'), 'AcademicPage');
const FacultiesPage = named(() => import('./modules/academic/AcademicPages'), 'FacultiesPage');
const StaffPage = lazy(() => import('./modules/staff/StaffPage'));
const TimetablePage = lazy(() => import('./modules/timetable/TimetablePage'));
const AttendancePage = lazy(() => import('./modules/attendance/AttendancePage'));
const SettingsPage = lazy(() => import('./modules/settings/SettingsPage'));
const ExamsPage = lazy(() => import('./modules/exams/ExamsPage'));
const FinancePage = lazy(() => import('./modules/finance/FinancePage'));
const SuspensionsPage = lazy(() => import('./modules/cases/SuspensionsPage'));
const DropoutsPage = lazy(() => import('./modules/cases/DropoutsPage'));
const TransfersPage = lazy(() => import('./modules/cases/TransfersPage'));
const GraduationPage = lazy(() => import('./modules/cases/GraduationPage'));
const AlumniPage = lazy(() => import('./modules/cases/AlumniPage'));
const AffairsPage = lazy(() => import('./modules/affairs/AffairsPage'));
const EventsPage = lazy(() => import('./modules/events/EventsPage'));
const ReportsPage = lazy(() => import('./modules/reports/ReportsPage'));
const NotificationsPage = lazy(() => import('./modules/notifications/NotificationsPage'));
const VerifyPage = lazy(() => import('./pages/VerifyPage'));
const VerifyIdCardPage = lazy(() => import('./pages/VerifyIdCardPage'));
const VerifyCertificatePage =lazy(() => import('./pages/VerifyCertificatePage'));
const PortalClearancePage = named(() => import('./modules/portal/PortalFinancePages'), 'PortalClearancePage');
const PortalExamsPage = named(() => import('./modules/portal/PortalFinancePages'), 'PortalExamsPage');
const PortalPaymentsPage = named(() => import('./modules/portal/PortalFinancePages'), 'PortalPaymentsPage');
const PortalResultsPage = named(() => import('./modules/portal/PortalFinancePages'), 'PortalResultsPage');
const PortalAttendancePage = named(() => import('./modules/portal/PortalPages'), 'PortalAttendancePage');
const PortalCoursesPage = named(() => import('./modules/portal/PortalPages'), 'PortalCoursesPage');
const PortalProfilePage = named(() => import('./modules/portal/PortalPages'), 'PortalProfilePage');
const PortalTimetablePage = named(() => import('./modules/portal/PortalPages'), 'PortalTimetablePage');
const PortalApplicationsPage = named(() => import('./modules/portal/PortalCasesPages'), 'PortalApplicationsPage');
const PortalEventsPage = named(() => import('./modules/portal/PortalCasesPages'), 'PortalEventsPage');
const PortalSupportPage = named(() => import('./modules/portal/PortalCasesPages'), 'PortalSupportPage');

const guard = (any, el) => <ProtectedRoute any={any}>{el}</ProtectedRoute>;
const any = (path) => NAV_ITEMS.find((i) => i.path === path).any;

export default function App() {
  return (
    <Suspense fallback={<Spinner />}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/verify/certificate/:code" element={<VerifyCertificatePage />} />
        <Route path="/verify/idcard/:no" element={<VerifyIdCardPage />} />
        <Route path="/verify/:no" element={<VerifyPage />} />
        <Route path="/change-password" element={<ProtectedRoute><ChangePasswordPage /></ProtectedRoute>} />

        <Route element={<ProtectedRoute area="admin"><AdminLayout /></ProtectedRoute>}>
          <Route index element={guard(['dashboard.view'], <DashboardPage />)} />
          <Route path="users" element={guard(['auth.user.view'], <UsersPage />)} />
          <Route path="roles" element={guard(['auth.role.view'], <RolesPage />)} />
          <Route path="audit-logs" element={guard(['audit.log.view'], <AuditLogPage />)} />
          <Route path="students" element={guard(any('/students'), <StudentsPage />)} />
          <Route path="students/:id" element={guard(any('/students'), <StudentProfilePage />)} />
          <Route path="admissions" element={guard(any('/admissions'), <AdmissionPage />)} />
          <Route path="faculties" element={guard(any('/faculties'), <FacultiesPage />)} />
          <Route path="academic" element={guard(any('/academic'), <AcademicPage />)} />
          <Route path="staff" element={guard(any('/staff'), <StaffPage />)} />
          <Route path="timetables" element={guard(any('/timetables'), <TimetablePage />)} />
          <Route path="attendance" element={guard(any('/attendance'), <AttendancePage />)} />
          <Route path="settings" element={guard(any('/settings'), <SettingsPage />)} />
          <Route path="exams" element={guard(any('/exams'), <ExamsPage />)} />
          <Route path="finance" element={guard(any('/finance'), <FinancePage />)} />
          <Route path="affairs" element={guard(any('/affairs'), <AffairsPage />)} />
          <Route path="events" element={guard(any('/events'), <EventsPage />)} />
          <Route path="alumni" element={guard(any('/alumni'), <AlumniPage />)} />
          <Route path="transfers" element={guard(any('/transfers'), <TransfersPage />)} />
          <Route path="dropouts" element={guard(any('/dropouts'), <DropoutsPage />)} />
          <Route path="suspensions" element={guard(any('/suspensions'), <SuspensionsPage />)} />
          <Route path="graduation" element={guard(any('/graduation'), <GraduationPage />)} />
          <Route path="reports" element={guard(any('/reports'), <ReportsPage />)} />
          <Route path="notifications" element={guard(any('/notifications'), <NotificationsPage />)} />
          <Route path="forbidden" element={<ForbiddenPage />} />
        </Route>

        <Route path="/portal" element={<ProtectedRoute area="portal"><PortalLayout /></ProtectedRoute>}>
          <Route index element={<PortalHomePage />} />
          <Route path="profile" element={<PortalProfilePage />} />
          <Route path="courses" element={<PortalCoursesPage />} />
          <Route path="timetable" element={<PortalTimetablePage />} />
          <Route path="attendance" element={<PortalAttendancePage />} />
          <Route path="exams" element={<PortalExamsPage />} />
          <Route path="results" element={<PortalResultsPage />} />
          <Route path="payments" element={<PortalPaymentsPage />} />
          <Route path="clearance" element={<PortalClearancePage />} />
          <Route path="applications" element={<PortalApplicationsPage />} />
          <Route path="events" element={<PortalEventsPage />} />
          <Route path="support" element={<PortalSupportPage />} />
        </Route>

        <Route path="/forbidden" element={<Navigate to="/" replace />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  );
}
