import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Spinner } from './ui';
import { homePathFor, isStudentUser } from '../utils/permissions';

/**
 * Route guard (UX layer; every API call is authorised again by the server).
 *  - area: 'admin' | 'portal' keeps students in the portal and staff out of it.
 *  - any: user needs at least one of these permissions.
 */
export default function ProtectedRoute({ area, any, children }) {
  const { status, user, canAny } = useAuth();
  const location = useLocation();

  if (status === 'loading') return <div className="flex h-full items-center justify-center"><Spinner label="Restoring your session…" /></div>;
  if (status !== 'authenticated') return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (user.mustChangePassword && location.pathname !== '/change-password') return <Navigate to="/change-password" replace />;

  const student = isStudentUser(user);
  if (area === 'admin' && student) return <Navigate to="/portal" replace />;
  if (area === 'portal' && !student) return <Navigate to={homePathFor(user)} replace />;
  if (any && !canAny(any)) return <Navigate to="/forbidden" replace />;

  return children || <Outlet />;
}
