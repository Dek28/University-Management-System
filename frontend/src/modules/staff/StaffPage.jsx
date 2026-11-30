import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { BarChart2, KeyRound, Pencil, Plus } from 'lucide-react';
import { Badge, Button, Card, DataTable, Field, Modal, PageHeader, PermissionGate, SearchInput } from '../../components/ui';
import { useApiQuery, useDebounced } from '../../hooks/useApi';
import { useAcademicOptions } from '../../hooks/useLookups';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { staffService } from '../../services/universityService';
import { roleService } from '../../services/adminService';
import { toApiError } from '../../services/api';
import { passwordRules } from '../../pages/ChangePasswordPage';

const day = (v) => (v ? String(v).slice(0, 10) : '');
const idOf = (v) => (v && typeof v === 'object' ? v._id : v || '');
const NO_ID = '000000000000000000000000';

const toValues = (s) => ({
  type: s?.type || 'lecturer', fullName: s?.fullName || '', sex: s?.sex || '', dateOfBirth: day(s?.dateOfBirth), phone: s?.contact?.phone || '', email: s?.contact?.email || '', address: s?.contact?.address || '',
  faculty: idOf(s?.employment?.faculty), department: idOf(s?.employment?.department), position: s?.employment?.position || '', hireDate: day(s?.employment?.hireDate),
  contractType: s?.employment?.contractType || 'full_time', status: s?.employment?.status || 'active', rank: s?.lecturer?.rank || '', specialization: s?.lecturer?.specialization || '',
  maxWeeklyHours: s?.lecturer?.maxWeeklyHours ?? 24, qDegree: s?.qualifications?.[0]?.degree || '', qField: s?.qualifications?.[0]?.field || '', qInstitution: s?.qualifications?.[0]?.institution || '', qYear: s?.qualifications?.[0]?.year || '',
});

const toPayload = (v) => ({
  type: v.type, fullName: v.fullName.trim(), sex: v.sex, dateOfBirth: v.dateOfBirth || undefined,
  contact: { phone: v.phone || undefined, email: v.email || undefined, address: v.address || undefined },
  qualifications: v.qDegree ? [{ degree: v.qDegree, field: v.qField || undefined, institution: v.qInstitution || undefined, year: v.qYear ? Number(v.qYear) : undefined }] : [],
  employment: { faculty: v.faculty || undefined, department: v.department || undefined, position: v.position || undefined, hireDate: v.hireDate || undefined, contractType: v.contractType, status: v.status },
  ...(v.type === 'lecturer' ? { lecturer: { rank: v.rank || undefined, specialization: v.specialization || undefined, maxWeeklyHours: Number(v.maxWeeklyHours) || undefined } } : {}),
});

