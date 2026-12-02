import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Download, FileText, KeyRound, Pencil, Printer, Trash2, Upload } from 'lucide-react';
import StudentForm from './StudentForm';
import AuthImage, { openBlob } from '../../components/AuthImage';
import IdCardSummary from '../../components/IdCardSummary';
import { affairsService } from '../../services/phase6Service';
import Tabs, { useTab } from '../../components/Tabs';
import { Badge, Button, Card, ConfirmDialog, DataTable, EmptyState, ErrorState, Field, Modal, PageHeader, PermissionGate, Spinner, StatusBadge } from '../../components/ui';
import { useApiQuery } from '../../hooks/useApi';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { studentService } from '../../services/universityService';
import { marksService, financeService, money } from '../../services/examFinanceService';
import api, { toApiError } from '../../services/api';

const fmt = (d) => (d ? new Date(d).toLocaleDateString() : '—');
const Row = ({ label, children }) => (
  <div className="flex flex-col gap-0.5 border-b border-line py-2 sm:flex-row sm:gap-4"><dt className="w-48 shrink-0 text-muted">{label}</dt><dd className="font-medium">{children || '—'}</dd></div>
);

function ReasonModal({ open, title, confirm, onClose, onSubmit }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={reason.trim().length < 3} onClick={async () => { setBusy(true); try { await onSubmit(reason.trim()); setReason(''); } finally { setBusy(false); } }}>{confirm}</Button></>}>
      <Field label="Reason (recorded in the status history)" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
    </Modal>
  );
}

function AccountModal({ open, onClose, onSubmit }) {
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const valid = pw.length >= 10 && /[a-z]/.test(pw) && /[A-Z]/.test(pw) && /\d/.test(pw);
  return (
    <Modal open={open} onClose={onClose} title="Create student portal account" size="sm"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={!valid} onClick={async () => { setBusy(true); try { await onSubmit(pw); setPw(''); } finally { setBusy(false); } }}>Create account</Button></>}>
            <Field label="Temporary password" type="password" autoComplete="new-password" hint="Min. 10 characters, upper & lower case and a digit" value={pw} onChange={(e) => setPw(e.target.value)} />
    </Modal>
  );
}

function DocumentsTab({ student }) {
  const toast = useToast();
  const { can } = useAuth();
  const input = useRef(null);
  const [type, setType] = useState('certificate');
  const [confidential, setConfidential] = useState(false);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(null);
  const docs = useApiQuery(() => studentService.documents(student._id), [student._id]);
  const upload = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    setBusy(true);
    try { await studentService.uploadDocument(student._id, file, { type, confidential: confidential || undefined }); toast.success('Document uploaded'); docs.reload(); }
    catch (err) { toast.error(toApiError(err).message); } finally { setBusy(false); input.current.value = ''; }
  };
  const open = async (d) => { try { const r = await api.get(`/files/${d.file._id}`, { responseType: 'blob' }); openBlob(r.data, d.file.originalName); } catch (err) { toast.error(toApiError(err).message); } };
  const remove = async () => { try { await studentService.removeDocument(student._id, removing._id); toast.success('Document removed'); setRemoving(null); docs.reload(); } catch (err) { toast.error(toApiError(err).message); } };
  const cols = [
    { key: 'type', header: 'Type', render: (d) => <>{d.type.replace('_', ' ')} {d.confidential && <Badge tone="amber">confidential</Badge>}</> },
    { key: 'name', header: 'File', render: (d) => <button className="text-primary-700 underline" onClick={() => open(d)}>{d.file.originalName}</button> },
    { key: 'size', header: 'Size', render: (d) => `${Math.round(d.file.size / 1024)} KB` }, { key: 'at', header: 'Uploaded', render: (d) => fmt(d.createdAt) },
    ...(can('student.document.manage') ? [{ key: 'a', header: '', render: (d) => <Button variant="ghost" aria-label="Remove document" onClick={() => setRemoving(d)}><Trash2 size={15} className="text-danger-600" /></Button> }] : []),
  ];
  return (
    <Card title="Documents" className="!p-0">
      <PermissionGate permission="student.document.manage">
        <div className="flex flex-wrap items-end gap-3 border-b border-line p-4">
          <Field as="select" label="Type" value={type} onChange={(e) => setType(e.target.value)} className="w-44">
            {['certificate', 'id', 'transfer_letter', 'medical', 'other'].map((t) => <option key={t} value={t}>{t.replace('_', ' ')}</option>)}
          </Field>
          <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" checked={confidential} onChange={(e) => setConfidential(e.target.checked)} /> Confidential</label>
          <input ref={input} id="doc-file" type="file" accept="application/pdf,image/jpeg,image/png" onChange={upload} className="hidden" />
          <Button loading={busy} onClick={() => input.current.click()}><Upload size={16} /> Upload document</Button>
        </div>
      </PermissionGate>
      <DataTable columns={cols} rows={docs.data?.data} loading={docs.loading} error={docs.error} onRetry={docs.reload} empty={<EmptyState title="No documents uploaded" message="PDF, JPG or PNG up to 5 MB." />} />
      <ConfirmDialog open={!!removing} danger title="Remove document?" message="The document is hidden from the profile; the file and audit trail are retained." confirmLabel="Remove" onConfirm={remove} onCancel={() => setRemoving(null)} />
    </Card>
  );
}

