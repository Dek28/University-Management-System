import { useMemo, useState } from 'react';
import { Ban, FileDown, History, Pencil, RefreshCcw, ShieldCheck } from 'lucide-react';
import { openBlob } from '../../components/AuthImage';
import { Badge, Button, Card, DataTable, EmptyState, ErrorState, Field, Modal, SearchInput, Spinner } from '../../components/ui';
import { useApiQuery, useDebounced } from '../../hooks/useApi';
import { useToast } from '../../context/ToastContext';
import { clearanceService, examService, money } from '../../services/examFinanceService';
import api, { toApiError } from '../../services/api';

const TONE = { Cleared: 'green', ClearedByException: 'blue', Revoked: 'red' };
const day = (d) => (d ? new Date(d).toLocaleDateString() : '—');
const sel = 'rounded-lg border border-line bg-white px-3 py-2 text-sm';

function ReasonModal({ title, confirm, danger, onClose, onSubmit, minLength = 10 }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal open onClose={onClose} title={title} size="sm" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button>
      <Button variant={danger ? 'danger' : 'primary'} loading={busy} disabled={reason.trim().length < minLength} onClick={async () => { setBusy(true); try { await onSubmit(reason.trim()); } finally { setBusy(false); } }}>{confirm}</Button></>}>
      <Field label={`Reason (kept in the audit log, min. ${minLength} characters)`} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
    </Modal>
  );
}

function PolicyCards({ can }) {
  const toast = useToast();
  const q = useApiQuery(() => clearanceService.policies(), []);
  const [edit, setEdit] = useState(null);
  const [form, setForm] = useState({});
  const open = (p) => { setEdit(p); setForm({ requiredPercent: p.requiredPercent, countScholarshipAsPaid: p.countScholarshipAsPaid, requireVerifiedPayment: p.requireVerifiedPayment, allowExemptions: p.allowExemptions }); };
  const save = async () => { try { await clearanceService.updatePolicy(edit._id, { ...form, requiredPercent: Number(form.requiredPercent) }); toast.success('Clearance policy updated'); setEdit(null); q.reload(); } catch (e) { toast.error(toApiError(e).message); } };
  return (
    <Card title="Clearance policy" className="mb-4">
      <p className="mb-3 text-sm text-muted">The share of invoiced fees (up to the examination period) a student must have paid to be cleared. Set per examination type; changes apply immediately and are audited.</p>
      <div className="grid gap-3 sm:grid-cols-3">{(q.data?.data || []).map((p) => (
        <div key={p._id} className="rounded-lg border border-line p-3">
          <div className="flex items-start justify-between"><p className="font-semibold">{p.clearanceType?.name}</p>{can('clearance.policy.manage') && <Button variant="ghost" aria-label={`Edit policy ${p.clearanceType?.name}`} onClick={() => open(p)}><Pencil size={15} /></Button>}</div>
          <p className="text-2xl font-bold">{p.requiredPercent}%<span className="ml-1 text-sm font-normal text-muted">paid required</span></p>
          <ul className="mt-1 text-xs text-muted"><li>Scholarships {p.countScholarshipAsPaid ? 'count as paid' : 'do not count as paid'}</li><li>{p.requireVerifiedPayment ? 'Verified payments only' : 'Recorded payments count'}</li><li>Exemptions {p.allowExemptions ? 'allowed' : 'not allowed'}</li></ul>
        </div>))}</div>
      {edit && (
        <Modal open onClose={() => setEdit(null)} title={`Edit policy — ${edit.clearanceType?.name}`} size="sm" footer={<><Button variant="secondary" onClick={() => setEdit(null)}>Cancel</Button><Button onClick={save} disabled={form.requiredPercent === '' || Number(form.requiredPercent) < 0 || Number(form.requiredPercent) > 100}>Save policy</Button></>}>
          <div className="space-y-3"><Field label="Required payment (%)" type="number" min="0" max="100" value={form.requiredPercent} onChange={(e) => setForm({ ...form, requiredPercent: e.target.value })} />
            {[['countScholarshipAsPaid', 'Scholarships count as paid'], ['requireVerifiedPayment', 'Only verified payments count'], ['allowExemptions', 'Approved exemptions waive the requirement']].map(([k, t]) => <label key={k} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.checked })} /> {t}</label>)}</div>
        </Modal>)}
    </Card>
  );
}

