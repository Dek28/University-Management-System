import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CalendarDays, ClipboardList, ArrowLeftRight, Briefcase, Building2, GraduationCap, PauseCircle, ShieldCheck, ScrollText, UserCheck, UserMinus, UserPlus, Users, BookOpen } from 'lucide-react';
import { Card, ErrorState, PageHeader, Spinner, StatCard } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useApiQuery } from '../hooks/useApi';
import { auditService, roleService, userService } from '../services/adminService';
import { dashboardService } from '../services/universityService';
import { NAV_ITEMS } from '../utils/navigation';
import { hasAny } from '../utils/permissions';

const STATUS_COLORS = { Active: '#16a34a', Admitted: '#2b6fe0', Applicant: '#94a3b8', Suspended: '#f59e0b', Graduated: '#7c3aed', Transferred: '#ea580c', DroppedOut: '#dc2626' };
const label = (s) => s.replace('DroppedOut', 'Dropped Out');

/** Every figure comes from /dashboard/summary (computed from the database, scoped to the user's role). */
export default function DashboardPage() {
  const { user, can, permissions } = useAuth();
  const summary = useApiQuery(() => dashboardService.summary(), []);
  const users = useApiQuery(() => (can('auth.user.view') ? userService.list({ limit: 1 }) : Promise.resolve(null)), []);
  const roles = useApiQuery(() => (can('auth.role.view') ? roleService.list() : Promise.resolve(null)), []);
  const audit = useApiQuery(() => (can('audit.log.view') ? auditService.list({ limit: 1 }) : Promise.resolve(null)), []);
  const quick = NAV_ITEMS.filter((i) => i.path !== '/' && hasAny(permissions, i.any) && ['/admissions', '/students', '/attendance', '/timetables', '/users', '/staff', '/academic'].includes(i.path));

  if (summary.loading && !summary.data) return <Spinner />;
  if (summary.error) return <ErrorState error={summary.error} onRetry={summary.reload} />;
  const d = summary.data.data;
  const st = d.students;
  const pie = st ? Object.entries(st.byStatus).filter(([, n]) => n > 0).map(([name, value]) => ({ name: label(name), key: name, value })) : [];
  const activePct = st && st.total ? Math.round((st.byStatus.Active / st.total) * 1000) / 10 : 0;

  return (
    <>
      <PageHeader title="Dashboard" subtitle={`Welcome back, ${user.fullName}`} />
      {st && <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={Users} label="Total students" value={st.total} />
        <StatCard icon={UserCheck} label="Active students" value={st.byStatus.Active} tone="green" />
        <StatCard icon={UserPlus} label={`Newly admitted (last ${st.newAdmissionDays} days)`} value={st.newlyAdmitted} tone="blue" />
        <StatCard icon={GraduationCap} label="Graduated" value={st.byStatus.Graduated} tone="purple" />
        <StatCard icon={ArrowLeftRight} label="Transferred" value={st.byStatus.Transferred} tone="orange" />
        <StatCard icon={UserMinus} label="Dropped out" value={st.byStatus.DroppedOut} tone="red" />
        <StatCard icon={PauseCircle} label="Temporarily suspended" value={st.byStatus.Suspended} tone="amber" />
        <StatCard icon={UserPlus} label="Applicants / admitted" value={`${st.byStatus.Applicant} / ${st.byStatus.Admitted}`} tone="grey" />
      </div>}
      {(d.staff || d.academic) && <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {d.staff && <StatCard icon={Briefcase} label={`Staff (${d.staff.lecturers} lecturers)`} value={d.staff.total} tone="blue" />}
        {d.academic && <><StatCard icon={Building2} label="Faculties / departments" value={`${d.academic.faculties} / ${d.academic.departments}`} tone="blue" />
          <StatCard icon={BookOpen} label="Programs" value={d.academic.programs} tone="blue" /><StatCard icon={BookOpen} label="Courses" value={d.academic.courses} tone="blue" /></>}
      </div>}

      {st && <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card title="Students by class year" className="lg:col-span-2">
          {st.byClassYearAndSex.length === 0 ? <p className="py-10 text-center text-muted">No students registered yet.</p> : (
            <div className="h-64"><ResponsiveContainer width="100%" height="100%"><BarChart data={st.byClassYearAndSex}><CartesianGrid strokeDasharray="3 3" stroke="#e3e8f0" /><XAxis dataKey="classYear" fontSize={12} /><YAxis allowDecimals={false} fontSize={12} /><Tooltip /><Legend />
              <Bar dataKey="Male" fill="#1d5fd1" radius={[4, 4, 0, 0]} /><Bar dataKey="Female" fill="#16a34a" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div>)}
        </Card>
        <Card title="Student status">
          {pie.length === 0 ? <p className="py-10 text-center text-muted">No data yet.</p> : (
            <div className="flex flex-col items-center">
              <div className="relative h-48 w-48"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={pie} dataKey="value" nameKey="name" innerRadius={55} outerRadius={80} paddingAngle={2}>{pie.map((p) => <Cell key={p.key} fill={STATUS_COLORS[p.key]} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"><span className="text-xl font-bold">{activePct}%</span><span className="text-xs text-muted">Active</span></div></div>
              <ul className="mt-2 w-full space-y-1 text-sm">{pie.map((p) => <li key={p.key} className="flex items-center justify-between"><span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: STATUS_COLORS[p.key] }} />{p.name}</span><span className="font-medium">{p.value}</span></li>)}</ul>
            </div>)}
        </Card>
      </div>}

      {d.workflows && <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Link to="/suspensions"><StatCard icon={PauseCircle} label="Suspension requests pending" value={d.workflows.pendingSuspensions} tone="amber" /></Link>
        <Link to="/suspensions"><StatCard icon={PauseCircle} label="Overdue returns" value={d.workflows.overdueReturns} tone="red" /></Link>
        <Link to="/transfers"><StatCard icon={ArrowLeftRight} label="Transfers pending" value={d.workflows.pendingTransfers} tone="orange" /></Link>
        <Link to="/graduation"><StatCard icon={ClipboardList} label="Graduations pending" value={d.workflows.pendingGraduations} tone="purple" /></Link>
        <Link to="/dropouts"><StatCard icon={UserMinus} label="Dropout cases pending" value={d.workflows.pendingDropouts} tone="red" /></Link>
        <Link to="/alumni"><StatCard icon={GraduationCap} label="Alumni" value={d.workflows.alumni} tone="purple" /></Link>
      </div>}
      {d.upcomingEvents?.length > 0 && <Card title="Upcoming events" className="mt-4"><ul className="space-y-1.5 text-sm">{d.upcomingEvents.map((e) => <li key={e._id} className="flex items-center gap-2"><CalendarDays size={16} className="text-muted" /><span className="font-medium">{e.title}</span><span className="text-muted">{new Date(e.startAt).toLocaleString()}{e.venue ? ' - ' + e.venue : ''}</span></li>)}</ul></Card>}

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card title="Quick actions" className="lg:col-span-2">
          {quick.length ? <div className="flex flex-wrap gap-2">{quick.map((q) => <Link key={q.path} to={q.path} className="rounded-lg border border-line px-3 py-2 hover:bg-primary-50">{q.label}</Link>)}</div> : <p className="text-muted">No actions are available for your role yet.</p>}
        </Card>
        {(users.data || roles.data || audit.data) && <Card title="System">
          <ul className="space-y-1.5 text-sm">
            {users.data && <li className="flex items-center gap-2"><Users size={16} className="text-muted" /> {users.data.meta.total} system users</li>}
            {roles.data && <li className="flex items-center gap-2"><ShieldCheck size={16} className="text-muted" /> {roles.data.data.length} roles</li>}
            {audit.data && <li className="flex items-center gap-2"><ScrollText size={16} className="text-muted" /> {audit.data.meta.total} audit events</li>}
          </ul>
        </Card>}
      </div>
      {!st && !d.staff && !d.academic && <Card className="mt-4"><p className="text-muted">Statistics for your role appear here as the modules you use go live.</p></Card>}
      <p className="mt-4 text-xs text-muted">Numbers shown are calculated live from the database and limited to your role.</p>
    </>
  );
}
