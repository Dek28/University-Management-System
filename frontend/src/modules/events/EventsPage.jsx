import { useState } from 'react';
import { Calendar, MapPin, Plus, Users } from 'lucide-react';
import Tabs, { useTab } from '../../components/Tabs';
import { Badge, Button, Card, DataTable, EmptyState, Field, Modal, PageHeader, Spinner, StatCard } from '../../components/ui';
import { useApiQuery } from '../../hooks/useApi';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { eventService } from '../../services/phase6Service';
import { toApiError } from '../../services/api';

const TYPES = ['seminar', 'conference', 'workshop', 'training', 'graduation', 'orientation', 'celebration', 'academic', 'other'];
const TONE = { draft: 'grey', published: 'green', cancelled: 'red', completed: 'blue' };
const stamp = (d) => new Date(d).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
const toLocalInput = (d) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16); };

/** Cards of the events the signed-in student/staff member may attend, with one-click registration. */
export function OpenEvents() {
  const toast = useToast();
  const q = useApiQuery(() => eventService.open(), []);
  const { user } = useAuth();
  const linked = !!(user.studentId || user.staffId);
  const act = async (fn, ok) => { try { await fn(); toast.success(ok); q.reload(); } catch (e) { toast.error(toApiError(e).message); } };
  if (q.loading && !q.data) return <Spinner />;
  if (q.error) return <p className="text-danger-600">{q.error.message}</p>;
  const events = q.data.data;
  if (!events.length) return <Card><EmptyState title="No upcoming events" message="Published events open to you will appear here." /></Card>;
  return (
    <div className="grid gap-3 md:grid-cols-2">{events.map((e) => (
      <Card key={e._id}>
        <div className="flex items-start justify-between gap-2"><h3 className="font-semibold">{e.title}</h3><Badge tone="blue">{e.type}</Badge></div>
        <p className="mt-1 flex items-center gap-1.5 text-sm text-muted"><Calendar size={14} aria-hidden />{stamp(e.startAt)}</p>
        {e.venue && <p className="flex items-center gap-1.5 text-sm text-muted"><MapPin size={14} aria-hidden />{e.venue}</p>}
        {e.description && <p className="mt-2 text-sm">{e.description}</p>}
        <p className="mt-2 text-xs text-muted"><Users size={12} className="mr-1 inline" aria-hidden />{e.registered}{e.capacity ? ` / ${e.capacity}` : ''} registered</p>
        {linked && (e.registeredByMe
          ? <Button className="mt-3" variant="secondary" onClick={() => act(() => eventService.unregister(e._id), 'Registration cancelled')}>Cancel my registration</Button>
          : <Button className="mt-3" disabled={!!e.capacity && e.registered >= e.capacity} onClick={() => act(() => eventService.register(e._id), 'You are registered')}>{e.capacity && e.registered >= e.capacity ? 'Event is full' : 'Register'}</Button>)}
      </Card>))}</div>
  );
}

