import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Pencil, Plus, Printer, Trash2, Users } from 'lucide-react';
import ResourceManager from '../../components/ResourceManager';
import Tabs, { useTab } from '../../components/Tabs';
import { Badge, Button, Card, ConfirmDialog, DataTable, EmptyState, Field, Modal, PageHeader } from '../../components/ui';
import { useApiQuery } from '../../hooks/useApi';
import { pickCurrentSemester, useAcademicOptions, useLookup } from '../../hooks/useLookups';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { opsService, staffService, studentService } from '../../services/universityService';
import { toApiError } from '../../services/api';
import { activeBadge } from '../academic/AcademicPages';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

function SlotModal({ slot, semester, offerings, rooms, onClose, onSaved }) {
  const toast = useToast();
  const [conflict, setConflict] = useState(null);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({
    defaultValues: slot ? { offering: slot.offering._id, room: slot.room._id, day: slot.day, start: hhmm(slot.startMin), end: hhmm(slot.endMin) } : { offering: '', room: '', day: 1, start: '08:00', end: '09:30' },
  });
  const submit = async (v) => {
    setConflict(null);
    const body = { offering: v.offering, room: v.room, day: Number(v.day), startMin: toMin(v.start), endMin: toMin(v.end) };
    try {
      if (slot) await opsService.updateSlot(slot._id, body); else await opsService.createSlot(body);
      toast.success('Timetable saved'); onSaved();
    } catch (e) { const err = toApiError(e); if (err.code === 'SCHEDULE_CONFLICT') setConflict(err.message); else toast.error(err.message); }
  };
  return (
    <Modal open onClose={onClose} title={slot ? 'Edit class session' : 'Schedule class session'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={isSubmitting} onClick={handleSubmit(submit)}>Save</Button></>}>
      {conflict && <div role="alert" className="mb-4 rounded-lg border border-danger-600/30 bg-danger-50 p-3 text-sm text-danger-600"><strong>Scheduling conflict.</strong> {conflict}</div>}
      <form onSubmit={handleSubmit(submit)} noValidate className="grid gap-4 sm:grid-cols-2">
        <Field as="select" label="Course offering" required className="sm:col-span-2" error={errors.offering?.message} {...register('offering', { required: 'Select an offering' })}>
          <option value="">Select…</option>{offerings.map((o) => <option key={o._id} value={o._id}>{o.course.code} — {o.course.title} (sec {o.section}){o.lecturers.length ? ` · ${o.lecturers.map((l) => l.fullName).join(', ')}` : ' · no lecturer'}</option>)}
        </Field>
        <Field as="select" label="Room" required error={errors.room?.message} {...register('room', { required: 'Select a room' })}><option value="">Select…</option>{rooms.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}</Field>
        <Field as="select" label="Day" {...register('day')}>{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</Field>
        <Field label="Start" type="time" step="900" required {...register('start', { required: true })} />
        <Field label="End" type="time" step="900" required {...register('end', { required: true })} />
      </form>
      <p className="mt-3 text-xs text-muted">The system refuses a session when the room, a lecturer or the class group is already booked at that time.</p>
      <span className="hidden">{semester}</span>
    </Modal>
  );
}

function TimetableView({ canManage }) {
  const toast = useToast();
  const semesters = useAcademicOptions('semesters', (s) => `${s.name} (${s.academicYear?.label || ''})`);
  const rooms = useAcademicOptions('classrooms', (r) => `${r.code}${r.building ? ` · ${r.building}` : ''} (${r.capacity})`);
  const lecturers = useApiQuery(() => staffService.list({ type: 'lecturer', limit: 100 }), []);
  const [semester, setSemester] = useState('');
  const [by, setBy] = useState('all');
  const [target, setTarget] = useState('');
  const [modal, setModal] = useState(null);
  const [removing, setRemoving] = useState(null);

  const sem = semester || pickCurrentSemester(semesters);
  const filter = { semester: sem, ...(by === 'lecturer' && target ? { lecturer: target } : {}), ...(by === 'room' && target ? { room: target } : {}) };
  const slots = useApiQuery(() => (sem ? opsService.timetable(filter) : Promise.resolve({ data: [] })), [sem, by, target]);
  const offerings = useApiQuery(() => (sem ? opsService.offerings({ semester: sem, limit: 100 }) : Promise.resolve({ data: [] })), [sem]);
  const byDay = useMemo(() => DAYS.map((d, i) => ({ day: d, slots: (slots.data?.data || []).filter((s) => s.day === i) })).filter((d) => d.slots.length), [slots.data]);
  const targetOptions = by === 'lecturer' ? (lecturers.data?.data || []).map((l) => ({ value: l._id, label: l.fullName })) : by === 'room' ? rooms : [];

  const remove = async () => { try { await opsService.removeSlot(removing._id); toast.success('Session removed'); setRemoving(null); slots.reload(); } catch (e) { toast.error(toApiError(e).message); } };
  const sel = 'rounded-lg border border-line bg-white px-3 py-2 text-sm';
  return (
    <Card className="!p-0">
      <div className="no-print flex flex-wrap items-center gap-2 border-b border-line p-4">
        <select aria-label="Semester" className={sel} value={sem} onChange={(e) => setSemester(e.target.value)}>{semesters.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select>
        <select aria-label="View by" className={sel} value={by} onChange={(e) => { setBy(e.target.value); setTarget(''); }}><option value="all">All sessions</option><option value="lecturer">By lecturer</option><option value="room">By room</option></select>
        {by !== 'all' && <select aria-label="Select" className={sel} value={target} onChange={(e) => setTarget(e.target.value)}><option value="">Select…</option>{targetOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>}
        <div className="ml-auto flex gap-2">
          <Button variant="secondary" onClick={() => window.print()}><Printer size={16} /> Print</Button>
          {canManage && <Button onClick={() => setModal({ slot: null })} disabled={!sem}><Plus size={16} /> Schedule session</Button>}
        </div>
      </div>
      {slots.loading && !slots.data ? <p className="p-6 text-center text-muted">Loading…</p> : byDay.length === 0
        ? <EmptyState title="No sessions scheduled" message="Create course offerings first, then schedule their sessions here." />
        : <div className="divide-y divide-line">{byDay.map((d) => (
          <section key={d.day} className="p-4"><h3 className="mb-2 font-semibold">{d.day}</h3>
            <ul className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">{d.slots.map((s) => (
              <li key={s._id} className="rounded-lg border border-line p-3">
                <div className="flex items-start justify-between gap-2">
                  <div><p className="font-medium">{hhmm(s.startMin)}–{hhmm(s.endMin)}</p><p>{s.offering?.course?.code} — {s.offering?.course?.title}</p>
                    <p className="text-sm text-muted">Room {s.room?.code} · {s.lecturers.map((l) => l.fullName).join(', ')}{s.classGroup ? ` · ${s.classGroup.name}` : ''}</p></div>
                  {canManage && <div className="no-print flex"><Button variant="ghost" aria-label="Edit session" onClick={() => setModal({ slot: s })}><Pencil size={15} /></Button><Button variant="ghost" aria-label="Remove session" onClick={() => setRemoving(s)}><Trash2 size={15} className="text-danger-600" /></Button></div>}
                </div>
              </li>))}
            </ul>
          </section>))}
        </div>}
      {modal && <SlotModal slot={modal.slot} semester={sem} offerings={offerings.data?.data || []} rooms={rooms} onClose={() => setModal(null)} onSaved={() => { setModal(null); slots.reload(); }} />}
      <ConfirmDialog open={!!removing} danger title="Remove session?" message="The room and lecturer become free for that time." confirmLabel="Remove" onConfirm={remove} onCancel={() => setRemoving(null)} />
    </Card>
  );
}

