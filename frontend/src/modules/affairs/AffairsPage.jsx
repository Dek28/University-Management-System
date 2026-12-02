import { useState } from 'react';
import { FileDown, Lock, Plus } from 'lucide-react';
import { openBlob } from '../../components/AuthImage';
import Tabs, { useTab } from '../../components/Tabs';
import StudentPicker from '../../components/StudentPicker';
import { Badge, Button, Card, DataTable, EmptyState, ErrorState, Field, Modal, PageHeader, SearchInput, Spinner, StatCard } from '../../components/ui';
import { useApiQuery, useDebounced } from '../../hooks/useApi';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { affairsService } from '../../services/phase6Service';
import api, { toApiError } from '../../services/api';

const TYPES = ['complaint', 'suggestion', 'feedback', 'welfare', 'counseling', 'disciplinary', 'conduct'];
const STATUS_TONE = { open: 'amber', in_progress: 'blue', resolved: 'green', closed: 'grey' };
const when = (d) => new Date(d).toLocaleString();
const sel = 'rounded-lg border border-line bg-white px-3 py-2 text-sm';

function NewCase({ onClose, onSaved, can }) {
  const toast = useToast();
  const { user } = useAuth();
  const [student, setStudent] = useState(null);
  const [f, setF] = useState({ type: 'complaint', subject: '', description: '', assignToMe: false });
  const [busy, setBusy] = useState(false);
  const needsStudent = ['counseling', 'disciplinary', 'conduct'].includes(f.type);
  const save = async () => {
    setBusy(true);
    try { await affairsService.createCase({ type: f.type, subject: f.subject.trim(), ...(f.description ? { description: f.description } : {}), ...(student ? { student: student._id } : {}), ...(f.assignToMe || f.type === 'counseling' ? { assignedTo: user.id } : {}) }); toast.success('Case opened'); onSaved(); }
    catch (e) { toast.error(toApiError(e).message); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title="New student affairs case" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={f.subject.trim().length < 3 || (needsStudent && !student)} onClick={save}>Open case</Button></>}>
      <div className="grid gap-4">
        <Field as="select" label="Type" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{TYPES.filter((t) => t !== 'counseling' || can('affairs.counseling.manage')).map((t) => <option key={t} value={t}>{t}</option>)}</Field>
        <StudentPicker value={student} onChange={setStudent} label={needsStudent ? 'Student (required)' : 'Student (optional)'} />
        <Field label="Subject" required value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} />
        <Field label="Description" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.assignToMe} onChange={(e) => setF({ ...f, assignToMe: e.target.checked })} /> Assign to me</label>
      </div>
      {['counseling', 'welfare', 'disciplinary'].includes(f.type) && <p className="mt-3 flex items-center gap-2 text-xs text-muted"><Lock size={14} /> This type of case is confidential: only the assigned officer and authorised counselors can see it.</p>}
    </Modal>
  );
}

function CounselingSection({ id }) {
  const toast = useToast();
  const q = useApiQuery(() => affairsService.counseling(id), [id]);
  const [text, setText] = useState('');
  const add = async () => { try { await affairsService.addCounseling(id, text.trim()); setText(''); toast.success('Confidential note saved (encrypted)'); q.reload(); } catch (e) { toast.error(toApiError(e).message); } };
  return (
    <section className="rounded-lg border border-line p-3"><h3 className="mb-2 flex items-center gap-2 text-sm font-semibold"><Lock size={14} /> Confidential counseling notes</h3>
      {q.loading && !q.data ? <Spinner /> : q.error ? <p className="text-sm text-muted">{q.error.status === 403 ? 'You are not authorised to read these notes.' : q.error.message}</p> : (
        <ul className="mb-3 space-y-2 text-sm">{q.data.data.map((n) => <li key={n._id} className="rounded bg-surface p-2"><span className="text-xs text-muted">{n.author} · {when(n.createdAt)}</span><p>{n.text}</p></li>)}{!q.data.data.length && <li className="text-muted">No notes yet.</li>}</ul>)}
      <div className="flex gap-2"><Field label="New note" className="flex-1" value={text} onChange={(e) => setText(e.target.value)} /><Button className="self-end" disabled={text.trim().length < 2} onClick={add}>Save</Button></div>
      </section>
  );
}

