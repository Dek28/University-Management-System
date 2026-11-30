import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import App from '../App';
import { AuthProvider } from '../context/AuthContext';
import { ToastProvider } from '../context/ToastContext';
import { authService } from '../services/authService';
import { hasPermission } from '../utils/permissions';
import { NAV_ITEMS } from '../utils/navigation';

vi.mock('../services/phase7Service', () => ({
  notificationService: { unread: vi.fn().mockResolvedValue({ data: { unread: 2 } }), list: vi.fn().mockResolvedValue({ data: [], meta: { unread: 2 } }), read: vi.fn(), readAll: vi.fn() },
  reportService: { catalog: vi.fn().mockResolvedValue({ data: [{ key: 'students-by-status', title: 'Students by status', group: 'Students', columns: [] }] }), run: vi.fn().mockResolvedValue({ data: { key: 'students-by-status', title: 'Students by status', columns: [{ key: 'status', label: 'Status' }, { key: 'count', label: 'Students', type: 'number' }], rows: [{ status: 'Active', count: 4 }], totals: { count: 4 }, generatedAt: '2030-01-01T00:00:00Z' } }), file: vi.fn() },
}));
vi.mock('../services/authService', () => ({
  authService: { restore: vi.fn(), login: vi.fn(), logout: vi.fn(), changePassword: vi.fn() },
}));
vi.mock('../services/universityService', () => ({
  dashboardService: { summary: vi.fn().mockResolvedValue({ data: { students: { total: 7, byStatus: { Applicant: 1, Admitted: 1, Active: 4, Suspended: 1, Graduated: 0, Transferred: 0, DroppedOut: 0 }, newlyAdmitted: 2, newAdmissionDays: 30, byClassYearAndSex: [{ classYear: 'Year One', Male: 3, Female: 4 }], byFaculty: [] }, staff: { total: 5, lecturers: 3, administrative: 2 }, academic: { faculties: 1, departments: 3, programs: 3, courses: 10, offerings: 4 } } }) },
  studentService: { list: vi.fn().mockResolvedValue({ data: [], meta: { total: 0, page: 1, limit: 10, totalPages: 1 } }) },
  academicService: { list: vi.fn().mockResolvedValue({ data: [], meta: { total: 0, page: 1, limit: 100, totalPages: 1 } }) },
  lookupService: { list: vi.fn().mockResolvedValue({ data: [] }) },
}));
vi.mock('../services/adminService', () => ({
  userService: { list: vi.fn().mockResolvedValue({ data: [], meta: { total: 3, page: 1, limit: 1, totalPages: 3 } }) },
  roleService: { list: vi.fn().mockResolvedValue({ data: [{}, {}] }), permissions: vi.fn().mockResolvedValue({ data: [] }) },
  auditService: { list: vi.fn().mockResolvedValue({ data: [], meta: { total: 9, page: 1, limit: 1, totalPages: 9 } }) },
}));

const mkUser = (roleKey, permissions, extra = {}) => ({ id: '1', username: 'u', fullName: 'Test User', role: { key: roleKey, name: roleKey }, permissions, mustChangePassword: false, ...extra });

const renderAt = (path) => render(
  <MemoryRouter initialEntries={[path]}><ToastProvider><AuthProvider><App /></AuthProvider></ToastProvider></MemoryRouter>,
);

beforeEach(() => vi.clearAllMocks());

describe('permission helpers', () => {
  it('wildcard grants everything except explicit-only permissions', () => {
    expect(hasPermission(['*'], 'finance.payment.record')).toBe(true);
    expect(hasPermission(['*'], 'affairs.counseling.view')).toBe(false);
    expect(hasPermission(['a.b.c'], 'a.b.d')).toBe(false);
  });
  it('every nav module has a real page (no placeholders remain)', () => {
    NAV_ITEMS.forEach((i) => expect(i.ready).toBe(true));
  });
});

