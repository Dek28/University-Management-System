import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Check, Pencil, Plus, ShieldCheck, ShieldX, Trash2, Users } from 'lucide-react';
import Tabs, { useTab } from '../../components/Tabs';
import { Badge, Button, Card, ConfirmDialog, DataTable, EmptyState, ErrorState, Field, Modal, PageHeader, Spinner } from '../../components/ui';
import { useApiQuery } from '../../hooks/useApi';
import { useAcademicOptions } from '../../hooks/useLookups';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { opsService } from '../../services/universityService';
import { clearanceService, examService, gradingService, marksService } from '../../services/examFinanceService';
import { toApiError } from '../../services/api';

const NO_ID = '000000000000000000000000';
const day = (d) => (d ? new Date(d).toLocaleDateString() : '—');
const hhmm = (m) => (m === undefined || m === null ? '' : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const EXAM_TONE = { draft: 'grey', scheduled: 'blue', ongoing: 'amber', closed: 'green' };
const RESULT_TONE = { draft: 'grey', submitted: 'amber', approved: 'blue', published: 'green' };

// ---------------------------------------------------------------- Periods
function PeriodModal({ onClose, onSaved }) {
  const toast = useToast();
  const types = useApiQuery(() => examService.types(), []);
  const years = useAcademicOptions('academic-years', (y) => y.label);
  const { register, handleSubmit, watch, setValue, formState: { errors, isSubmitting } } = useForm({ defaultValues: { name: '', assessmentType: '', academicYear: '', semester: '', startDate: '', endDate: '' } });
  const year = watch('academicYear');
  const semesters = useAcademicOptions('semesters', undefined, { academicYear: year || NO_ID });
  const submit = async (v) => { try { await examService.create(v); toast.success('Examination period created'); onSaved(); } catch (e) { toast.error(toApiError(e).message); } };
  return (
    <Modal open onClose={onClose} title="New examination period" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={isSubmitting} onClick={handleSubmit(submit)}>Create</Button></>}>
      <form onSubmit={handleSubmit(submit)} noValidate className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" required className="sm:col-span-2" placeholder="e.g. Final Examinations — Semester One" error={errors.name?.message} {...register('name', { required: 'Name is required', minLength: { value: 3, message: 'Too short' } })} />
        <Field as="select" label="Examination type" required error={errors.assessmentType?.message} {...register('assessmentType', { required: 'Select a type' })}><option value="">Select…</option>{(types.data?.data || []).map((t) => <option key={t._id} value={t._id}>{t.name}</option>)}</Field>
        <Field as="select" label="Academic year" required error={errors.academicYear?.message} {...register('academicYear', { required: 'Select a year', onChange: () => setValue('semester', '') })}><option value="">Select…</option>{years.map((y) => <option key={y.value} value={y.value}>{y.label}</option>)}</Field>
        <Field as="select" label="Semester" required error={errors.semester?.message} {...register('semester', { required: 'Select a semester' })}><option value="">Select…</option>{semesters.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</Field>
        <span />
        <Field label="Starts" type="date" required error={errors.startDate?.message} {...register('startDate', { required: 'Required' })} />
        <Field label="Ends" type="date" required error={errors.endDate?.message} {...register('endDate', { required: 'Required' })} />
      </form>
    </Modal>
  );
}

function ExamCourseModal({ exam, ec, onClose, onSaved }) {
  const toast = useToast();
  const offerings = useApiQuery(() => opsService.offerings({ semester: exam.semester._id, limit: 100 }), [exam._id]);
  const rooms = useAcademicOptions('classrooms', (r) => `${r.code} (${r.capacity})`);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({
    defaultValues: ec ? { offering: ec.offering._id, date: ec.schedule?.date?.slice(0, 10) || '', start: hhmm(ec.schedule?.startMin) || '09:00', end: hhmm(ec.schedule?.endMin) || '11:00', room: ec.schedule?.room?._id || '' } : { offering: '', date: exam.startDate.slice(0, 10), start: '09:00', end: '11:00', room: '' },
  });
  const submit = async (v) => {
    const schedule = { date: v.date, startMin: toMin(v.start), endMin: toMin(v.end), ...(v.room ? { room: v.room } : {}) };
    try { if (ec) await examService.updateCourse(exam._id, ec._id, schedule); else await examService.addCourse(exam._id, { offering: v.offering, schedule }); toast.success('Schedule saved'); onSaved(); }
    catch (e) { toast.error(toApiError(e).message); }
  };
  return (
    <Modal open onClose={onClose} title={ec ? 'Edit exam schedule' : 'Add course to examination'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={isSubmitting} onClick={handleSubmit(submit)}>Save</Button></>}>
      <form onSubmit={handleSubmit(submit)} noValidate className="grid gap-4 sm:grid-cols-2">
        <Field as="select" label="Course offering" required disabled={!!ec} className="sm:col-span-2" error={errors.offering?.message} {...register('offering', { required: 'Select a course' })}><option value="">Select…</option>{(offerings.data?.data || []).map((o) => <option key={o._id} value={o._id}>{o.course.code} — {o.course.title} (sec {o.section})</option>)}</Field>
        <Field label="Exam date" type="date" required min={exam.startDate.slice(0, 10)} max={exam.endDate.slice(0, 10)} error={errors.date?.message} {...register('date', { required: 'Required' })} />
        <Field as="select" label="Room" {...register('room')}><option value="">No room yet</option>{rooms.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}</Field>
        <Field label="Start" type="time" required {...register('start', { required: true })} /><Field label="End" type="time" required {...register('end', { required: true })} />
      </form>
    </Modal>
  );
}

function PeriodDetail({ id, onBack, canManage }) {
  const toast = useToast();
  const q = useApiQuery(() => examService.get(id), [id]);
  const [modal, setModal] = useState(null);
  const [lists, setLists] = useState(null);
  const [removing, setRemoving] = useState(null);
  if (q.loading && !q.data) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} onRetry={q.reload} />;
  const { exam, courses } = q.data.data;
  const status = async (s) => { try { await examService.setStatus(id, s); toast.success(`Status: ${s}`); q.reload(); } catch (e) { toast.error(toApiError(e).message); } };
  const next = { draft: [['scheduled', 'Publish schedule']], scheduled: [['ongoing', 'Start examinations'], ['draft', 'Back to draft']], ongoing: [['closed', 'Close period']], closed: [] }[exam.status];
  const cols = [
    { key: 'c', header: 'Course', render: (c) => `${c.offering.course.code} — ${c.offering.course.title}` }, { key: 'd', header: 'Date', render: (c) => day(c.schedule?.date) },
    { key: 't', header: 'Time', render: (c) => (c.schedule?.startMin !== undefined ? `${hhmm(c.schedule.startMin)}–${hhmm(c.schedule.endMin)}` : '—') }, { key: 'r', header: 'Room', render: (c) => c.schedule?.room?.code || '—' },
    ...(canManage && exam.status !== 'closed' ? [{ key: 'a', header: '', render: (c) => <div className="flex"><Button variant="ghost" aria-label="Edit schedule" onClick={() => setModal({ ec: c })}><Pencil size={15} /></Button><Button variant="ghost" aria-label="Remove course" onClick={() => setRemoving(c)}><Trash2 size={15} className="text-danger-600" /></Button></div> }] : []),
  ];
  return (
    <>
      <Button variant="ghost" onClick={onBack}>← All examination periods</Button>
      <Card className="mt-2" title={exam.name} actions={<Badge tone={EXAM_TONE[exam.status]}>{exam.status}</Badge>}>
        <p className="text-sm text-muted">{exam.assessmentType?.name} · {exam.semester?.name} ({exam.academicYear?.label}) · {day(exam.startDate)} – {day(exam.endDate)}</p>
        {canManage && <div className="mt-3 flex flex-wrap gap-2">
          {exam.status !== 'closed' && <Button onClick={() => setModal({ ec: null })}><Plus size={16} /> Add course</Button>}
          <Button variant="secondary" onClick={async () => { try { setLists((await examService.students(id)).data); } catch (e) { toast.error(toApiError(e).message); } }}><Users size={16} /> Student exam lists</Button>
          {next.map(([s, label]) => <Button key={s} variant="secondary" onClick={() => status(s)}>{label}</Button>)}
        </div>}
      </Card>
      <Card className="mt-4 !p-0" title="Course examinations"><DataTable columns={cols} rows={courses} rowKey={(c) => c._id} empty={<EmptyState title="No courses added yet" message="Add the courses examined in this period and schedule each one." />} /></Card>
      {modal && <ExamCourseModal exam={exam} ec={modal.ec} onClose={() => setModal(null)} onSaved={() => { setModal(null); q.reload(); }} />}
      <ConfirmDialog open={!!removing} danger title="Remove course from this examination?" message="Its schedule is deleted. Registered students are not affected." confirmLabel="Remove"
        onConfirm={async () => { try { await examService.removeCourse(id, removing._id); setRemoving(null); q.reload(); } catch (e) { toast.error(toApiError(e).message); } }} onCancel={() => setRemoving(null)} />
      <Modal open={!!lists} onClose={() => setLists(null)} title="Student examination lists" size="lg">
        {(lists || []).map((l) => (
          <section key={l.examCourse._id} className="mb-4"><h3 className="font-semibold">{l.examCourse.offering.course.code} — {l.examCourse.offering.course.title} <span className="font-normal text-muted">({l.students.length} students)</span></h3>
            <ul className="mt-1 columns-1 text-sm sm:columns-2">{l.students.map((s) => <li key={s._id}>{s.studentId} — {s.fullName}</li>)}{!l.students.length && <li className="text-muted">No registered students.</li>}</ul></section>
        ))}
      </Modal>
    </>
  );
}