function OfferingModal({ offering, onClose, onSaved }) {
  const toast = useToast();
  const courses = useAcademicOptions('courses', (c) => `${c.code} — ${c.title}`);
  const semesters = useAcademicOptions('semesters', (s) => `${s.name} (${s.academicYear?.label || ''})`);
  const lecturers = useApiQuery(() => staffService.list({ type: 'lecturer', status: 'active', limit: 100 }), []);
  const classes = useApiQuery(() => opsService.classes({ limit: 100 }), []);
  const { register, handleSubmit, watch, setValue, formState: { errors, isSubmitting } } = useForm({
    defaultValues: offering ? { course: offering.course._id, semester: offering.semester._id, section: offering.section, lecturers: offering.lecturers.map((l) => l._id), classGroup: offering.classGroup?._id || '', capacity: offering.capacity } : { course: '', semester: '', section: 'A', lecturers: [], classGroup: '', capacity: 60 },
  });
  const chosen = watch('lecturers') || [];
  const submit = async (v) => {
    try {
      if (offering) await opsService.updateOffering(offering._id, { lecturers: v.lecturers, classGroup: v.classGroup || null, capacity: Number(v.capacity) });
      else await opsService.createOffering({ course: v.course, semester: v.semester, section: v.section, lecturers: v.lecturers, ...(v.classGroup ? { classGroup: v.classGroup } : {}), capacity: Number(v.capacity) });
      toast.success('Offering saved'); onSaved();
    } catch (e) { toast.error(toApiError(e).message); }
  };
  return (
    <Modal open onClose={onClose} title={offering ? 'Edit course offering' : 'New course offering'} size="lg" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={isSubmitting} onClick={handleSubmit(submit)}>Save</Button></>}>
      <form onSubmit={handleSubmit(submit)} noValidate className="grid gap-4 sm:grid-cols-2">
        <Field as="select" label="Course" required disabled={!!offering} error={errors.course?.message} {...register('course', { required: 'Select a course' })}><option value="">Select…</option>{courses.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</Field>
        <Field as="select" label="Semester" required disabled={!!offering} error={errors.semester?.message} {...register('semester', { required: 'Select a semester' })}><option value="">Select…</option>{semesters.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</Field>
        <Field label="Section" disabled={!!offering} {...register('section')} /><Field label="Capacity" type="number" min="1" {...register('capacity')} />
        <Field as="select" label="Class group (optional)" className="sm:col-span-2" {...register('classGroup')}><option value="">None</option>{(classes.data?.data || []).map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}</Field>
        <fieldset className="sm:col-span-2"><legend className="mb-1 text-sm font-medium">Lecturers (must be active lecturers of the course's department)</legend>
          <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-line p-2">{(lecturers.data?.data || []).map((l) => (
            <label key={l._id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={chosen.includes(l._id)} onChange={(e) => setValue('lecturers', e.target.checked ? [...chosen, l._id] : chosen.filter((x) => x !== l._id))} /> {l.fullName} <span className="text-muted">({l.employeeId}{l.employment?.department ? ` · ${l.employment.department.name}` : ''})</span></label>))}
            {!(lecturers.data?.data || []).length && <p className="text-xs text-muted">No active lecturers registered yet.</p>}</div>
        </fieldset>
      </form>
    </Modal>
  );
}