function HistoryModal({ id, onClose }) {
  const q = useApiQuery(async () => (await api.get(`/clearance/${id}`)).data, [id]);
  const c = q.data?.data;
  return (
    <Modal open onClose={onClose} title="Clearance history" size="sm">
      {!c ? <Spinner /> : <><p className="text-sm"><strong>{c.verificationNo}</strong> · {c.student.fullName} · <Badge tone={TONE[c.status]}>{c.status}</Badge></p>
        {c.exceptionReason && <p className="mt-1 text-sm text-muted">Exception: {c.exceptionReason}</p>}
        <ol className="mt-3 space-y-2 text-sm">{c.approvals.map((a) => <li key={a._id} className="rounded-lg border border-line p-2"><strong className="capitalize">{a.action}</strong> by {a.by?.fullName} · {new Date(a.at).toLocaleString()}{a.reason && <span className="block text-muted">{a.reason}</span>}</li>)}</ol></>}
    </Modal>
  );
}

function Cards({ exam, can }) {
  const toast = useToast();
  const [q, setQ] = useState(''); const [status, setStatus] = useState(''); const [page, setPage] = useState(1);
  const [revoking, setRevoking] = useState(null); const [history, setHistory] = useState(null);
  const dq = useDebounced(q);
  const list = useApiQuery(() => clearanceService.list({ exam, q: dq, status, page, limit: 10 }), [exam, dq, status, page]);
  const pdf = async (c) => { try { openBlob((await api.get(`/clearance/${c._id}/card.pdf`, { responseType: 'blob' })).data, `${c.verificationNo}.pdf`); } catch (e) { toast.error(toApiError(e).message); } };
  const reissue = async (c) => { try { const r = (await clearanceService.reissue(c._id)).data; toast.success(`New card issued: ${r.verificationNo}`); list.reload(); } catch (e) { toast.error(toApiError(e).message); } };
  const cols = [
    { key: 'n', header: 'Reference', render: (c) => <strong>{c.verificationNo}</strong> }, { key: 's', header: 'Student', render: (c) => <span>{c.student?.fullName}<span className="block text-xs text-muted">{c.student?.studentId}</span></span> },
    { key: 'e', header: 'Examination', render: (c) => c.exam?.name }, { key: 'i', header: 'Issued', render: (c) => day(c.issueDate) },
    { key: 'st', header: 'Status', render: (c) => <Badge tone={TONE[c.status]}>{c.status === 'ClearedByException' ? 'Cleared (exception)' : c.status}</Badge> },
    { key: 'a', header: 'Actions', render: (c) => (
      <div className="flex gap-1">
        <Button variant="ghost" aria-label={`Card PDF ${c.verificationNo}`} title="Download / print card" onClick={() => pdf(c)}><FileDown size={15} /></Button>
        <Button variant="ghost" aria-label={`History ${c.verificationNo}`} title="Approval history" onClick={() => setHistory(c._id)}><History size={15} /></Button>
        {can('clearance.revoke') && c.status !== 'Revoked' && <Button variant="ghost" aria-label={`Revoke ${c.verificationNo}`} title="Revoke card" onClick={() => setRevoking(c)}><Ban size={15} className="text-danger-600" /></Button>}
        {can('clearance.revoke') && c.status === 'Revoked' && <Button variant="ghost" aria-label={`Reissue ${c.verificationNo}`} title="Reissue card" onClick={() => reissue(c)}><RefreshCcw size={15} /></Button>}
      </div>) },
  ];
  return (
    <Card title="Issued clearance cards" className="!p-0">
      <div className="flex flex-wrap gap-2 border-b border-line p-4">
        <SearchInput className="min-w-52 flex-1" value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Search student ID, name or reference number" />
        <select aria-label="Status" className={sel} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">Status: all</option><option value="Cleared">Cleared</option><option value="ClearedByException">Cleared by exception</option><option value="Revoked">Revoked</option></select>
      </div>
      <DataTable columns={cols} rows={list.data?.data} meta={list.data?.meta} loading={list.loading} error={list.error} onRetry={list.reload} onPage={setPage} empty={<EmptyState title="No clearance cards issued yet" message="Run the clearance evaluation above, then approve eligible students." />} />
      {revoking && <ReasonModal title={`Revoke ${revoking.verificationNo}`} confirm="Revoke card" danger onClose={() => setRevoking(null)} onSubmit={async (reason) => { try { await clearanceService.revoke(revoking._id, reason); toast.success('Card revoked'); setRevoking(null); list.reload(); } catch (e) { toast.error(toApiError(e).message); } }} />}
      {history && <HistoryModal id={history} onClose={() => setHistory(null)} />}
    </Card>
  );
}

