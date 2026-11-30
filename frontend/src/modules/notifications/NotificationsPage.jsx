import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, EmptyState, ErrorState, PageHeader, Pagination, Spinner } from '../../components/ui';
import { useApiQuery } from '../../hooks/useApi';
import { notificationService } from '../../services/phase7Service';

export default function NotificationsPage() {
  const navigate = useNavigate();
  const [page, setPage] = useState(1); const [unreadOnly, setUnreadOnly] = useState(false);
  const q = useApiQuery(() => notificationService.list({ page, limit: 20, unread: unreadOnly ? 'true' : undefined }), [page, unreadOnly]);
  const open = async (n) => { if (!n.readAt) await notificationService.read(n._id).catch(() => {}); if (n.link) navigate(n.link); else q.reload(); };
  const markAll = async () => { await notificationService.readAll(); q.reload(); };
  return (
    <>
      <PageHeader title="Notifications" subtitle="Approvals waiting for you and decisions on your requests" actions={<Button variant="secondary" onClick={markAll} disabled={!q.data?.meta?.unread}>Mark all as read</Button>} />
      <Card className="!p-0">
        <div className="border-b border-line p-3"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={unreadOnly} onChange={(e) => { setUnreadOnly(e.target.checked); setPage(1); }} /> Unread only</label></div>
        {q.loading && !q.data ? <Spinner /> : q.error ? <ErrorState error={q.error} onRetry={q.reload} /> : !q.data.data.length ? <EmptyState title="No notifications" message="New approval requests and decisions appear here." /> : (
          <>
            <ul className="divide-y divide-line">{q.data.data.map((n) => (
              <li key={n._id}><button onClick={() => open(n)} className={`block w-full px-4 py-3 text-left hover:bg-surface ${n.readAt ? '' : 'bg-primary-50/60'}`}>
                <span className="flex items-center justify-between gap-2"><span className="font-medium">{n.title}</span><span className="text-xs text-muted">{new Date(n.createdAt).toLocaleString()}</span></span>
                {n.body && <span className="block text-sm text-muted">{n.body}</span>}</button></li>))}</ul>
            <Pagination meta={q.data.meta} onPage={setPage} />
          </>)}
      </Card>
    </>
  );
}
