import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import NotificationBell from '../components/NotificationBell';
import { ChevronDown, KeyRound, LogOut, Menu, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Logo, BrandName } from '../components/Brand';
import { NAV_ITEMS, resolveItemPath } from '../utils/navigation';
import { hasAny } from '../utils/permissions';

function Sidebar({ onNavigate }) {
  const { permissions } = useAuth();
  const { pathname } = useLocation();
  const inGroup = (item) => item.children?.some((c) => pathname.startsWith(c.path));
  const items = NAV_ITEMS.filter((i) => hasAny(permissions, i.any));
  const link = ({ isActive }) =>
    `flex items-center gap-3 rounded-lg px-3 py-2 text-[13px] transition ${isActive ? 'bg-primary-600 text-white' : 'text-slate-200 hover:bg-white/10'}`;

  return (
    <nav aria-label="Main navigation" className="flex h-full flex-col bg-navy-900">
      <div className="flex items-center gap-3 px-4 py-4"><Logo /><BrandName /></div>
      <ul className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-4">
        {items.map((item) => {
          const Icon = item.icon;
          const to = resolveItemPath(item, permissions, hasAny);
          return (
            <li key={item.path}>
              <NavLink to={to} end={item.end} onClick={onNavigate} className={item.children ? () => link({ isActive: inGroup(item) }) : link}>
                <Icon size={17} aria-hidden /> <span className="truncate">{item.label}</span>
              </NavLink>
              {inGroup(item) && (
                <ul className="ml-9 mt-0.5 space-y-0.5">
                  {item.children.filter((c) => hasAny(permissions, c.any)).map((c) => (
                    <li key={c.path}>
                      <NavLink to={c.path} onClick={onNavigate} className={({ isActive }) => `block rounded-md px-2 py-1.5 text-xs ${isActive ? 'font-semibold text-white' : 'text-slate-300 hover:text-white'}`}>{c.label}</NavLink>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function ProfileMenu() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, []);

  const initials = user.fullName.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-surface">
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary-600 text-xs font-bold text-white">{initials}</span>
        <span className="hidden text-left sm:block"><span className="block text-sm font-semibold leading-tight">{user.fullName}</span><span className="block text-xs leading-tight text-muted">{user.role.name}</span></span>
        <ChevronDown size={16} className="text-muted" aria-hidden />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-40 mt-1 w-56 rounded-lg border border-line bg-white py-1 shadow-lg">
          <div className="border-b border-line px-3 py-2"><p className="truncate text-sm font-semibold">{user.fullName}</p><p className="truncate text-xs text-muted">@{user.username}</p></div>
          <button role="menuitem" onClick={() => { setOpen(false); navigate('/change-password'); }} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-surface"><KeyRound size={15} aria-hidden /> Change password</button>
          <button role="menuitem" onClick={logout} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-danger-600 hover:bg-surface"><LogOut size={15} aria-hidden /> Sign out</button>
        </div>
      )}
    </div>
  );
}

export default function AdminLayout() {
  const [drawer, setDrawer] = useState(false);
  const { can } = useAuth();
  const location = useLocation();
  useEffect(() => setDrawer(false), [location.pathname]);

  return (
    <div className="flex h-full">
      <aside className="no-print hidden w-64 shrink-0 lg:block"><Sidebar /></aside>
      {drawer && (
        <div className="no-print fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-navy-900/60" onClick={() => setDrawer(false)} aria-hidden />
          <aside className="relative h-full w-72 max-w-[85%]">
            <button onClick={() => setDrawer(false)} aria-label="Close menu" className="absolute right-2 top-3 z-10 rounded p-1 text-white"><X size={20} /></button>
            <Sidebar onNavigate={() => setDrawer(false)} />
          </aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print flex h-14 shrink-0 items-center justify-between gap-3 border-b border-line bg-white px-4">
          <button className="rounded p-1.5 hover:bg-surface lg:hidden" onClick={() => setDrawer(true)} aria-label="Open menu"><Menu size={20} /></button>
          <div className="flex-1" />
          <div className="flex items-center gap-1">
            {can('notification.view') && (
              <NotificationBell allPath="/notifications" />
            )}
            <ProfileMenu />
          </div>
        </header>
        <main className="flex-1 overflow-y-auto p-4 sm:p-6"><Outlet /></main>
      </div>
    </div>
  );
}
