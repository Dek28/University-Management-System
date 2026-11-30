import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Ban, CheckCircle2, CircleDollarSign, Clock, Eye, FileText, FileSpreadsheet, Plus, ReceiptText, Undo2, Wallet } from 'lucide-react';
import Tabs, { useTab } from '../../components/Tabs';
import StudentPicker from '../../components/StudentPicker';
import { openBlob } from '../../components/AuthImage';
import { Badge, Button, Card, DataTable, EmptyState, ErrorState, Field, Modal, PageHeader, SearchInput, Spinner, StatCard } from '../../components/ui';
import { useApiQuery, useDebounced } from '../../hooks/useApi';
import { useAcademicOptions, useLookup } from '../../hooks/useLookups';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { examService, financeService, money, toCents } from '../../services/examFinanceService';
import api, { toApiError } from '../../services/api';
import ClearancePanel from './ClearancePanel';

const PAY_TONE = { recorded: 'amber', verified: 'green', reversed: 'red' };
const INV_TONE = { issued: 'blue', partially_paid: 'amber', paid: 'green', cancelled: 'grey' };
const day = (d) => (d ? new Date(d).toLocaleDateString() : '—');
const label = (s) => String(s).replace('_', ' ');
const uuid = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : `k${Date.now()}${Math.random().toString(36).slice(2)}`);
const sel = 'rounded-lg border border-line bg-white px-3 py-2 text-sm';

function ReasonModal({ title, confirm, minLength = 10, onClose, onSubmit, danger }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal open onClose={onClose} title={title} size="sm" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button>
      <Button variant={danger ? 'danger' : 'primary'} loading={busy} disabled={reason.trim().length < minLength} onClick={async () => { setBusy(true); try { await onSubmit(reason.trim()); } finally { setBusy(false); } }}>{confirm}</Button></>}>
      <Field label={`Reason (kept in the audit log, min. ${minLength} characters)`} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
    </Modal>
  );
}

// ---------------------------------------------------------------- Overview
function Overview() {
  const q = useApiQuery(() => financeService.dashboard(), []);
  if (q.loading && !q.data) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} onRetry={q.reload} />;
  const d = q.data.data;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={Wallet} label="Total paid" value={money(d.totalPaid)} tone="green" />
        <StatCard icon={Clock} label="Outstanding" value={money(d.totalOutstanding)} tone="amber" />
        <StatCard icon={FileText} label="Invoices" value={d.invoiceCount} tone="purple" />
        <StatCard icon={CheckCircle2} label="Payment rate" value={d.paymentRate === null ? '—' : `${d.paymentRate}%`} tone="blue" />
      </div>
      {d.unverifiedPayments > 0 && <p className="rounded-lg bg-warning-50 p-3 text-sm text-warning-600">{d.unverifiedPayments} payment(s) are waiting for verification by a second officer. Only verified payments count towards examination clearance.</p>}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Fee payments by month" className="lg:col-span-2">
          {d.trend.length === 0 ? <p className="py-10 text-center text-muted">No payments recorded yet.</p> : (
            <div className="h-64"><ResponsiveContainer width="100%" height="100%"><LineChart data={d.trend.map((t) => ({ ...t, dollars: t.amount / 100 }))}><CartesianGrid strokeDasharray="3 3" stroke="#e3e8f0" /><XAxis dataKey="month" fontSize={12} /><YAxis fontSize={12} tickFormatter={(v) => `$${v}`} />
              <Tooltip formatter={(v) => [`$${Number(v).toLocaleString()}`, 'Paid']} /><Line type="monotone" dataKey="dollars" stroke="#1d5fd1" strokeWidth={2} dot /></LineChart></ResponsiveContainer></div>)}
        </Card>
        <Card title="Recent payments">
          <ul className="space-y-2 text-sm">{d.recent.map((p) => <li key={p._id} className="flex items-center justify-between gap-2"><span className="min-w-0 truncate">{p.student?.fullName}<span className="block text-xs text-muted">{p.receiptNo} · {day(p.paidAt)}</span></span><span className="font-medium">{money(p.amount)}</span></li>)}
            {!d.recent.length && <li className="text-muted">Nothing yet.</li>}</ul>
        </Card>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Invoices