function FinancialTab({ student }) {
  const q = useApiQuery(() => financeService.statement(student._id), [student._id]);
  if (q.loading && !q.data) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} onRetry={q.reload} />;
  const { totals, invoices, payments } = q.data.data;
  return (
    <div className="space-y-4">
      <Card title="Financial Records"><div className="flex flex-wrap gap-2"><Badge tone="blue">Fees {money(totals.net)}</Badge><Badge tone="green">Paid {money(totals.paid)}</Badge><Badge tone={totals.balance > 0 ? 'amber' : 'green'}>Balance {money(totals.balance)}</Badge>{totals.creditOnAccount > 0 && <Badge tone="blue">Credit {money(totals.creditOnAccount)}</Badge>}</div></Card>
      <Card title="Invoices" className="!p-0"><DataTable rows={invoices} rowKey={(i) => i._id} empty={<EmptyState title="No invoices" />} columns={[{ key: 'n', header: 'Invoice', render: (i) => i.invoiceNo }, { key: 't', header: 'Total', render: (i) => money(i.total) }, { key: 'b', header: 'Balance', render: (i) => money(i.balance) }, { key: 's', header: 'Status', render: (i) => i.status.replace('_', ' ') }]} /></Card>
      <Card title="Payments" className="!p-0"><DataTable rows={payments} rowKey={(p) => p._id} empty={<EmptyState title="No payments" />} columns={[{ key: 'r', header: 'Receipt', render: (p) => p.receiptNo }, { key: 'd', header: 'Date', render: (p) => fmt(p.paidAt) }, { key: 'a', header: 'Amount', render: (p) => money(p.amount) }, { key: 's', header: 'Status', render: (p) => p.status }]} /></Card>
    </div>
  );
}

function ExaminationTab({ student }) {
  const q = useApiQuery(() => marksService.studentResults(student._id), [student._id]);
  if (q.loading && !q.data) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} onRetry={q.reload} />;
  const d = q.data.data;
  return (
    <div className="space-y-4">
      <Card title="Examination Records"><div className="flex flex-wrap gap-2"><Badge tone="green">CGPA {d.cgpa ?? '—'}</Badge><Badge tone="blue">Credits earned {d.creditsEarned}</Badge></div></Card>
      <Card title="Results" className="!p-0"><DataTable rows={d.results} rowKey={(r) => r._id} empty={<EmptyState title="No results yet" />} columns={[{ key: 'c', header: 'Course', render: (r) => `${r.course.code} — ${r.course.title}` }, { key: 's', header: 'Semester', render: (r) => r.semester?.name }, { key: 't', header: 'Total', render: (r) => r.total ?? '—' }, { key: 'l', header: 'Grade', render: (r) => r.letter || '—' }, { key: 'st', header: 'Stage', render: (r) => <Badge tone={r.status === 'published' ? 'green' : 'amber'}>{r.status}</Badge> }]} /></Card>
    </div>
  );
}

