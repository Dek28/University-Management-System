import { useState } from 'react';
import IdCardSummary from '../../components/IdCardSummary';
import { affairsService } from '../../services/phase6Service';
import { useForm } from 'react-hook-form';
import { Badge, Button, Card, DataTable, EmptyState, ErrorState, Field, PageHeader, Spinner, StatusBadge } from '../../components/ui';
import AuthImage, { openBlob } from '../../components/AuthImage';
import { useApiQuery } from '../../hooks/useApi';
import { useLookup } from '../../hooks/useLookups';
import { useToast } from '../../context/ToastContext';
import { portalService } from '../../services/universityService';
import api, { toApiError } from '../../services/api';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const fmt = (d) => (d ? new Date(d).toLocaleDateString() : '—');
// a failed blob request carries its JSON error as a Blob; read it so the student sees e.g. "no active ID card yet"
async function blobMessage(e) {
  try { const t = e?.response?.data instanceof Blob ? await e.response.data.text() : null; const m = t && JSON.parse(t)?.error?.message; if (m) return m; } catch { /* fall through */ }
  return toApiError(e).message;
}
const Row =({ label, children }) => <div className="flex flex-col gap-0.5 border-b border-line py-2 sm:flex-row sm:gap-4"><dt className="w-44 shrink-0 text-muted">{label}</dt><dd className="font-medium">{children || '—'}</dd></div>;

function ContactForm({ me, onSaved }) {
  const toast = useToast();
  const districts = useLookup('district');
  const { register, handleSubmit, formState: { errors, isSubmitting, isDirty } } = useForm({ defaultValues: { phone: me.phone || '', email: me.email || '', street: me.address?.street || '', district: me.address?.district || '' } });
  const submit = async (v) => {
    try { await portalService.updateContact(v); toast.success('Contact details updated'); onSaved(); } catch (e) { toast.error(toApiError(e).message); }
  };
  return (
    <Card title="Update my contact details">
      <form onSubmit={handleSubmit(submit)} noValidate className="grid gap-4 sm:grid-cols-2">
        <Field label="Phone" inputMode="tel" error={errors.phone?.message} {...register('phone', { pattern: { value: /^\+?[\d\s()-]{7,20}$/, message: 'Enter a valid phone number' } })} />
        <Field label="Email" type="email" error={errors.email?.message} {...register('email')} />
        <Field as="select" label="District" {...register('district')}>{districts.map((d) => <option key={d}>{d}</option>)}</Field>
        <Field label="Street address" {...register('street')} />
        <div className="sm:col-span-2"><Button type="submit" loading={isSubmitting} disabled={!isDirty}>Save changes</Button></div>
      </form>
          </Card>
  );
}

export function PortalProfilePage() {
  const toast = useToast();
  const me = useApiQuery(() => portalService.me(), []);
  const cards = useApiQuery(() => affairsService.myIdCards(), []);
  const downloadCard = async () => { try { openBlob((await api.get('/portal/id-card.pdf', { responseType: 'blob' })).data, 'student-id-card.pdf'); } catch (e) { toast.error(await blobMessage(e)); } };
  if (me.loading && !me.data) return <Spinner />;
  if (me.error) return <ErrorState error={me.error} onRetry={me.reload} />;
  const s = me.data.data;
  return (
    <div className="space-y-4">
      <PageHeader title="My Profile" />
      <Card><div className="flex flex-wrap items-center gap-4"><AuthImage fileId={s.photo} alt={s.fullName} size={96} />
        <div><p className="text-xl font-bold">{s.fullName}</p><p className="text-muted">{s.studentId}</p><StatusBadge status={s.status} /></div></div></Card>
      <IdCardSummary cards={cards.data?.data} loading={cards.loading} onPdf={downloadCard} />
      <Card title="Personal & program information"><dl>
        <Row label="Mother's name">{s.motherName}</Row><Row label="Sex">{s.sex}</Row><Row label="Date of birth">{fmt(s.dateOfBirth)}</Row><Row label="Nationality">{s.nationality}</Row>
        <Row label="Faculty">{s.faculty?.name}</Row><Row label="Department">{s.department?.name}</Row><Row label="Program">{s.program?.name}</Row><Row label="Degree">{s.degree?.name}</Row>
        <Row label="Academic year">{s.academicYear?.label}</Row><Row label="Class year">{s.classYear}</Row><Row label="Semester">{s.semester?.name}</Row><Row label="Mode of study">{s.modeOfStudy}</Row>
      </dl></Card>
      <ContactForm me={s} onSaved={me.reload} />
    </div>
  );
}

export function PortalCoursesPage() {
  const q = useApiQuery(() => portalService.courses(), []);
  const columns = [
    { key: 'c', header: 'Course', render: (e) => `${e.course?.code} — ${e.course?.title}` }, { key: 'cr', header: 'Credits', render: (e) => e.course?.creditHours },
    { key: 's', header: 'Semester', render: (e) => e.semester?.name }, { key: 'l', header: 'Lecturer', render: (e) => e.offering?.lecturers?.map((l) => l.fullName).join(', ') || '—' },
  ];
  return <><PageHeader title="My Courses" /><Card className="!p-0"><DataTable columns={columns} rows={q.data?.data} loading={q.loading} error={q.error} onRetry={q.reload} empty={<EmptyState title="No registered courses yet" message="Your courses appear here after registration." />} /></Card></>;
}

export function PortalTimetablePage() {
  const q = useApiQuery(() => portalService.timetable(), []);
  const [view] = useState('week');
  const slots = q.data?.data || [];
  const byDay = DAYS.map((d, i) => ({ day: d, slots: slots.filter((s) => s.day === i) })).filter((d) => d.slots.length);
  return (
    <>
      <PageHeader title="My Timetable" />
      {q.loading && !q.data ? <Spinner /> : q.error ? <ErrorState error={q.error} onRetry={q.reload} /> : byDay.length === 0
        ? <Card><EmptyState title="No timetable yet" message="Sessions appear after you register for courses and the timetable is published." /></Card>
        : <div className="space-y-3" data-view={view}>{byDay.map((d) => <Card key={d.day} title={d.day}><ul className="space-y-2">{d.slots.map((s) => (
          <li key={s._id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line p-3"><div><p className="font-medium">{s.offering?.course?.code} — {s.offering?.course?.title}</p><p className="text-sm text-muted">{s.lecturers.map((l) => l.fullName).join(', ')}</p></div>
            <div className="text-right text-sm"><p className="font-medium">{hhmm(s.startMin)}–{hhmm(s.endMin)}</p><p className="text-muted">Room {s.room?.code}</p></div></li>))}</ul></Card>)}</div>}
    </>
  );
}

export function PortalAttendancePage() {
  const q = useApiQuery(() => portalService.attendance(), []);
  const columns = [
    { key: 'c', header: 'Course', render: (r) => `${r.course?.code} — ${r.course?.title}` },
    ...['Present', 'Late', 'Absent', 'Excused'].map((k) => ({ key: k, header: k, render: (r) => r.counts[k] || 0 })),
    { key: 'p', header: 'Attendance', render: (r) => (r.percentage === null ? '—' : <Badge tone={r.percentage >= 75 ? 'green' : r.percentage >= 50 ? 'amber' : 'red'}>{r.percentage}%</Badge>) },
  ];
  return <><PageHeader title="My Attendance" /><Card className="!p-0"><DataTable columns={columns} rows={q.data?.data} loading={q.loading} error={q.error} onRetry={q.reload} rowKey={(r) => r.course?._id} empty={<EmptyState title="No attendance recorded yet" />} /></Card></>;
}