function CaseDetail({ id, onClose, onChanged, can }) {
  const toast = useToast();
  const { user } = useAuth();
  const q = useApiQuery(() => affairsService.getCase(id), [id]);
  const [note, setNote] = useState(''); const [internal, setInternal] = useState(false);
  const c = q.data?.data;
  const refresh = () => { q.reload(); onChanged(); };
  const act = async (fn, ok) => { try { await fn(); if (ok) toast.success(ok); refresh(); } catch (e) { toast.error(toApiError(e).message); } };
  return (
    <Modal open onClose={onClose} title={c ? `${c.caseNo} — ${c.subject}` : 'Case'} size="lg">
      {!c ? <Spinner /> : <div className="space-y-4">
        <p className="flex flex-wrap items-center gap-2 text-sm"><Badge tone="blue">{c.type}</Badge><Badge tone={STATUS_TONE[c.status]}>{c.status.replace('_', ' ')}</Badge>{c.confidential && <Badge tone="amber"><Lock size={11} className="mr-1 inline" />confidential</Badge>}
          {c.student && <span>· {c.student.fullName} ({c.student.studentId})</span>} · assigned to {c.assignedTo?.fullName || 'nobody yet'}</p>
        {c.description && <p className="rounded-lg bg-surface p-3 text-sm">{c.description}</p>}
        {can('affairs.case.manage') && <div className="flex flex-wrap gap-2"><select aria-label="Change status" className={sel} value={c.status} onChange={(e) => act(() => affairsService.updateCase(id, { status: e.target.value }), 'Status updated')}>{['open', 'in_progress', 'resolved', 'closed'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}</select>
          {String(c.assignedTo?._id) !== String(user.id) && <Button variant="secondary" onClick={() => act(() => affairsService.updateCase(id, { assignedTo: user.id }), 'Assigned to you')}>Assign to me</Button>}</div>}
        <section><h3 className="mb-1 text-sm font-semibold">Timeline</h3><ol className="space-y-1.5 text-sm">{c.timeline.map((t, i) => <li key={i} className="rounded border border-line px-2 py-1"><span className="text-xs text-muted">{when(t.at)} · {t.by?.fullName || 'system'} · {t.action}{t.internal && ' · internal'}</span>{t.note && <p>{t.note}</p>}</li>)}</ol></section>
        {can('affairs.case.manage') && <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto] sm:items-end"><Field label="Add a note" value={note} onChange={(e) => setNote(e.target.value)} />
          <label className="flex items-center gap-1.5 pb-2 text-sm"><input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} /> Staff only</label>
          <Button disabled={note.trim().length < 2} onClick={() => act(async () => { await affairsService.addNote(id, { note: note.trim(), internal }); setNote(''); }, 'Note added')}>Add note</Button></div>}
        {['counseling', 'welfare'].includes(c.type) && (can('affairs.counseling.view') || can('affairs.counseling.manage')) && <CounselingSection id={id} />}
      </div>}
    </Modal>
  );
}

function Cases({ can }) {
  const [q, setQ] = useState(''); const [type, setType] = useState(''); const [status, setStatus] = useState(''); const [mine, setMine] = useState(false); const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false); const [view, setView] = useState(null);
  const dq = useDebounced(q);
  const list = useApiQuery(() => affairsService.cases({ q: dq, type, status, mine: mine ? 'true' : undefined, page, limit: 10 }), [dq, type, status, mine, page]);
  const columns = [
    { key: 'n', header: 'Case', render: (c) => <button className="text-left font-medium text-primary-700" onClick={() => setView(c._id)}>{c.caseNo}<span className="block text-xs font-normal text-muted">{c.subject}</span></button> },
    { key: 't', header: 'Type', render: (c) => <>{c.type}{c.confidential && <Lock size={12} className="ml-1 inline text-warning-600" aria-label="confidential" />}</> },
    { key: 's', header: 'Student', render: (c) => (c.student ? `${c.student.fullName} (${c.student.studentId})` : '—') }, { key: 'a', header: 'Assigned', render: (c) => c.assignedTo?.fullName || '—' },
    { key: 'st', header: 'Status', render: (c) => <Badge tone={STATUS_TONE[c.status]}>{c.status.replace('_', ' ')}</Badge> }, { key: 'd', header: 'Opened', render: (c) => new Date(c.createdAt).toLocaleDateString() },
  ];
  return (
    <Card className="!p-0">
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-4">
        <SearchInput className="min-w-52 flex-1" value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Search case number or subject" />
        <select aria-label="Type" className={sel} value={type} onChange={(e) => { setType(e.target.value); setPage(1); }}><option value="">Type: all</option>{TYPES.map((t) => <option key={t}>{t}</option>)}</select>
        <select aria-label="Status" className={sel} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">Status: all</option>{['open', 'in_progress', 'resolved', 'closed'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}</select>
        <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={mine} onChange={(e) => { setMine(e.target.checked); setPage(1); }} /> Assigned to me</label>
        {can('affairs.case.manage') && <Button onClick={() => setCreating(true)}><Plus size={16} /> New case</Button>}
      </div>
      <DataTable columns={columns} rows={list.data?.data} meta={list.data?.meta} loading={list.loading} error={list.error} onRetry={list.reload} onPage={setPage} empty={<EmptyState title="No cases" message="Complaints, suggestions and welfare requests from students appear here." />} />
      {creating && <NewCase can={can} onClose={() => setCreating(false)} onSaved={() => { setCreating(false); list.reload(); }} />}
      {view && <CaseDetail id={view} can={can} onClose={() => setView(null)} onChanged={list.reload} />}
    </Card>
  );
}

