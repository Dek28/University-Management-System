import { Download, FileDown, ReceiptText } from 'lucide-react';
import { openBlob } from '../../components/AuthImage';
import { Badge, Button, Card, DataTable, EmptyState, ErrorState, PageHeader, Spinner, StatCard } from '../../components/ui';
import { useApiQuery } from '../../hooks/useApi';
import { useToast } from '../../context/ToastContext';
import { money, portalFinanceService } from '../../services/examFinanceService';
import api, { toApiError } from '../../services/api';

const day = (d) => (d ? new Date(d).toLocaleDateString() : '—');
const hhmm = (m) => (m === undefined || m === null ? '' : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);

function useDownload() {
  const toast = useToast();
  return async (url, name) => { try { openBlob((await api.get(url, { responseType: 'blob' })).data, name); } catch (e) { toast.error(toApiError(e).message); } };
}

export function PortalResultsPage() {
  const q = useApiQuery(() => portalFinanceService.results(), []);
  const download = useDownload();
  if (q.loading && !q.data) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} onRetry={q.reload} />;
  const d = q.data.data;
  const bySem = d.results.reduce((a, r) => { (a[r.semester?.name || 'Semester'] ||= []).push(r); return a; }, {});
  return (
    <div className="space-y-4">
      <PageHeader title="My Results" subtitle="Only published results are shown" actions={d.results.length > 0 && <Button variant="secondary" onClick={() => download('/portal/transcript', 'transcript.pdf')}><Download size={16} /> Transcript (PDF)</Button>} />
      <div className="grid gap-3 sm:grid-cols-3"><StatCard label="Cumulative GPA (CGPA)" value={d.cgpa ?? '—'} tone="green" /><StatCard label="Credits earned" value={d.creditsEarned} tone="blue" /><StatCard label="Courses with results" value={d.results.length} tone="purple" /></div>
      {d.results.length === 0 && <Card><EmptyState title="No published results yet" message="Results appear here after they are approved and published by the Examinations office." /></Card>}
      {Object.entries(bySem).map(([sem, rs]) => {
        const sr = d.semesters.find((s) => s.semester?.name === sem);
        return (
          <Card key={sem} title={sem} actions={sr && <Badge tone="blue">Semester GPA {sr.gpa}</Badge>} className="!p-0">
            <DataTable rows={rs} rowKey={(r) => r._id} columns={[{ key: 'c', header: 'Course', render: (r) => `${r.course.code} — ${r.course.title}` }, { key: 'cr', header: 'Credits', render: (r) => r.credits }, { key: 't', header: 'Total', render: (r) => r.total },
              { key: 'l', header: 'Grade', render: (r) => <Badge tone={r.passed ? 'green' : 'red'}>{r.letter}</Badge> }, { key: 'p', header: 'Points', render: (r) => r.points }]} />
          </Card>
        );
      })}
    </div>
  );
}

export function PortalPaymentsPage() {
  const q = useApiQuery(() => portalFinanceService.finance(), []);
  const download = useDownload();
  if (q.loading && !q.data) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} onRetry={q.reload} />;
  const { invoices, payments, totals } = q.data.data;
  const tone = { issued: 'blue', partially_paid: 'amber', paid: 'green' };
  return (
    <div className="space-y-4">
      <PageHeader title="My Payments" />
      <div className="grid gap-3 sm:grid-cols-3"><StatCard label="Total fees" value={money(totals.net)} tone="blue" /><StatCard label="Paid" value={money(totals.paid)} tone="green" /><StatCard label="Balance due" value={money(totals.balance)} tone="amber" /></div>
      {totals.creditOnAccount > 0 && <p className="rounded-lg bg-primary-50 p-3 text-sm">You have {money(totals.creditOnAccount)} credit on account.</p>}
      <Card title="Invoices" className="!p-0"><DataTable rows={invoices} rowKey={(i) => i._id} empty={<EmptyState title="No invoices" />}
        columns={[{ key: 'n', header: 'Invoice', render: (i) => i.invoiceNo }, { key: 's', header: 'Period', render: (i) => i.semester?.name || i.academicYear?.label || '—' }, { key: 't', header: 'Total', render: (i) => money(i.total) }, { key: 'b', header: 'Balance', render: (i) => <strong>{money(i.balance)}</strong> },
          { key: 'd', header: 'Due', render: (i) => day(i.dueDate) }, { key: 'st', header: 'Status', render: (i) => <><Badge tone={tone[i.status]}>{i.status.replace('_', ' ')}</Badge>{i.overdue && <> <Badge tone="red">overdue</Badge></>}</> }]} /></Card>
      <Card title="Payment history" className="!p-0"><DataTable rows={payments} rowKey={(p) => p._id} empty={<EmptyState title="No payments yet" />}
        columns={[{ key: 'r', header: 'Receipt', render: (p) => p.receiptNo }, { key: 'd', header: 'Date', render: (p) => day(p.paidAt) }, { key: 'm', header: 'Method', render: (p) => p.method.replace('_', ' ') }, { key: 'a', header: 'Amount', render: (p) => <strong>{money(p.amount)}</strong> },
          { key: 'st', header: 'Status', render: (p) => <Badge tone={p.status === 'verified' ? 'green' : 'amber'}>{p.status === 'verified' ? 'Verified' : 'Pending verification'}</Badge> },
          { key: 'x', header: '', render: (p) => <Button variant="ghost" aria-label={`Receipt ${p.receiptNo}`} title="Download receipt" onClick={() => download(`/portal/payments/${p._id}/receipt`, `${p.receiptNo}.pdf`)}><ReceiptText size={15} /></Button> }]} /></Card>
    </div>
  );
}