function OfferingsView({ canManage }) {
  const semesters = useAcademicOptions('semesters', (s) => `${s.name} (${s.academicYear?.label || ''})`);
  const [semester, setSemester] = useState('');
  const [page, setPage] = useState(1);
  const [modal, setModal] = useState(null);
  const list = useApiQuery(() => opsService.offerings({ semester: semester || undefined, page, limit: 10 }), [semester, page]);
  const columns = [
    { key: 'course', header: 'Course', render: (o) => `${o.course.code} — ${o.course.title}` }, { key: 'semester', header: 'Semester', render: (o) => o.semester?.name }, { key: 'section', header: 'Section' },
    { key: 'lecturers', header: 'Lecturers', render: (o) => o.lecturers.map((l) => l.fullName).join(', ') || <Badge tone="amber">unassigned</Badge> }, { key: 'capacity', header: 'Capacity' },
    ...(canManage ? [{ key: 'a', header: '', render: (o) => <Button variant="ghost" aria-label="Edit offering" onClick={() => setModal({ offering: o })}><Pencil size={15} /></Button> }] : []),
  ];
  return (
    <Card className="!p-0">
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-4">
        <select aria-label="Semester" className="rounded-lg border border-line bg-white px-3 py-2 text-sm" value={semester} onChange={(e) => { setSemester(e.target.value); setPage(1); }}><option value="">Semester: all</option>{semesters.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select>
        {canManage && <Button className="ml-auto" onClick={() => setModal({ offering: null })}><Plus size={16} /> New offering</Button>}
      </div>
      <DataTable columns={columns} rows={list.data?.data} meta={list.data?.meta} loading={list.loading} error={list.error} onRetry={list.reload} onPage={setPage} />
      {modal && <OfferingModal offering={modal.offering} onClose={() => setModal(null)} onSaved={() => { setModal(null); list.reload(); }} />}
    </Card>
  );
}

function ClassStudentsModal({ cls, onClose, onSaved }) {
  const toast = useToast();
  const detail = useApiQuery(() => opsService.getClass(cls._id), [cls._id]);
  const candidates = useApiQuery(() => studentService.list({ program: cls.program._id, classYear: cls.classYear, limit: 100 }), [cls._id]);
  const members = new Set((detail.data?.data.students || []).map((s) => s._id));
  const eligible = (candidates.data?.data || []).filter((s) => ['Admitted', 'Active'].includes(s.status) && !members.has(s._id));
  const [pick, setPick] = useState([]);
  const act = async (body) => { try { await opsService.classStudents(cls._id, body); toast.success('Class updated'); setPick([]); detail.reload(); onSaved(); } catch (e) { toast.error(toApiError(e).message); } };
  return (
    <Modal open onClose={onClose} title={`${cls.name} — students`} size="lg">
      <h3 className="mb-1 text-sm font-semibold">Members ({members.size})</h3>
      <ul className="mb-4 max-h-40 divide-y divide-line overflow-y-auto rounded-lg border border-line">{(detail.data?.data.students || []).map((s) => (
        <li key={s._id} className="flex items-center justify-between px-3 py-1.5 text-sm"><span>{s.studentId} — {s.fullName}</span><Button variant="ghost" aria-label={`Remove ${s.fullName}`} onClick={() => act({ remove: [s._id] })}><Trash2 size={14} className="text-danger-600" /></Button></li>))}
        {members.size === 0 && <li className="p-3 text-sm text-muted">No students yet.</li>}</ul>
      <h3 className="mb-1 text-sm font-semibold">Add students ({cls.program.name} · {cls.classYear})</h3>
      <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-line p-2">{eligible.map((s) => (
        <label key={s._id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={pick.includes(s._id)} onChange={(e) => setPick(e.target.checked ? [...pick, s._id] : pick.filter((x) => x !== s._id))} /> {s.studentId} — {s.fullName}</label>))}
        {eligible.length === 0 && <p className="text-xs text-muted">No eligible students.</p>}</div>
      <Button className="mt-3" disabled={!pick.length} onClick={() => act({ add: pick })}>Add {pick.length || ''} selected</Button>
    </Modal>
  );
}

