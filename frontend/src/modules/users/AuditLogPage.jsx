import { useState } from 'react';
import { Card, DataTable, PageHeader, SearchInput, StatusBadge } from '../../components/ui';
import { useApiQuery, useDebounced } from '../../hooks/useApi';
import { auditService } from '../../services/adminService';

export default function AuditLogPage() {
  const [action, setAction] = useState('');
  const [outcome, setOutcome] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const da = useDebounced(action);
  const list = useApiQuery(() => auditService.list({
    action: da || undefined, outcome: outcome || undefined, page, limit: 15,
    from: from ? new Date(from).toISOString() : undefined,
    to: to ? new Date(`${to}T23:59:59`).toISOString() : undefined,
  }), [da, outcome, from, to, page]);

  const columns = [
    { key: 'ts', header: 'When', render: (e) => new Date(e.ts).toLocaleString() },
    { key: 'actor', header: 'Actor', render: (e) => <div><p>{e.actorUsername || '—'}</p><p className="text-xs text-muted">{e.actorRole}</p></div> },
    { key: 'action', header: 'Action', render: (e) => <code className="text-xs">{e.action}</code> },
    { key: 'entity', header: 'Entity', render: (e) => (e.entityType ? `${e.entityType} ${e.entityId ? `· ${String(e.entityId).slice(-6)}` : ''}` : '—') },
    { key: 'outcome', header: 'Outcome', render: (e) => <StatusBadge status={e.outcome} /> },
    { key: 'reason', header: 'Detail', render: (e) => e.reason || '—' },
  ];
  const input = 'rounded-lg border border-line bg-white px-3 py-2 text-sm';
  return (
    <>
      <PageHeader title="Audit Log" subtitle="Append-only record of security and administrative actions" />
      <Card className="!p-0">
        <div className="flex flex-wrap gap-2 border-b border-line p-4">
          <SearchInput className="min-w-52 flex-1" value={action} onChange={(v) => { setAction(v); setPage(1); }} placeholder="Action prefix, e.g. auth.user" />
          <select aria-label="Filter by outcome" className={input} value={outcome} onChange={(e) => { setOutcome(e.target.value); setPage(1); }}>
            <option value="">All outcomes</option><option value="success">Success</option><option value="failure">Failure</option>
          </select>
          <input aria-label="From date" type="date" className={input} value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} />
          <input aria-label="To date" type="date" className={input} value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} />
        </div>
        <DataTable columns={columns} rows={list.data?.data} meta={list.data?.meta} loading={list.loading} error={list.error} onRetry={list.reload} onPage={setPage} />
      </Card>
    </>
  );
}