function Periods({ canManage }) {
  const [selected, setSelected] = useState(null);
  const [creating, setCreating] = useState(false);
  const [page, setPage] = useState(1);
  const list = useApiQuery(() => examService.list({ page, limit: 10 }), [page]);
  if (selected) return <PeriodDetail id={selected} onBack={() => { setSelected(null); list.reload(); }} canManage={canManage} />;
  const cols = [
    { key: 'name', header: 'Examination', render: (e) => <button className="font-medium text-primary-700" onClick={() => setSelected(e._id)}>{e.name}</button> }, { key: 't', header: 'Type', render: (e) => e.assessmentType?.name },
    { key: 's', header: 'Semester', render: (e) => `${e.semester?.name} (${e.academicYear?.label})` }, { key: 'd', header: 'Dates', render: (e) => `${day(e.startDate)} – ${day(e.endDate)}` },
    { key: 'st', header: 'Status', render: (e) => <Badge tone={EXAM_TONE[e.status]}>{e.status}</Badge> },
  ];
  return (
    <Card className="!p-0">
      {canManage && <div className="flex justify-end border-b border-line p-4"><Button onClick={() => setCreating(true)}><Plus size={16} /> New examination period</Button></div>}
      <DataTable columns={cols} rows={list.data?.data} meta={list.data?.meta} loading={list.loading} error={list.error} onRetry={list.reload} onPage={setPage} empty={<EmptyState title="No examination periods yet" />} />
      {creating && <PeriodModal onClose={() => setCreating(false)} onSaved={() => { setCreating(false); list.reload(); }} />}
    </Card>
  );
}