function InvoiceDetail({ id, onClose, canCancel, onChanged }) {
  const toast = useToast();
  const q = useApiQuery(() => financeService.invoice(id), [id]);
  const [cancelling, setCancelling] = useState(false);
  const inv = q.data?.data;
  return (
    <Modal open onClose={onClose} title={inv ? `Invoice ${inv.invoiceNo}` : 'Invoice'} size="lg">
      {!inv ? <Spinner /> : <>
        <p className="mb-3 text-sm">{inv.student.fullName} ({inv.student.studentId}) · <Badge tone={INV_TONE[inv.status]}>{label(inv.status)}</Badge>{inv.overdue && <> <Badge tone="red">overdue</Badge></>} · due {day(inv.dueDate)}</p>
        <table className="w-full text-sm"><tbody className="divide-y divide-line">
          {inv.lines.map((l, i) => <tr key={i}><td className="py-1.5">{l.category?.name}{l.description ? ` — ${l.description}` : ''}</td><td className="py-1.5 text-right">{money(l.amount)}</td></tr>)}
          {inv.credits.map((c, i) => <tr key={`c${i}`} className="text-success-600"><td className="py-1.5">Scholarship: {c.description}</td><td className="py-1.5 text-right">−{money(c.amount)}</td></tr>)}
          <tr className="font-semibold"><td className="py-1.5">Total due</td><td className="py-1.5 text-right">{money(inv.total)}</td></tr>
          <tr><td className="py-1.5">Paid</td><td className="py-1.5 text-right">{money(inv.paidAmount)}</td></tr>
          <tr className="font-semibold"><td className="py-1.5">Balance</td><td className="py-1.5 text-right">{money(inv.balance)}</td></tr></tbody></table>
        {inv.allocations.length > 0 && <><h3 className="mt-4 text-sm font-semibold">Payments applied</h3><ul className="text-sm">{inv.allocations.map((a) => <li key={a._id} className="flex justify-between border-b border-line py-1"><span>{a.payment?.receiptNo} · {day(a.payment?.paidAt)} · {label(a.payment?.method || '')}</span><span>{money(a.amount)}</span></li>)}</ul></>}
        {canCancel && inv.status !== 'cancelled' && inv.paidAmount === 0 && <Button variant="danger" className="mt-4" onClick={() => setCancelling(true)}><Ban size={15} /> Cancel invoice</Button>}
        {cancelling && <ReasonModal title="Cancel invoice" confirm="Cancel invoice" danger minLength={5} onClose={() => setCancelling(false)}
          onSubmit={async (reason) => { try { await financeService.cancelInvoice(id, reason); toast.success('Invoice cancelled'); setCancelling(false); onChanged(); onClose(); } catch (e) { toast.error(toApiError(e).message); } }} />}
      </>}
    </Modal>
  );
}

function NewInvoiceModal({ onClose, onSaved }) {
  const toast = useToast();
  const structures = useApiQuery(() => financeService.structures(), []);
  const cats = useApiQuery(() => financeService.categories(), []);
  const [student, setStudent] = useState(null);
  const [mode, setMode] = useState('structure');
  const [structure, setStructure] = useState('');
  const [line, setLine] = useState({ category: '', amount: '', description: '' });
  const [busy, setBusy] = useState(false);
  const cents = toCents(line.amount);
  const ready = student && (mode === 'structure' ? structure : line.category && cents > 0);
  const save = async () => {
    setBusy(true);
    try { await financeService.createInvoice({ student: student._id, ...(mode === 'structure' ? { feeStructure: structure } : { lines: [{ category: line.category, amount: cents, ...(line.description ? { description: line.description } : {}) }] }) }); toast.success('Invoice created'); onSaved(); }
    catch (e) { toast.error(toApiError(e).message); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title="New invoice" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={!ready} onClick={save}>Create invoice</Button></>}>
      <div className="space-y-4">
        <StudentPicker value={student} onChange={setStudent} />
        <div role="radiogroup" aria-label="Invoice source" className="flex gap-2">{[['structure', 'From fee structure'], ['manual', 'Single fee line']].map(([v, t]) => <button key={v} role="radio" aria-checked={mode === v} onClick={() => setMode(v)} className={`rounded-lg border px-3 py-1.5 text-sm ${mode === v ? 'border-primary-600 bg-primary-50 text-primary-700' : 'border-line'}`}>{t}</button>)}</div>
        {mode === 'structure'
          ? <Field as="select" label="Fee structure" value={structure} onChange={(e) => setStructure(e.target.value)}><option value="">Select…</option>{(structures.data?.data || []).map((s) => <option key={s._id} value={s._id}>{s.program?.name} · {s.classYear} · {s.semester?.name || s.academicYear?.label} — {money(s.items.reduce((a, i) => a + i.amount, 0))}</option>)}</Field>
          : <div className="grid gap-3 sm:grid-cols-3"><Field as="select" label="Fee category" value={line.category} onChange={(e) => setLine({ ...line, category: e.target.value })}><option value="">Select…</option>{(cats.data?.data || []).filter((c) => c.active).map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}</Field>
            <Field label="Amount (USD)" inputMode="decimal" value={line.amount} onChange={(e) => setLine({ ...line, amount: e.target.value })} error={line.amount && cents === null ? 'Enter an amount like 150.00' : undefined} />
            <Field label="Description" value={line.description} onChange={(e) => setLine({ ...line, description: e.target.value })} /></div>}
        <p className="text-xs text-muted">Active scholarships of the student are applied automatically.</p>
      </div>
    </Modal>
  );
}

