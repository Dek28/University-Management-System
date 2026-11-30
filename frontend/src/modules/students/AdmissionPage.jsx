import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileSpreadsheet } from 'lucide-react';
import StudentForm from './StudentForm';
import Tabs, { useTab } from '../../components/Tabs';
import { Badge, Button, Card, DataTable, PageHeader, PermissionGate } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { studentService } from '../../services/universityService';
import { toApiError } from '../../services/api';

function ImportTool() {
  const toast = useToast();
  const input = useRef(null);
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [dry, setDry] = useState(null);
  const [done, setDone] = useState(null);

  const run = async (fn, setter) => {
    setBusy(true);
    try { setter(await fn(file)); } catch (e) { toast.error(toApiError(e).message); } finally { setBusy(false); }
  };
  const tone = { ready: 'green', duplicate: 'amber', error: 'red', imported: 'green', skipped: 'red' };
  const rowCols = [
    { key: 'row', header: 'Row' }, { key: 'name', header: 'Name' },
    { key: 'status', header: 'Result', render: (r) => <Badge tone={tone[r.status || r.result]}>{r.status || r.result}</Badge> },
    { key: 'detail', header: 'Details', render: (r) => [...(r.errors || []), ...(r.warnings || []), r.duplicate, r.reason, r.studentId].filter(Boolean).join(' · ') || '—' },
  ];
  return (
    <Card title="Import students from the admissions Excel form">
      <p className="mb-3 text-sm text-muted">Upload the 32-column admissions workbook (e.g. the “Class 2026” sheet). A dry run checks every row first and writes nothing. Rows with errors are skipped; duplicates are never overwritten.</p>
      <div className="flex flex-wrap items-center gap-3">
        <input ref={input} type="file" accept=".xlsx" aria-label="Admissions workbook" onChange={(e) => { setFile(e.target.files[0] || null); setDry(null); setDone(null); }} className="text-sm" />
        <Button variant="secondary" disabled={!file} loading={busy && !dry} onClick={() => run(studentService.importDryRun, setDry)}><FileSpreadsheet size={16} /> Check file (dry run)</Button>
        {dry && dry.summary.ready > 0 && !done && (
          <Button loading={busy} onClick={() => run(studentService.importCommit, (r) => { setDone(r); setDry(null); })}>Import {dry.summary.ready} ready row(s)</Button>
        )}
      </div>
      {dry && (
        <div className="mt-4">
          <p className="mb-2 text-sm">Sheet <strong>{dry.summary.sheet}</strong>: {dry.summary.total} rows — <Badge tone="green">{dry.summary.ready} ready</Badge> <Badge tone="amber">{dry.summary.duplicates} duplicates</Badge> <Badge tone="red">{dry.summary.errors} errors</Badge></p>
          <DataTable columns={rowCols} rows={dry.rows} rowKey={(r) => r.row} />
        </div>
      )}
      {done && (
        <div className="mt-4">
          <p className="mb-2 text-sm">Import finished: <Badge tone="green">{done.summary.imported} imported</Badge> <Badge tone="amber">{done.summary.duplicate} duplicates</Badge> <Badge tone="red">{done.summary.skipped} skipped</Badge></p>
          <DataTable columns={rowCols} rows={done.results} rowKey={(r) => r.row} />
        </div>
      )}
    </Card>
  );
}

export default function AdmissionPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const { can } = useAuth();
  const tabs = [{ id: 'register', label: 'Register student' }, ...(can('student.import') ? [{ id: 'import', label: 'Import from Excel' }] : [])];
  const [tab, setTab] = useTab(tabs);

  const create = async (payload, files) => {
    const student = await studentService.create(payload).then((r) => r.data);
    const warnings = [];
    if (files.photo) { try { await studentService.uploadPhoto(student._id, files.photo); } catch (e) { warnings.push(`Photo: ${toApiError(e).message}`); } }
    if (files.certificate) { try { await studentService.uploadDocument(student._id, files.certificate, { type: 'certificate' }); } catch (e) { warnings.push(`Certificate: ${toApiError(e).message}`); } }
    toast.success(`Student registered: ${student.studentId}`);
    warnings.forEach((w) => toast.error(`${w}. You can upload it again from the profile.`));
    navigate(`/students/${student._id}`);
  };

  return (
    <>
      <PageHeader title="Student Admission & Registration" subtitle="Register new students using the SOS University admissions form" />
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {tab === 'register' && <PermissionGate permission="student.record.create" fallback={<Card><p className="text-muted">Your role cannot register students.</p></Card>}><StudentForm onSubmit={create} onCancel={() => navigate('/students')} /></PermissionGate>}
      {tab === 'import' && <ImportTool />}
    </>
  );
}