function StaffModal({ staff, onClose, onSaved }) {
  const toast = useToast();
  const faculties = useAcademicOptions('faculties');
  const { register, handleSubmit, watch, setValue, setError, formState: { errors, isSubmitting } } = useForm({ values: toValues(staff) });
  const v = watch();
  const departments = useAcademicOptions('departments', undefined, { faculty: v.faculty || NO_ID });
  const submit = async (values) => {
    try {
      if (staff?._id) await staffService.update(staff._id, toPayload(values)); else await staffService.create(toPayload(values));
      toast.success(staff?._id ? 'Staff member updated' : 'Staff member registered');
      onSaved();
    } catch (e) {
      const err = toApiError(e);
      err.details.forEach((d) => { const n = d.field?.replace(/^body\./, '').replace('contact.', '').replace('employment.', ''); if (n) setError(n, { message: d.message }); });
      toast.error(err.message);
    }
  };
  const sel = (label, name, opts, rest = {}) => (
    <Field as="select" label={label} error={errors[name]?.message} {...rest} {...register(name, rest.required ? { required: `${label} is required` } : {})}>
      <option value="">Select…</option>{opts.map((o) => (typeof o === 'string' ? <option key={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>))}
    </Field>
  );
  return (
    <Modal open onClose={onClose} title={staff?._id ? `Edit ${staff.fullName}` : 'Register staff member'} size="lg"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={isSubmitting} onClick={handleSubmit(submit)}>{staff?._id ? 'Save changes' : 'Register'}</Button></>}>
      <form onSubmit={handleSubmit(submit)} noValidate className="grid gap-4 sm:grid-cols-2">
        {sel('Staff type', 'type', [{ value: 'lecturer', label: 'Lecturer' }, { value: 'administrative', label: 'Administrative' }, { value: 'technical', label: 'Technical' }], { required: true })}
        {sel('Sex', 'sex', ['Male', 'Female'], { required: true })}
        <Field label="Full name" required className="sm:col-span-2" error={errors.fullName?.message} {...register('fullName', { required: 'Full name is required', minLength: { value: 3, message: 'Too short' } })} />
        <Field label="Date of birth" type="date" {...register('dateOfBirth')} />
        <Field label="Phone" inputMode="tel" error={errors.phone?.message} {...register('phone', { pattern: { value: /^\+?[\d\s()-]{7,20}$/, message: 'Enter a valid phone number' } })} />
        <Field label="Email" type="email" error={errors.email?.message} {...register('email')} />
        <Field label="Address" {...register('address')} />
        {sel('Faculty', 'faculty', faculties, { onChange: (e) => { register('faculty').onChange(e); setValue('department', ''); } })}
        {sel('Department', 'department', departments)}
        <Field label="Position" {...register('position')} /><Field label="Hire date" type="date" {...register('hireDate')} />
        {sel('Contract', 'contractType', [{ value: 'full_time', label: 'Full time' }, { value: 'part_time', label: 'Part time' }, { value: 'contract', label: 'Contract' }, { value: 'visiting', label: 'Visiting' }])}
        {sel('Employment status', 'status', [{ value: 'active', label: 'Active' }, { value: 'on_leave', label: 'On leave' }, { value: 'terminated', label: 'Terminated' }])}
        {v.type === 'lecturer' && <>
          <Field label="Academic rank" {...register('rank')} /><Field label="Specialization" {...register('specialization')} />
          <Field label="Max weekly teaching hours" type="number" min="1" max="60" {...register('maxWeeklyHours')} />
        </>}
        <fieldset className="grid gap-4 sm:col-span-2 sm:grid-cols-4"><legend className="mb-1 text-sm font-semibold">Qualification</legend>
          <Field label="Degree" {...register('qDegree')} /><Field label="Field" {...register('qField')} /><Field label="Institution" {...register('qInstitution')} /><Field label="Year" type="number" {...register('qYear')} />
        </fieldset>
      </form>
    </Modal>
  );
}

function WorkloadModal({ staff, onClose }) {
  const semesters = useAcademicOptions('semesters');
  const [semester, setSemester] = useState('');
  const w = useApiQuery(() => staffService.workload(staff._id, semester || undefined), [staff._id, semester]);
  const d = w.data?.data;
  return (
    <Modal open onClose={onClose} title={`Teaching workload — ${staff.fullName}`} size="lg">
      <Field as="select" label="Semester" value={semester} onChange={(e) => setSemester(e.target.value)} className="mb-4 max-w-xs"><option value="">All semesters</option>{semesters.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</Field>
      {d && <>
        <div className="mb-3 flex flex-wrap gap-3"><Badge tone="blue">{d.offerings.length} course offerings</Badge><Badge tone="blue">{d.totalCreditHours} credit hours</Badge><Badge tone={d.overloaded ? 'red' : 'green'}>{d.weeklyHours} h/week{d.maxWeeklyHours ? ` of ${d.maxWeeklyHours}` : ''}</Badge></div>
        <DataTable rows={d.offerings} columns={[{ key: 'c', header: 'Course', render: (o) => `${o.course?.code} — ${o.course?.title}` }, { key: 's', header: 'Semester', render: (o) => o.semester?.name }, { key: 'sec', header: 'Section', render: (o) => o.section }]} />
      </>}
    </Modal>
  );
}

function AccountModal({ staff, onClose }) {
  const toast = useToast();
  const roles = useApiQuery(() => roleService.list(), []);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({ defaultValues: { username: '', password: '', role: '' } });
  const submit = async (v) => {
    try { await staffService.createAccount(staff._id, v); toast.success('Account created. The user must change the password at first sign-in.'); onClose(); }
    catch (e) { toast.error(toApiError(e).message); }
  };
  return (
    <Modal open onClose={onClose} title={`Create login for ${staff.fullName}`} size="sm" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={isSubmitting} onClick={handleSubmit(submit)}>Create account</Button></>}>
      <div className="space-y-4">
        <Field label="Username" required error={errors.username?.message} {...register('username', { required: 'Required', pattern: { value: /^[a-z0-9._-]{3,40}$/i, message: '3–40 letters, digits, . _ -' } })} />
        <Field as="select" label="Role" required error={errors.role?.message} {...register('role', { required: 'Select a role' })}><option value="">Select…</option>{(roles.data?.data || []).filter((r) => !['student', 'super_admin'].includes(r.key)).map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}</Field>
        <Field label="Temporary password" type="password" autoComplete="new-password" required error={errors.password?.message} {...register('password', passwordRules)} />
      </div>
    </Modal>
  );
}

