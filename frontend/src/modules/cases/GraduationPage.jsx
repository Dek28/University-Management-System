import { useState } from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import Tabs, { useTab } from '../../components/Tabs';
import { Badge, Button, Card, DataTable, EmptyState, Modal, PageHeader, Spinner, StatCard } from '../../components/ui';
import { useApiQuery } from '../../hooks/useApi';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { graduationService } from '../../services/phase6Service';
import { toApiError } from '../../services/api';
import { ApprovalSteps, CaseActions, StatusPill, day } from './CasePanel';
import { money } from '../../services/examFinanceService';

function Detail({ id, onClose, onChanged, can }) {
  const toast = useToast();
  const q = useApiQuery(() => graduationService.get(id), [id]);
  const d = q.data?.data;
  const refresh = () => { q.reload(); onChanged(); };
  const act = async (fn, ok) => { try { await fn(); if (ok) toast.success(ok); refresh(); } catch (e) { toast.error(toApiError(e).message); } };
  const e = d?.eligibility;
  const editable = d && ['candidate', 'submitted'].includes(d.status) && can('graduation.assess');
  return (
    <Modal open onClose={onClose} title={d ? `Graduation — ${d.student.fullName}` : 'Graduation'} size="lg">
      {!d ? <Spinner /> : <div className="space-y-4">
        <p className="text-sm"><StatusPill status={d.status} /> · {d.student.studentId} · {d.program?.name} · student status <strong>{d.student.status}</strong></p>
        <div className="grid gap-3 sm:grid-cols-4">
          <StatCard label="Credits" value={`${e.creditsEarned}/${e.requiredCredits}`} tone={e.creditsEarned >= e.requiredCredits ? 'green' : 'amber'} />
          <StatCard label={`CGPA (min ${e.minCgpa})`} value={e.cgpa ?? '—'} tone={e.cgpa >= e.minCgpa ? 'green' : 'amber'} />
          <StatCard label="Fees owed" value={money(e.outstanding)} tone={e.outstanding === 0 ? 'green' : 'red'} />
          <StatCard label="Eligible" value={e.eligible ? 'Yes' : 'No'} tone={e.eligible ? 'green' : 'red'} />
        </div>
        {!e.eligible && <ul className="list-disc rounded-lg bg-warning-50 p-3 pl-7 text-sm text-warning-600">{e.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
        <section><h3 className="mb-1 text-sm font-semibold">Administrative clearance</h3>
          <ul className="divide-y divide-line rounded-lg border border-line">{e.checklist.map((c) => (
            <li key={c.item} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
              <span className="flex items-center gap-2">{c.done ? <CheckCircle2 size={16} className="text-success-600" aria-hidden /> : <XCircle size={16} className="text-muted" aria-hidden />}{c.item}{c.done && c.by && <span className="text-xs text-muted">— {c.by.fullName}</span>}</span>
              {editable && <Button variant="ghost" aria-label={`${c.done ? 'Unmark' : 'Mark'} ${c.item}`} onClick={() => act(() => graduationService.checklist(id, c.item, !c.done))}>{c.done ? 'Undo' : 'Mark done'}</Button>}</li>))}</ul></section>
        {d.steps?.length > 0 && <ApprovalSteps doc={d} />}
        {d.status === 'candidate' && can('graduation.assess') && <div className="flex gap-2"><Button variant="secondary" onClick={() => act(() => graduationService.assess(d.student._id), 'Eligibility refreshed')}>Re-check eligibility</Button>
          <Button disabled={!e.eligible} onClick={() => act(() => graduationService.submit(id), 'Submitted for approval')}>Submit for approval</Button></div>}
        <CaseActions doc={d} onApprove={graduationService.approve} onReject={graduationService.reject} onCancel={graduationService.cancel} canCancel={can('graduation.assess')} onChanged={refresh} />
        {d.status === 'approved' && <p className="rounded-lg bg-success-50 p-3 text-sm text-success-600">Graduated on {day(d.graduationDate)} · degree no. <strong>{d.degreeNo}</strong>. The alumni record and certificates were created automatically.</p>}
      </div>}
    </Modal>
  );
}

export default function GraduationPage() {
  const { can } = useAuth();
  const toast = useToast();
  const tabs = [...(can('graduation.assess') ? [{ id: 'candidates', label: 'Candidates' }] : []), { id: 'cases', label: 'Graduation cases' }];
  const [tab, setTab] = useTab(tabs);
  const [page, setPage] = useState(1); const [view, setView] = useState(null); const [busy, setBusy] = useState('');
  const candidates = useApiQuery(() => (can('graduation.assess') ? graduationService.candidates({ page, limit: 10 }) : Promise.resolve({ data: [] })), [page, tab]);
  const cases = useApiQuery(() => graduationService.list({ page, limit: 10 }), [page, tab]);
  const assess = async (c) => { setBusy(c._id); try { const r = await graduationService.assess(c._id); toast.success('Eligibility assessed'); candidates.reload(); cases.reload(); setView(r.data._id); } catch (e) { toast.error(toApiError(e).message); } finally { setBusy(''); } };
  const candCols = [
    { key: 's', header: 'Student', render: (c) => <span>{c.fullName}<span className="block text-xs text-muted">{c.studentId}</span></span> }, { key: 'p', header: 'Program', render: (c) => c.program },
    { key: 'cr', header: 'Credits', render: (c) => `${c.creditsEarned}/${c.requiredCredits}` }, { key: 'g', header: 'CGPA', render: (c) => c.cgpa }, { key: 'a', header: '', render: (c) => <Button loading={busy === c._id} onClick={() => assess(c)}>Assess eligibility</Button> },
  ];
  const caseCols = [
    { key: 's', header: 'Student', render: (r) => <button className="text-left font-medium text-primary-700" onClick={() => setView(r._id)}>{r.student.fullName}<span className="block text-xs font-normal text-muted">{r.student.studentId}</span></button> },
    { key: 'p', header: 'Program', render: (r) => r.program?.name }, { key: 'e', header: 'Eligible', render: (r) => <Badge tone={r.eligibility.eligible ? 'green' : 'amber'}>{r.eligibility.eligible ? 'yes' : 'not yet'}</Badge> },
    { key: 'st', header: 'Status', render: (r) => <StatusPill status={r.status} /> }, { key: 'n', header: 'Waiting for', render: (r) => r.nextAction?.label || '—' },
  ];
  return (
    <>
      <PageHeader title="Graduation & Certification" subtitle="Official graduation: credits, CGPA, fees and clearances, then Dean and Registrar approval" />
      <Tabs tabs={tabs} value={tab} onChange={(t) => { setTab(t); setPage(1); }} />
      {tab === 'candidates' && <Card className="!p-0"><DataTable columns={candCols} rows={candidates.data?.data} meta={candidates.data?.meta} loading={candidates.loading} error={candidates.error} onRetry={candidates.reload} onPage={setPage}
        empty={<EmptyState title="No candidates yet" message="Active students appear here once they have earned all program credits with a CGPA above the minimum. Finishing marks alone does not graduate anyone." />} /></Card>}
      {tab === 'cases' && <Card className="!p-0"><DataTable columns={caseCols} rows={cases.data?.data} meta={cases.data?.meta} loading={cases.loading} error={cases.error} onRetry={cases.reload} onPage={setPage} empty={<EmptyState title="No graduation cases" />} /></Card>}
      {view && <Detail id={view} can={can} onClose={() => setView(null)} onChanged={() => { cases.reload(); candidates.reload(); }} />}
    </>
  );
}
