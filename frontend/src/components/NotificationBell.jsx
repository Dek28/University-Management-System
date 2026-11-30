import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { notificationService } from '../services/phase7Service';

const POLL_MS = 60000;

/** Bell with an unread badge (refreshed every minute) and a dropdown of the latest notices. */
export default function NotificationBell({ allPath, tone = 'light' }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [items, setItems] = useState(null);
  const ref = useRef(null);

  const refresh = useCallback(async () => { try { setUnread((await notificationService.unread()).data.unread); } catch { /* the badge simply stays as it was */ } }, []);
  useEffect(() => { refresh(); const t = setInterval(refresh, POLL_MS); return () => clearInterval(t); }, [refresh]);
  useEffect(() => {
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, []);

  const toggle = async () => {
    const next = !open; setOpen(next);
    if (next) { try { const r = await notificationService.list({ limit: 8 }); setItems(r.data); setUnread(r.meta.unread); } catch { setItems([]); } }
  };
  const go = async (n) => {
    if (!n.readAt) { try { await notificationService.read(n._id); } catch { /* ignore */ } refresh(); }
    setOpen(false); if (n.link) navigate(n.link);
  };
  const markAll = async () => { try { await notificationService.readAll(); setItems((l) => (l || []).map((n) => ({ ...n, readAt: n.readAt || new Date().toISOString() }))); setUnread(0); } catch { /* ignore */ } };

  return (
    <div ref={ref} className="relative">
      <button onClick={toggle} aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} aria-haspopup="true" aria-expanded={open}
        className={`relative rounded-lg p-2 ${tone === 'dark' ? 'text-white hover:bg-white/10' : 'text-muted hover:bg-surface'}`}>
        <Bell size={18} />
        {unread > 0 && <span className="absolute right-0.5 top-0.5 flex min-w-4 items-center justify-center rounded-full bg-danger-600 px-1 text-[10px] font-bold leading-4 text-white">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-1 w-80 max-w-[90vw] rounded-lg border border-line bg-white text-ink shadow-lg">
          <div className="flex items-center justify-between border-b border-line px-3 py-2"><span className="text-sm font-semibold">Notifications</span>
            <button className="text-xs text-primary-700 disabled:opacity-40" disabled={!unread} onClick={markAll}>Mark all as read</button></div>
          <ul className="max-h-80 divide-y divide-line overflow-y-auto">
            {items === null && <li className="px-3 py-4 text-sm text-muted">Loading…</li>}
            {items?.length === 0 && <li className="px-3 py-4 text-sm text-muted">You have no notifications.</li>}
            {items?.map((n) => (
              <li key={n._id}><button onClick={() => go(n)} className={`block w-full px-3 py-2 text-left hover:bg-surface ${n.readAt ? '' : 'bg-primary-50/60'}`}>
                <span className="block text-sm font-medium">{n.title}</span>{n.body && <span className="block text-xs text-muted">{n.body}</span>}
                <span className="block text-[11px] text-muted">{new Date(n.createdAt).toLocaleString()}</span></button></li>))}
          </ul>
          {allPath && <button onClick={() => { setOpen(false); navigate(allPath); }} className="w-full border-t border-line px-3 py-2 text-center text-sm text-primary-700 hover:bg-surface">See all notifications</button>}
        </div>
      )}
    </div>
  );
}
