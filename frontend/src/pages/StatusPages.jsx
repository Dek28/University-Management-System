import { Link, useLocation } from 'react-router-dom';
import { Lock, Hammer, SearchX } from 'lucide-react';
import { Card, PageHeader } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { homePathFor } from '../utils/permissions';
import { NAV_ITEMS, PORTAL_ITEMS } from '../utils/navigation';

export function ForbiddenPage() {
  const { user } = useAuth();
  return (
    <Card className="mx-auto mt-10 max-w-md text-center">
      <Lock className="mx-auto text-warning-600" size={36} aria-hidden />
      <h1 className="mt-2 text-lg font-bold">Access denied</h1>
      <p className="text-muted">Your role does not include permission to open this page.</p>
      <Link to={homePathFor(user)} className="mt-3 inline-block text-primary-700">Back to home</Link>
    </Card>
  );
}

export function NotFoundPage() {
  const { user } = useAuth();
  return (
    <Card className="mx-auto mt-10 max-w-md text-center">
      <SearchX className="mx-auto text-muted" size={36} aria-hidden />
      <h1 className="mt-2 text-lg font-bold">Page not found</h1>
      <Link to={user ? homePathFor(user) : '/login'} className="mt-3 inline-block text-primary-700">Go home</Link>
    </Card>
  );
}

/** Honest placeholder for modules scheduled in a later phase (no fake data or controls). */
export function ModulePlaceholder() {
  const { pathname } = useLocation();
  const item = [...NAV_ITEMS, ...PORTAL_ITEMS].find((i) => i.path === pathname);
  return (
    <>
      <PageHeader title={item?.label || 'Module'} />
      <Card>
        <div className="flex flex-col items-center gap-2 py-10 text-center">
          <Hammer className="text-muted" size={32} aria-hidden />
          <p className="font-medium">This module is scheduled for Phase {item?.phase ?? '—'} of development.</p>
          <p className="max-w-md text-sm text-muted">It will appear here once it is built, tested and approved. See the development roadmap for details.</p>
        </div>
      </Card>
    </>
  );
}