function EventForm({ event, onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState(event ? { title: event.title, type: event.type, venue: event.venue || '', description: event.description || '', startAt: toLocalInput(event.startAt), endAt: toLocalInput(event.endAt), capacity: event.capacity || '', students: event.audience?.students !== false, staff: event.audience?.staff !== false }
    : { title: '', type: 'seminar', venue: '', description: '', startAt: '', endAt: '', capacity: '', students: true, staff: true });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const body = { title: f.title.trim(), type: f.type, venue: f.venue || undefined, description: f.description || undefined, startAt: new Date(f.startAt).toISOString(), endAt: new Date(f.endAt).toISOString(), ...(f.capacity ? { capacity: Number(f.capacity) } : {}), audience: { all: true, students: f.students, staff: f.staff } };
    try { if (event) await eventService.update(event._id, body); else await eventService.create(body); toast.success(event ? 'Event updated' : 'Event created (draft)'); onSaved(); } catch (e) { toast.error(toApiError(e).message); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={event ? 'Edit event' : 'New event'} size="lg" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={f.title.trim().length < 3 || !f.startAt || !f.endAt} onClick={save}>Save</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Title" required className="sm:col-span-2" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
        <Field as="select" label="Type" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{TYPES.map((t) => <option key={t}>{t}</option>)}</Field><Field label="Venue" value={f.venue} onChange={(e) => setF({ ...f, venue: e.target.value })} />
        <Field label="Starts" type="datetime-local" required value={f.startAt} onChange={(e) => setF({ ...f, startAt: e.target.value })} /><Field label="Ends" type="datetime-local" required min={f.startAt} value={f.endAt} onChange={(e) => setF({ ...f, endAt: e.target.value })} />
        <Field label="Capacity (optional)" type="number" min="1" value={f.capacity} onChange={(e) => setF({ ...f, capacity: e.target.value })} />
        <div className="flex items-end gap-4 pb-2 text-sm"><label className="flex items-center gap-1.5"><input type="checkbox" checked={f.students} onChange={(e) => setF({ ...f, students: e.target.checked })} /> Students</label><label className="flex items-center gap-1.5"><input type="checkbox" checked={f.staff} onChange={(e) => setF({ ...f, staff: e.target.checked })} /> Staff</label></div>
        <Field label="Description" className="sm:col-span-2" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
      </div>
    </Modal>
  );
}

function Participants({ event, onClose }) {
  const toast = useToast();
  const q = useApiQuery(() => eventService.participants(event._id), [event._id]);
  const rep = useApiQuery(() => eventService.report(event._id), [event._id]);
  const toggle = async (p) => { try { await eventService.checkIn(event._id, p._id, !p.attended); q.reload(); rep.reload(); } catch (e) { toast.error(toApiError(e).message); } };
  const r = rep.data?.data;
  return (
    <Modal open onClose={onClose} title={`Participants — ${event.title}`} size="lg">
      {r && <div className="mb-3 grid gap-3 sm:grid-cols-4"><StatCard label="Registered" value={r.registered} tone="blue" /><StatCard label="Attended" value={r.attended} tone="green" /><StatCard label="Attendance rate" value={r.attendanceRate === null ? '—' : `${r.attendanceRate}%`} tone="purple" /><StatCard label="Students / staff" value={`${r.students} / ${r.staff}`} tone="grey" /></div>}
      <DataTable rows={q.data?.data} loading={q.loading} error={q.error} rowKey={(p) => p._id} empty={<EmptyState title="Nobody has registered yet" />}
        columns={[{ key: 'c', header: 'ID', render: (p) => p.code }, { key: 'n', header: 'Name', render: (p) => p.name }, { key: 't', header: 'Type', render: (p) => p.type }, { key: 'a', header: 'Attended', render: (p) => <Button variant={p.attended ? 'primary' : 'secondary'} onClick={() => toggle(p)} aria-pressed={p.attended}>{p.attended ? 'Present' : 'Check in'}</Button> }]} />
    </Modal>
  );
}

function Manage() {
  const toast = useToast();
  const [status, setStatus] = useState(''); const [page, setPage] = useState(1); const [form, setForm] = useState(null); const [parts, setParts] = useState(null);
  const [cancelling, setCancelling] = useState(null); const [reason, setReason] = useState('');
  const list = useApiQuery(() => eventService.list({ status: status || undefined, page, limit: 10 }), [status, page]);
  const act = async (fn, ok) => { try { await fn(); toast.success(ok); list.reload(); } catch (e) { toast.error(toApiError(e).message); } };
  const columns = [
    { key: 't', header: 'Event', render: (e) => <span className="font-medium">{e.title}<span className="block text-xs font-normal text-muted">{e.type} · {e.venue || 'no venue'}</span></span> }, { key: 'd', header: 'When', render: (e) => stamp(e.startAt) },
    { key: 'r', header: 'Registered', render: (e) => `${e.registered}${e.capacity ? ` / ${e.capacity}` : ''}` }, { key: 'st', header: 'Status', render: (e) => <Badge tone={TONE[e.status]}>{e.status}</Badge> },
    { key: 'a', header: 'Actions', render: (e) => (
      <div className="flex flex-wrap gap-1">
        {['draft', 'published'].includes(e.status) && <Button variant="ghost" onClick={() => setForm(e)}>Edit</Button>}
        {e.status === 'draft' && <Button variant="ghost" onClick={() => act(() => eventService.setStatus(e._id, 'published'), 'Event published')}>Publish</Button>}
        {e.status === 'published' && <><Button variant="ghost" onClick={() => setParts(e)}>Participants</Button><Button variant="ghost" onClick={() => act(() => eventService.setStatus(e._id, 'completed'), 'Event completed')}>Complete</Button>
          <Button variant="ghost" onClick={() => setCancelling(e)}>Cancel</Button></>}
        {e.status === 'completed' && <Button variant="ghost" onClick={() => setParts(e)}>Report</Button>}
      </div>) },
  ];
  return (
    <Card className="!p-0">
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-4"><select aria-label="Status" className="rounded-lg border border-line bg-white px-3 py-2 text-sm" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">Status: all</option>{Object.keys(TONE).map((s) => <option key={s}>{s}</option>)}</select>
        <Button className="ml-auto" onClick={() => setForm({})}><Plus size={16} /> New event</Button></div>
      <DataTable columns={columns} rows={list.data?.data} meta={list.data?.meta} loading={list.loading} error={list.error} onRetry={list.reload} onPage={setPage} empty={<EmptyState title="No events yet" />} />
      {form && <EventForm event={form._id ? form : null} onClose={() => setForm(null)} onSaved={() => { setForm(null); list.reload(); }} />}
      {parts && <Participants event={parts} onClose={() => setParts(null)} />}
      {cancelling && <Modal open onClose={() => setCancelling(null)} title={`Cancel “${cancelling.title}”?`} size="sm" footer={<><Button variant="secondary" onClick={() => setCancelling(null)}>Keep event</Button>
        <Button variant="danger" disabled={reason.trim().length < 3} onClick={async () => { await act(() => eventService.setStatus(cancelling._id, 'cancelled', reason.trim()), 'Event cancelled'); setCancelling(null); setReason(''); }}>Cancel event</Button></>}>
        <Field label="Reason (recorded in the audit log)" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus /></Modal>}
    </Card>
  );
}

function Announcements({ canManage }) {
  const toast = useToast();
  const q = useApiQuery(() => eventService.announcements(), []);
  const [f, setF] = useState({ title: '', body: '' });
  const post = async () => { try { await eventService.createAnnouncement({ title: f.title.trim(), body: f.body.trim() }); toast.success('Announcement published'); setF({ title: '', body: '' }); q.reload(); } catch (e) { toast.error(toApiError(e).message); } };
  return (
    <div className="space-y-4">
      {canManage && <Card title="New announcement"><div className="grid gap-3"><Field label="Title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /><Field label="Message" value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /><Button className="w-fit" disabled={f.title.trim().length < 3 || f.body.trim().length < 3} onClick={post}>Publish announcement</Button></div></Card>}
      <ul className="space-y-2">{(q.data?.data || []).map((a) => <li key={a._id} className="rounded-xl border border-line bg-white p-3"><p className="font-semibold">{a.title}</p><p className="text-sm">{a.body}</p><p className="text-xs text-muted">{new Date(a.publishAt).toLocaleDateString()}</p></li>)}{q.data && !q.data.data.length && <li className="text-muted">No announcements.</li>}</ul>
    </div>
  );
}

export default function EventsPage() {
  const { can } = useAuth();
  const tabs = [{ id: 'upcoming', label: 'Upcoming events' }, ...(can('event.manage') ? [{ id: 'manage', label: 'Manage events' }] : []), { id: 'announcements', label: 'Announcements' }];
  const [tab, setTab] = useTab(tabs);
  return (
    <>
      <PageHeader title="Events" subtitle="Seminars, workshops, ceremonies and university celebrations" />
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {tab === 'upcoming' && <OpenEvents />}{tab === 'manage' && <Manage />}{tab === 'announcements' && <Announcements canManage={can('event.manage')} />}
    </>
  );
}
