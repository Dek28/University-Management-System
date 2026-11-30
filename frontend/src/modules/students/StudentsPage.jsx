import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Download, UserPlus } from 'lucide-react';
import { Button, Card, DataTable, PageHeader, PermissionGate, SearchInput, StatusBadge } from '../../components/ui';
import AuthImage, { openBlob } from '../../components/AuthImage';
import { useApiQuery, useDebounced } from '../../hooks/useApi';
import { useAcademicOptions, useLookup } from '../../hooks/useLookups';
import { useToast } from '../../context/ToastContext';
import { studentService } from '../../services/universityService';
import { toApiError } from '../../services/api';

export const STATUS_OPTIONS = ['Applicant', 'Admitted', 'Active', 'Suspended', 'Graduated', 'Transferred', 'DroppedOut'];

export default function StudentsPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [f, setF] = useState({ faculty: '', department: '', program: '', status: '', sex: '', classYear: '' });
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState('-createdAt');
  const [exporting, setExporting] = useState(false);
  const dq = useDebounced(q);
  const faculties = useAcademicOptions('faculties');
  const departments = useAcademicOptions('departments', undefined, f.faculty ? { faculty: f.faculty } : {});
  const programs = useAcademicOptions('programs', undefined, f.department ? { department: f.department } : {});
  const classYears = useLookup('classYear');

  const params = { q: dq, page, limit: 10, sort, ...f };
  const list = useApiQuery(() => studentService.list(params), [dq, page, sort, JSON.stringify(f)]);
  const set = (k, v) => { setF((s) => ({ ...s, [k]: v, ...(k === 'faculty' ? { department: '', program: '' } : {}), ...(k === 'department' ? { program: '' } : {}) })); setPage(1); };

  const exportExcel = async () => {
    setExporting(true);
    try { openBlob(await studentService.blob('/students', { ...params, format: 'xlsx', page: undefined, limit: undefined }), 'students.xlsx', { download: true }); }
    catch (e) { toast.error(toApiError(e).message); } finally { setExporting(false); }
  };

  const columns = [
    { key: 'photo', header: '', render: (s) => <AuthImage fileId={s.photo?._id} alt={s.fullName} size={36} /> },
    { key: 'studentId', header: 'Student ID', sortable: true, render: (s) => <Link className="font-medium text-primary-700" to={`/students/${s._id}`}>{s.studentId}</Link> },
    { key: 'fullName', header: 'Name', sortable: true, render: (s) => <Link to={`/students/${s._id}`}>{s.fullName}</Link> },
    { key: 'program', header: 'Program', render: (s) => s.program?.name },
    { key: 'department', header: 'Department', render: (s) => s.department?.name },
    { key: 'classYear', header: 'Class year' },
    { key: 'academicYear', header: 'Year', render: (s) => s.academicYear?.label },
    { key: 'status', header: 'Status', sortable: true, render: (s) => <StatusBadge status={s.status} /> },
  ];
  const sel = 'rounded-lg border border-line bg-white px-3 py-2 text-sm';
  return (
    <>
      <PageHeader title="Student Management" subtitle="All student records"
        actions={<>
          <PermissionGate permission="student.record.export"><Button variant="secondary" onClick={exportExcel} loading={exporting}><Download size={16} /> Export Excel</Button></PermissionGate>
          <PermissionGate permission="student.record.create"><Button onClick={() => navigate('/admissions')}><UserPlus size={16} /> New student</Button></PermissionGate>
        </>} />
      <Card className="!p-0">
        <div className="flex flex-wrap gap-2 border-b border-line p-4">
          <SearchInput className="min-w-52 flex-1" value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Search by ID, name, phone or email" />
          <select aria-label="Faculty" className={sel} value={f.faculty} onChange={(e) => set('faculty', e.target.value)}><option value="">Faculty: all</option>{faculties.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
          <select aria-label="Department" className={sel} value={f.department} onChange={(e) => set('department', e.target.value)}><option value="">Department: all</option>{departments.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
          <select aria-label="Program" className={sel} value={f.program} onChange={(e) => set('program', e.target.value)}><option value="">Program: all</option>{programs.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
          <select aria-label="Class year" className={sel} value={f.classYear} onChange={(e) => set('classYear', e.target.value)}><option value="">Class year: all</option>{classYears.map((o) => <option key={o}>{o}</option>)}</select>
          <select aria-label="Status" className={sel} value={f.status} onChange={(e) => set('status', e.target.value)}><option value="">Status: all</option>{STATUS_OPTIONS.map((o) => <option key={o} value={o}>{o.replace('DroppedOut', 'Dropped Out')}</option>)}</select>
          <select aria-label="Sex" className={sel} value={f.sex} onChange={(e) => set('sex', e.target.value)}><option value="">Sex: all</option><option>Male</option><option>Female</option></select>
        </div>
        <DataTable columns={columns} rows={list.data?.data} meta={list.data?.meta} loading={list.loading} error={list.error} onRetry={list.reload} sort={sort} onSort={(s) => { setSort(s); setPage(1); }} onPage={setPage} />
      </Card>
    </>
  );
}
