import { useState } from 'react';
import { Ban, FileDown } from 'lucide-react';
import { openBlob } from '../../components/AuthImage';
import { Badge, Button, Card, DataTable, EmptyState, Field, Modal, PageHeader, SearchInput, Spinner } from '../../components/ui';
import { useApiQuery, useDebounced } from '../../hooks/useApi';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { alumniService } from '../../services/phase6Service';
import api, { toApiError } from '../../services/api';
import { day } from './CasePanel';

function Detail({ id, canManage, onClose, onChanged }) {
  const toast = useToast();
  const q = useApiQuery(() => alumniService.get(id), [id]);
  const a = q.data?.data;
  const [form, setForm] = useState(null);
  const [revoking, setRevoking] = useState(null); const [reason, setReason] = useState('');
  const e = form || { employer: a?.employment?.employer || '', title: a?.employment?.title || '', membershipStatus: a?.membershipStatus };
  const save = async () => { try { await alumniService.update(id, { employment: { employer: e.employer, title: e.title }, membershipStatus: e.membershipStatus }); toast.success('Alumni record updated'); setForm(null); q.reload(); onChanged(); } catch (err) { toast.error(toApiError(err).message); } };
  const pdf = async (c) => { try { openBlob((await api.get(`/certificates/${c._id}/pdf`, { responseType: 'blob' })).data, `${c.number}.pdf`); } catch (err) { toast.error(toApiError(err).message); } };
  const revoke = async () => { try { await alumniService.revoke(revoking._id, reason.trim()); toast.success('Certificate revoked'); setRevoking(null); setReason(''); q.reload(); } catch (err) { toast.error(toApiError(err).message); } };
  return (
    <Modal open onClose={onClose} title={a ? a.snapshot.fullName : 'Alumnus'} size="lg">
      {!a ? <Spinner /> : <div className="space-y-4">
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          <div><dt className="text-muted">Student ID (permanent)</dt><dd className="font-medium">{a.studentId}</dd></div><div><dt className="text-muted">Graduated</dt><dd className="font-medium">{day(a.snapshot.graduationDate)}</dd></div>
          <div><dt className="text-muted">Program</dt><dd className="font-medium">{a.snapshot.program} ({a.snapshot.degree})</dd></div><div><dt className="text-muted">Faculty / department</dt><dd className="font-medium">{a.snapshot.faculty} · {a.snapshot.department}</dd></div>
          <div><dt className="text-muted">Email</dt><dd className="font-medium">{a.snapshot.email || '—'}</dd></div><div><dt className="text-muted">Phone</dt><dd className="font-medium">{a.snapshot.phone || '—'}</dd></div>
        </dl>
        <section><h3 className="mb-1 text-sm font-semibold">Certificates</h3>
          <ul className="divide-y divide-line rounded-lg border border-line">{a.certificates.map((c) => (
            <li key={c._id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"><span><strong className="capitalize">{c.type}</strong> · {c.number} · code {c.verificationCode} {c.revokedAt && <Badge tone="red">revoked</Badge>}</span>
              <span className="flex gap-1"><Button variant="ghost" aria-label={`Download ${c.type} PDF`} onClick={() => pdf(c)}><FileDown size={15} /></Button>{canManage && !c.revokedAt && <Button variant="ghost" aria-label={`Revoke ${c.type}`} onClick={() => setRevoking(c)}><Ban size={15} className="text-danger-600" /></Button>}</span></li>))}</ul></section>
        <section className="space-y-3 border-t border-line pt-3"><h3 className="text-sm font-semibold">Employment & membership</h3>
          <div className="grid gap-3 sm:grid-cols-3"><Field label="Employer" value={e.employer} disabled={!canManage} onChange={(ev) => setForm({ ...e, employer: ev.target.value })} /><Field label="Job title" value={e.title} disabled={!canManage} onChange={(ev) => setForm({ ...e, title: ev.target.value })} />
            <Field as="select" label="Membership" value={e.membershipStatus} disabled={!canManage} onChange={(ev) => setForm({ ...e, membershipStatus: ev.target.value })}><option value="active">Active</option><option value="inactive">Inactive</option></Field></div>
          {canManage && <Button disabled={!form} onClick={save}>Save changes</Button>}</section>
        {revoking && <Modal open onClose={() => setRevoking(null)} title={`Revoke ${revoking.number}`} size="sm" footer={<><Button variant="secondary" onClick={() => setRevoking(null)}>Cancel</Button><Button variant="danger" disabled={reason.trim().length < 10} onClick={revoke}>Revoke</Button></>}>
          <Field label="Reason (min. 10 characters)" value={reason} onChange={(ev) => setReason(ev.target.value)} autoFocus /></Modal>}
      </div>}
    </Modal>
  );
}

export default function AlumniPage() {
  const { can } = useAuth();
  const [q, setQ] = useState(''); const [year, setYear] = useState(''); const [page, setPage] = useState(1); const [view, setView] = useState(null);
  const dq = useDebounced(q);
  const list = useApiQuery(() => alumniService.list({ q: dq, year: year || undefined, page, limit: 10 }), [dq, year, page]);
  const columns = [
    { key: 'n', header: 'Alumnus', render: (a) => <button className="text-left font-medium text-primary-700" onClick={() => setView(a._id)}>{a.snapshot.fullName}<span className="block text-xs font-normal text-muted">{a.studentId}</span></button> },
    { key: 'p', header: 'Program', render: (a) => a.snapshot.program }, { key: 'y', header: 'Graduated', render: (a) => a.snapshot.graduationYear },
    { key: 'e', header: 'Employment', render: (a) => [a.employment?.title, a.employment?.employer].filter(Boolean).join(' · ') || '—' }, { key: 'm', header: 'Membership', render: (a) => <Badge tone={a.membershipStatus === 'active' ? 'green' : 'grey'}>{a.membershipStatus}</Badge> },
  ];
  return (
    <>
      <PageHeader title="Alumni" subtitle="Created automatically when a graduation is officially approved" />
      <Card className="!p-0">
        <div className="flex flex-wrap gap-2 border-b border-line p-4"><SearchInput className="min-w-52 flex-1" value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Search name, student ID or program" />
          <input aria-label="Graduation year" type="number" placeholder="Year" className="w-28 rounded-lg border border-line bg-white px-3 py-2 text-sm" value={year} onChange={(e) => { setYear(e.target.value); setPage(1); }} /></div>
        <DataTable columns={columns} rows={list.data?.data} meta={list.data?.meta} loading={list.loading} error={list.error} onRetry={list.reload} onPage={setPage} empty={<EmptyState title="No alumni yet" message="Alumni records appear when the Registrar approves a graduation." />} />
      </Card>
      {view && <Detail id={view} canManage={can('alumni.manage')} onClose={() => setView(null)} onChanged={list.reload} />}
    </>
  );
}
