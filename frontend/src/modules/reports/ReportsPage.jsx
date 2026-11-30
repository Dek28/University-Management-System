import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { FileDown, FileSpreadsheet } from 'lucide-react';
import { openBlob } from '../../components/AuthImage';
import { Button, Card, EmptyState, ErrorState, PageHeader, Spinner } from '../../components/ui';
import { useApiQuery } from '../../hooks/useApi';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { reportService } from '../../services/phase7Service';
import { toApiError } from '../../services/api';

export const formatCell = (col, v) => {
  if (v === null || v === undefined || v === '') return '—';
  if (col.type === 'money') return (v / 100).toLocaleString(undefined, { style: 'currency', currency: 'USD' });
  if (col.type === 'percent') return `${v}%`;
  if (col.type === 'number') return Number(v).toLocaleString();
  return String(v);
};

export function ReportTable({ report }) {
  const { columns, rows, totals } = report;
  const hasTotals = totals && Object.keys(totals).length > 0;
  if (!rows.length) return <EmptyState title="No data for this report" message="There are no records yet that match your access." />;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="border-b border-line text-left text-xs uppercase text-muted">{columns.map((c) => <th key={c.key} scope="col" className={`px-3 py-2 ${c.type ? 'text-right' : ''}`}>{c.label}</th>)}</tr></thead>
        <tbody className="divide-y divide-line">{rows.map((r, i) => <tr key={i}>{columns.map((c) => <td key={c.key} className={`px-3 py-2 ${c.type ? 'text-right tabular-nums' : ''}`}>{formatCell(c, r[c.key])}</td>)}</tr>)}</tbody>
        {hasTotals && <tfoot><tr className="border-t-2 border-line font-semibold">{columns.map((c, i) => <td key={c.key} className={`px-3 py-2 ${c.type ? 'text-right tabular-nums' : ''}`}>{i === 0 ? 'Total' : totals[c.key] !== undefined ? formatCell(c, totals[c.key]) : ''}</td>)}</tr></tfoot>}
      </table>
    </div>
  );
}

function ReportView({ item }) {
  const { can } = useAuth(); const toast = useToast();
  const [status, setStatus] = useState('');
  const params = item.key === 'students-by-program' && status ? { status } : undefined;
  const q = useApiQuery(() => reportService.run(item.key, params), [item.key, status]);
  const r = q.data?.data;
  const chart = useMemo(() => {
    if (!r || r.rows.length < 2 || r.rows.length > 40) return null;
    const label = r.columns[0]; const value = r.columns.find((c) => c.type === 'number' || c.type === 'money');
    return label && value ? { label, value } : null;
  }, [r]);
  const download = async (format) => {
    try { const blob = await reportService.file(item.key, format, params); openBlob(blob, `${item.key}.${format}`, { download: true }); }
    catch (e) { toast.error(toApiError(e).message || 'Export failed'); }
  };
  return (
    <Card title={item.title} actions={<div className="flex flex-wrap items-center gap-2">
      {item.key === 'students-by-program' && <select aria-label="Student status" className="rounded-lg border border-line bg-white px-2 py-1.5 text-sm" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Active students</option>{['Applicant', 'Admitted', 'Suspended', 'Graduated', 'Transferred', 'DroppedOut'].map((s) => <option key={s}>{s}</option>)}</select>}
      {can('report.export') && <><Button variant="secondary" onClick={() => download('xlsx')}><FileSpreadsheet size={15} /> Excel</Button><Button variant="secondary" onClick={() => download('pdf')}><FileDown size={15} /> PDF</Button></>}</div>}>
      {q.loading && !r ? <Spinner /> : q.error ? <ErrorState error={q.error} onRetry={q.reload} /> : (
        <div className="space-y-4">
          {r.note && <p className="text-xs text-muted">{r.note}</p>}
          {chart && <div className="h-56" role="img" aria-label={`Chart of ${chart.value.label} by ${chart.label.label}`}><ResponsiveContainer width="100%" height="100%"><BarChart data={r.rows.map((x) => ({ name: String(x[chart.label.key] ?? '').slice(0, 24), value: chart.value.type === 'money' ? x[chart.value.key] / 100 : x[chart.value.key] }))}><CartesianGrid strokeDasharray="3 3" stroke="#e3e8f0" /><XAxis dataKey="name" fontSize={11} interval={0} angle={r.rows.length > 6 ? -25 : 0} textAnchor={r.rows.length > 6 ? 'end' : 'middle'} height={r.rows.length > 6 ? 70 : 30} /><YAxis fontSize={11} /><Tooltip /><Bar dataKey="value" name={chart.value.label} fill="#1d5fd1" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div>}
          <ReportTable report={r} />
          <p className="text-xs text-muted">Generated {new Date(r.generatedAt).toLocaleString()} from live data, limited to what your role may see.</p>
        </div>)}
    </Card>
  );
}

export default function ReportsPage() {
  const cat = useApiQuery(() => reportService.catalog(), []);
  const [key, setKey] = useState(null);
  if (cat.loading && !cat.data) return <Spinner />;
  if (cat.error) return <ErrorState error={cat.error} onRetry={cat.reload} />;
  const items = cat.data.data;
  const groups = [...new Set(items.map((i) => i.group))];
  const current = items.find((i) => i.key === key) || items[0];
  return (
    <>
      <PageHeader title="Reports & Analytics" subtitle="Live figures from the database, limited by your role; export to Excel or PDF" />
      {!current ? <Card><EmptyState title="No reports available" message="Your role has no report permissions." /></Card> : (
        <div className="grid gap-4 lg:grid-cols-[16rem_1fr]">
          <nav aria-label="Reports" className="space-y-3">{groups.map((g) => (
            <div key={g}><p className="mb-1 px-2 text-xs font-semibold uppercase text-muted">{g}</p>
              <ul className="space-y-0.5">{items.filter((i) => i.group === g).map((i) => <li key={i.key}><button onClick={() => setKey(i.key)} aria-current={i.key === current.key ? 'page' : undefined} className={`w-full rounded-lg px-3 py-2 text-left text-sm ${i.key === current.key ? 'bg-primary-50 font-semibold text-primary-700' : 'hover:bg-surface'}`}>{i.title}</button></li>)}</ul></div>))}</nav>
          <ReportView key={current.key} item={current} />
        </div>)}
    </>
  );
}
