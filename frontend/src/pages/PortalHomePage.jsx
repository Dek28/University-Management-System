import { Link } from 'react-router-dom';
import { Card } from '../components/ui';
import { Logo } from '../components/Brand';
import { useAuth } from '../context/AuthContext';
import { PORTAL_ITEMS } from '../utils/navigation';

export default function PortalHomePage() {
  const { user } = useAuth();
  return (
    <div className="space-y-4">
      <Card>
        <div className="flex items-center gap-4"><Logo size={56} />
          <div><h1 className="text-lg font-bold">Welcome back, {user.fullName}!</h1><p className="text-muted">Your academic journey continues…</p></div>
        </div>
      </Card>
      <Card title="Portal sections">
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {PORTAL_ITEMS.filter((i) => i.path !== '/portal').map((i) => (
            <li key={i.path}><Link to={i.path} className="block rounded-lg border border-line p-3 hover:bg-primary-50">{i.label}</Link></li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

