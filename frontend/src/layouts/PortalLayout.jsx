import { NavLink, Outlet } from 'react-router-dom';
import { LogOut } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Logo } from '../components/Brand';
import NotificationBell from '../components/NotificationBell';
import { PORTAL_ITEMS } from '../utils/navigation';

/** Student Portal shell: lighter than the admin app, top bar + side menu (tab strip on mobile). */
export default function PortalLayout() {
  const { user, logout } = useAuth();
  const cls = ({ isActive }) => `whitespace-nowrap rounded-lg px-3 py-2 text-sm ${isActive ? 'bg-primary-50 font-semibold text-primary-700' : 'text-muted hover:bg-surface'}`;
  return (
    <div className="flex min-h-full flex-col">
      <header className="no-print flex h-14 items-center justify-between bg-navy-900 px-4 text-white">
        <div className="flex items-center gap-3"><Logo size={34} /><span className="font-bold">SOS University</span><span className="hidden text-sm opacity-70 sm:inline">Student Portal</span></div>
        <div className="flex items-center gap-3">
          <NotificationBell tone="dark" />
          <span className="hidden text-sm sm:inline">{user.fullName}</span>
          <button onClick={logout} className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm hover:bg-white/10"><LogOut size={15} aria-hidden /> Sign out</button>
        </div>
      </header>
      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4 p-4 md:flex-row">
        <nav aria-label="Portal navigation" className="no-print md:w-56 md:shrink-0">
          <ul className="flex gap-1 overflow-x-auto md:flex-col">
            {PORTAL_ITEMS.map((i) => <li key={i.path}><NavLink to={i.path} end={i.end} className={cls}>{i.label}</NavLink></li>)}
          </ul>
        </nav>
        <main className="min-w-0 flex-1"><Outlet /></main>
      </div>
    </div>
  );
}