// ---------------------------------------------------------------- Marks & results
function ComponentsEditor({ offering, onSaved }) {
  const toast = useToast();
  const [rows, setRows] = useState([{ name: 'Continuous assessment', maxMark: 40, weight: 40 }, { name: 'Final exam', maxMark: 60, weight: 60 }]);
  const total = rows.reduce((a, r) => a + (Number(r.weight) || 0), 0);
  const set = (i, k, v) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const save = async () => {
    try { await marksService.setComponents(offering, rows.map((r) => ({ name: r.name.trim(), maxMark: Number(r.maxMark), weight: Number(r.weight) }))); toast.success('Assessment structure saved'); onSaved(); }
    catch (e) { toast.error(toApiError(e).message); }
  };
  return (
    <Card title="Define the assessment structure">
      <p className="mb-3 text-sm text-muted">Each component has a maximum mark and a weight; weights must total 100. This cannot be changed once marks are entered.</p>
      <div className="space-y-2">{rows.map((r, i) => (
        <div key={i} className="grid grid-cols-[1fr_6rem_6rem_2rem] items-end gap-2">
          <Field label={i === 0 ? 'Component' : undefined} aria-label="Component name" value={r.name} onChange={(e) => set(i, 'name', e.target.value)} />
          <Field label={i === 0 ? 'Max mark' : undefined} aria-label="Maximum mark" type="number" min="1" value={r.maxMark} onChange={(e) => set(i, 'maxMark', e.target.value)} />
          <Field label={i === 0 ? 'Weight %' : undefined} aria-label="Weight percent" type="number" min="0.01" value={r.weight} onChange={(e) => set(i, 'weight', e.target.value)} />
          <Button variant="ghost" aria-label="Remove component" disabled={rows.length < 2} onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}><Trash2 size={15} /></Button>
        </div>))}</div>
      <div className="mt-3 flex items-center gap-3"><Button variant="secondary" disabled={rows.length >= 8} onClick={() => setRows((rs) => [...rs, { name: '', maxMark: 100, weight: 0 }])}><Plus size={15} /> Add component</Button>
        <span className={`text-sm font-medium ${Math.abs(total - 100) < 0.001 ? 'text-success-600' : 'text-danger-600'}`}>Total weight: {total}</span>
        <Button className="ml-auto" disabled={Math.abs(total - 100) > 0.001 || rows.some((r) => r.name.trim().length < 2)} onClick={save}>Save structure</Button></div>
    </Card>
  );
}

