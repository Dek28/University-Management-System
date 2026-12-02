import { useParams, useSearchParams } from 'react-router-dom';
import { ShieldCheck, ShieldX } from 'lucide-react';
import AuthLayout from '../layouts/AuthLayout';
import { Spinner } from '../components/ui';
import { useApiQuery } from '../hooks/useApi';
import { affairsService } from '../services/phase6Service';

const HEADLINE = { active: 'Valid student ID card', replaced: 'Card replaced: no longer valid', lost: 'Card reported lost: not valid', expired: 'Card expired', inactive: 'Student is not currently enrolled', unknown: 'Not recognised' };
const day = (d) => (d ? new Date(d).toLocaleDateString() : '—');

/** Public page opened from the QR code on a student ID card. Shows only what is needed to confirm the card and its holder. */
export default function VerifyIdCardPage() {
  const { no } = useParams();
  const [params] = useSearchParams();
  const q = useApiQuery(() => affairsService.verifyIdCard(no, params.get('s')), [no]);
  const r = q.data?.data;
  return (
    <AuthLayout title="Student ID card verification">
      {q.loading && <Spinner label="Checking…" />}
      {q.error && <p role="alert" className="rounded-lg bg-danger-50 p-3 text-sm text-danger-600">Verification is unavailable right now.</p>}
      {r && (
        <div role="status" className={`rounded-xl border p-4 ${r.valid ? 'border-success-600/40 bg-success-50' : 'border-danger-600/40 bg-danger-50'}`}>
          <p className={`flex items-center gap-2 text-lg font-bold ${r.valid ? 'text-success-600' : 'text-danger-600'}`}>{r.valid ? <ShieldCheck /> : <ShieldX />}{HEADLINE[r.status] || 'Not valid'}</p>
          {r.studentName && <dl className="mt-3 space-y-1 text-sm"><div><dt className="text-muted">Name</dt><dd className="font-semibold">{r.studentName}</dd></div><div><dt className="text-muted">Program</dt><dd className="font-semibold">{r.program || '—'}{r.faculty ? ` — ${r.faculty}` : ''}</dd></div>
            <div><dt className="text-muted">Card no.</dt><dd className="font-semibold">{r.cardNo}</dd></div><div><dt className="text-muted">Issued / valid until</dt><dd className="font-semibold">{day(r.issuedAt)} / {day(r.expiresAt)}</dd></div></dl>}
          {r.message && <p className="mt-2 text-sm">{r.message}</p>}
        </div>
      )}
    </AuthLayout>
  );
}
