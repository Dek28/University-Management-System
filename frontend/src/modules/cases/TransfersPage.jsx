import { useState } from 'react';
import { Plus } from 'lucide-react';
import Tabs, { useTab } from '../../components/Tabs';
import StudentPicker from '../../components/StudentPicker';
import { Badge, Button, Card, DataTable, EmptyState, Field, Modal, PageHeader, Spinner } from '../../components/ui';
import { useApiQuery } from '../../hooks/useApi';
import { useAcademicOptions, useLookup } from '../../hooks/useLookups';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { transferService } from '../../services/phase6Service';
import { toApiError } from '../../services/api';
import { ApprovalSteps, CaseActions, StatusPill, day } from './CasePanel';

const NO_ID = '000000000000000000000000';

function NewTransfer({ onClose, onSaved }) {
  const toast = useToast();
  const [student, setStudent] = useState(null);
  const [f, setF] = useState({ type: 'external', reason: '', destinationInstitution: '', faculty: '', department: '', program: '', classYear: '' });
  const [busy, setBusy] = useState(false);
  const faculties = useAcademicOptions('faculties');
  const departments = useAcademicOptions('departments', undefined, { faculty: f.faculty || NO_ID });
  const programs = useAcademicOptions('programs', undefined, { department: f.department || NO_ID });
  const classYears = useLookup('classYear');
  const internal = f.type === 'internal';
  const ready = student && f.reason.trim().length >= 10 && (internal ? f.faculty && f.department && f.program : f.destinationInstitution.trim());
  const save = async () => {
    setBusy(true);
    try {
      await transferService.create({ student: student._id, type: f.type, reason: f.reason.trim(), ...(internal ? { to: { faculty: f.faculty, department: f.department, program: f.program, ...(f.classYear ? { classYear: f.classYear } : {}) } } : { destinationInstitution: f.destinationInstitution.trim() }) });
      toast.success('Transfer application submitted'); onSaved();
    } catch (e) { toast.error(toApiError(e).message); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title="New transfer application" size="lg" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={!ready} onClick={save}>Submit application</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><StudentPicker value={student} onChange={setStudent} filter={{ status: 'Active' }} /></div>
        <div role="radiogroup" aria-label="Transfer type" className="flex gap-2 sm:col-span-2">{[['external', 'External (leaving the university)'], ['internal', 'Internal (faculty, department or program)']].map(([v, t]) => (
          <button key={v} role="radio" aria-checked={f.type === v} onClick={() => setF({ ...f, type: v })} className={`rounded-lg border px-3 py-1.5 text-sm ${f.type === v ? 'border-primary-600 bg-primary-50 text-primary-700' : 'border-line'}`}>{t}</button>))}</div>
        {internal ? <>
          <Field as="select" label="New faculty" required value={f.faculty} onChange={(e) => setF({ ...f, faculty: e.target.value, department: '', program: '' })}><option value="">Select…</option>{faculties.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Field>
          <Field as="select" label="New department" required value={f.department} onChange={(e) => setF({ ...f, department: e.target.value, program: '' })}><option value="">Select…</option>{departments.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Field>
          <Field as="select" label="New program" required value={f.program} onChange={(e) => setF({ ...f, program: e.target.value })}><option value="">Select…</option>{programs.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Field>
          <Field as="select" label="Class year (optional)" value={f.classYear} onChange={(e) => setF({ ...f, classYear: e.target.value })}><option value="">Keep current</option>{classYears.map((c) => <option key={c}>{c}</option>)}</Field>
        </> : <Field label="Destination institution" required className="sm:col-span-2" value={f.destinationInstitution} onChange={(e) => setF({ ...f, destinationInstitution: e.target.value })} />}
        <Field label="Reason (min. 10 characters)" required className="sm:col-span-2" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
      </div>
      <p className="mt-3 text-xs text-muted">{internal ? 'An internal transfer never changes the status: the student stays Active and the move is added to their placement history.' : 'An external transfer needs financial clearance and ends with the status Transferred; a transcript is issued automatically.'}</p>
    </Modal>
  );
}

function Detail({ id, onClose, onChanged, can }) {
  const toast = useToast();
  const q = useApiQuery(() => transferService.get(id), [id]);
  const [waiver, setWaiver] = useState('');
  const [waiving, setWaiving] = useState(false);
  const d = q.data?.data;
  const refresh = () => { q.reload(); onChanged(); };
  const waive = async () => { try { await transferService.waive(id, waiver.trim()); toast.success('Balance waiver recorded'); setWaiving(false); refresh(); } catch (e) { toast.error(toApiError(e).message); } };
  const inner = d?.internal;
  return (
    <Modal open onClose={onClose} title={d ? `${d.type === 'internal' ? 'Internal' : 'External'} transfer — ${d.student.fullName}` : 'Transfer'} size="lg">
      {!d ? <Spinner /> : <div className="space-y-4">
        <p className="text-sm"><StatusPill status={d.status} /> · {d.student.studentId} · status now <strong>{d.student.status}</strong></p>
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          <div className="sm:col-span-2"><dt className="text-muted">Reason</dt><dd className="font-medium">{d.reason}</dd></div>
          {d.type === 'external' && <><div><dt className="text-muted">Destination</dt><dd className="font-medium">{d.external.destinationInstitution}</dd></div>
            <div><dt className="text-muted">Transcript</dt><dd className="font-medium">{d.external.transcriptIssueNo || 'Issued on approval'}</dd></div>
            {d.external.financialClearance?.waivedBy && <div className="sm:col-span-2"><dt className="text-muted">Balance waiver</dt><dd className="font-medium">{d.external.financialClearance.waiverReason}</dd></div>}</>}
          {inner && <><div><dt className="text-muted">From</dt><dd className="font-medium">{inner.from.program?.name} ({inner.from.faculty?.name})</dd></div><div><dt className="text-muted">To</dt><dd className="font-medium">{inner.to.program?.name} ({inner.to.faculty?.name}) · {inner.to.classYear}</dd></div></>}
        </dl>
        <ApprovalSteps doc={d} />
        <CaseActions doc={d} onApprove={transferService.approve} onReject={transferService.reject} onCancel={transferService.cancel} canCancel={can('transfer.apply')} onChanged={refresh} />
        {d.type === 'external' && ['submitted', 'in_review'].includes(d.status) && can('finance.exemption.approve') && !d.external.financialClearance?.waivedBy && (
          <div className="border-t border-line pt-3">{waiving ? <div className="flex flex-wrap items-end gap-2"><Field label="Reason for waiving the outstanding balance (min. 10 characters)" className="min-w-64 flex-1" value={waiver} onChange={(e) => setWaiver(e.target.value)} /><Button disabled={waiver.trim().length < 10} onClick={waive}>Record waiver</Button></div>
            : <Button variant="secondary" onClick={() => setWaiving(true)}>Waive outstanding balance (Finance)</Button>}</div>)}
      </div>}
    </Modal>
  );
}

export default function TransfersPage() {
  const { can } = useAuth();
  const tabs = [{ id: 'all', label: 'All transfers' }, { id: 'external', label: 'External' }, { id: 'internal', label: 'Internal' }];
  const [tab, setTab] = useTab(tabs);
  const [page, setPage] = useState(1); const [creating, setCreating] = useState(false); const [view, setView] = useState(null);
  const list = useApiQuery(() => transferService.list({ type: tab === 'all' ? undefined : tab, page, limit: 10 }), [tab, page]);
  const columns = [
    { key: 's', header: 'Student', render: (r) => <button className="text-left font-medium text-primary-700" onClick={() => setView(r._id)}>{r.student.fullName}<span className="block text-xs font-normal text-muted">{r.student.studentId}</span></button> },
    { key: 't', header: 'Type', render: (r) => <Badge tone={r.type === 'internal' ? 'blue' : 'orange'}>{r.type}</Badge> },
    { key: 'd', header: 'To', render: (r) => (r.type === 'external' ? r.external.destinationInstitution : r.internal?.to?.program?.name) }, { key: 'a', header: 'Applied', render: (r) => day(r.applicationDate) },
    { key: 'st', header: 'Status', render: (r) => <StatusPill status={r.status} /> }, { key: 'n', header: 'Waiting for', render: (r) => r.nextAction?.label || '—' },
  ];
  return (
    <>
      <PageHeader title="Student Transfers" subtitle="External transfers leave the university; internal transfers move between faculties, departments and programs" actions={can('transfer.apply') && <Button onClick={() => setCreating(true)}><Plus size={16} /> New transfer</Button>} />
      <Tabs tabs={tabs} value={tab} onChange={(t) => { setTab(t); setPage(1); }} />
      <Card className="!p-0"><DataTable columns={columns} rows={list.data?.data} meta={list.data?.meta} loading={list.loading} error={list.error} onRetry={list.reload} onPage={setPage} empty={<EmptyState title="No transfer applications" />} /></Card>
      {creating && <NewTransfer onClose={() => setCreating(false)} onSaved={() => { setCreating(false); list.reload(); }} />}
      {view && <Detail id={view} can={can} onClose={() => setView(null)} onChanged={list.reload} />}
    </>
  );
}