function Invoices({ can }) {
  const toast = useToast();
  const structures = useApiQuery(() => financeService.structures(), []);
  const [q, setQ] = useState(''); const [status, setStatus] = useState(''); const [page, setPage] = useState(1);
  const [view, setView] = useState(null); const [creating, setCreating] = useState(false); const [gen, setGen] = useState(false); const [genStructure, setGenStructure] = useState(''); const [genResult, setGenResult] = useState(null);
  const dq = useDebounced(q);
  const list = useApiQuery(() => financeService.invoices({ q: dq, status, page, limit: 10 }), [dq, status, page]);
  const columns = [
    { key: 'no', header: 'Invoice', render: (i) => <button className="font-medium text-primary-700" onClick={() => setView(i._id)}>{i.invoiceNo}</button> },
    { key: 's', header: 'Student', render: (i) => <span>{i.student?.fullName}<span className="block text-xs text-muted">{i.student?.studentId}</span></span> }, { key: 'sem', header: 'Semester', render: (i) => i.semester?.name || i.academicYear?.label || '—' },
    { key: 't', header: 'Total', render: (i) => money(i.total) }, { key: 'p', header: 'Paid', render: (i) => money(i.paidAmount) }, { key: 'b', header: 'Balance', render: (i) => <strong>{money(i.balance)}</strong> },
    { key: 'st', header: 'Status', render: (i) => <><Badge tone={INV_TONE[i.status]}>{label(i.status)}</Badge>{i.overdue && <> <Badge tone="red">overdue</Badge></>}</> },
    { key: 'a', header: '', render: (i) => <Button variant="ghost" aria-label={`View ${i.invoiceNo}`} onClick={() => setView(i._id)}><Eye size={15} /></Button> },
  ];
  const generate = async () => { try { const r = (await financeService.generate({ feeStructure: genStructure })).data; setGenResult(r); toast.success(`${r.created} invoice(s) created`); list.reload(); } catch (e) { toast.error(toApiError(e).message); } };
  return (
    <Card className="!p-0">
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-4">
        <SearchInput className="min-w-52 flex-1" value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Search invoice number, student ID or name" />
        <select aria-label="Status" className={sel} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">Status: all</option>{['issued', 'partially_paid', 'paid', 'cancelled'].map((s) => <option key={s} value={s}>{label(s)}</option>)}</select>
        {can('finance.invoice.create') && <><Button variant="secondary" onClick={() => { setGen(true); setGenResult(null); }}><FileSpreadsheet size={16} /> Generate for a class</Button><Button onClick={() => setCreating(true)}><Plus size={16} /> New invoice</Button></>}
      </div>
      <DataTable columns={columns} rows={list.data?.data} meta={list.data?.meta} loading={list.loading} error={list.error} onRetry={list.reload} onPage={setPage} empty={<EmptyState title="No invoices yet" message="Set up fee categories and a fee structure, then generate invoices." />} />
      {view && <InvoiceDetail id={view} canCancel={can('finance.invoice.create')} onClose={() => setView(null)} onChanged={list.reload} />}
      {creating && <NewInvoiceModal onClose={() => setCreating(false)} onSaved={() => { setCreating(false); list.reload(); }} />}
      <Modal open={gen} onClose={() => setGen(false)} title="Generate invoices for a class" size="sm" footer={<><Button variant="secondary" onClick={() => setGen(false)}>Close</Button><Button disabled={!genStructure || !!genResult} onClick={generate}>Generate</Button></>}>
        <Field as="select" label="Fee structure" value={genStructure} onChange={(e) => setGenStructure(e.target.value)}><option value="">Select…</option>{(structures.data?.data || []).map((s) => <option key={s._id} value={s._id}>{s.program?.name} · {s.classYear} · {s.semester?.name || s.academicYear?.label}</option>)}</Field>
        <p className="mt-2 text-xs text-muted">Invoices every Admitted/Active student of that program, class year and academic year who does not already have one.</p>
        {genResult && <p className="mt-3 rounded-lg bg-success-50 p-3 text-sm text-success-600">Created {genResult.created}, skipped {genResult.skipped} already invoiced{genResult.errors?.length ? `, ${genResult.errors.length} failed` : ''} (of {genResult.eligible} eligible students).</p>}
      </Modal>
    </Card>
  );
}