function Disciplinary({ can }) {
  const toast = useToast();
  const list = useApiQuery(() => affairsService.disciplinary(), []);
  const [open, setOpen] = useState(false); const [student, setStudent] = useState(null);
  const [f, setF] = useState({ offence: '', sanction: '', examBan: false });
  const save = async () => { try { await affairsService.addDisciplinary({ student: student._id, offence: f.offence.trim(), sanction: f.sanction.trim(), examBan: f.examBan }); toast.success('Record added'); setOpen(false); setStudent(null); setF({ offence: '', sanction: '', examBan: false }); list.reload(); } catch (e) { toast.error(toApiError(e).message); } };
  if (list.error?.status === 403) return <Card><EmptyState title="Restricted" message="Disciplinary records are visible only to authorised student affairs staff." /></Card>;
  return (
    <Card className="!p-0" title="Disciplinary & conduct records" actions={can('affairs.case.manage') && <Button onClick={() => setOpen(true)}><Plus size={16} /> New record</Button>}>
      <DataTable rows={list.data?.data} loading={list.loading} error={list.error} onRetry={list.reload} rowKey={(r) => r._id} empty={<EmptyState title="No disciplinary records" />}
        columns={[{ key: 's', header: 'Student', render: (r) => `${r.student?.fullName} (${r.student?.studentId})` }, { key: 'o', header: 'Offence' }, { key: 'sa', header: 'Sanction', render: (r) => r.sanction }, { key: 'e', header: 'Exam ban', render: (r) => (r.examBan ? <Badge tone="red">yes</Badge> : 'no') }, { key: 'd', header: 'Date', render: (r) => new Date(r.createdAt).toLocaleDateString() }]} />
      {open && <Modal open onClose={() => setOpen(false)} title="New disciplinary record" footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={!student || f.offence.trim().length < 3 || f.sanction.trim().length < 3} onClick={save}>Save record</Button></>}>
        <div className="grid gap-3"><StudentPicker value={student} onChange={setStudent} /><Field label="Offence" value={f.offence} onChange={(e) => setF({ ...f, offence: e.target.value })} /><Field label="Sanction" value={f.sanction} onChange={(e) => setF({ ...f, sanction: e.target.value })} />
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.examBan} onChange={(e) => setF({ ...f, examBan: e.target.checked })} /> Exam ban applies</label></div></Modal>}
    </Card>
  );
}

function Clubs({ can }) {
  const toast = useToast();
  const list = useApiQuery(() => affairsService.clubs(), []);
  const [name, setName] = useState(''); const [open, setOpen] = useState(null); const [student, setStudent] = useState(null);
  const members = useApiQuery(() => (open ? affairsService.members(open._id) : Promise.resolve({ data: [] })), [open?._id]);
  const act = async (fn, ok) => { try { await fn(); toast.success(ok); list.reload(); members.reload(); setStudent(null); } catch (e) { toast.error(toApiError(e).message); } };
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
      <Card title="Clubs & associations" className="!p-0" actions={can('affairs.case.manage') && <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); act(() => affairsService.createClub({ name: name.trim() }), 'Club created').then(() => setName('')); }}><input aria-label="New club name" placeholder="New club name" value={name} onChange={(e) => setName(e.target.value)} className="rounded-lg border border-line px-3 py-1.5 text-sm" /><Button type="submit" disabled={name.trim().length < 2}><Plus size={15} /></Button></form>}>
        <DataTable rows={list.data?.data} loading={list.loading} error={list.error} rowKey={(c) => c._id} empty={<EmptyState title="No clubs yet" />}
          columns={[{ key: 'n', header: 'Club', render: (c) => <button className="font-medium text-primary-700" onClick={() => setOpen(c)}>{c.name}</button> }, { key: 'm', header: 'Members', render: (c) => c.members }, { key: 'l', header: 'Leaders', render: (c) => c.leaders?.map((l) => `${l.student?.fullName} (${l.role})`).join(', ') || '—' }]} />
      </Card>
      {open && <Card title={open.name}>
        {can('affairs.case.manage') && <div className="mb-3 space-y-2"><StudentPicker value={student} onChange={setStudent} label="Add member" /><Button disabled={!student} onClick={() => act(() => affairsService.join(open._id, student._id), 'Member added')}>Add to club</Button></div>}
        <ul className="space-y-1 text-sm">{(members.data?.data || []).map((m) => <li key={m._id} className="flex items-center justify-between gap-2"><span>{m.student.fullName} <span className="text-xs text-muted">{m.student.studentId}</span></span>
          {can('affairs.case.manage') && <span className="flex"><Button variant="ghost" aria-label={`Make ${m.student.fullName} president`} onClick={() => act(() => affairsService.setLeader(open._id, { student: m.student._id, role: 'President' }), 'Leader set')}>Lead</Button><Button variant="ghost" aria-label={`Remove ${m.student.fullName}`} onClick={() => act(() => affairsService.leave(open._id, m.student._id), 'Member removed')}>Remove</Button></span>}</li>)}
          {members.data && !members.data.data.length && <li className="text-muted">No members yet.</li>}</ul></Card>}
    </div>
  );
}

