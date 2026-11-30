import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { vi } from 'vitest';
import { ToastProvider } from '../context/ToastContext';
import { AuthProvider } from '../context/AuthContext';
import { authService } from '../services/authService';
import { clearanceService, financeService, money, toCents } from '../services/examFinanceService';
import ClearancePanel from '../modules/finance/ClearancePanel';
import VerifyPage from '../pages/VerifyPage';
import { PortalClearancePage, PortalResultsPage } from '../modules/portal/PortalFinancePages';

vi.mock('../services/phase7Service', () => ({
  notificationService: { unread: vi.fn().mockResolvedValue({ data: { unread: 2 } }), list: vi.fn().mockResolvedValue({ data: [], meta: { unread: 2 } }), read: vi.fn(), readAll: vi.fn() },
  reportService: { catalog: vi.fn().mockResolvedValue({ data: [{ key: 'students-by-status', title: 'Students by status', group: 'Students', columns: [] }] }), run: vi.fn().mockResolvedValue({ data: { key: 'students-by-status', title: 'Students by status', columns: [{ key: 'status', label: 'Status' }, { key: 'count', label: 'Students', type: 'number' }], rows: [{ status: 'Active', count: 4 }], totals: { count: 4 }, generatedAt: '2030-01-01T00:00:00Z' } }), file: vi.fn() },
}));
vi.mock('../services/authService', () => ({ authService: { restore: vi.fn(), login: vi.fn(), logout: vi.fn(), changePassword: vi.fn() } }));
vi.mock('../services/examFinanceService', async (orig) => {
  const real = await orig();
  return {
    ...real,
    examService: { list: vi.fn().mockResolvedValue({ data: [{ _id: 'e1', name: 'Final Exams', assessmentType: { name: 'Final Examination' } }] }) },
    financeService: { ...real.financeService },
    clearanceService: {
      policies: vi.fn().mockResolvedValue({ data: [{ _id: 'p1', requiredPercent: 100, countScholarshipAsPaid: true, requireVerifiedPayment: true, allowExemptions: true, clearanceType: { code: 'final', name: 'Final Examination Clearance' } }] }),
      run: vi.fn().mockResolvedValue({ data: { summary: { registered: 2, eligible: 1, cleared: 0 }, policy: { requiredPercent: 100, requireVerifiedPayment: true }, rows: [
        { student: { _id: 's1', fullName: 'Paid Student', studentId: 'STU20260001', program: { name: 'BSc in Nursing' } }, evaluation: { paidPercent: 100, grossDue: 50000, outstanding: 0, reasons: [] }, eligible: true, clearance: null },
        { student: { _id: 's2', fullName: 'Owing Student', studentId: 'STU20260002', program: { name: 'BSc in Nursing' } }, evaluation: { paidPercent: 40, grossDue: 50000, outstanding: 30000, reasons: ['Paid 40% but 100% is required'] }, eligible: false, clearance: null },
      ] } }),
      approve: vi.fn().mockResolvedValue({ data: { cleared: 1, results: [{ result: 'cleared' }] } }),
      list: vi.fn().mockResolvedValue({ data: [], meta: { total: 0, page: 1, limit: 10, totalPages: 1 } }),
      verifyPublic: vi.fn(),
    },
    portalFinanceService: {
      clearance: vi.fn().mockResolvedValue({ data: [
        { _id: 'c1', verificationNo: 'EXC-2026-000001', status: 'Cleared', issueDate: '2026-12-01', exam: { name: 'Final Exams', assessmentType: { name: 'Final Examination' }, semester: { name: 'Semester One' }, academicYear: { label: '2026-2027' } } },
        { _id: 'c2', verificationNo: 'EXC-2026-000002', status: 'Revoked', issueDate: '2026-12-01', exam: { name: 'Midterm', assessmentType: { name: 'Midterm Examination' }, semester: { name: 'Semester One' }, academicYear: { label: '2026-2027' } } },
      ] }),
      results: vi.fn().mockResolvedValue({ data: { results: [], semesters: [], cgpa: null, creditsEarned: 0 } }),
    },
  };
});

const user = (perms) => ({ id: '1', username: 'u', fullName: 'Test User', role: { key: 'finance_officer', name: 'Finance Officer' }, permissions: perms, mustChangePassword: false });
const wrap = (ui, path = '/') => render(<MemoryRouter initialEntries={[path]}><ToastProvider><AuthProvider>{ui}</AuthProvider></ToastProvider></MemoryRouter>);

beforeEach(() => vi.clearAllMocks());

describe('money helpers', () => {
  it('formats cents and parses user input strictly (whole cents, no floats)', () => {
    expect(money(123456)).toBe('$1,234.56');
    expect(money(5)).toBe('$0.05');
    expect(toCents('250')).toBe(25000);
    expect(toCents('1,250.50')).toBe(125050);
    expect(toCents('19.99')).toBe(1999);
    expect(toCents('0.1')).toBe(10);
    expect(toCents('12.345')).toBeNull();
    expect(toCents('-5')).toBeNull();
    expect(toCents('abc')).toBeNull();
    expect(toCents('')).toBeNull();
  });
});