function AmendModal({ row, components, onClose, onSaved }) {
  const toast = useToast();
  const [vals, setVals] = useState(Object.fromEntries(components.map((c) => [c._id, row.marks[c._id] ?? ''])));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const marks = components.filter((c) => vals[c._id] !== '' && Number(vals[c._id]) !== row.marks[c._id]).map((c) => ({ component: c._id, mark: Number(vals[c._id]) }));
      await marksService.amend(row.result.id, { marks, reason: reason.trim() }); toast.success('Result amended and recalculated'); onSaved();
    } catch (e) { toast.error(toApiError(e).message); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={`Amend result — ${row.student.fullName}`} size="sm" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={reason.trim().length < 10} onClick={save}>Apply amendment</Button></>}>
      <p className="mb-3 text-sm text-muted">The previous marks stay in the modification history. GPA and CGPA are recalculated.</p>
      <div className="space-y-3">{components.map((c) => <Field key={c._id} label={`${c.name} (max ${c.maxMark})`} type="number" min="0" max={c.maxMark} value={vals[c._id]} onChange={(e) => setVals({ ...vals, [c._id]: e.target.value })} />)}
        <Field label="Reason (required, at least 10 characters)" value={reason} onChange={(e) => setReason(e.target.value)} /></div>
    </Modal>
  );
}

