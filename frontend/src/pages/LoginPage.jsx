import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { Eye, EyeOff } from 'lucide-react';
import AuthLayout from '../layouts/AuthLayout';
import { Button, Field } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { toApiError } from '../services/api';
import { homePathFor } from '../utils/permissions';

export default function LoginPage() {
  const { login, status, user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [show, setShow] = useState(false);
  const [error, setError] = useState(null);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({ defaultValues: { username: '', password: '' } });

  if (status === 'authenticated') return <Navigate to={user.mustChangePassword ? '/change-password' : homePathFor(user)} replace />;

  const onSubmit = async ({ username, password }) => {
    setError(null);
    try {
      const u = await login(username.trim(), password);
      if (u.mustChangePassword) navigate('/change-password', { replace: true });
      else navigate(location.state?.from && location.state.from !== '/login' ? location.state.from : homePathFor(u), { replace: true });
    } catch (e) {
      const err = toApiError(e);
      setError(err.code === 'RATE_LIMITED' || err.status === 429 ? 'Too many attempts. Please wait a few minutes and try again.' : err.message);
    }
  };

  return (
    <AuthLayout title="Sign in" subtitle="Use your staff username or Student ID.">
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        {error && <div role="alert" className="rounded-lg border border-danger-600/30 bg-danger-50 p-3 text-sm text-danger-600">{error}</div>}
        <Field label="Username / Student ID" autoComplete="username" autoFocus required error={errors.username?.message}
          {...register('username', { required: 'Enter your username' })} />
        <div className="relative">
          <Field label="Password" type={show ? 'text' : 'password'} autoComplete="current-password" required error={errors.password?.message}
            {...register('password', { required: 'Enter your password' })} />
          <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'}
            className="absolute right-2 top-7 rounded p-1 text-muted hover:text-ink">{show ? <EyeOff size={16} /> : <Eye size={16} />}</button>
        </div>
        <Button type="submit" loading={isSubmitting} className="w-full">Sign in</Button>
      </form>
      <p className="mt-4 text-center text-xs text-muted">Forgot your password? Contact the system administrator.</p>
    </AuthLayout>
  );
}
