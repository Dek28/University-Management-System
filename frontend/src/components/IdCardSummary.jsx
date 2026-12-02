import { FileDown } from 'lucide-react';
import { Badge, Button, Card, EmptyState } from './ui';

const day = (d) => (d ? new Date(d).toLocaleDateString() : '—');
const TONE = { active: 'green', replaced: 'grey', lost: 'red', expired: 'amber' };
const effective = (c) => (c.status === 'active' && c.expiresAt && new Date(c.expiresAt) <= new Date() ? 'expired' : c.status);

/** Student ID card details: the current card, its dates, a PDF button and any earlier cards. `cards` is newest first. */
export default function IdCardSummary({ cards, loading, onPdf }) {
  const current = cards?.find((c) => c.status === 'active') || cards?.[0];
  const earlier = (cards || []).filter((c) => c !== current);
  return (
    <Card title="Student ID card">
      {loading && !cards ? <p className="text-sm text-muted">Loading…</p> : !current ? <EmptyState title="No ID card issued yet" /> : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <div><p className="text-xs text-muted">Card no.</p><p className="font-semibold">{current.cardNo}</p></div>
            <div><p className="text-xs text-muted">Status</p><Badge tone={TONE[effective(current)] || 'grey'}>{effective(current)}</Badge></div>
            <div><p className="text-xs text-muted">Issued</p><p className="font-semibold">{day(current.issuedAt)}</p></div>
            <div><p className="text-xs text-muted">Valid until</p><p className="font-semibold">{day(current.expiresAt)}</p></div>
            {onPdf && <Button className="sm:ml-auto" variant="secondary" onClick={() => onPdf(current)}><FileDown size={16} /> Download ID card (PDF)</Button>}
          </div>
          {earlier.length > 0 && (
            <div className="border-t border-line pt-2">
              <ul className="space-y-1 text-sm">{earlier.map((c) => <li key={c._id} className="flex flex-wrap items-center gap-2"><span className="font-medium">{c.cardNo}</span><Badge tone={TONE[effective(c)] || 'grey'}>{effective(c)}</Badge><span className="text-muted">issued {day(c.issuedAt)}</span></li>)}</ul></div>
          )}
        </div>
      )}
    </Card>
  );
}