function MarksTab() {
  const toast = useToast();
  const { can } = useAuth();
  const offerings = useApiQuery(() => opsService.offerings({ limit: 100 }), []);
  const [offering, setOffering] = useState('');
  const [edits, setEdits] = useState({});
  const [busy, setBusy] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [amend, setAmend] = useState(null);
  const data = useApiQuery(() => (offering ? marksService.get(offering) : Promise.resolve(null)), [offering]);
  const d = data.data?.data;
  const statuses = useMemo(() => new Set((d?.students || []).map((s) => s.result?.status || 'none')), [d]);
  const only = (st) => statuses.size === 1 && statuses.has(st);
  const locked = [...statuses].some((s) => ['submitted', 'approved', 'published'].includes(s));

  const run = async (key, fn, ok) => { setBusy(key); try { await fn(); toast.success(ok); setEdits({}); data.reload(); } catch (e) { toast.error(toApiError(e).message); } finally { setBusy(''); } };
  const save = () => run('save', () => marksService.enter(offering, Object.entries(edits).filter(([, v]) => v.mark !== '' && !Number.isNaN(Number(v.mark))).map(([, v]) => ({ student: v.student, component: v.component, mark: Number(v.mark) }))), 'Marks saved');
  const cell = (s, c) => edits[`${s.student._id}:${c._id}`]?.mark ?? s.marks[c._id] ?? '';
  const setCell = (s, c, v) => setEdits((e) => ({ ...e, [`${s.student._id}:${c._id}`]: { student: s.student._id, component: c._id, mark: v } }));

  return (
    <div className="space-y-4">
      <Card><Field as="select" label="Course offering" value={offering} onChange={(e) => { setOffering(e.target.value); setEdits({}); }}>
        <option value="">Select a course…</option>{(offerings.data?.data || []).map((o) => <option key={o._id} value={o._id}>{o.course.code} — {o.course.title} (sec {o.section}) · {o.semester?.name}</option>)}</Field></Card>
      {offering && data.loading && !d && <Spinner />}
      {data.error && <ErrorState error={data.error} onRetry={data.reload} />}
      {d && d.components.length === 0 && (can('exam.marks.enter') || can('exam.period.manage')) && <ComponentsEditor offering={offering} onSaved={data.reload} />}
      {d && d.components.length === 0 && !(can('exam.marks.enter') || can('exam.period.manage')) && <Card><EmptyState title="The assessment structure has not been defined yet" /></Card>}
      {d && d.components.length > 0 && (
        <Card className="!p-0" title={`${d.offering.course.code} — ${d.offering.course.title}`} actions={<>{[...statuses].filter((s) => s !== 'none').map((s) => <Badge key={s} tone={RESULT_TONE[s]}>{s}</Badge>)}</>}>
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead className="bg-surface text-xs uppercase text-muted"><tr><th className="px-4 py-2">Student</th>{d.components.map((c) => <th key={c._id} className="px-2 py-2">{c.name}<span className="block normal-case text-[11px]">max {c.maxMark} · {c.weight}%</span></th>)}<th className="px-2 py-2">Total</th><th className="px-2 py-2">Grade</th><th className="px-2 py-2">Status</th><th /></tr></thead>
            <tbody className="divide-y divide-line">{d.students.map((s) => (
              <tr key={s.student._id}><td className="px-4 py-2"><p className="font-medium">{s.student.fullName}</p><p className="text-xs text-muted">{s.student.studentId}</p></td>
                {d.components.map((c) => <td key={c._id} className="px-2 py-2"><input type="number" min="0" max={c.maxMark} step="0.5" aria-label={`${c.name} mark for ${s.student.fullName}`} disabled={locked || !can('exam.marks.enter')}
                  value={cell(s, c)} onChange={(e) => setCell(s, c, e.target.value)} className={`w-20 rounded-lg border px-2 py-1 ${Number(cell(s, c)) > c.maxMark ? 'border-danger-600' : 'border-line'} disabled:bg-surface`} /></td>)}
                <td className="px-2 py-2 font-medium">{s.result?.total ?? '—'}</td>
                <td className="px-2 py-2">{s.result?.letter ? <Badge tone={s.result.passed ? 'green' : 'red'}>{s.result.letter}</Badge> : '—'}</td>
                <td className="px-2 py-2">{s.result ? <Badge tone={RESULT_TONE[s.result.status]}>{s.result.status}</Badge> : '—'}</td>
                <td className="px-2 py-2">{can('exam.result.approve') && ['approved', 'published'].includes(s.result?.status) && <Button variant="ghost" aria-label={`Amend ${s.student.fullName}`} title="Amend result" onClick={() => setAmend(s)}><Pencil size={15} /></Button>}</td></tr>))}
              {!d.students.length && <tr><td colSpan={d.components.length + 5} className="p-6 text-center text-muted">No students are registered for this course.</td></tr>}</tbody></table></div>
          <div className="flex flex-wrap gap-2 border-t border-line p-4">
            {can('exam.marks.enter') && !locked && <><Button variant="secondary" loading={busy === 'save'} disabled={!Object.keys(edits).length} onClick={save}>Save marks</Button>
              <Button loading={busy === 'submit'} disabled={Object.keys(edits).length > 0 || !d.students.length} onClick={() => run('submit', () => marksService.submit(offering), 'Results submitted for approval')}>Submit results</Button></>}
            {can('exam.result.approve') && statuses.has('submitted') && <><Button loading={busy === 'approve'} onClick={() => run('approve', () => marksService.approve(offering), 'Results approved')}><Check size={16} /> Approve</Button><Button variant="secondary" onClick={() => setRejecting(true)}>Return to lecturer</Button></>}
            {can('exam.result.publish') && only('approved') && <Button loading={busy === 'publish'} onClick={() => run('publish', () => marksService.publish(offering), 'Results published — students can now see them')}>Publish results</Button>}
            {Object.keys(edits).length > 0 && <span className="self-center text-sm text-muted">{Object.keys(edits).length} unsaved change(s)</span>}
          </div>
        </Card>
      )}
      <Modal open={rejecting} onClose={() => setRejecting(false)} title="Return results to the lecturer" size="sm"
        footer={<><Button variant="secondary" onClick={() => setRejecting(false)}>Cancel</Button><Button disabled={reason.trim().length < 5} onClick={async () => { await run('reject', () => marksService.reject(offering, reason.trim()), 'Results returned'); setRejecting(false); setReason(''); }}>Return</Button></>}>
        <Field label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
      </Modal>
      {amend && d && <AmendModal row={amend} components={d.components} onClose={() => setAmend(null)} onSaved={() => { setAmend(null); data.reload(); }} />}
    </div>
  );
}