// ---------------------------------------------------------------- Payments
function RecordPaymentModal({ onClose, onSaved }) {
  const toast = useToast();
  const [student, setStudent] = useState(null);
  const [f, setF] = useState({ amount: '', method: 'cash', externalReference: '', paidAt: new Date().toISOString().slice(0, 10), note: '', invoice: '' });
  const [key] = useState(uuid); // one key per dialog: a double click or retry can never create two payments
  const [busy, setBusy] = useState(false);
  const stmt = useApiQuery(() => (student ? financeService.statement(student._id) : Promise.resolve(null)), [student?._id]);
  const open = (stmt.data?.data.invoices || []).filter((i) => i.balance > 0 && i.status !== 'cancelled');
  const cents = toCents(f.amount);
  const chosen = open.find((i) => i._id === f.invoice);
  const save = async () => {
    setBusy(true);
    try {
      const body = { student: student._id, amount: cents, method: f.method, paidAt: f.paidAt, ...(f.externalReference ? { externalReference: f.externalReference } : {}), ...(f.note ? { note: f.note } : {}),
        ...(chosen ? { allocations: [{ invoice: chosen._id, amount: Math.min(cents, chosen.balance) }] } : {}) };
      const r = (await financeService.record(body, key)).data;
      toast.success(`Payment recorded — receipt ${r.receiptNo}${r.creditRemaining ? ` (${money(r.creditRemaining)} kept as credit)` : ''}`); onSaved();
    } catch (e) { toast.error(toApiError(e).message); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title="Record payment" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={!student || !cents} onClick={save}>Record payment</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><StudentPicker value={student} onChange={setStudent} /></div>
        {student && <p className="text-sm sm:col-span-2">Balance due: <strong>{money(stmt.data?.data.totals.balance || 0)}</strong>{stmt.data?.data.totals.creditOnAccount ? ` · credit on account ${money(stmt.data.data.totals.creditOnAccount)}` : ''}</p>}
        <Field label="Amount (USD)" required inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} error={f.amount && cents === null ? 'Enter an amount like 250.00' : cents === 0 ? 'Must be above zero' : undefined} />
        <Field as="select" label="Method" value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>{['cash', 'bank_transfer', 'mobile_money', 'other'].map((m) => <option key={m} value={m}>{label(m)}</option>)}</Field>
        <Field label="Reference (bank / mobile-money)" hint="Each reference can be recorded only once" value={f.externalReference} onChange={(e) => setF({ ...f, externalReference: e.target.value })} />
        <Field label="Payment date" type="date" value={f.paidAt} onChange={(e) => setF({ ...f, paidAt: e.target.value })} />
        <Field as="select" label="Apply to" className="sm:col-span-2" value={f.invoice} onChange={(e) => setF({ ...f, invoice: e.target.value })} hint="Default: oldest invoice first">
          <option value="">Oldest invoices first (automatic)</option>{open.map((i) => <option key={i._id} value={i._id}>{i.invoiceNo} — balance {money(i.balance)}</option>)}</Field>
        <Field label="Note" className="sm:col-span-2" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
      </div>
    </Modal>
  );
}