export default function ClearancePanel({ can }) {
  const toast = useToast();
  const exams = useApiQuery(() => examService.list({ limit: 50 }), []);
  const [exam, setExam] = useState('');
  const [run, setRun] = useState(null);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState(new Set());
  const [exception, setException] = useState(null);
  const [refresh, setRefresh] = useState(0);

  const evaluate = async (id = exam) => {
    setBusy(true);
    try { const r = (await clearanceService.run(id)).data; setRun(r); setPicked(new Set(r.rows.filter((x) => x.eligible && !x.clearance).map((x) => x.student._id))); }
    catch (e) { toast.error(toApiError(e).message); setRun(null); } finally { setBusy(false); }
  };
  const approve = async (ids) => {
    setBusy(true);
    try {
      const r = (await clearanceService.approve(exam, ids)).data;
      const skipped = r.results.filter((x) => x.result === 'skipped');
      toast.success(`${r.cleared} card(s) issued${skipped.length ? `, ${skipped.length} skipped (${[...new Set(skipped.map((s) => s.message))].join('; ')})` : ''}`);
      await evaluate(); setRefresh((n) => n + 1);
    } catch (e) { toast.error(toApiError(e).message); } finally { setBusy(false); }
  };
  const toggle = (id) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const rows = run?.rows || [];
  const columns = useMemo(() => [
    ...(can('clearance.approve') ? [{ key: 'sel', header: '', render: (r) => (r.eligible && !r.clearance ? <input type="checkbox" aria-label={`Select ${r.student.fullName}`} checked={picked.has(r.student._id)} onChange={() => toggle(r.student._id)} /> : null) }] : []),
    { key: 's', header: 'Student', render: (r) => <span>{r.student.fullName}<span className="block text-xs text-muted">{r.student.studentId} · {r.student.program?.name}</span></span> },
    { key: 'p', header: 'Paid', render: (r) => <span>{r.evaluation.paidPercent}%<span className="block text-xs text-muted">of {money(r.evaluation.grossDue)}</span></span> },
    { key: 'o', header: 'Outstanding', render: (r) => money(r.evaluation.outstanding) },
    { key: 'st', header: 'Status', render: (r) => (r.clearance ? <Badge tone={TONE[r.clearance.status]}>{r.clearance.verificationNo}</Badge> : r.byExemption ? <Badge tone="blue">Exempt — can be approved</Badge> : r.eligible ? <Badge tone="green">Eligible</Badge> : <Badge tone="amber">Not eligible</Badge>) },
    { key: 'a', header: '', render: (r) => (!r.clearance && !r.eligible && can('clearance.exception') ? <Button variant="ghost" aria-label={`Grant exception for ${r.student.fullName}`} onClick={() => setException(r.student)}>Grant exception</Button> : null) },
  ], [picked, can]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <PolicyCards can={can} />
      {can('clearance.run') && (
        <Card title="Clearance run" className="mb-4">
          <div className="flex flex-wrap items-end gap-3">
            <Field as="select" label="Examination period" className="min-w-64 flex-1" value={exam} onChange={(e) => { setExam(e.target.value); setRun(null); }}><option value="">Select…</option>{(exams.data?.data || []).map((x) => <option key={x._id} value={x._id}>{x.name} — {x.assessmentType?.name}</option>)}</Field>
            <Button loading={busy && !run} disabled={!exam} onClick={() => evaluate()}><ShieldCheck size={16} /> Evaluate registered students</Button>
          </div>
          {exams.error && <ErrorState error={exams.error} onRetry={exams.reload} />}
          {run && <div className="mt-4">
            <p className="mb-2 text-sm text-muted">{run.summary.registered} registered · <strong>{run.summary.eligible}</strong> eligible · {run.summary.cleared} already cleared — policy: {run.policy.requiredPercent}% paid{run.policy.requireVerifiedPayment ? ' (verified payments)' : ''}.</p>
            <DataTable columns={columns} rows={rows} rowKey={(r) => r.student._id} empty={<EmptyState title="No registered students" message="Students appear here once they are registered for courses of this examination." />} />
            {can('clearance.approve') && <div className="mt-3 flex flex-wrap gap-2"><Button loading={busy} disabled={!picked.size} onClick={() => approve([...picked])}>Approve {picked.size || ''} selected & issue cards</Button>
              <Button variant="secondary" disabled={!rows.some((r) => r.eligible && !r.clearance)} onClick={() => approve(rows.filter((r) => r.eligible && !r.clearance).map((r) => r.student._id))}>Approve all eligible</Button></div>}
          </div>}
        </Card>
      )}
      <Cards key={`${exam}-${refresh}`} exam={exam} can={can} />
      {exception && <ExceptionModal student={exception} exam={exam} onClose={() => setException(null)} onDone={() => { setException(null); evaluate(); setRefresh((n) => n + 1); }} />}
    </>
  );
}

function ExceptionModal({ student, exam, onClose, onDone }) {
  const toast = useToast();
  return (
    <ReasonModal title={`Special financial approval — ${student.fullName}`} confirm="Grant clearance" onClose={onClose}
      onSubmit={async (reason) => { try { await clearanceService.exception({ student: student._id, exam, reason }); toast.success('Clearance granted by exception'); onDone(); } catch (e) { toast.error(toApiError(e).message); } }} />
  );
}