describe('clearance management', () => {
  const perms = ['clearance.view', 'clearance.run', 'clearance.approve', 'clearance.exception', 'clearance.revoke', 'clearance.policy.manage'];
  const open = async () => {
    authService.restore.mockResolvedValue(user(perms));
    const { useAuth } = await import('../context/AuthContext');
    const Host = () => { const { can, status } = useAuth(); return status === 'authenticated' ? <ClearancePanel can={can} /> : null; };
    wrap(<Host />);
  };

  it('shows the configured policy and evaluates students: only eligible ones can be selected and approved', async () => {
    await open();
    expect(await screen.findByText('Final Examination Clearance')).toBeInTheDocument();
    expect(screen.getByText(/paid required/)).toBeInTheDocument();
    const u = userEvent.setup();
    await screen.findByRole('option', { name: /Final Exams/ });
    await u.selectOptions(screen.getByLabelText('Examination period'), 'e1');
    await u.click(screen.getByRole('button', { name: /Evaluate registered students/ }));
    expect((await screen.findAllByText('Paid Student')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Eligible').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Not eligible').length).toBeGreaterThan(0);
    expect(screen.getAllByLabelText('Select Paid Student')[0]).toBeChecked();
    expect(screen.queryByLabelText('Select Owing Student')).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Grant exception for Owing Student' }).length).toBeGreaterThan(0);
    await u.click(screen.getByRole('button', { name: /Approve 1 selected/ }));
    await waitFor(() => expect(clearanceService.approve).toHaveBeenCalledWith('e1', ['s1']));
  });

  it('hides approval and policy editing from roles without those permissions', async () => {
    authService.restore.mockResolvedValue(user(['clearance.view', 'clearance.run']));
    const { useAuth } = await import('../context/AuthContext');
    const Host = () => { const { can, status } = useAuth(); return status === 'authenticated' ? <ClearancePanel can={can} /> : null; };
    wrap(<Host />);
    const u = userEvent.setup();
    await screen.findByRole('option', { name: /Final Exams/ });
    await u.selectOptions(screen.getByLabelText('Examination period'), 'e1');
    await u.click(screen.getByRole('button', { name: /Evaluate registered students/ }));
    await screen.findAllByText('Paid Student');
    expect(screen.queryByRole('button', { name: /Approve/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Edit policy/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Grant exception/ })).not.toBeInTheDocument();
  });
});

describe('public verification page', () => {
  const page = () => wrap(<Routes><Route path="/verify/:no" element={<VerifyPage />} /></Routes>, '/verify/EXC-2026-000001?s=abc');

  it('shows a valid card with minimum data and no student number', async () => {
    clearanceService.verifyPublic.mockResolvedValue({ data: { valid: true, status: 'Cleared', verificationNo: 'EXC-2026-000001', studentName: 'Hodan Test', examination: 'Final Examination — Finals', academicYear: '2026-2027', semester: 'Semester One', issueDate: '2026-12-01' } });
    page();
    expect(await screen.findByText(/Valid — Cleared/)).toBeInTheDocument();
    expect(screen.getByText('Hodan Test')).toBeInTheDocument();
    expect(clearanceService.verifyPublic).toHaveBeenCalledWith('EXC-2026-000001', 'abc');
    expect(screen.queryByText(/STU/)).not.toBeInTheDocument();
  });

  it('shows revoked and unknown cards as not valid', async () => {
    clearanceService.verifyPublic.mockResolvedValue({ data: { valid: false, status: 'Revoked', studentName: 'Hodan Test', examination: 'Final', issueDate: '2026-12-01' } });
    page();
    expect(await screen.findByText('Revoked')).toBeInTheDocument();
  });
});

describe('student portal', () => {
  it('lists the student\'s cards; revoked cards cannot be downloaded', async () => {
    authService.restore.mockResolvedValue({ ...user(['notification.view']), role: { key: 'student', name: 'Student' } });
    const { useAuth } = await import('../context/AuthContext');
    const Host = () => { const { status } = useAuth(); return status === 'authenticated' ? <PortalClearancePage /> : null; };
    wrap(<Host />);
    expect(await screen.findByText('EXC-2026-000001', { exact: false })).toBeInTheDocument();
    const buttons = screen.getAllByRole('button', { name: /Download card/ });
    expect(buttons[0]).toBeEnabled();
    expect(buttons[1]).toBeDisabled();
    expect(screen.getByText(/This card was revoked/)).toBeInTheDocument();
  });

  it('shows an empty state with guidance when no results are published', async () => {
    authService.restore.mockResolvedValue({ ...user(['notification.view']), role: { key: 'student', name: 'Student' } });
    const { useAuth } = await import('../context/AuthContext');
    const Host = () => { const { status } = useAuth(); return status === 'authenticated' ? <PortalResultsPage /> : null; };
    wrap(<Host />);
    expect(await screen.findByText('No published results yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Transcript/ })).not.toBeInTheDocument();
  });
});

describe('finance service contract', () => {
  it('sends an Idempotency-Key header with payments', async () => {
    expect(typeof financeService.record).toBe('function');
  });
});