function Payments({ can }) {
  const toast = useToast();
  const [q, setQ] = useState(''); const [status, setStatus] = useState(''); const [method, setMethod] = useState(''); const [page, setPage] = useState(1);
  const [recording, setRecording] = useState(false); const [reversing, setReversing] = useState(null);
  const dq = useDebounced(q);
  const list = useApiQuery(() => financeService.payments({ q: dq, status, method, page, limit: 10 }), [dq, status, method, page]);
  const act = async (fn, ok) => { try { await fn(); toast.success(ok); list.reload(); } catch (e) { toast.error(toApiError(e).message); } };
  const receipt = async (p) => { try { openBlob((await api.get(`/finance/payments/${p._id}/receipt`, { responseType: 'blob' })).data, `${p.receiptNo}.pdf`); } catch (e) { toast.error(toApiError(e).message); } };
  const columns = [
    { key: 'r', header: 'Receipt', render: (p) => <strong>{p.receiptNo}</strong> }, { key: 'd', header: 'Date', render: (p) => day(p.paidAt) },
    { key: 's', header: 'Student', render: (p) => <span>{p.student?.fullName}<span className="block text-xs text-muted">{p.student?.studentId}</span></span> },
    { key: 'a', header: 'Amount', render: (p) => <strong>{money(p.amount)}</strong> }, { key: 'm', header: 'Method', render: (p) => <span>{label(p.method)}{p.externalReference && <span className="block text-xs text-muted">{p.externalReference}</span>}</span> },
    { key: 'st', header: 'Status', render: (p) => <Badge tone={PAY_TONE[p.status]}>{p.status}</Badge> },
    { key: 'x', header: 'Actions', render: (p) => (
      <div className="flex gap-1">
        <Button variant="ghost" aria-label={`Receipt ${p.receiptNo}`} title="Receipt (PDF)" onClick={() => receipt(p)}><ReceiptText size={15} /></Button>
        {can('finance.payment.verify') && p.status === 'recorded' && <Button variant="ghost" aria-label={`Verify ${p.receiptNo}`} title="Verify payment" onClick={() => act(() => financeService.verify(p._id), 'Payment verified')}><CheckCircle2 size={15} className="text-success-600" /></Button>}
        {can('finance.payment.reverse') && p.status !== 'reversed' && <Button variant="ghost" aria-label={`Reverse ${p.receiptNo}`} title="Reverse payment" onClick={() => setReversing(p)}><Undo2 size={15} className="text-danger-600" /></Button>}
      </div>) },
  ];
  return (
    <Card className="!p-0">
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-4">
        <SearchInput className="min-w-52 flex-1" value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Search receipt, reference, student" />
        <select aria-label="Status" className={sel} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">Status: all</option><option value="recorded">Recorded</option><option value="verified">Verified</option><option value="reversed">Reversed</option></select>
        <select aria-label="Method" className={sel} value={method} onChange={(e) => { setMethod(e.target.value); setPage(1); }}><option value="">Method: all</option>{['cash', 'bank_transfer', 'mobile_money', 'other'].map((m) => <option key={m} value={m}>{label(m)}</option>)}</select>
        {can('finance.payment.record') && <Button onClick={() => setRecording(true)}><CircleDollarSign size={16} /> Record payment</Button>}
      </div>
      <DataTable columns={columns} rows={list.data?.data} meta={list.data?.meta} loading={list.loading} error={list.error} onRetry={list.reload} onPage={setPage} empty={<EmptyState title="No payments yet" />} />
      {recording && <RecordPaymentModal onClose={() => setRecording(false)} onSaved={() => { setRecording(false); list.reload(); }} />}
      {reversing && <ReasonModal title={`Reverse payment ${reversing.receiptNo}`} confirm="Reverse payment" danger onClose={() => setReversing(null)}
        onSubmit={async (reason) => { await act(() => financeService.reverse(reversing._id, reason), 'Payment reversed — invoices restored'); setReversing(null); }} />}
      <p className="border-t border-line p-3 text-xs text-muted">A payment must be verified by a different officer than the one who recorded it. Reversals keep the original record and are fully audited.</p>
    </Card>
  );
}

