import { useParams } from 'react-router-dom';
import { ShieldCheck, ShieldX } from 'lucide-react';
import AuthLayout from '../layouts/AuthLayout';
import { Spinner } from '../components/ui';
import { useApiQuery } from '../hooks/useApi';
import { alumniService } from '../services/phase6Service';

/** Public page opened from the QR code on a degree certificate. Shows only what is needed to confirm authenticity. */
export default function VerifyCertificatePage() {
  const { code } = useParams();
  const q = useApiQuery(() => alumniService.verify(code), [code]);
  const r = q.data?.data;
  return (
    <AuthLayout title="Certificate verification" subtitle={`Code ${code}`}>
      {q.loading && <Spinner label="Checking…" />}
      {q.error && <p role="alert" className="rounded-lg bg-danger-50 p-3 text-sm text-danger-600">Verification is unavailable right now.</p>}
      {r && (
        <div role="status" className={`rounded-xl border p-4 ${r.valid ? 'border-success-600/40 bg-success-50' : 'border-danger-600/40 bg-danger-50'}`}>
          <p className={`flex items-center gap-2 text-lg font-bold ${r.valid ? 'text-success-600' : 'text-danger-600'}`}>{r.valid ? <ShieldCheck /> : <ShieldX />}{r.valid ? 'Genuine certificate' : r.status === 'Revoked' ? 'Revoked' : 'Not recognised'}</p>
          {r.studentName && <dl className="mt-3 space-y-1 text-sm"><div><dt className="text-muted">Name</dt><dd className="font-semibold">{r.studentName}</dd></div><div><dt className="text-muted">Program</dt><dd className="font-semibold">{r.degree} — {r.program}</dd></div>
            <div><dt className="text-muted">Conferred</dt><dd className="font-semibold">{new Date(r.graduationDate).toLocaleDateString()}</dd></div><div><dt className="text-muted">Certificate no.</dt><dd className="font-semibold">{r.number}</dd></div></dl>}
          {r.message && <p className="mt-2 text-sm">{r.message}</p>}
        </div>
      )}
    </AuthLayout>
  );
}
