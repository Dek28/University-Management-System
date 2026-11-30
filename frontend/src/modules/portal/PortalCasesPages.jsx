import { useRef, useState } from 'react';
import { Paperclip } from 'lucide-react';
import { Badge, Button, Card, EmptyState, ErrorState, Field, Modal, PageHeader, Spinner } from '../../components/ui';
import { OpenEvents } from '../events/EventsPage';
import { ApprovalSteps, StatusPill, day } from '../cases/CasePanel';
import { useApiQuery } from '../../hooks/useApi';
import { useAcademicOptions } from '../../hooks/useLookups';
import { useToast } from '../../context/ToastContext';
import { portalCases } from '../../services/phase6Service';
import { toApiError } from '../../services/api';

const CATS = ['financial', 'health', 'personal', 'family', 'academic', 'employment', 'other'];
const today = () => new Date().toISOString().slice(0, 10);
const NO_ID = '000000000000000000000000';

function SuspensionForm({ onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState({ category: 'health', notes: '', startDate: today(), expectedReturnDate: '' });
  const [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); try { await portalCases.applySuspension({ reason: { category: f.category, ...(f.notes ? { notes: f.notes } : {}) }, startDate: f.startDate, expectedReturnDate: f.expectedReturnDate }); toast.success('Application submitted'); onSaved(); } catch (e) { toast.error(toApiError(e).message); } finally { setBusy(false); } };
  return (
    <Modal open onClose={onClose} title="Apply to suspend my studies" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={!f.expectedReturnDate} onClick={save}>Submit application</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field as="select" label="Reason" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{CATS.map((c) => <option key={c}>{c}</option>)}</Field><span />
        <Field label="Start date" type="date" min={today()} value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} /><Field label="Expected return" type="date" min={f.startDate} value={f.expectedReturnDate} onChange={(e) => setF({ ...f, expectedReturnDate: e.target.value })} hint="At most 24 months" />
        <Field label="Notes" className="sm:col-span-2" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
      </div>
      <p className="mt-3 text-xs text-muted">Your Dean reviews first, then the Registrar. Your status changes only after approval. You can attach supporting documents after submitting.</p>
    </Modal>
  );
}