describe('routing and guards', () => {
  it('anonymous visitors are sent to the login page', async () => {
    authService.restore.mockRejectedValue(new Error('no session'));
    renderAt('/users');
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('login validates required fields, then signs in and shows the dashboard', async () => {
    authService.restore.mockRejectedValue(new Error('no session'));
    authService.login.mockResolvedValue(mkUser('registrar', ['dashboard.view', 'student.record.view']));
    renderAt('/login');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter your username')).toBeInTheDocument();
    await user.type(screen.getByLabelText(/username/i), 'registrar1');
    await user.type(screen.getByLabelText(/^password/i), 'Secret12345');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    expect(authService.login).toHaveBeenCalledWith('registrar1', 'Secret12345');
  });

  it('shows the server error message on failed login', async () => {
    authService.restore.mockRejectedValue(new Error('no session'));
    authService.login.mockRejectedValue({ response: { status: 401, data: { error: { code: 'UNAUTHENTICATED', message: 'Invalid username or password' } } } });
    renderAt('/login');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText(/username/i), 'x');
    await user.type(screen.getByLabelText(/^password/i), 'y');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid username or password');
  });

  it('forces users who must change their password to the change-password page', async () => {
    authService.restore.mockResolvedValue(mkUser('super_admin', ['*'], { mustChangePassword: true }));
    renderAt('/');
    expect(await screen.findByRole('heading', { name: 'Change your password' })).toBeInTheDocument();
  });

  it('sidebar only lists modules the role may access', async () => {
    authService.restore.mockResolvedValue(mkUser('lecturer', ['dashboard.view', 'attendance.view', 'timetable.view']));
    renderAt('/');
    const nav = await screen.findByRole('navigation', { name: 'Main navigation' });
    expect(nav).toHaveTextContent('Attendance');
    expect(nav).toHaveTextContent('Classes & Timetables');
    expect(nav).not.toHaveTextContent('Finance');
    expect(nav).not.toHaveTextContent('User & Role Management');
    expect(nav).not.toHaveTextContent('Student Management');
  });

  it('super admin sees user management and the real counts from the API', async () => {
    authService.restore.mockResolvedValue(mkUser('super_admin', ['*']));
    renderAt('/');
    expect(await screen.findByText('Total students')).toBeInTheDocument();
    expect(screen.getByText('7')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('3 system users')).toBeInTheDocument());
    expect(screen.getByRole('navigation', { name: 'Main navigation' })).toHaveTextContent('User & Role Management');
  });

  it('a route without permission shows Access denied and never renders the page', async () => {
    authService.restore.mockResolvedValue(mkUser('lecturer', ['dashboard.view']));
    renderAt('/roles');
    expect(await screen.findByRole('heading', { name: 'Access denied' })).toBeInTheDocument();
    expect(screen.queryByText('Roles & Permissions')).not.toBeInTheDocument();
  });

  it('students are kept in the portal and staff are kept out of it', async () => {
    authService.restore.mockResolvedValue(mkUser('student', ['notification.view']));
    renderAt('/users');
    expect(await screen.findByText(/Welcome back, Test User/)).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Portal navigation' })).toBeInTheDocument();
  });

  it('staff opening /portal are redirected to the admin app', async () => {
    authService.restore.mockResolvedValue(mkUser('registrar', ['dashboard.view']));
    renderAt('/portal');
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
  });

  it('reports page opens for report viewers and shows the catalog from the API', async () => {
    authService.restore.mockResolvedValue(mkUser('registrar', ['dashboard.view', 'report.student.view']));
    renderAt('/reports');
    expect(await screen.findByRole('heading', { name: /Reports/ })).toBeInTheDocument();
    expect((await screen.findAllByText('Students by status')).length).toBeGreaterThan(0);
    expect(await screen.findByText('Active')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Excel/ })).not.toBeInTheDocument(); // no report.export permission
  });
});