// ---------------------------------------------------------------- Grading
function GradingTab() {
  const toast = useToast();
  const { can } = useAuth();
  const q = useApiQuery(() => gradingService.list(), []);
  const [creating, setCreating] = useState(false);
  const [bands, setBands] = useState([{ min: 80, max: 100, letter: 'A', points: 4 }, { min: 70, max: 79, letter: 'B', points: 3 }, { min: 60, max: 69, letter: 'C', points: 2 }, { min: 50, max: 59, letter: 'D', points: 1 }, { min: 0, max: 49, letter: 'F', points: 0 }]);
  const [meta, setMeta] = useState({ name: '', scale: 4, passMark: 50 });
  const setBand = (i, k, v) => setBands((b) => b.map((x, j) => (j === i ? { ...x, [k]: k === 'letter' ? v : Number(v) } : x)));
  const create = async () => {
    try { await gradingService.create({ name: meta.name.trim(), scale: Number(meta.scale), passMark: Number(meta.passMark), bands }); toast.success('Grading scheme saved (not active yet)'); setCreating(false); q.reload(); }
    catch (e) { const err = toApiError(e); toast.error(err.details?.length ? err.details.map((d) => d.message).join('. ') : err.message); }
  };
  const activate = async (s) => { try { await gradingService.activate(s._id); toast.success('Scheme activated. It applies to results computed or submitted from now on.'); q.reload(); } catch (e) { toast.error(toApiError(e).message); } };
  if (q.loading && !q.data) return <Spinner />;
  return (
    <div className="space-y-4">
      {can('exam.grading.configure') && <div className="flex justify-end"><Button onClick={() => setCreating(true)}><Plus size={16} /> New grading scheme</Button></div>}
      {(q.data?.data || []).map((s) => (
        <Card key={s._id} title={s.name} actions={s.isActive ? <Badge tone="green">Active</Badge> : can('exam.grading.configure') && <Button variant="secondary" onClick={() => activate(s)}>Activate</Button>}>
          <p className="mb-2 text-sm text-muted">Scale {s.scale}.0 · pass mark {s.passMark} · retakes: {s.retakePolicy === 'best' ? 'best attempt counts' : 'latest attempt counts'}</p>
          <div className="flex flex-wrap gap-2">{[...s.bands].sort((a, b) => b.min - a.min).map((b) => <span key={b.letter} className="rounded-lg border border-line px-3 py-1.5 text-sm"><strong>{b.letter}</strong> {b.min}–{b.max} → {b.points}</span>)}</div>
        </Card>))}
      <Modal open={creating} onClose={() => setCreating(false)} title="New grading scheme" size="lg" footer={<><Button variant="secondary" onClick={() => setCreating(false)}>Cancel</Button><Button disabled={meta.name.trim().length < 2} onClick={create}>Save scheme</Button></>}>
        <div className="grid gap-3 sm:grid-cols-3"><Field label="Name" value={meta.name} onChange={(e) => setMeta({ ...meta, name: e.target.value })} /><Field label="Grade-point scale" type="number" value={meta.scale} onChange={(e) => setMeta({ ...meta, scale: e.target.value })} /><Field label="Pass mark" type="number" value={meta.passMark} onChange={(e) => setMeta({ ...meta, passMark: e.target.value })} /></div>
        <div className="mt-4 space-y-2">{bands.map((b, i) => (
          <div key={i} className="grid grid-cols-[4rem_1fr_1fr_1fr_2rem] items-end gap-2">
            <Field label={i === 0 ? 'Grade' : undefined} aria-label="Grade letter" value={b.letter} onChange={(e) => setBand(i, 'letter', e.target.value)} />
            <Field label={i === 0 ? 'From mark' : undefined} aria-label="From mark" type="number" value={b.min} onChange={(e) => setBand(i, 'min', e.target.value)} />
            <Field label={i === 0 ? 'To mark' : undefined} aria-label="To mark" type="number" value={b.max} onChange={(e) => setBand(i, 'max', e.target.value)} />
            <Field label={i === 0 ? 'Grade points' : undefined} aria-label="Grade points" type="number" step="0.1" value={b.points} onChange={(e) => setBand(i, 'points', e.target.value)} />
            <Button variant="ghost" aria-label="Remove band" disabled={bands.length < 3} onClick={() => setBands((x) => x.filter((_, j) => j !== i))}><Trash2 size={15} /></Button></div>))}
          <Button variant="secondary" onClick={() => setBands((b) => [...b, { min: 0, max: 0, letter: '', points: 0 }])}><Plus size={15} /> Add band</Button></div>
        <p className="mt-3 text-xs text-muted">A band applies from its "from" mark up to the next band. One band must start at 0 and the top band must reach 100.</p>
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------- Admission check
function AdmissionCheck() {
  const toast = useToast();
  const { can } = useAuth();
  const exams = useApiQuery(() => examService.list({ limit: 50 }), []);
  const [ref, setRef] = useState('');
  const [exam, setExam] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const looksLikeRef = /^EXC-/i.test(ref.trim());
  const examCourses = useApiQuery(() => (exam ? examService.get(exam) : Promise.resolve(null)), [exam]);
  const [course, setCourse] = useState('');
  const check = async () => {
    setBusy(true);
    try { setResult((await clearanceService.check({ ...(looksLikeRef ? { verificationNo: ref.trim() } : { studentId: ref.trim() }), ...(exam ? { exam } : {}), ...(course ? { examCourse: course } : {}) })).data); }
    catch (e) { toast.error(toApiError(e).message); setResult(null); } finally { setBusy(false); }
  };
  const [overriding, setOverriding] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const override = async () => {
    try { await clearanceService.override({ student: result.student._id, examCourse: course, reason: overrideReason.trim() }); toast.success('Override recorded'); setOverriding(false); setOverrideReason(''); check(); }
    catch (e) { toast.error(toApiError(e).message); }
  };
  const checks = result?.checks;
  return (
    <Card title="Verify a student before the examination">
      <p className="mb-3 text-sm text-muted">Enter the clearance reference printed on the card (EXC-…) or scan its QR code, or type the Student ID. The server checks status, registration, attendance and clearance — the card alone is never trusted.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Clearance reference or Student ID" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="EXC-2026-000123" />
        <Field as="select" label={looksLikeRef ? 'Examination (optional)' : 'Examination'} value={exam} onChange={(e) => { setExam(e.target.value); setCourse(''); }}><option value="">Select…</option>{(exams.data?.data || []).map((x) => <option key={x._id} value={x._id}>{x.name}</option>)}</Field>
        <Field as="select" label="Course (checks attendance)" value={course} onChange={(e) => setCourse(e.target.value)}><option value="">Any course</option>{(examCourses.data?.data.courses || []).map((c) => <option key={c._id} value={c._id}>{c.offering.course.code} — {c.offering.course.title}</option>)}</Field>
      </div>
      <Button className="mt-3" loading={busy} disabled={ref.trim().length < 4 || (!looksLikeRef && !exam)} onClick={check}>Check admission</Button>
      {result && (
        <div role="status" className={`mt-4 rounded-xl border p-4 ${result.admitted ? 'border-success-600/40 bg-success-50' : 'border-danger-600/40 bg-danger-50'}`}>
          <p className={`flex items-center gap-2 text-lg font-bold ${result.admitted ? 'text-success-600' : 'text-danger-600'}`}>{result.admitted ? <ShieldCheck /> : <ShieldX />} {result.admitted ? 'ADMITTED' : 'NOT ADMITTED'}</p>
          {result.student && <p className="mt-1 text-sm"><strong>{result.student.fullName}</strong> · {result.student.studentId} · {result.student.program} · {result.exam?.name}</p>}
          {!result.admitted && <ul className="mt-2 list-disc pl-5 text-sm">{result.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
          {checks?.attendance && <p className="mt-2 text-sm text-muted">Attendance: {checks.attendance.percentage === null ? 'no sessions recorded' : `${checks.attendance.percentage}%`} (minimum {checks.attendance.required}%){checks.attendance.overridden ? ' — overridden' : ''}</p>}
          {!result.admitted && can('exam.period.manage') && course && result.reasons.some((r) => /Attendance/.test(r)) && result.studentDocId && <Button variant="secondary" className="mt-2" onClick={override}>Override attendance…</Button>}
        </div>
      )}
      <Modal open={overriding} onClose={() => setOverriding(false)} title="Override attendance requirement" size="sm" footer={<><Button variant="secondary" onClick={() => setOverriding(false)}>Cancel</Button><Button disabled={overrideReason.trim().length < 10} onClick={override}>Record override</Button></>}>
        <Field label="Reason (kept in the audit log, min. 10 characters)" value={overrideReason} onChange={(ev) => setOverrideReason(ev.target.value)} autoFocus />
      </Modal>
    </Card>
  );
}

export default function ExamsPage() {
  const { can } = useAuth();
  const tabs = [{ id: 'periods', label: 'Examination periods' }, { id: 'marks', label: 'Marks & results' }, { id: 'grading', label: 'Grading' }, ...(can('exam.admission.check') ? [{ id: 'admission', label: 'Exam admission check' }] : [])];
  const [tab, setTab] = useTab(tabs);
  return (
    <>
      <PageHeader title="Examinations & Results" subtitle="Periods and schedules, marks entry, approval, publication and grading" />
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {tab === 'periods' && <Periods canManage={can('exam.period.manage')} />}
      {tab === 'marks' && <MarksTab />}
      {tab === 'grading' && <GradingTab />}
      {tab === 'admission' && <AdmissionCheck />}
    </>
  );
}