export default function StaffPage() {
  const { can } = useAuth();
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [department, setDepartment] = useState('');
  const [page, setPage] = useState(1);
  const [modal, setModal] = useState(null); // {kind, staff}
  const dq = useDebounced(q);
  const departments = useAcademicOptions('departments');
  const list = useApiQuery(() => staffService.list({ q: dq, type: type || undefined, department: department || undefined, page, limit: 10 }), [dq, type, department, page]);
  const columns = [
    { key: 'employeeId', header: 'Employee ID' }, { key: 'fullName', header: 'Name', render: (s) => <span className="font-medium">{s.fullName}</span> },
    { key: 'type', header: 'Type', render: (s) => <Badge tone={s.type === 'lecturer' ? 'blue' : 'grey'}>{s.type}</Badge> },
    { key: 'department', header: 'Department', render: (s) => s.employment?.department?.name || '—' }, { key: 'position', header: 'Position', render: (s) => s.employment?.position || s.lecturer?.rank || '—' },
    { key: 'status', header: 'Status', render: (s) => <Badge tone={s.employment?.status === 'active' ? 'green' : 'amber'}>{(s.employment?.status || '').replace('_', ' ')}</Badge> },
    { key: 'a', header: 'Actions', render: (s) => (
      <div className="flex gap-1">
        {s.type === 'lecturer' && <Button variant="ghost" aria-label={`Workload of ${s.fullName}`} title="Teaching workload" onClick={() => setModal({ kind: 'workload', staff: s })}><BarChart2 size={15} /></Button>}
        <PermissionGate permission="staff.record.manage"><Button variant="ghost" aria-label={`Edit ${s.fullName}`} title="Edit" onClick={() => setModal({ kind: 'form', staff: s })}><Pencil size={15} /></Button></PermissionGate>
        <PermissionGate permission="auth.user.manage"><Button variant="ghost" aria-label={`Create login for ${s.fullName}`} title="Create login" onClick={() => setModal({ kind: 'account', staff: s })}><KeyRound size={15} /></Button></PermissionGate>
      </div>) },
  ];
  const sel = 'rounded-lg border border-line bg-white px-3 py-2 text-sm';
  return (
    <>
      <PageHeader title="Lecturer & Staff Management" subtitle="Staff records, assignments and workload"
        actions={can('staff.record.manage') && <Button onClick={() => setModal({ kind: 'form', staff: null })}><Plus size={16} /> Register staff</Button>} />
      <Card className="!p-0">
        <div className="flex flex-wrap gap-2 border-b border-line p-4">
          <SearchInput className="min-w-52 flex-1" value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Search name, employee ID or email" />
          <select aria-label="Staff type" className={sel} value={type} onChange={(e) => { setType(e.target.value); setPage(1); }}><option value="">Type: all</option><option value="lecturer">Lecturers</option><option value="administrative">Administrative</option><option value="technical">Technical</option></select>
          <select aria-label="Department" className={sel} value={department} onChange={(e) => { setDepartment(e.target.value); setPage(1); }}><option value="">Department: all</option>{departments.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}</select>
        </div>
        <DataTable columns={columns} rows={list.data?.data} meta={list.data?.meta} loading={list.loading} error={list.error} onRetry={list.reload} onPage={setPage} />
      </Card>
      {modal?.kind === 'form' && <StaffModal staff={modal.staff} onClose={() => setModal(null)} onSaved={() => { setModal(null); list.reload(); }} />}
      {modal?.kind === 'workload' && <WorkloadModal staff={modal.staff} onClose={() => setModal(null)} />}
      {modal?.kind === 'account' && <AccountModal staff={modal.staff} onClose={() => setModal(null)} />}
    </>
  );
}
