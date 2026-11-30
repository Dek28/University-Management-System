import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import ResourceManager from '../../components/ResourceManager';
import RegistrationTab from './RegistrationTab';
import Tabs, { useTab } from '../../components/Tabs';
import { Badge, Button, Card, DataTable, Field, PageHeader } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useApiQuery } from '../../hooks/useApi';
import { useAcademicOptions, useLookup } from '../../hooks/useLookups';
import { academicService } from '../../services/universityService';
import { toApiError } from '../../services/api';

const activeBadge = (r) => <Badge tone={r.active === false ? 'grey' : 'green'}>{r.active === false ? 'Inactive' : 'Active'}</Badge>;
const date = (v) => (v ? new Date(v).toLocaleDateString() : '—');
const active = { name: 'active', label: 'Active', type: 'checkbox' };

const FACULTY = {
  slug: 'faculties', singular: 'Faculty', searchPlaceholder: 'Search faculties',
  columns: [{ key: 'code', header: 'Code', sortable: true }, { key: 'name', header: 'Name', sortable: true }, { key: 'university', header: 'University', render: (r) => r.university?.name }, { key: 'active', header: 'Status', render: activeBadge }],
  fields: [
    { name: 'university', label: 'University', type: 'select', required: true, optionsFrom: { slug: 'universities' } },
    { name: 'code', label: 'Code', required: true }, { name: 'name', label: 'Name', required: true }, active,
  ],
};
const DEPARTMENT = {
  slug: 'departments', singular: 'Department', searchPlaceholder: 'Search departments',
  columns: [{ key: 'code', header: 'Code', sortable: true }, { key: 'name', header: 'Name', sortable: true }, { key: 'faculty', header: 'Faculty', render: (r) => r.faculty?.name }, { key: 'active', header: 'Status', render: activeBadge }],
  filters: [{ key: 'faculty', label: 'Faculty', optionsFrom: { slug: 'faculties' } }],
  fields: [
    { name: 'faculty', label: 'Faculty', type: 'select', required: true, optionsFrom: { slug: 'faculties' } },
    { name: 'code', label: 'Code', required: true }, { name: 'name', label: 'Name', required: true }, active,
  ],
};

export function FacultiesPage() {
  const { can } = useAuth();
  const tabs = [{ id: 'faculties', label: 'Faculties' }, { id: 'departments', label: 'Departments' }];
  const [tab, setTab] = useTab(tabs);
  const canManage = can('academic.structure.manage');
  return (
    <>
      <PageHeader title="Faculties & Departments" subtitle="The university's academic units" />
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {tab === 'faculties' ? <ResourceManager key="f" {...FACULTY} canManage={canManage} /> : <ResourceManager key="d" {...DEPARTMENT} canManage={canManage} />}
    </>
  );
}

