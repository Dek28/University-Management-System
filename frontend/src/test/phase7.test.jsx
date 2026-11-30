import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import NotificationBell from '../components/NotificationBell';
import { ReportTable, formatCell } from '../modules/reports/ReportsPage';
import { notificationService } from '../services/phase7Service';

vi.mock('../services/phase7Service', () => ({
  notificationService: { unread: vi.fn(), list: vi.fn(), read: vi.fn().mockResolvedValue({}), readAll: vi.fn().mockResolvedValue({}) },
  reportService: {},
}));

describe('NotificationBell', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    notificationService.unread.mockResolvedValue({ data: { unread: 3 } });
    notificationService.list.mockResolvedValue({ data: [{ _id: 'n1', title: 'Suspension awaiting your action', body: 'Amina Test: Dean recommendation needed.', createdAt: '2030-01-01T00:00:00Z', link: '/suspensions' }], meta: { unread: 3 } });
  });

  it('shows the unread count from the API and lists notices when opened', async () => {
    render(<MemoryRouter><NotificationBell allPath="/notifications" /></MemoryRouter>);
    expect(await screen.findByRole('button', { name: 'Notifications, 3 unread' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Notifications/ }));
    expect(await screen.findByText('Suspension awaiting your action')).toBeInTheDocument();
    expect(screen.getByText('See all notifications')).toBeInTheDocument();
  });

  it('marks everything as read and clears the badge', async () => {
    render(<MemoryRouter><NotificationBell /></MemoryRouter>);
    await userEvent.click(await screen.findByRole('button', { name: /Notifications, 3 unread/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Mark all as read' }));
    await waitFor(() => expect(notificationService.readAll).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole('button', { name: 'Notifications' })).toBeInTheDocument();
  });

  it('keeps working (no badge) when the API is unreachable', async () => {
    notificationService.unread.mockRejectedValue(new Error('offline'));
    render(<MemoryRouter><NotificationBell /></MemoryRouter>);
    expect(await screen.findByRole('button', { name: 'Notifications' })).toBeInTheDocument();
  });
});

describe('ReportTable', () => {
  const report = {
    columns: [{ key: 'faculty', label: 'Faculty' }, { key: 'invoiced', label: 'Invoiced', type: 'money' }, { key: 'rate', label: 'Rate', type: 'percent' }],
    rows: [{ faculty: 'Science', invoiced: 123456, rate: 50 }], totals: { invoiced: 123456, rate: 50 },
  };
  it('formats cents as currency and shows totals', () => {
    render(<ReportTable report={report} />);
    expect(screen.getAllByText(/1,234\.56/).length).toBe(2); // row + total
    expect(screen.getByText('Total')).toBeInTheDocument();
  });
  it('shows an honest empty state instead of an empty table', () => {
    render(<ReportTable report={{ ...report, rows: [] }} />);
    expect(screen.getByText('No data for this report')).toBeInTheDocument();
  });
  it('formatCell never prints undefined/NaN', () => {
    expect(formatCell({ type: 'percent' }, null)).toBe('—');
    expect(formatCell({ type: 'number' }, 1200)).toMatch(/1.?200/);
  });
});
