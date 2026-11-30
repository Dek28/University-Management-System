import { useState } from 'react';
import { Badge, Button, Card, DataTable, EmptyState, Field } from '../../components/ui';
import { useApiQuery, useDebounced } from '../../hooks/useApi';
import { pickCurrentSemester, useAcademicOptions } from '../../hooks/useLookups';
import { useToast } from '../../context/ToastContext';
import { opsService, studentService } from '../../services/universityService';
import { toApiError } from '../../services/api';

/** Course registration: pick a student and a semester, then register/drop offerings. All rules are enforced by the API. */
export default function RegistrationTab() {
  const toast = useToast();
  const semesters = useAcademicOptions('semesters', (s) => `${s.name} (${s.academicYear?.label || ''})`);
  const [q, setQ] = useState('');
  const [student, setStudent] = useState(null);
  const [semester, setSemester] = useState('');
  const dq = useDebounced(q);
  const found = useApiQuery(() => (dq.length >= 2 ? studentService.list({ q: dq, limit: 6 }) : Promise.resolve({ data: [] })), [dq]);
  const sem = semester || pickCurrentSemester(semesters);
  const offerings = useApiQuery(() => (sem ? opsService.offerings({ semester: sem, limit: 100 }) : Promise.resolve({ data: [] })), [sem]);
  const enrolled = useApiQuery(() => (student ? opsService.enrollments({ student: student._id, semester: sem || undefined, limit: 100 }) : Promise.resolve({ data: [] })), [student?._id, sem]);

  const mine = new Map((enrolled.data?.data || []).filter((e) => e.status === 'registered').map((e) => [e.offering._id, e]));
  const act = async (fn, ok) => { try { await fn(); toast.success(ok); enrolled.reload(); } catch (e) { toast.error(toApiError(e).message); } };

  const columns = [
    { key: 'c', header: 'Course', render: (o) => `${o.course.code} — ${o.course.title}` }, { key: 'cr', header: 'Credits', render: (o) => o.course.creditHours },
    { key: 'l', header: 'Lecturer', render: (o) => o.lecturers.map((l) => l.fullName).join(', ') || '—' },
    { key: 'a', header: '', render: (o) => (mine.has(o._id)
      ? <div className="flex items-center gap-2"><Badge tone="green">Registered</Badge><Button variant="secondary" onClick={() => act(() => opsService.drop(mine.get(o._id)._id), 'Course dropped')}>Drop</Button></div>
      : <Button onClick={() => act(() => opsService.enroll({ student: student._id, offering: o._id }), 'Registered for course')}>Register</Button>) },
  ];
  return (
    <Card title="Student course registration">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Field label="Find student (ID or name)" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type at least 2 characters" />
          {dq.length >= 2 && !student && (
            <ul className="mt-1 divide-y divide-line rounded-lg border border-line">
              {(found.data?.data || []).map((s) => <li key={s._id}><button className="flex w-full justify-between px-3 py-2 text-left text-sm hover:bg-surface" onClick={() => { setStudent(s); setQ(''); }}><span>{s.studentId} — {s.fullName}</span><Badge tone={s.status === 'Active' ? 'green' : 'amber'}>{s.status}</Badge></button></li>)}
              {found.data && !found.data.data.length && <li className="px-3 py-2 text-sm text-muted">No students found.</li>}
            </ul>
          )}
        </div>
        <Field as="select" label="Semester" value={sem} onChange={(e) => setSemester(e.target.value)}>{semesters.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</Field>
      </div>
      {student ? (
        <div className="mt-4">
          <p className="mb-2 flex flex-wrap items-center gap-2 text-sm"><strong>{student.fullName}</strong> ({student.studentId}) <Badge tone={student.status === 'Active' ? 'green' : 'amber'}>{student.status}</Badge> · {student.program?.name} · {student.classYear}
            <Button variant="ghost" onClick={() => setStudent(null)}>Change student</Button></p>
          {student.status !== 'Active' && <p className="mb-2 rounded-lg bg-warning-50 p-2 text-sm text-warning-600">Only Active students can register for courses.</p>}
          <DataTable columns={columns} rows={offerings.data?.data} loading={offerings.loading} error={offerings.error} empty={<EmptyState title="No course offerings in this semester" />} />
        </div>
      ) : <p className="mt-4 text-sm text-muted">Search for a student to register them for course offerings.</p>}
    </Card>
  );
}