const PROGRAM = {
  slug: 'programs', singular: 'Program', searchPlaceholder: 'Search programs',
  columns: [{ key: 'code', header: 'Code', sortable: true }, { key: 'name', header: 'Name', sortable: true }, { key: 'department', header: 'Department', render: (r) => r.department?.name },
    { key: 'degree', header: 'Degree', render: (r) => r.degree?.name }, { key: 'durationYears', header: 'Years' }, { key: 'active', header: 'Status', render: activeBadge }],
  filters: [{ key: 'department', label: 'Department', optionsFrom: { slug: 'departments' } }],
  fields: [
    { name: 'department', label: 'Department', type: 'select', required: true, optionsFrom: { slug: 'departments' } },
    { name: 'degree', label: 'Degree', type: 'select', required: true, optionsFrom: { slug: 'degrees' } },
    { name: 'code', label: 'Code', required: true }, { name: 'name', label: 'Program name', required: true, hint: 'e.g. BSc in Nursing' },
    { name: 'durationYears', label: 'Duration (years)', type: 'number', step: '0.5', required: true },
    { name: 'totalCredits', label: 'Total credit hours', type: 'number' },
    { name: 'semestersPerYear', label: 'Semesters per year', type: 'number' }, active,
  ],
  toPayload: (b) => b,
};
const COURSE = {
  slug: 'courses', singular: 'Course', searchPlaceholder: 'Search by code or title',
  columns: [{ key: 'code', header: 'Code', sortable: true }, { key: 'title', header: 'Title', sortable: true }, { key: 'department', header: 'Department', render: (r) => r.department?.name },
    { key: 'creditHours', header: 'Credits' }, { key: 'prerequisites', header: 'Prerequisites', render: (r) => (r.prerequisites?.length ? r.prerequisites.map((p) => p.code).join(', ') : '—') }, { key: 'active', header: 'Status', render: activeBadge }],
  filters: [{ key: 'department', label: 'Department', optionsFrom: { slug: 'departments' } }],
  fields: [
    { name: 'code', label: 'Course code', required: true }, { name: 'title', label: 'Title', required: true },
    { name: 'department', label: 'Department', type: 'select', required: true, optionsFrom: { slug: 'departments' } },
    { name: 'creditHours', label: 'Credit hours', type: 'number', step: '0.5', required: true },
    { name: 'type', label: 'Type', type: 'select', options: [{ value: 'theory', label: 'Theory' }, { value: 'practical', label: 'Practical' }, { value: 'mixed', label: 'Mixed' }] },
    { name: 'prerequisites', label: 'Prerequisites', type: 'multi', optionsFrom: { slug: 'courses', label: (c) => `${c.code} — ${c.title}` } }, active,
  ],
};
const DEGREE = {
  slug: 'degrees', singular: 'Degree',
  columns: [{ key: 'code', header: 'Code' }, { key: 'name', header: 'Name' }, { key: 'level', header: 'Level' }, { key: 'durationYears', header: 'Years' }, { key: 'active', header: 'Status', render: activeBadge }],
  fields: [{ name: 'code', label: 'Code', required: true }, { name: 'name', label: 'Name', required: true }, { name: 'level', label: 'Level' }, { name: 'durationYears', label: 'Duration (years)', type: 'number', step: '0.5' }, active],
};
const YEAR = {
  slug: 'academic-years', singular: 'Academic year',
  columns: [{ key: 'label', header: 'Year', sortable: true }, { key: 'startDate', header: 'Starts', render: (r) => date(r.startDate) }, { key: 'endDate', header: 'Ends', render: (r) => date(r.endDate) }, { key: 'isCurrent', header: 'Current', render: (r) => (r.isCurrent ? <Badge tone="blue">Current</Badge> : '') }],
  fields: [
    { name: 'label', label: 'Label', required: true, hint: 'YYYY-YYYY, e.g. 2026-2027', pattern: /^\d{4}-\d{4}$/, patternMessage: 'Format YYYY-YYYY' },
    { name: 'startDate', label: 'Start date', type: 'date', required: true }, { name: 'endDate', label: 'End date', type: 'date', required: true },
    { name: 'isCurrent', label: 'This is the current academic year', type: 'checkbox' },
  ],
  defaults: { isCurrent: false },
};
const SEMESTER = {
  slug: 'semesters', singular: 'Semester',
  columns: [{ key: 'name', header: 'Semester' }, { key: 'academicYear', header: 'Academic year', render: (r) => r.academicYear?.label }, { key: 'startDate', header: 'Starts', render: (r) => date(r.startDate) }, { key: 'endDate', header: 'Ends', render: (r) => date(r.endDate) },
    { key: 'registrationOpen', header: 'Registration', render: (r) => <Badge tone={r.registrationOpen ? 'green' : 'amber'}>{r.registrationOpen ? 'Open' : 'Closed'}</Badge> }],
  filters: [{ key: 'academicYear', label: 'Year', optionsFrom: { slug: 'academic-years', label: (y) => y.label } }],
  fields: [
    { name: 'academicYear', label: 'Academic year', type: 'select', required: true, optionsFrom: { slug: 'academic-years', label: (y) => y.label } },
    { name: 'number', label: 'Number', type: 'number', required: true }, { name: 'name', label: 'Name', required: true, hint: 'e.g. Semester One' },
    { name: 'startDate', label: 'Start date', type: 'date', required: true }, { name: 'endDate', label: 'End date', type: 'date', required: true },
    { name: 'registrationOpen', label: 'Course registration open', type: 'checkbox' },
  ],
};

