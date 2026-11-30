import { useState } from 'react';
import { CheckCheck } from 'lucide-react';
import Tabs, { useTab } from '../../components/Tabs';
import { Badge, Button, Card, DataTable, EmptyState, Field, PageHeader, Spinner } from '../../components/ui';
import { useApiQuery } from '../../hooks/useApi';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { opsService } from '../../services/universityService';
import { toApiError } from '../../services/api';

const STATUSES = ['Present', 'Absent', 'Late', 'Excused'];
const TONE = { Present: 'green', Absent: 'red', Late: 'amber', Excused: 'grey' };
const today = () => new Date().toISOString().slice(0, 10);

function OfferingSelect({ value, onChange, offerings }) {
  return (
    <Field as="select" label="Course offering" value={value} onChange={(e) => onChange(e.target.value)} className="min-w-64 flex-1">
      <option value="">Select a course…</option>
      {offerings.map((o) => <option key={o._id} value={o._id}>{o.course.code} — {o.course.title} (sec {o.section}) · {o.semester?.name}</option>)}
    </Field>
  );
}

function TakeAttendance({ offerings }) {
  const toast = useToast();
  const [offering, setOffering] = useState('');
  const [date, setDate] = useState(today());
  const [session, setSession] = useState(null);
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setBusy(true);
    try {
      const s = await opsService.createSession({ offering, date });
      const r = await opsService.roster(s.data._id);
      setSession(r.data.session); setRows(r.data.students.map((x) => ({ ...x, status: x.status || '' })));
    } catch (e) { toast.error(toApiError(e).message); setSession(null); } finally { setBusy(false); }
  };
  const set = (id, status) => setRows((rs) => rs.map((r) => (r.student._id === id ? { ...r, status } : r)));
  const save = async () => {
    const records = rows.filter((r) => r.status).map((r) => ({ student: r.student._id, status: r.status, ...(r.note ? { note: r.note } : {}) }));
    setBusy(true);
    try { await opsService.saveAttendance(session._id, records); toast.success(`Attendance saved for ${records.length} student(s)`); } catch (e) { toast.error(toApiError(e).message); } finally { setBusy(false); }
  };
  const unmarked = rows.filter((r) => !r.status).length;
  return (
    <Card>
      <div className="flex flex-wrap items-end gap-3">
        <OfferingSelect value={offering} onChange={(v) => { setOffering(v); setSession(null); }} offerings={offerings} />
        <Field label="Date" type="date" max={today()} value={date} onChange={(e) => { setDate(e.target.value); setSession(null); }} />
        <Button onClick={load} loading={busy && !session} disabled={!offering || !date}>Load class list</Button>
      </div>
      {session && (
        <div className="mt-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted">{rows.length} registered students{unmarked ? ` · ${unmarked} not marked` : ''}</p>
            <Button variant="secondary" onClick={() => setRows((rs) => rs.map((r) => ({ ...r, status: 'Present' })))}><CheckCheck size={16} /> Mark all present</Button>
          </div>
          {rows.length === 0 ? <EmptyState title="No students are registered for this course yet" /> : (
            <ul className="divide-y divide-line rounded-lg border border-line">
              {rows.map((r) => (
                <li key={r.student._id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                  <div><p className="font-medium">{r.student.fullName}</p><p className="text-xs text-muted">{r.student.studentId}</p></div>
                  <div role="radiogroup" aria-label={`Attendance for ${r.student.fullName}`} className="flex gap-1">
                    {STATUSES.map((st) => (
                      <button key={st} role="radio" aria-checked={r.status === st} onClick={() => set(r.student._id, st)}
                        className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${r.status === st ? { Present: 'border-success-600 bg-success-50 text-success-600', Absent: 'border-danger-600 bg-danger-50 text-danger-600', Late: 'border-warning-600 bg-warning-50 text-warning-600', Excused: 'border-slate-400 bg-slate-100 text-slate-600' }[st] : 'border-line text-muted hover:bg-surface'}`}>{st}</button>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3 flex justify-end"><Button onClick={save} loading={busy} disabled={!rows.some((r) => r.status)}>Save attendance</Button></div>
        </div>
      )}
    </Card>
  );
}

function Summary({ offerings }) {
  const [offering, setOffering] = useState('');
  const sum = useApiQuery(() => (offering ? opsService.attendanceSummary({ offering }) : Promise.resolve({ data: [] })), [offering]);
  const sessions = useApiQuery(() => (offering ? opsService.sessions({ offering, limit: 10 }) : Promise.resolve({ data: [], meta: null })), [offering]);
  const columns = [
    { key: 's', header: 'Student', render: (r) => <div><p className="font-medium">{r.student?.fullName}</p><p className="text-xs text-muted">{r.student?.studentId}</p></div> },
    ...STATUSES.map((st) => ({ key: st, header: st, render: (r) => r.counts[st] || 0 })),
    { key: 'p', header: 'Attendance', render: (r) => (r.percentage === null ? '—' : <Badge tone={r.percentage >= 75 ? 'green' : r.percentage >= 50 ? 'amber' : 'red'}>{r.percentage}%</Badge>) },
  ];
  return (
    <Card className="!p-0">
      <div className="border-b border-line p-4"><OfferingSelect value={offering} onChange={setOffering} offerings={offerings} /></div>
      {offering ? <>
        <DataTable columns={columns} rows={sum.data?.data} loading={sum.loading} error={sum.error} onRetry={sum.reload} rowKey={(r) => `${r.student?._id}`} empty={<EmptyState title="No attendance recorded yet" />} />
        {sessions.data?.data?.length > 0 && <p className="border-t border-line p-4 text-sm text-muted">Recorded sessions: {sessions.data.data.map((s) => new Date(s.date).toLocaleDateString()).join(' · ')}</p>}
      </> : <p className="p-6 text-center text-muted">Select a course to see attendance percentages. Percentage = (Present + Late) ÷ (Present + Late + Absent); Excused sessions are not counted.</p>}
    </Card>
  );
}

export default function AttendancePage() {
  const { can } = useAuth();
  const offerings = useApiQuery(() => opsService.offerings({ limit: 100 }), []);
  const tabs = [...(can('attendance.record') ? [{ id: 'take', label: 'Take attendance' }] : []), { id: 'summary', label: 'Summary & history' }];
  const [tab, setTab] = useTab(tabs);
  if (offerings.loading && !offerings.data) return <Spinner />;
  const list = offerings.data?.data || [];
  return (
    <>
      <PageHeader title="Attendance" subtitle="Course attendance (Present, Absent, Late, Excused)" />
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {list.length === 0 && <Card className="mb-4"><EmptyState title="No course offerings available" message="Attendance is recorded against course offerings. Lecturers see only the courses they are assigned to." /></Card>}
      {tab === 'take' && list.length > 0 && <TakeAttendance offerings={list} />}
      {tab === 'summary' && list.length > 0 && <Summary offerings={list} />}
    </>
  );
}