// ---------------------------------------------------------------- Fee setup
function StructureModal({ onClose, onSaved }) {
  const toast = useToast();
  const programs = useAcademicOptions('programs'); const years = useAcademicOptions('academic-years', (y) => y.label); const classYears = useLookup('classYear');
  const cats = useApiQuery(() => financeService.categories(), []);
  const [f, setF] = useState({ program: '', academicYear: '', classYear: '', semester: '', dueDate: '' });
  const [items, setItems] = useState([{ category: '', amount: '' }]);
  const semesters = useAcademicOptions('semesters', undefined, { academicYear: f.academicYear || '000000000000000000000000' });
  const parsed = items.map((i) => ({ category: i.category, amount: toCents(i.amount) }));
  const valid = f.program && f.academicYear && f.classYear && parsed.every((i) => i.category && i.amount > 0);
  const save = async () => {
    try { await financeService.createStructure({ program: f.program, academicYear: f.academicYear, classYear: f.classYear, ...(f.semester ? { semester: f.semester } : {}), ...(f.dueDate ? { dueDate: f.dueDate } : {}), items: parsed }); toast.success('Fee structure saved'); onSaved(); }
    catch (e) { toast.error(toApiError(e).message); }
  };
  return (
    <Modal open onClose={onClose} title="New fee structure" size="lg" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!valid} onClick={save}>Save structure</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field as="select" label="Program" required value={f.program} onChange={(e) => setF({ ...f, program: e.target.value })}><option value="">Select…</option>{programs.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</Field>
        <Field as="select" label="Class year" required value={f.classYear} onChange={(e) => setF({ ...f, classYear: e.target.value })}><option value="">Select…</option>{classYears.map((c) => <option key={c}>{c}</option>)}</Field>
        <Field as="select" label="Academic year" required value={f.academicYear} onChange={(e) => setF({ ...f, academicYear: e.target.value, semester: '' })}><option value="">Select…</option>{years.map((y) => <option key={y.value} value={y.value}>{y.label}</option>)}</Field>
        <Field as="select" label="Semester (optional)" value={f.semester} onChange={(e) => setF({ ...f, semester: e.target.value })}><option value="">Whole academic year</option>{semesters.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</Field>
        <Field label="Due date (optional)" type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} />
      </div>
      <h3 className="mb-1 mt-4 text-sm font-semibold">Fees</h3>
      <div className="space-y-2">{items.map((it, i) => (
        <div key={i} className="grid grid-cols-[1fr_9rem_2rem] items-end gap-2">
          <Field as="select" aria-label="Fee category" value={it.category} onChange={(e) => setItems((a) => a.map((x, j) => (j === i ? { ...x, category: e.target.value } : x)))}><option value="">Category…</option>{(cats.data?.data || []).filter((c) => c.active).map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}</Field>
          <Field aria-label="Amount in USD" placeholder="Amount (USD)" inputMode="decimal" value={it.amount} error={it.amount && toCents(it.amount) === null ? 'e.g. 250.00' : undefined} onChange={(e) => setItems((a) => a.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
          <Button variant="ghost" aria-label="Remove fee" disabled={items.length < 2} onClick={() => setItems((a) => a.filter((_, j) => j !== i))}>✕</Button></div>))}</div>
      <div className="mt-2 flex items-center justify-between"><Button variant="secondary" onClick={() => setItems((a) => [...a, { category: '', amount: '' }])}><Plus size={15} /> Add fee</Button><strong>Total: {money(parsed.reduce((a, i) => a + (i.amount || 0), 0))}</strong></div>
    </Modal>
  );
}

function FeeSetup({ can }) {
  const toast = useToast();
  const cats = useApiQuery(() => financeService.categories(), []);
  const structures = useApiQuery(() => financeService.structures(), []);
  const [name, setName] = useState(''); const [code, setCode] = useState(''); const [modal, setModal] = useState(false);
  const addCat = async (e) => { e.preventDefault(); try { await financeService.createCategory({ code, name }); toast.success('Fee category added'); setName(''); setCode(''); cats.reload(); } catch (err) { toast.error(toApiError(err).message); } };
  const manage = can('finance.fee.manage');
  return (
    <div className="grid gap-4 lg:grid-cols-[22rem_1fr]">
      <Card title="Fee categories" className="h-fit">
        <ul className="mb-3 space-y-1 text-sm">{(cats.data?.data || []).map((c) => <li key={c._id} className="flex items-center justify-between"><span>{c.name} <span className="text-xs text-muted">{c.code}</span></span>
          {manage && <Button variant="ghost" onClick={async () => { await financeService.updateCategory(c._id, { active: !c.active }); cats.reload(); }}>{c.active ? 'Hide' : 'Show'}</Button>}</li>)}
          {cats.data && !cats.data.data.length && <li className="text-muted">No categories yet. Add the first one below (e.g. Tuition).</li>}</ul>
        {manage && <form onSubmit={addCat} className="grid grid-cols-[5rem_1fr_auto] items-end gap-2"><Field label="Code" value={code} onChange={(e) => setCode(e.target.value)} /><Field label="Name" value={name} onChange={(e) => setName(e.target.value)} /><Button type="submit" disabled={code.length < 2 || name.length < 2}><Plus size={15} /></Button></form>}
      </Card>
      <Card title="Fee structures" className="!p-0" actions={manage && <Button onClick={() => setModal(true)}><Plus size={16} /> New structure</Button>}>
        <DataTable rows={structures.data?.data} loading={structures.loading} error={structures.error} onRetry={structures.reload} empty={<EmptyState title="No fee structures yet" message="A structure lists the fees for one program, class year and semester. Invoices are generated from it." />}
          columns={[{ key: 'p', header: 'Program', render: (s) => s.program?.name }, { key: 'c', header: 'Class year', render: (s) => s.classYear }, { key: 'w', header: 'Period', render: (s) => s.semester?.name || s.academicYear?.label },
            { key: 'i', header: 'Fees', render: (s) => s.items.map((i) => `${i.category?.name} ${money(i.amount)}`).join(' · ') }, { key: 't', header: 'Total', render: (s) => <strong>{money(s.items.reduce((a, i) => a + i.amount, 0))}</strong> }]} />
      </Card>
      {modal && <StructureModal onClose={() => setModal(false)} onSaved={() => { setModal(false); structures.reload(); }} />}
    </div>
  );
}

// ---------------------------------------------------------------- Scholarships & exemptions
function Scholarships({ can }) {
  const toast = useToast();
  const schol = useApiQuery(() => financeService.scholarships(), []);
  const awards = useApiQuery(() => (can('finance.scholarship.manage') ? financeService.awards() : Promise.resolve({ data: [] })), []);
  const exemptions = useApiQuery(() => (can('finance.exemption.approve') ? financeService.exemptions() : Promise.resolve({ data: [] })), []);
  const exams = useApiQuery(() => examService.list({ limit: 50 }), []);
  const [newS, setNewS] = useState(false); const [award, setAward] = useState(false); const [ex, setEx] = useState(false);
  const { register, handleSubmit, watch, reset } = useForm({ defaultValues: { name: '', type: 'percent', value: '' } });
  const [student, setStudent] = useState(null); const [pick, setPick] = useState(''); const [exStudent, setExStudent] = useState(null); const [exForm, setExForm] = useState({ exam: '', reason: '' });
  const type = watch('type');
  const create = async (v) => {
    const value = v.type === 'percent' ? Number(v.value) : v.type === 'fixed' ? toCents(v.value) : 0;
    try { await financeService.createScholarship({ name: v.name, type: v.type, value }); toast.success('Scholarship created'); setNewS(false); reset(); schol.reload(); } catch (e) { toast.error(toApiError(e).message); }
  };
  const give = async () => { try { await financeService.award({ student: student._id, scholarship: pick }); toast.success('Scholarship awarded — applied to future invoices'); setAward(false); setStudent(null); setPick(''); awards.reload(); } catch (e) { toast.error(toApiError(e).message); } };
  const exempt = async () => { try { await financeService.createExemption({ student: exStudent._id, ...(exForm.exam ? { exam: exForm.exam } : {}), reason: exForm.reason.trim() }); toast.success('Exemption recorded'); setEx(false); setExStudent(null); setExForm({ exam: '', reason: '' }); exemptions.reload(); } catch (e) { toast.error(toApiError(e).message); } };
  return (
    <div className="space-y-4">
      <Card title="Scholarship types" className="!p-0" actions={can('finance.scholarship.manage') && <><Button variant="secondary" onClick={() => setAward(true)}>Award to student</Button><Button onClick={() => setNewS(true)}><Plus size={16} /> New scholarship</Button></>}>
        <DataTable rows={schol.data?.data} loading={schol.loading} empty={<EmptyState title="No scholarships defined" />} columns={[{ key: 'n', header: 'Name' }, { key: 't', header: 'Type', render: (s) => s.type }, { key: 'v', header: 'Value', render: (s) => (s.type === 'percent' ? `${s.value}%` : s.type === 'fixed' ? money(s.value) : '100%') }]} />
      </Card>
      {can('finance.scholarship.manage') && <Card title="Awards" className="!p-0"><DataTable rows={awards.data?.data} loading={awards.loading} empty={<EmptyState title="No scholarships awarded" />}
        columns={[{ key: 's', header: 'Student', render: (a) => `${a.student?.fullName} (${a.student?.studentId})` }, { key: 'sc', header: 'Scholarship', render: (a) => a.scholarship?.name }, { key: 'st', header: 'Status', render: (a) => <Badge tone={a.status === 'active' ? 'green' : 'grey'}>{a.status}</Badge> },
          { key: 'x', header: '', render: (a) => a.status === 'active' && <Button variant="ghost" onClick={async () => { await financeService.endAward(a._id); awards.reload(); }}>End</Button> }]} /></Card>}
      {can('finance.exemption.approve') && <Card title="Clearance exemptions" className="!p-0" actions={<Button onClick={() => setEx(true)}><Plus size={16} /> New exemption</Button>}>
        <DataTable rows={exemptions.data?.data} loading={exemptions.loading} empty={<EmptyState title="No exemptions" message="An exemption waives the payment requirement for examination clearance; the debt stays on the invoice." />}
          columns={[{ key: 's', header: 'Student', render: (e) => `${e.student?.fullName} (${e.student?.studentId})` }, { key: 'e', header: 'Examination', render: (e) => e.exam?.name || 'All examinations' }, { key: 'r', header: 'Reason' },
            { key: 'st', header: 'Status', render: (e) => <Badge tone={e.status === 'active' ? 'green' : 'grey'}>{e.status}</Badge> }, { key: 'x', header: '', render: (e) => e.status === 'active' && <Button variant="ghost" onClick={async () => { await financeService.revokeExemption(e._id); exemptions.reload(); }}>Revoke</Button> }]} /></Card>}

      <Modal open={newS} onClose={() => setNewS(false)} title="New scholarship" size="sm" footer={<><Button variant="secondary" onClick={() => setNewS(false)}>Cancel</Button><Button onClick={handleSubmit(create)}>Create</Button></>}>
        <div className="space-y-3"><Field label="Name" {...register('name', { required: true })} /><Field as="select" label="Type" {...register('type')}><option value="percent">Percentage discount</option><option value="fixed">Fixed amount per invoice</option><option value="full">Full waiver</option></Field>
          {type !== 'full' && <Field label={type === 'percent' ? 'Percentage (1–100)' : 'Amount (USD)'} inputMode="decimal" {...register('value', { required: true })} />}</div>
      </Modal>
      <Modal open={award} onClose={() => setAward(false)} title="Award scholarship" size="sm" footer={<><Button variant="secondary" onClick={() => setAward(false)}>Cancel</Button><Button disabled={!student || !pick} onClick={give}>Award</Button></>}>
        <div className="space-y-3"><StudentPicker value={student} onChange={setStudent} /><Field as="select" label="Scholarship" value={pick} onChange={(e) => setPick(e.target.value)}><option value="">Select…</option>{(schol.data?.data || []).filter((s) => s.active).map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}</Field></div>
      </Modal>
      <Modal open={ex} onClose={() => setEx(false)} title="New clearance exemption" size="sm" footer={<><Button variant="secondary" onClick={() => setEx(false)}>Cancel</Button><Button disabled={!exStudent || exForm.reason.trim().length < 10} onClick={exempt}>Record exemption</Button></>}>
        <div className="space-y-3"><StudentPicker value={exStudent} onChange={setExStudent} />
          <Field as="select" label="Examination (optional)" value={exForm.exam} onChange={(e) => setExForm({ ...exForm, exam: e.target.value })}><option value="">All examinations</option>{(exams.data?.data || []).map((x) => <option key={x._id} value={x._id}>{x.name}</option>)}</Field>
          <Field label="Approval reason (min. 10 characters)" value={exForm.reason} onChange={(e) => setExForm({ ...exForm, reason: e.target.value })} /></div>
      </Modal>
    </div>
  );
}

export default function FinancePage() {
  const { can } = useAuth();
  const tabs = useMemo(() => [
    ...(can('finance.payment.view') ? [{ id: 'overview', label: 'Overview' }] : []),
    ...(can('finance.invoice.view') ? [{ id: 'invoices', label: 'Invoices' }] : []),
    ...(can('finance.payment.view') ? [{ id: 'payments', label: 'Payments' }] : []),
    ...(can('finance.fee.manage') || can('finance.invoice.view') ? [{ id: 'fees', label: 'Fee setup' }] : []),
    ...(can('finance.scholarship.manage') || can('finance.exemption.approve') ? [{ id: 'scholarships', label: 'Scholarships & exemptions' }] : []),
    ...(can('clearance.view') ? [{ id: 'clearance', label: 'Clearance cards' }] : []),
  ], [can]);
  const [tab, setTab] = useTab(tabs);
  return (
    <>
      <PageHeader title="Finance & Clearance Cards" subtitle="Fees, invoices, payments and examination clearance" />
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {tab === 'overview' && <Overview />}
      {tab === 'invoices' && <Invoices can={can} />}
      {tab === 'payments' && <Payments can={can} />}
      {tab === 'fees' && <FeeSetup can={can} />}
      {tab === 'scholarships' && <Scholarships can={can} />}
      {tab === 'clearance' && <ClearancePanel can={can} />}
    </>
  );
}