function ClassesView({ canManage }) {
  const toast = useToast();
  const programs = useAcademicOptions('programs');
  const years = useAcademicOptions('academic-years', (y) => y.label);
  const classYears = useLookup('classYear');
  const [open, setOpen] = useState(false);
  const [members, setMembers] = useState(null);
  const [page, setPage] = useState(1);
  const list = useApiQuery(() => opsService.classes({ page, limit: 10 }), [page]);
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm();
  const create = async (v) => { try { await opsService.createClass(v); toast.success('Class created'); setOpen(false); reset(); list.reload(); } catch (e) { toast.error(toApiError(e).message); } };
  const columns = [
    { key: 'name', header: 'Class' }, { key: 'program', header: 'Program', render: (c) => c.program?.name }, { key: 'classYear', header: 'Class year' }, { key: 'year', header: 'Academic year', render: (c) => c.academicYear?.label },
    { key: 'n', header: 'Students', render: (c) => c.studentCount },
    ...(canManage ? [{ key: 'a', header: '', render: (c) => <Button variant="ghost" aria-label={`Manage students of ${c.name}`} title="Manage students" onClick={() => setMembers(c)}><Users size={15} /></Button> }] : []),
  ];
  return (
    <Card className="!p-0">
      <div className="flex items-center justify-end border-b border-line p-4">{canManage && <Button onClick={() => setOpen(true)}><Plus size={16} /> New class</Button>}</div>
      <DataTable columns={columns} rows={list.data?.data} meta={list.data?.meta} loading={list.loading} error={list.error} onRetry={list.reload} onPage={setPage} />
      <Modal open={open} onClose={() => setOpen(false)} title="New class" footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button loading={isSubmitting} onClick={handleSubmit(create)}>Create</Button></>}>
        <form onSubmit={handleSubmit(create)} noValidate className="grid gap-4 sm:grid-cols-2">
          <Field label="Class name" required className="sm:col-span-2" error={errors.name?.message} {...register('name', { required: 'Required', minLength: { value: 2, message: 'Too short' } })} />
          <Field as="select" label="Program" required error={errors.program?.message} {...register('program', { required: 'Required' })}><option value="">Select…</option>{programs.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</Field>
          <Field as="select" label="Class year" required error={errors.classYear?.message} {...register('classYear', { required: 'Required' })}><option value="">Select…</option>{classYears.map((c) => <option key={c}>{c}</option>)}</Field>
          <Field as="select" label="Academic year" required error={errors.academicYear?.message} {...register('academicYear', { required: 'Required' })}><option value="">Select…</option>{years.map((y) => <option key={y.value} value={y.value}>{y.label}</option>)}</Field>
        </form>
      </Modal>
      {members && <ClassStudentsModal cls={members} onClose={() => setMembers(null)} onSaved={list.reload} />}
    </Card>
  );
}

