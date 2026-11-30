import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import App from '../App';
import { AuthProvider } from '../context/AuthContext';
import { ToastProvider } from '../context/ToastContext';
import { authService } from '../services/authService';
import { suspensionService, alumniService } from '../services/phase6Service';

vi.mock('../services/phase7Service', () => ({
  notificationService: { unread: vi.fn().mockResolvedValue({ data: { unread: 2 } }), list: vi.fn().mockResolvedValue({ data: [], meta: { unread: 2 } }), read: vi.fn(), readAll: vi.fn() },
  reportService: { catalog: vi.fn().mockResolvedValue({ data: [{ key: 'students-by-status', title: 'Students by status', group: 'Students', columns: [] }] }), run: vi.fn().mockResolvedValue({ data: { key: 'students-by-status', title: 'Students by status', columns: [{ key: 'status', label: 'Status' }, { key: 'count', label: 'Students', type: 'number' }], rows: [{ status: 'Active', count: 4 }], totals: { count: 4 }, generatedAt: '2030-01-01T00:00:00Z' } }), file: vi.fn() },
}));
vi.mock('../services/authService', () => ({ authService: { restore: vi.fn(), login: vi.fn(), logout: vi.fn(), changePassword: vi.fn() } }));
vi.mock('../services/universityService', () => ({
  dashboardService: { summary: vi.fn().mockResolvedValue({ data: { workflows: { pendingSuspensions: 3, pendingDropouts: 0, pendingTransfers: 2, pendingGraduations: 1, overdueReturns: 4, alumni: 9 }, upcomingEvents: [{ _id: 'e1', title: 'Orientation Day', startAt: '2030-01-01T09:00:00Z', venue: 'Hall A' }] } }) },
  studentService: { list: vi.fn().mockResolvedValue({ data: [], meta: { total: 0, page: 1, limit: 10, totalPages: 1 } }) },
  academicService: { list: vi.fn().mockResolvedValue({ data: [], meta: { total: 0, page: 1, limit: 100, totalPages: 1 } }) },
  lookupService: { list: vi.fn().mockResolvedValue({ data: [] }) },
}));
vi.mock('../services/adminService', () => ({
  userService: { list: vi.fn() }, roleService: { list: vi.fn() }, auditService: { list: vi.fn() },
}));
vi.mock('../services/phase6Service', async (orig) => {
  const m = await orig();
  return { ...m,
    suspensionService: { ...m.suspensionService, list: vi.fn(), get: vi.fn(), approve: vi.fn(), reject: vi.fn(), cancel: vi.fn() },
    resumptionService: { list: vi.fn().mockResolvedValue({ data: [], meta: { total: 0, page: 1, limit: 10, totalPages: 1 } }) },
    alumniService: { ...m.alumniService, verify: vi.fn() },
  };
});

const user = (permissions) => ({ id: '1', username: 'u', fullName: 'Reg Istrar', role: { key: 'registrar', name: 'Registrar' }, permissions, mustChangePassword: false });
const renderAt = (path) => render(<MemoryRouter initialEntries={[path]}><ToastProvider><AuthProvider><App /></AuthProvider></ToastProvider></MemoryRouter>);
beforeEach(() => vi.clearAllMocks());

describe('Phase 6 screens', () => {
  it('dashboard shows workflow counts and upcoming events from the API', async () => {
    authService.restore.mockResolvedValue(user(['dashboard.view', 'suspension.manage']));
    renderAt('/');
    expect(await screen.findByText('Overdue returns')).toBeInTheDocument();
    expect(screen.getByText('Orientation Day')).toBeInTheDocument();
    expect(screen.getByText('9')).toBeInTheDocument();
  });

  it('suspensions page lists cases and the server decides which action is offered', async () => {
    authService.restore.mockResolvedValue(user(['dashboard.view', 'suspension.manage', 'suspension.approve']));
    suspensionService.list.mockResolvedValue({ data: [{ _id: 's1', kind: 'suspension', status: 'in_review', student: { fullName: 'Amina Test', studentId: 'SOS-1' }, startDate: '2030-01-01', expectedReturnDate: '2030-06-01', reason: { category: 'health' }, steps: ['dean', 'registrar'], approvals: [], nextAction: { step: 'dean', canAct: false } }], meta: { total: 1, page: 1, limit: 10, totalPages: 1 } });
    renderAt('/suspensions');
    expect((await screen.findAllByText('Amina Test')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /^approve$/i })).not.toBeInTheDocument();
  });

  it('users without the permission cannot open graduation', async () => {
    authService.restore.mockResolvedValue(user(['dashboard.view']));
    renderAt('/graduation');
    await waitFor(() => expect(screen.queryByRole('heading', { name: /graduation/i })).not.toBeInTheDocument());
  });

  it('public certificate verification works without signing in and shows only safe fields', async () => {
    authService.restore.mockRejectedValue(new Error('no session'));
    alumniService.verify.mockResolvedValue({ data: { valid: true, studentName: 'Amina Test', degree: 'BSc', program: 'Computer Science', graduationDate: '2030-07-01', number: 'DEG-2030-0001' } });
    renderAt('/verify/certificate/ABC123');
    expect(await screen.findByText('Genuine certificate')).toBeInTheDocument();
    expect(screen.getByText('DEG-2030-0001')).toBeInTheDocument();
  });

  it('revoked certificates are not shown as genuine', async () => {
    authService.restore.mockRejectedValue(new Error('no session'));
    alumniService.verify.mockResolvedValue({ data: { valid: false, status: 'Revoked', message: 'This certificate was revoked.' } });
    renderAt('/verify/certificate/XYZ');
    expect(await screen.findByText('Revoked')).toBeInTheDocument();
    expect(screen.queryByText('Genuine certificate')).not.toBeInTheDocument();
  });
});
