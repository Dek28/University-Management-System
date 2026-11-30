import { useRef, useState } from 'react';
import { Paperclip, Plus } from 'lucide-react';
import Tabs, { useTab } from '../../components/Tabs';
import StudentPicker from '../../components/StudentPicker';
import { Badge, Button, Card, DataTable, EmptyState, Field, Modal, PageHeader, Spinner } from '../../components/ui';
import { useApiQuery } from '../../hooks/useApi';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { resumptionService, suspensionService } from '../../services/phase6Service';
import { toApiError } from '../../services/api';
import { ApprovalSteps, CaseActions, StatusPill, day } from './CasePanel';

const CATEGORIES = ['financial', 'health', 'personal', 'family', 'academic', 'employment', 'other'];
const today = () => new Date().toISOString().slice(0, 10);
const sel = 'rounded-lg border border-line bg-white px-3 py-2 text-sm';

function NewSuspension({ onClose, onSaved }) {
  const toast = useToast();
  const [student, setStudent] = useState(null);
  const [f, setF] = useState({ category: 'health', notes: '', startDate: today(), expectedReturnDate: '' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await suspensionService.create({ student: student._id, reason: { category: f.category, ...(f.notes ? { notes: f.notes } : {}) }, startDate: f.startDate, expectedReturnDate: f.expectedReturnDate }); toast.success('Suspension application submitted for the Dean'); onSaved(); }
    catch (e) { toast.error(toApiError(e).message); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title="New suspension application" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={!student || !f.expectedReturnDate} onClick={save}>Submit application</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><StudentPicker value={student} onChange={setStudent} filter={{ status: 'Active' }} /></div>
        <Field as="select" label="Reason" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}</Field>
        <span />
        <Field label="Suspension starts" type="date" min={today()} value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} />
        <Field label="Expected return" type="date" min={f.startDate} value={f.expectedReturnDate} onChange={(e) => setF({ ...f, expectedReturnDate: e.target.value })} hint="At most 24 months after the start" />
        <Field label="Notes" className="sm:col-span-2" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
      </div>
      <p className="mt-3 text-xs text-muted">Only Active students can suspend. The status changes only after the Dean recommends and the Registrar approves.</p>
    </Modal>
  );
}

function Detail({ id, onClose, onChanged, can }) {
  const toast = useToast();
  const file = useRef(null);
  const q = useApiQuery(() => suspensionService.get(id), [id]);
  const [mode, setMode] = useState(null);
  const [ext, setExt] = useState({ date: '', reason: '' });
  const [res, setRes] = useState({ date: today(), notes: '' });
  const d = q.data?.data;
  const refresh = () => { q.reload(); onChanged(); };
  const upload = async (e) => { const fl = e.target.files[0]; if (!fl) return; try { await suspensionService.addDocument(id, fl); toast.success('Document attached'); refresh(); } catch (err) { toast.error(toApiError(err).message); } finally { e.target.value = ''; } };
  const act = async (fn, ok) => { try { await fn(); toast.success(ok); setMode(null); refresh(); } catch (e) { toast.error(toApiError(e).message); } };
  return (
    <Modal open onClose={onClose} title={d ? `${d.kind === 'extension' ? 'Extension' : 'Suspension'} — ${d.student.fullName}` : 'Suspension'} size="lg">
      {!d ? <Spinner /> : <div className="space-y-4">
        <p className="text-sm"><StatusPill status={d.status} /> {d.overdue && <Badge tone="red">return overdue</Badge>} · {d.student.studentId} · {d.student.faculty?.name}</p>
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          <div><dt className="text-muted">Reason</dt><dd className="font-medium">{d.reason.category}{d.reason.notes ? ` — ${d.reason.notes}` : ''}</dd></div>
          <div><dt className="text-muted">Requested</dt><dd className="font-medium">{day(d.applicationDate)} by {d.requestedBy?.fullName} ({d.requestedVia})</dd></div>
          <div><dt className="text-muted">Period</dt><dd className="font-medium">{day(d.startDate)} → expected return {day(d.expectedReturnDate)}</dd></div>
          {d.actualResumptionDate && <div><dt className="text-muted">Resumed</dt><dd className="font-medium">{day(d.actualResumptionDate)}</dd></div>}
          {d.extends && <div><dt className="text-muted">Extends</dt><dd className="font-medium">suspension ending {day(d.extends.expectedReturnDate)}</dd></div>}
        </dl>
        <ApprovalSteps doc={d} />
        <CaseActions doc={d} onApprove={suspensionService.approve} onReject={suspensionService.reject} onCancel={suspensionService.cancel} canCancel={can('suspension.manage')} onChanged={refresh} />
        {(d.documents || []).length > 0 && <p className="text-sm"><Paperclip size={14} className="inline" /> {d.documents.map((x) => x.originalName).join(', ')}</p>}
        {['submitted', 'in_review'].includes(d.status) && can('suspension.manage') && <><input ref={file} type="file" accept="application/pdf,image/jpeg,image/png" className="hidden" onChange={upload} aria-label="Attach document" /><Button variant="secondary" onClick={() => file.current.click()}><Paperclip size={15} /> Attach supporting document</Button></>}
        {d.kind === 'suspension' && can('suspension.manage') && (
          <div className="flex flex-wrap gap-2 border-t border-line pt-3">
            {['approved', 'active'].includes(d.status) && <Button variant="secondary" onClick={() => setMode('extend')}>Request extension</Button>}
            {d.status === 'active' && <Button onClick={() => setMode('resume')}>Apply for resumption</Button>}
          </div>)}
        {mode === 'extend' && <div className="grid gap-3 rounded-lg border border-line p-3 sm:grid-cols-2"><Field label="New expected return" type="date" min={day(d.expectedReturnDate) && d.expectedReturnDate.slice(0, 10)} value={ext.date} onChange={(e) => setExt({ ...ext, date: e.target.value })} />
          <Field label="Reason (min. 10 characters)" value={ext.reason} onChange={(e) => setExt({ ...ext, reason: e.target.value })} />
          <Button className="sm:col-span-2" disabled={!ext.date || ext.reason.trim().length < 10} onClick={() => act(() => suspensionService.extend(id, { newExpectedReturnDate: ext.date, reason: ext.reason.trim() }), 'Extension request submitted')}>Submit extension request</Button></div>}
        {mode === 'resume' && <div className="grid gap-3 rounded-lg border border-line p-3 sm:grid-cols-2"><Field label="Resumption date" type="date" max={today()} value={res.date} onChange={(e) => setRes({ ...res, date: e.target.value })} />
          <Field label="Notes" value={res.notes} onChange={(e) => setRes({ ...res, notes: e.target.value })} />
          <Button className="sm:col-span-2" disabled={!res.date} onClick={() => act(() => resumptionService.create({ suspension: id, requestedDate: res.date, ...(res.notes ? { notes: res.notes } : {}) }), 'Resumption application submitted')}>Submit resumption application</Button></div>}
      </div>}
    </Modal>
  );
}