const ROOM = {
  slug: 'classrooms', singular: 'Classroom',
  columns: [{ key: 'code', header: 'Code' }, { key: 'building', header: 'Building' }, { key: 'capacity', header: 'Capacity' }, { key: 'type', header: 'Type' }, { key: 'active', header: 'Status', render: activeBadge }],
  fields: [{ name: 'code', label: 'Room code', required: true }, { name: 'building', label: 'Building' }, { name: 'capacity', label: 'Capacity', type: 'number', required: true },
    { name: 'type', label: 'Type', type: 'select', options: ['lecture', 'lab', 'skills_lab', 'hall', 'other'].map((v) => ({ value: v, label: v.replace('_', ' ') })) }, { name: 'active', label: 'Active', type: 'checkbox' }],
};

export default function TimetablePage() {
  const { can } = useAuth();
  const canManage = can('timetable.manage');
  const tabs = [{ id: 'timetable', label: 'Timetable' }, { id: 'offerings', label: 'Course offerings' }, { id: 'classes', label: 'Classes' }, { id: 'rooms', label: 'Classrooms' }];
  const [tab, setTab] = useTab(tabs);
  return (
    <>
      <PageHeader title="Classes & Timetables" subtitle="Course offerings, class groups, rooms and weekly schedules" />
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {tab === 'timetable' && <TimetableView canManage={canManage} />}
      {tab === 'offerings' && <OfferingsView canManage={can('academic.structure.manage')} />}
      {tab === 'classes' && <ClassesView canManage={canManage} />}
      {tab === 'rooms' && <ResourceManager {...ROOM} canManage={canManage} />}
    </>
  );
}

