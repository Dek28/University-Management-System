import { useState } from 'react';
import { Check, CircleDashed, X, XCircle } from 'lucide-react';
import { Badge, Button, Field, Modal } from '../../components/ui';
import { useToast } from '../../context/ToastContext';
import { toApiError } from '../../services/api';

export const STATUS_TONE = { submitted: 'amber', in_review: 'blue', approved: 'green', active: 'green', completed: 'green', rejected: 'red', cancelled: 'grey', candidate: 'grey' };
export const STEP_LABEL = { dean: 'Dean recommendation', receiving: 'Receiving faculty acceptance', registrar: 'Registrar approval' };
export const statusLabel = (s) => String(s).replace('_', ' ');
export const day = (d) => (d ? new Date(d).toLocaleDateString() : '—');

/** Visual approval chain: each required step shows who approved it and when, or that it is still pending. */
export function ApprovalSteps({ doc }) {
  const rejected = doc.status === 'rejected';
  return (
    <ol className="space-y-2" aria-label="Approval steps">
      {(doc.steps || []).map((step) => {
        const a = (doc.approvals || []).find((x) => x.step === step);
        return (
          <li key={step} className="flex items-start gap-2 text-sm">
            {a ? <Check size={18} className="mt-0.5 shrink-0 text-success-600" aria-hidden /> : <CircleDashed size={18} className="mt-0.5 shrink-0 text-muted" aria-hidden />}
            <span><strong>{STEP_LABEL[step] || step}</strong>{a ? <> — {a.by?.fullName || 'approved'} · {new Date(a.at).toLocaleString()}{a.comment && <span className="block text-muted">“{a.comment}”</span>}</> : <span className="text-muted"> — pending</span>}</span>
          </li>
        );
      })}
      {rejected && <li className="flex items-start gap-2 text-sm text-danger-600"><XCircle size={18} className="mt-0.5 shrink-0" aria-hidden /><span><strong>Rejected</strong>: {doc.rejection?.reason}</span></li>}
    </ol>
  );
}

function PromptModal({ title, label, confirm, minLength = 0, danger, onClose, onSubmit }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal open onClose={onClose} title={title} size="sm" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button>
      <Button variant={danger ? 'danger' : 'primary'} loading={busy} disabled={text.trim().length < minLength} onClick={async () => { setBusy(true); try { await onSubmit(text.trim()); } finally { setBusy(false); } }}>{confirm}</Button></>}>
      <Field label={label} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
    </Modal>
  );
}

/**
 * Action bar for an approval case: Approve/Recommend (only when the signed-in user is eligible for the NEXT step),
 * Reject, Cancel. Eligibility comes from the server (`nextAction`); the server enforces it again on every call.
 */
export function CaseActions({ doc, onApprove, onReject, onCancel, canCancel, onChanged }) {
  const toast = useToast();
  const [dialog, setDialog] = useState(null);
  const open = ['submitted', 'in_review'].includes(doc.status);
  if (!open) return null;
  const next = doc.nextAction;
  const run = async (fn, ok) => { try { await fn(); toast.success(ok); setDialog(null); onChanged(); } catch (e) { toast.error(toApiError(e).message); } };
  return (
    <div className="flex flex-wrap items-center gap-2">
      {next?.allowed && <><Button onClick={() => setDialog('approve')}><Check size={16} /> {next.step === 'registrar' ? 'Approve' : next.step === 'receiving' ? 'Accept' : 'Recommend'}</Button>
        <Button variant="secondary" onClick={() => setDialog('reject')}><X size={16} /> Reject</Button></>}
      {next && !next.allowed && <span className="text-sm text-muted">Waiting for: {next.label}</span>}
      {canCancel && onCancel && <Button variant="ghost" onClick={() => setDialog('cancel')}>Withdraw case</Button>}
      {dialog === 'approve' && <PromptModal title={next.label} label="Comment (optional)" confirm="Confirm" onClose={() => setDialog(null)} onSubmit={(c) => run(() => onApprove(doc._id, c), 'Recorded')} />}
      {dialog === 'reject' && <PromptModal title="Reject this case" label="Reason (min. 5 characters)" confirm="Reject" danger minLength={5} onClose={() => setDialog(null)} onSubmit={(r) => run(() => onReject(doc._id, r), 'Case rejected')} />}
      {dialog === 'cancel' && <PromptModal title="Withdraw this case?" label="Nothing changes for the student. Type OK to confirm." confirm="Withdraw" danger minLength={2} onClose={() => setDialog(null)} onSubmit={() => run(() => onCancel(doc._id), 'Case withdrawn')} />}
    </div>
  );
}

export const StatusPill = ({ status }) => <Badge tone={STATUS_TONE[status] || 'grey'}>{statusLabel(status)}</Badge>;