function CurriculumEditor({ canManage }) {
  const toast = useToast();
  const programs = useAcademicOptions('programs');
  const courses = useAcademicOptions('courses', (c) => `${c.code} — ${c.title}`);
  const classYears = useLookup('classYear');
  const [program, setProgram] = useState('');
  const [form, setForm] = useState({ course: '', classYear: '', semesterNo: 1 });
  const list = useApiQuery(() => (program ? academicService.curriculum(program) : Promise.resolve({ data: [] })), [program]);

  const add = async () => {
    try { await academicService.addCurriculum(program, { ...form, semesterNo: Number(form.semesterNo) }); toast.success('Course added to curriculum'); setForm((f) => ({ ...f, course: '' })); list.reload(); }
    catch (e) { toast.error(toApiError(e).message); }
  };
  const remove = async (item) => {
    try { await academicService.removeCurriculum(program, item._id); toast.success('Removed'); list.reload(); } catch (e) { toast.error(toApiError(e).message); }
  };
  const columns = [
    { key: 'course', header: 'Course', render: (r) => `${r.course.code} — ${r.course.title}` }, { key: 'classYear', header: 'Class year' },
    { key: 'semesterNo', header: 'Semester' }, { key: 'category', header: 'Type', render: (r) => <Badge tone={r.category === 'core' ? 'blue' : 'grey'}>{r.category}</Badge> },
    ...(canManage ? [{ key: 'a', header: '', render: (r) => <Button variant="ghost" aria-label="Remove from curriculum" onClick={() => remove(r)}><Trash2 size={15} className="text-danger-600" /></Button> }] : []),
  ];
  return (
    <Card title="Program curriculum" className="!p-0">
      <div className="space-y-3 border-b border-line p-4">
        <Field as="select" label="Program" value={program} onChange={(e) => setProgram(e.target.value)}>
          <option value="">Select a program…</option>{programs.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
        </Field>
        {canManage && program && (
          <div className="grid gap-3 sm:grid-cols-5">
            <Field as="select" label="Course" className="sm:col-span-2" value={form.course} onChange={(e) => setForm({ ...form, course: e.target.value })}>
              <option value="">Select…</option>{courses.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </Field>
            <Field as="select" label="Class year" value={form.classYear} onChange={(e) => setForm({ ...form, classYear: e.target.value })}>
              <option value="">Select…</option>{classYears.map((c) => <option key={c}>{c}</option>)}
            </Field>
            <Field label="Semester" type="number" min="1" max="4" value={form.semesterNo} onChange={(e) => setForm({ ...form, semesterNo: e.target.value })} />
            <div className="flex items-end"><Button onClick={add} disabled={!form.course || !form.classYear}><Plus size={16} /> Add</Button></div>
          </div>
        )}
      </div>
      {program ? <DataTable columns={columns} rows={list.data?.data} loading={list.loading} error={list.error} onRetry={list.reload} /> : <p className="p-6 text-center text-muted">Choose a program to view or edit its curriculum.</p>}
    </Card>
  );
}

export function AcademicPage() {
  const { can } = useAuth();
  const canManage = can('academic.structure.manage');
  const tabs = [{ id: 'programs', label: 'Programs' }, { id: 'courses', label: 'Courses' }, { id: 'curriculum', label: 'Curriculum' }, { id: 'degrees', label: 'Degrees' }, { id: 'years', label: 'Academic years' }, { id: 'semesters', label: 'Semesters' }, ...(can('enrollment.register') ? [{ id: 'registration', label: 'Course registration' }] : [])];
  const [tab, setTab] = useTab(tabs);
  return (
    <>
      <PageHeader title="Academic Management" subtitle="Programs, courses, curriculum and the academic calendar" />
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {tab === 'programs' && <ResourceManager key="p" {...PROGRAM} canManage={canManage} />}
      {tab === 'courses' && <ResourceManager key="c" {...COURSE} canManage={canManage} />}
      {tab === 'curriculum' && <CurriculumEditor canManage={canManage} />}
      {tab === 'degrees' && <ResourceManager key="d" {...DEGREE} canManage={canManage} />}
      {tab === 'years' && <ResourceManager key="y" {...YEAR} canManage={canManage} />}
      {tab === 'semesters' && <ResourceManager key="s" {...SEMESTER} canManage={canManage} />}
      {tab === 'registration' && <RegistrationTab />}
    </>
  );
}

export { activeBadge, date };

