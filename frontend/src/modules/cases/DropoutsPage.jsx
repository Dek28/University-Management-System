import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Plus } from 'lucide-react';
import StudentPicker from '../../components/StudentPicker';
import { Badge, Button, Card, DataTable, EmptyState, Field, Modal, PageHeader, Spinner, StatCard } from '../../components/ui';
import { useApiQuery } from '../../hooks/useApi';
import { useAcademicOptions } from '../../hooks/useLookups';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { dropoutService } from '../../services/phase6Service';
import { money } from '../../services/examFinanceService';
import { toApiError } from '../../services/api';
import { ApprovalSteps, CaseActions, StatusPill, day } from './CasePanel';

const REASONS = ['financial', 'personal', 'academic', 'employment', 'relocation', 'other'];
const today = () => new Date().toISOString().slice(0, 10);

function NewDropout({ onClose, onSaved }) {
  const toast = useToast();
  const years = useAcademicOptions('academic-years', (y) => y.label);
  const [student, setStudent] = useState(null);
  const [f, setF] = useState({ kind: 'voluntary_withdrawal', category: 'financial', notes: '', discontinuationDate: today(), lastAcademicYear: '' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await dropoutService.create({ student: student._id, kind: f.kind, reason: { category: f.category, ...(f.notes ? { notes: f.notes } : {}) }, discontinuationDate: f.discontinuationDate, ...(f.lastAcademicYear ? { lastAcademicYear: f.lastAcademicYear } : {}) }); toast.success('Dropout case opened'); onSaved(); }
    catch (e) { toast.error(toApiError(e).message); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title="New dropout case" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={!student} onClick={save}>Open case</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><StudentPicker value={student} onChange={setStudent} /></div>
        <Field as="select" label="Type" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="voluntary_withdrawal">Voluntary withdrawal</option><option value="administrative">Administrative dropout</option></Field>
        <Field as="select" label="Reason" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{REASONS.map((r) => <option key={r}>{r}</option>)}</Field>
        <Field label="Discontinuation date" type="date" value={f.discontinuationDate} onChange={(e) => setF({ ...f, discontinuationDate: e.target.value })} />
        <Field as="select" label="Last academic year" value={f.lastAcademicYear} onChange={(e) => setF({ ...f, lastAcademicYear: e.target.value })}><option value="">Not recorded</option>{years.map((y) => <option key={y.value} value={y.value}>{y.label}</option>)}</Field>
        <Field label="Notes" className="sm:col-span-2" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
      </div>
      <p className="mt-3 text-xs text-muted">The student stays in their current status until the case is approved. Academic, financial and document records are never deleted; any balance is recorded and stays collectible.</p>
    </Modal>
  );
}

function Detail({ id, onClose, onChanged, can }) {
  const q = useApiQuery(() => dropoutService.get(id), [id]);
  const d = q.data?.data;
  const refresh = () => { q.reload(); onChanged(); };
  return (
    <Modal open onClose={onClose} title={d ? `Dropout case — ${d.student.fullName}` : 'Dropout case'} size="lg">
      {!d ? <Spinner /> : <div className="space-y-4">
        <p className="text-sm"><StatusPill status={d.status} /> · {d.student.studentId} · student status now <strong>{d.student.status}</strong></p>
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          <div><dt className="text-muted">Type</dt><dd className="font-medium">{d.kind.replace('_', ' ')}</dd></div><div><dt className="text-muted">Reason</dt><dd className="font-medium">{d.reason.category}{d.reason.notes ? ` — ${d.reason.notes}` : ''}</dd></div>
          <div><dt className="text-muted">Discontinuation date</dt><dd className="font-medium">{day(d.discontinuationDate)}</dd></div><div><dt className="text-muted">Last academic year</dt><dd className="font-medium">{d.lastAcademicYear?.label || '—'}</dd></div>
          <div><dt className="text-muted">Balance when opened</dt><dd className="font-medium">{money(d.outstandingBalance)}</dd></div><div><dt className="text-muted">Opened by</dt><dd className="font-medium">{d.requestedBy?.fullName} · {day(d.applicationDate)}</dd></div>
        </dl>
        <ApprovalSteps doc={d} />
        <CaseActions doc={d} onApprove={dropoutService.approve} onReject={dropoutService.reject} onCancel={dropoutService.cancel} canCancel={can('dropout.manage')} onChanged={refresh} />
      </div>}
    </Modal>
  );
}

export default function DropoutsPage() {
  const { can } = useAuth();
  const [status, setStatus] = useState(''); const [page, setPage] = useState(1); const [creating, setCreating] = useState(false); const [view, setView] = useState(null);
  const list = useApiQuery(() => dropoutService.list({ status: status || undefined, page, limit: 10 }), [status, page]);
  const stats = useApiQuery(() => dropoutService.stats(), []);
  const s = stats.data?.data;
  const columns = [
    { key: 's', header: 'Student', render: (r) => <button className="text-left font-medium text-primary-700" onClick={() => setView(r._id)}>{r.student.fullName}<span className="block text-xs font-normal text-muted">{r.student.studentId}</span></button> },
    { key: 'k', header: 'Type', render: (r) => r.kind.replace('_', ' ') }, { key: 'r', header: 'Reason', render: (r) => r.reason.category }, { key: 'd', header: 'Date', render: (r) => day(r.discontinuationDate) },
    { key: 'b', header: 'Balance', render: (r) => money(r.outstandingBalance) }, { key: 'st', header: 'Status', render: (r) => <StatusPill status={r.status} /> }, { key: 'n', header: 'Waiting for', render: (r) => r.nextAction?.label || '—' },
  ];
  return (
    <>
      <PageHeader title="Dropped-Out Students" subtitle="Withdrawals and administrative dropouts (status changes only when approved)" actions={can('dropout.manage') && <Button onClick={() => setCreating(true)}><Plus size={16} /> New dropout case</Button>} />
      {s && <div className="mb-4 grid gap-3 lg:grid-cols-3">
        <div className="grid gap-3"><StatCard label="Open cases" value={s.openCases} tone="amber" /><StatCard label="Balance owed by dropped-out students" value={money(s.outstandingBalance)} tone="red" /></div>
        <Card title="Approved dropouts by reason" className="lg:col-span-2">{s.byReason.length === 0 ? <p className="py-6 text-center text-muted">No approved dropouts yet.</p> : (
          <div className="h-44"><ResponsiveContainer width="100%" height="100%"><BarChart data={s.byReason}><CartesianGrid strokeDasharray="3 3" stroke="#e3e8f0" /><XAxis dataKey="reason" fontSize={12} /><YAxis allowDecimals={false} fontSize={12} /><Tooltip /><Bar dataKey="count" fill="#dc2626" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div>)}</Card>
      </div>}
      <Card className="!p-0">
        <div className="flex gap-2 border-b border-line p-4"><select aria-label="Status" className="rounded-lg border border-line bg-white px-3 py-2 text-sm" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">Status: all</option>{['submitted', 'in_review', 'approved', 'rejected', 'cancelled'].map((x) => <option key={x} value={x}>{x.replace('_', ' ')}</option>)}</select><Badge tone="grey">{list.data?.meta?.total ?? 0} cases</Badge></div>
        <DataTable columns={columns} rows={list.data?.data} meta={list.data?.meta} loading={list.loading} error={list.error} onRetry={list.reload} onPage={setPage} empty={<EmptyState title="No dropout cases" />} />
      </Card>
      {creating && <NewDropout onClose={() => setCreating(false)} onSaved={() => { setCreating(false); list.reload(); stats.reload(); }} />}
      {view && <Detail id={view} can={can} onClose={() => setView(null)} onChanged={() => { list.reload(); stats.reload(); }} />}
    </>
  );
}