function ResumptionList({ can }) {
  const toast = useToast();
  const q = useApiQuery(() => resumptionService.list({ limit: 50 }), []);
  const [view, setView] = useState(null);
  const columns = [
    { key: 's', header: 'Student', render: (r) => <span>{r.student.fullName}<span className="block text-xs text-muted">{r.student.studentId}</span></span> }, { key: 'd', header: 'Resumption date', render: (r) => day(r.requestedDate) },
    { key: 'st', header: 'Status', render: (r) => <StatusPill status={r.status} /> }, { key: 'a', header: '', render: (r) => <Button variant="ghost" onClick={() => setView(r)}>Open</Button> },
  ];
  const refresh = () => q.reload();
  return (
    <Card className="!p-0">
      <DataTable columns={columns} rows={q.data?.data} loading={q.loading} error={q.error} onRetry={q.reload} empty={<EmptyState title="No resumption applications" message="Apply from an active suspension." />} />
      {view && <Modal open onClose={() => setView(null)} title={`Resumption — ${view.student.fullName}`} size="sm">
        <div className="space-y-3"><p className="text-sm"><StatusPill status={view.status} /> · requested for {day(view.requestedDate)}</p><ApprovalSteps doc={view} />
          <CaseActions doc={view} onApprove={resumptionService.approve} onReject={resumptionService.reject} onChanged={() => { setView(null); refresh(); toast.info('Updated'); }} /></div></Modal>}
    </Card>
  );
}

export default function SuspensionsPage() {
  const { can } = useAuth();
  const tabs = [{ id: 'cases', label: 'Suspensions' }, { id: 'overdue', label: 'Overdue returns' }, { id: 'resumptions', label: 'Resumptions' }];
  const [tab, setTab] = useTab(tabs);
  const [status, setStatus] = useState(''); const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false); const [view, setView] = useState(null);
  const list = useApiQuery(() => suspensionService.list({ status: status || undefined, overdue: tab === 'overdue' ? 'true' : undefined, page, limit: 10 }), [status, page, tab]);
  const columns = [
    { key: 's', header: 'Student', render: (r) => <button className="text-left font-medium text-primary-700" onClick={() => setView(r._id)}>{r.student.fullName}<span className="block text-xs font-normal text-muted">{r.student.studentId}</span></button> },
    { key: 'k', header: 'Type', render: (r) => (r.kind === 'extension' ? <Badge tone="blue">extension</Badge> : 'suspension') }, { key: 'p', header: 'Period', render: (r) => `${day(r.startDate)} → ${day(r.expectedReturnDate)}` },
    { key: 'st', header: 'Status', render: (r) => <><StatusPill status={r.status} />{r.overdue && <> <Badge tone="red">overdue</Badge></>}</> },
    { key: 'n', header: 'Waiting for', render: (r) => r.nextAction?.label || '—' },
  ];
  return (
    <>
      <PageHeader title="Suspended Students" subtitle="Temporary study suspensions: Dean recommends, Registrar approves" actions={can('suspension.manage') && <Button onClick={() => setCreating(true)}><Plus size={16} /> New suspension</Button>} />
      <Tabs tabs={tabs} value={tab} onChange={(t) => { setTab(t); setPage(1); }} />
      {tab === 'resumptions' ? <ResumptionList can={can} /> : (
        <Card className="!p-0">
          {tab === 'cases' && <div className="flex gap-2 border-b border-line p-4"><select aria-label="Status" className={sel} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">Status: all</option>{['submitted', 'in_review', 'approved', 'active', 'completed', 'rejected', 'cancelled'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}</select></div>}
          <DataTable columns={columns} rows={list.data?.data} meta={list.data?.meta} loading={list.loading} error={list.error} onRetry={list.reload} onPage={setPage} empty={<EmptyState title={tab === 'overdue' ? 'No overdue returns' : 'No suspension cases'} />} />
        </Card>)}
      {creating && <NewSuspension onClose={() => setCreating(false)} onSaved={() => { setCreating(false); list.reload(); }} />}
      {view && <Detail id={view} can={can} onClose={() => setView(null)} onChanged={list.reload} />}
    </>
  );
}