function IdCards({ can }) {
  const toast = useToast();
  const list = useApiQuery(() => affairsService.idCards(), []);
  const [student, setStudent] = useState(null); const [reason, setReason] = useState('');
  const issue = async () => { try { const r = await affairsService.issueIdCard(student._id, reason.trim()); toast.success(`Card ${r.data.cardNo} issued`); setStudent(null); setReason(''); list.reload(); } catch (e) { toast.error(toApiError(e).message); } };
  const pdf = async (c) => { try { openBlob((await api.get(`/affairs/id-cards/${c._id}/pdf`, { responseType: 'blob' })).data, `${c.cardNo}.pdf`); } catch (e) { toast.error(toApiError(e).message); } };
  return (
    <div className="grid gap-4 lg:grid-cols-[22rem_1fr]">
      {can('affairs.case.manage') && <Card title="Issue or replace an ID card" className="h-fit"><div className="space-y-3"><StudentPicker value={student} onChange={setStudent} /><Field label="Reason (needed to replace an existing card)" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Card lost" /><Button disabled={!student} onClick={issue}>Issue card</Button></div></Card>}
      <Card title="Issued cards" className="!p-0"><DataTable rows={list.data?.data} loading={list.loading} error={list.error} rowKey={(c) => c._id} empty={<EmptyState title="No ID cards issued yet" />}
        columns={[{ key: 'n', header: 'Card no.', render: (c) => c.cardNo }, { key: 's', header: 'Student', render: (c) => `${c.student?.fullName} (${c.student?.studentId})` }, { key: 'i', header: 'Issued', render: (c) => new Date(c.issuedAt).toLocaleDateString() }, { key: 'st', header: 'Status', render: (c) => <Badge tone={c.status === 'active' ? 'green' : 'grey'}>{c.status}</Badge> }, { key: 'pdf', header: '', render: (c) => <Button variant="secondary" onClick={() => pdf(c)}><FileDown size={16} /> Print card (PDF)</Button> }]} /></Card>
    </div>
  );
}

function Report() {
  const q = useApiQuery(() => affairsService.report(), []);
  if (q.loading && !q.data) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} onRetry={q.reload} />;
  const r = q.data.data;
  return (
    <div className="space-y-4"><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><StatCard label="Open cases" value={r.openCases} tone="amber" /><StatCard label="Active clubs" value={r.activeClubs} tone="blue" /><StatCard label="Active ID cards" value={r.activeIdCards} tone="green" />{r.disciplinaryRecords !== null && <StatCard label="Disciplinary records" value={r.disciplinaryRecords} tone="red" />}</div>
      <div className="grid gap-4 md:grid-cols-2"><Card title="Cases by type"><ul className="space-y-1 text-sm">{r.byType.map((t) => <li key={t.type} className="flex justify-between"><span>{t.type}</span><strong>{t.count}</strong></li>)}{!r.byType.length && <li className="text-muted">No cases.</li>}</ul></Card>
        <Card title="Cases by status"><ul className="space-y-1 text-sm">{r.byStatus.map((t) => <li key={t.status} className="flex justify-between"><span>{t.status.replace('_', ' ')}</span><strong>{t.count}</strong></li>)}{!r.byStatus.length && <li className="text-muted">No cases.</li>}</ul></Card></div>
      </div>
  );
}

export default function AffairsPage() {
  const { can } = useAuth();
  const tabs = [{ id: 'cases', label: 'Cases' }, { id: 'disciplinary', label: 'Disciplinary' }, { id: 'clubs', label: 'Clubs' }, { id: 'idcards', label: 'Student ID cards' }, { id: 'report', label: 'Report' }];
  const [tab, setTab] = useTab(tabs);
  return (
    <>
      <PageHeader title="Student Affairs" subtitle="Complaints, welfare, counseling, discipline, clubs and ID cards" />
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {tab === 'cases' && <Cases can={can} />}{tab === 'disciplinary' && <Disciplinary can={can} />}{tab === 'clubs' && <Clubs can={can} />}{tab === 'idcards' && <IdCards can={can} />}{tab === 'report' && <Report />}
    </>
  );
}