export function PortalClearancePage() {
  const q = useApiQuery(() => portalFinanceService.clearance(), []);
  const download = useDownload();
  const tone = { Cleared: 'green', ClearedByException: 'blue', Revoked: 'red' };
  return (
    <>
      <PageHeader title="Examination Clearance Cards" subtitle="Download or print your card and bring it to the examination" />
      {q.loading && !q.data ? <Spinner /> : q.error ? <ErrorState error={q.error} onRetry={q.reload} /> : !q.data.data.length
        ? <Card><EmptyState title="No clearance cards yet" message="Your card is issued after the Finance Officer confirms your fees meet the clearance policy. Check My Payments for your balance." /></Card>
        : <div className="grid gap-3 sm:grid-cols-2">{q.data.data.map((c) => (
          <Card key={c._id}><div className="flex items-start justify-between gap-2"><div><p className="font-semibold">{c.exam?.assessmentType?.name}</p><p className="text-sm text-muted">{c.exam?.name} · {c.exam?.semester?.name} ({c.exam?.academicYear?.label})</p>
            <p className="mt-1 text-sm">Ref. <strong>{c.verificationNo}</strong> · issued {day(c.issueDate)}</p></div><Badge tone={tone[c.status]}>{c.status === 'ClearedByException' ? 'Cleared' : c.status}</Badge></div>
            <Button className="mt-3" variant={c.status === 'Revoked' ? 'secondary' : 'primary'} disabled={c.status === 'Revoked'} onClick={() => download(`/portal/clearance/${c._id}/card.pdf`, `${c.verificationNo}.pdf`)}><FileDown size={16} /> Download card (PDF)</Button>
            {c.status === 'Revoked' && <p className="mt-2 text-xs text-danger-600">This card was revoked. Contact the Finance office.</p>}</Card>))}</div>}
    </>
  );
}

export function PortalExamsPage() {
  const q = useApiQuery(() => portalFinanceService.exams(), []);
  return (
    <>
      <PageHeader title="Examination Schedule" />
      <Card className="!p-0"><DataTable rows={q.data?.data} loading={q.loading} error={q.error} onRetry={q.reload} rowKey={(e) => e._id} empty={<EmptyState title="No examinations scheduled" message="Published examination schedules for your registered courses appear here." />}
        columns={[{ key: 'c', header: 'Course', render: (e) => `${e.offering?.course?.code} — ${e.offering?.course?.title}` }, { key: 'x', header: 'Examination', render: (e) => `${e.exam?.assessmentType?.name} — ${e.exam?.name}` }, { key: 'd', header: 'Date', render: (e) => day(e.schedule?.date) },
          { key: 't', header: 'Time', render: (e) => (e.schedule?.startMin !== undefined ? `${hhmm(e.schedule.startMin)}–${hhmm(e.schedule.endMin)}` : 'To be announced') }, { key: 'r', header: 'Room', render: (e) => e.schedule?.room?.code || '—' }]} /></Card>
    </>
  );
}