function TransferForm({ onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState({ type: 'external', reason: '', destinationInstitution: '', faculty: '', department: '', program: '' });
  const [busy, setBusy] = useState(false);
  const faculties = useAcademicOptions('faculties');
  const departments = useAcademicOptions('departments', undefined, { faculty: f.faculty || NO_ID });
  const programs = useAcademicOptions('programs', undefined, { department: f.department || NO_ID });
  const internal = f.type === 'internal';
  const ready = f.reason.trim().length >= 10 && (internal ? f.program : f.destinationInstitution.trim());
  const save = async () => {
    setBusy(true);
    try { await portalCases.applyTransfer({ type: f.type, reason: f.reason.trim(), ...(internal ? { to: { faculty: f.faculty, department: f.department, program: f.program } } : { destinationInstitution: f.destinationInstitution.trim() }) }); toast.success('Application submitted'); onSaved(); }
    catch (e) { toast.error(toApiError(e).message); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title="Apply for a transfer" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={!ready} onClick={save}>Submit application</Button></>}>
      <div className="grid gap-4">
        <div role="radiogroup" aria-label="Transfer type" className="flex gap-2">{[['external', 'To another institution'], ['internal', 'Within SOS University']].map(([v, t]) => <button key={v} role="radio" aria-checked={f.type === v} onClick={() => setF({ ...f, type: v })} className={`rounded-lg border px-3 py-1.5 text-sm ${f.type === v ? 'border-primary-600 bg-primary-50 text-primary-700' : 'border-line'}`}>{t}</button>)}</div>
        {internal ? <>
          <Field as="select" label="New faculty" value={f.faculty} onChange={(e) => setF({ ...f, faculty: e.target.value, department: '', program: '' })}><option value="">Select…</option>{faculties.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Field>
          <Field as="select" label="New department" value={f.department} onChange={(e) => setF({ ...f, department: e.target.value, program: '' })}><option value="">Select…</option>{departments.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Field>
          <Field as="select" label="New program" value={f.program} onChange={(e) => setF({ ...f, program: e.target.value })}><option value="">Select…</option>{programs.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Field></>
          : <Field label="Destination institution" value={f.destinationInstitution} onChange={(e) => setF({ ...f, destinationInstitution: e.target.value })} />}
        <Field label="Reason (min. 10 characters)" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
      </div>
    </Modal>
  );
}

function CaseCard({ doc, title, children }) {
  return <Card><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-semibold">{title}</p></div><StatusPill status={doc.status} /></div><div className="mt-2 text-sm">{children}</div>{doc.steps?.length > 0 && <div className="mt-3"><ApprovalSteps doc={doc} /></div>}</Card>;
}

export function PortalApplicationsPage() {
  const toast = useToast();
  const file = useRef(null);
  const susp = useApiQuery(() => portalCases.suspensions(), []);
  const tr = useApiQuery(() => portalCases.transfers(), []);
  const [modal, setModal] = useState(null); const [target, setTarget] = useState(null);
  const [ext, setExt] = useState({ date: '', reason: '' }); const [res, setRes] = useState(today());
  const reload = () => { susp.reload(); tr.reload(); setModal(null); };
  const attach = async (e) => { const fl = e.target.files[0]; if (!fl) return; try { await (target.kind === 'transfer' ? portalCases.uploadTransferDoc(target.id, fl) : portalCases.uploadSuspensionDoc(target.id, fl)); toast.success('Document attached'); } catch (err) { toast.error(toApiError(err).message); } finally { e.target.value = ''; } };
  const pick = (kind, id) => { setTarget({ kind, id }); file.current.click(); };
  const run = async (fn, ok) => { try { await fn(); toast.success(ok); reload(); } catch (e) { toast.error(toApiError(e).message); } };
  const s = susp.data?.data; const open = (x) => ['submitted', 'in_review'].includes(x.status);
  const activeSusp = s?.suspensions.find((x) => x.kind === 'suspension' && x.status === 'active');
  if ((susp.loading && !s) || (tr.loading && !tr.data)) return <Spinner />;
  if (susp.error) return <ErrorState error={susp.error} onRetry={susp.reload} />;
  return (
    <div className="space-y-4">
      <PageHeader title="My Applications" subtitle="Suspension, resumption and transfer applications" actions={<><Button onClick={() => setModal('susp')}>Suspend my studies</Button><Button variant="secondary" onClick={() => setModal('transfer')}>Apply for transfer</Button></>} />
      <input ref={file} type="file" accept="application/pdf,image/jpeg,image/png" className="hidden" onChange={attach} aria-label="Attach document" />
      {activeSusp && <Card><p className="text-sm">Your studies are suspended until <strong>{day(activeSusp.expectedReturnDate)}</strong>{activeSusp.overdue && <> <Badge tone="red">return date passed</Badge></>}.</p>
        <div className="mt-2 flex flex-wrap gap-2"><Button onClick={() => setModal('resume')}>Apply to resume my studies</Button><Button variant="secondary" onClick={() => setModal('extend')}>Request an extension</Button></div></Card>}
      {s.suspensions.map((x) => <CaseCard key={x._id} doc={x} title={`${x.kind === 'extension' ? 'Extension' : 'Suspension'}: ${day(x.startDate)} → ${day(x.expectedReturnDate)}`}>
        <p className="text-muted">Reason: {x.reason.category}{x.reason.notes ? ` — ${x.reason.notes}` : ''}</p>{open(x) && <Button className="mt-2" variant="ghost" onClick={() => pick('suspension', x._id)}><Paperclip size={14} /> Attach document</Button>}</CaseCard>)}
      {s.resumptions.map((x) => <CaseCard key={x._id} doc={x} title={`Resumption on ${day(x.requestedDate)}`} />)}
      {(tr.data?.data || []).map((x) => <CaseCard key={x._id} doc={x} title={`${x.type === 'internal' ? 'Internal' : 'External'} transfer${x.external?.destinationInstitution ? ` to ${x.external.destinationInstitution}` : ''}`}><p className="text-muted">{x.reason}</p>{open(x) && <Button className="mt-2" variant="ghost" onClick={() => pick('transfer', x._id)}><Paperclip size={14} /> Attach document</Button>}</CaseCard>)}
      {!s.suspensions.length && !s.resumptions.length && !tr.data?.data.length && <Card><EmptyState title="No applications yet" message="Use the buttons above to apply. Every application is reviewed by your Dean and the Registrar." /></Card>}
      {modal === 'susp' && <SuspensionForm onClose={() => setModal(null)} onSaved={reload} />}
      {modal === 'transfer' && <TransferForm onClose={() => setModal(null)} onSaved={reload} />}
      {modal === 'resume' && <Modal open onClose={() => setModal(null)} title="Apply to resume" size="sm" footer={<><Button variant="secondary" onClick={() => setModal(null)}>Cancel</Button><Button onClick={() => run(() => portalCases.applyResumption({ suspension: activeSusp._id, requestedDate: res }), 'Application submitted')}>Submit</Button></>}><Field label="Resumption date" type="date" max={today()} value={res} onChange={(e) => setRes(e.target.value)} /></Modal>}
      {modal === 'extend' && <Modal open onClose={() => setModal(null)} title="Request an extension" size="sm" footer={<><Button variant="secondary" onClick={() => setModal(null)}>Cancel</Button><Button disabled={!ext.date || ext.reason.trim().length < 10} onClick={() => run(() => portalCases.extend(activeSusp._id, { newExpectedReturnDate: ext.date, reason: ext.reason.trim() }), 'Extension requested')}>Submit</Button></>}>
        <div className="space-y-3"><Field label="New return date" type="date" value={ext.date} onChange={(e) => setExt({ ...ext, date: e.target.value })} /><Field label="Reason (min. 10 characters)" value={ext.reason} onChange={(e) => setExt({ ...ext, reason: e.target.value })} /></div></Modal>}
    </div>
  );
}

export function PortalSupportPage() {
  const toast = useToast();
  const q = useApiQuery(() => portalCases.affairs(), []);
  const [open, setOpen] = useState(false); const [f, setF] = useState({ type: 'complaint', subject: '', description: '' });
  const save = async () => { try { await portalCases.createAffairs({ type: f.type, subject: f.subject.trim(), ...(f.description ? { description: f.description } : {}) }); toast.success('Your request was sent to Student Affairs'); setOpen(false); setF({ type: 'complaint', subject: '', description: '' }); q.reload(); } catch (e) { toast.error(toApiError(e).message); } };
  return (
    <>
      <PageHeader title="Support" subtitle="Complaints, suggestions, feedback and welfare requests" actions={<Button onClick={() => setOpen(true)}>New request</Button>} />
      {q.loading && !q.data ? <Spinner /> : q.error ? <ErrorState error={q.error} onRetry={q.reload} /> : !q.data.data.length ? <Card><EmptyState title="No requests yet" message="Tell Student Affairs about a problem or idea. Welfare requests are confidential." /></Card> : (
        <div className="space-y-3">{q.data.data.map((c) => <Card key={c._id}><div className="flex flex-wrap items-start justify-between gap-2"><p className="font-semibold">{c.caseNo} — {c.subject}</p><Badge tone={c.status === 'resolved' ? 'green' : c.status === 'open' ? 'amber' : 'blue'}>{c.status.replace('_', ' ')}</Badge></div>
          <p className="text-xs text-muted">{c.type} · {new Date(c.createdAt).toLocaleDateString()}</p>{c.timeline.filter((t) => t.note).map((t, i) => <p key={i} className="mt-1 rounded bg-surface p-2 text-sm">{t.note}<span className="block text-xs text-muted">{t.by?.fullName}</span></p>)}</Card>)}</div>)}
      {open && <Modal open onClose={() => setOpen(false)} title="New request" footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={f.subject.trim().length < 3} onClick={save}>Send</Button></>}>
        <div className="grid gap-3"><Field as="select" label="Type" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{['complaint', 'suggestion', 'feedback', 'welfare'].map((t) => <option key={t}>{t}</option>)}</Field><Field label="Subject" value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /><Field label="Details" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div></Modal>}
    </>
  );
}

export function PortalEventsPage() {
  const ann = useApiQuery(() => portalCases.announcements(), []);
  return (
    <div className="space-y-4">
      <PageHeader title="Events & Announcements" />
      {(ann.data?.data || []).length > 0 && <Card title="Announcements"><ul className="space-y-2">{ann.data.data.slice(0, 5).map((a) => <li key={a._id}><p className="font-medium">{a.title}</p><p className="text-sm text-muted">{a.body}</p></li>)}</ul></Card>}
      <OpenEvents />
    </div>
  );
}
