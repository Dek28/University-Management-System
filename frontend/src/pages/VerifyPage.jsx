import { useParams, useSearchParams } from 'react-router-dom';
import { ShieldCheck, ShieldX } from 'lucide-react';
import AuthLayout from '../layouts/AuthLayout';
import { Spinner } from '../components/ui';
import { useApiQuery } from '../hooks/useApi';
import { clearanceService } from '../services/examFinanceService';

/** Public page opened by the QR code on a clearance card. No sign-in; shows only the minimum needed to confirm authenticity. */
export default function VerifyPage() {
  const { no } = useParams();
  const [params] = useSearchParams();
  const q = useApiQuery(() => clearanceService.verifyPublic(no, params.get('s')), [no]);
  const r = q.data?.data;
  return (
    <AuthLayout title="Clearance card verification" subtitle={`Reference ${no}`}>
      {q.loading && <Spinner label="Checking…" />}
      {q.error && <p role="alert" className="rounded-lg bg-danger-50 p-3 text-sm text-danger-600">{q.error.status === 429 ? 'Too many checks. Please wait a few minutes.' : 'Verification is unavailable right now.'}</p>}
      {r && (
        <div role="status" className={`rounded-xl border p-4 ${r.valid ? 'border-success-600/40 bg-success-50' : 'border-danger-600/40 bg-danger-50'}`}>
          <p className={`flex items-center gap-2 text-lg font-bold ${r.valid ? 'text-success-600' : 'text-danger-600'}`}>{r.valid ? <ShieldCheck /> : <ShieldX />}{r.valid ? 'Valid — Cleared' : r.status === 'Revoked' ? 'Revoked' : 'Not recognised'}</p>
          {r.studentName && <dl className="mt-3 space-y-1 text-sm"><div><dt className="text-muted">Student</dt><dd className="font-semibold">{r.studentName}</dd></div>
            <div><dt className="text-muted">Examination</dt><dd className="font-semibold">{r.examination}</dd></div>
            <div><dt className="text-muted">Academic year / semester</dt><dd className="font-semibold">{r.academicYear} · {r.semester}</dd></div>
            <div><dt className="text-muted">Issued</dt><dd className="font-semibold">{new Date(r.issueDate).toLocaleDateString()}</dd></div></dl>}
          {r.message && <p className="mt-2 text-sm">{r.message}</p>}
        </div>
      )}
      <p className="mt-4 text-xs text-muted">This check confirms the card is genuine and current. Admission to the examination is decided by the Examination Officer.</p>
    </AuthLayout>
  );
}