export default function StudentProfilePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { can } = useAuth();
  const tabs = [{ id: 'personal', label: 'Personal' }, { id: 'contact', label: 'Contact' }, { id: 'admission', label: 'Admission' }, { id: 'academic', label: 'Academic' }, ...(can('finance.payment.view') ? [{ id: 'financial', label: 'Financial' }] : []),
    ...(can('exam.result.view') ? [{ id: 'examination', label: 'Examination' }] : []), { id: 'attendance', label: 'Attendance' }, { id: 'history', label: 'Status history' }, ...(can('student.document.view') ? [{ id: 'documents', label: 'Documents' }] : [])];
  const [tab, setTab] = useTab(tabs);
  const [editing, setEditing] = useState(false);
  const [dialog, setDialog] = useState(null); // 'admit' | 'activate' | 'account'
  const [busyPhoto, setBusyPhoto] = useState(false);
  const photoInput = useRef(null);

  const res = useApiQuery(() => studentService.get(id), [id]);
  const summary = useApiQuery(() => studentService.summary(id), [id]);
  const history = useApiQuery(() => studentService.history(id), [id]);
  const idCards = useApiQuery(() => (can('affairs.case.view') ? affairsService.idCards(id) : Promise.resolve({ data: [] })), [id]);
  if (res.loading && !res.data) return <Spinner />;
  if (res.error) return <ErrorState error={res.error} onRetry={res.reload} />;
  const s = res.data.data;
  const a = s.admission || {};

  const reload = () => { res.reload(); history.reload(); summary.reload(); };
  const transition = (kind) => async (reason) => {
    try { await (kind === 'admit' ? studentService.admit(id, reason) : studentService.activate(id, reason)); toast.success(kind === 'admit' ? 'Student admitted' : 'Student is now Active'); setDialog(null); reload(); }
    catch (e) { toast.error(toApiError(e).message); }
  };
  const changePhoto = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    setBusyPhoto(true);
    try { await studentService.uploadPhoto(id, file); toast.success('Photo updated'); res.reload(); } catch (err) { toast.error(toApiError(err).message); } finally { setBusyPhoto(false); photoInput.current.value = ''; }
  };
  const print = async () => { try { openBlob(await studentService.blob(`/students/${id}/print`), `${s.studentId}.pdf`); } catch (e) { toast.error(toApiError(e).message); } };
  const printCard = async (c) => { try { openBlob((await api.get(`/affairs/id-cards/${c._id}/pdf`, { responseType: 'blob' })).data, `${c.cardNo}.pdf`); } catch (e) { toast.error(toApiError(e).message); } };
  const save = async (payload) => { await studentService.update(id, payload); toast.success('Student updated'); setEditing(false); reload(); };

  if (editing) return (<><PageHeader title={`Edit ${s.fullName}`} subtitle={s.studentId} /><StudentForm student={s} onSubmit={save} onCancel={() => setEditing(false)} /></>);

  const att = summary.data?.attendance;
  return (
    <>
      <PageHeader title="Student Profile"
        actions={<>
          <PermissionGate permission="student.record.export"><Button variant="secondary" onClick={print}><Printer size={16} /> Print profile</Button></PermissionGate>
          <PermissionGate permission="student.record.update"><Button onClick={() => setEditing(true)}><Pencil size={16} /> Edit profile</Button></PermissionGate>
        </>} />
      <div className="grid gap-4 lg:grid-cols-[16rem_1fr]">
        <Card className="h-fit text-center">
          <div className="flex flex-col items-center gap-2">
            <AuthImage fileId={s.photo?._id} alt={s.fullName} size={128} />
            <PermissionGate permission="student.record.update">
              <input ref={photoInput} type="file" accept="image/jpeg,image/png" className="hidden" onChange={changePhoto} aria-label="Upload photo" />
              <Button variant="ghost" loading={busyPhoto} onClick={() => photoInput.current.click()}>{s.photo ? 'Change photo' : 'Upload photo'}</Button>
            </PermissionGate>
            <StatusBadge status={s.status} />
            <p className="text-lg font-bold">{s.studentId}</p>
            <p className="text-sm text-muted">{s.fullName}</p>
          </div>
          <PermissionGate permission="student.admission.approve">
            <div className="mt-4 flex flex-col gap-2">
              {s.status === 'Applicant' && <Button onClick={() => setDialog('admit')}>Admit student</Button>}
              {s.status === 'Admitted' && <Button onClick={() => setDialog('activate')}>Complete registration</Button>}
            </div>
          </PermissionGate>
          {['Admitted', 'Active'].includes(s.status) && (
            <PermissionGate permission="auth.user.manage"><Button variant="secondary" className="mt-2 w-full" onClick={() => setDialog('account')}><KeyRound size={15} /> Portal account</Button></PermissionGate>
          )}
        </Card>

        <div className="min-w-0">
          <Tabs tabs={tabs} value={tab} onChange={setTab} label="Student sections" />
          {tab === 'personal' && <div className="space-y-4"><Card title="Personal Information"><dl>
            <Row label="Full name">{s.fullName}</Row><Row label="Mother's name">{s.motherName}</Row><Row label="Sex">{s.sex}</Row>
            <Row label="Date of birth">{fmt(s.dateOfBirth)}</Row><Row label="Nationality">{s.nationality}</Row><Row label="District address">{s.address?.district}</Row><Row label="Street address">{s.address?.street}</Row>
          </dl></Card>
            {can('affairs.case.view') && <IdCardSummary cards={idCards.data?.data} loading={idCards.loading} onPdf={printCard} />}</div>}
          {tab === 'contact' && <Card title="Contact Details"><dl>
            <Row label="Student phone">{s.phone}</Row><Row label="Student email">{s.email}</Row>
            {(s.guardians || []).map((g, i) => <Row key={i} label={`Guardian ${i + 1}`}>{[g.name, g.relationship && `(${g.relationship})`, (g.phones || []).join(' / ')].filter(Boolean).join(' ')}</Row>)}
            <Row label="Emergency contact">{[s.emergencyContact?.name, s.emergencyContact?.phone].filter(Boolean).join(' — ')}</Row>
          </dl></Card>}
          {tab === 'admission' && <Card title="Admission Details"><dl>
            <Row label="Source of information">{a.sourceOfInformation}</Row><Row label="Verified by">{a.verifiedBy?.fullName || a.verifiedByText}</Row><Row label="Enrollment date">{fmt(a.enrollmentDate)}</Row>
            <Row label="Certificate type">{a.certificate?.type}</Row><Row label="School roll number">{a.certificate?.schoolRollNumber}</Row><Row label="Certificate attachment">{a.certificate?.file?.originalName}</Row>
          </dl></Card>}
          {tab === 'academic' && <div className="space-y-4">
            <Card title="Program Information"><dl>
              <Row label="University">{s.university?.name}</Row><Row label="Faculty">{s.faculty?.name}</Row><Row label="Department">{s.department?.name}</Row><Row label="Program">{s.program?.name}</Row><Row label="Degree">{s.degree?.name}</Row>
              <Row label="Academic year">{s.academicYear?.label}</Row><Row label="Class year">{s.classYear}</Row><Row label="Semester">{s.semester?.name}</Row><Row label="Mode of study">{s.modeOfStudy}</Row><Row label="Language of instruction">{s.languageOfInstruction}</Row>
            </dl></Card>
            <Card title="Registered courses" className="!p-0"><DataTable rows={summary.data?.enrollments} loading={summary.loading} error={summary.error} empty={<EmptyState title="No course registrations" />}
              columns={[{ key: 'c', header: 'Course', render: (e) => `${e.course?.code} — ${e.course?.title}` }, { key: 's', header: 'Semester', render: (e) => e.semester?.name }, { key: 'st', header: 'Status', render: (e) => <Badge tone={e.status === 'registered' ? 'green' : 'grey'}>{e.status}</Badge> }]} /></Card>
            <Card title="Placement history" className="!p-0"><DataTable rows={s.placements || []} rowKey={(p) => `${p.from}${p.program?.name}${p.classYear}`}
              columns={[{ key: 'f', header: 'From', render: (p) => fmt(p.from) }, { key: 'p', header: 'Program', render: (p) => p.program?.name }, { key: 'c', header: 'Class year', render: (p) => p.classYear }, { key: 'r', header: 'Reason', render: (p) => p.reason }]} /></Card>
          </div>}
          {tab === 'financial' && <FinancialTab student={s} />}
          {tab === 'examination' && <ExaminationTab student={s} />}
          {tab === 'attendance' && <Card title="Attendance Records">
            {att && att.percentage !== null ? <div className="flex flex-wrap items-center gap-4"><p className="text-3xl font-bold">{att.percentage}%</p>{['Present', 'Late', 'Absent', 'Excused'].map((k) => <Badge key={k} tone={k === 'Absent' ? 'red' : k === 'Excused' ? 'grey' : 'green'}>{k}: {att[k] || 0}</Badge>)}</div> : <EmptyState title="No attendance recorded yet" />}
          </Card>}
          {tab === 'history' && <Card title="Status History" className="!p-0"><DataTable rows={history.data?.data} loading={history.loading} error={history.error} rowKey={(h) => h._id}
            columns={[{ key: 'from', header: 'Previous', render: (h) => (h.from ? <StatusBadge status={h.from} /> : '—') }, { key: 'to', header: 'New', render: (h) => <StatusBadge status={h.to} /> }, { key: 'reason', header: 'Reason' },
              { key: 'date', header: 'Effective', render: (h) => fmt(h.effectiveDate) }, { key: 'by', header: 'Changed by', render: (h) => h.initiatedBy?.fullName }]} /></Card>}
          {tab === 'documents' && <DocumentsTab student={s} />}
        </div>
      </div>
      <ReasonModal open={dialog === 'admit'} title="Admit student" confirm="Admit" onClose={() => setDialog(null)} onSubmit={transition('admit')} />
      <ReasonModal open={dialog === 'activate'} title="Complete registration (set Active)" confirm="Set Active" onClose={() => setDialog(null)} onSubmit={transition('activate')} />
      <AccountModal open={dialog === 'account'} onClose={() => setDialog(null)} onSubmit={async (pw) => { try { const r = await studentService.createAccount(id, pw); toast.success(`Account created. Username: ${r.data.username}`); setDialog(null); } catch (e) { toast.error(toApiError(e).message); } }} />
    </>
  );
}

