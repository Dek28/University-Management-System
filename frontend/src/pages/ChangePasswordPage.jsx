import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import AuthLayout from '../layouts/AuthLayout';
import { Button, Field } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { toApiError } from '../services/api';

export const passwordRules = {
  required: 'Enter a new password',
  minLength: { value: 10, message: 'At least 10 characters' },
  validate: (v) => (/[a-z]/.test(v) && /[A-Z]/.test(v) && /\d/.test(v)) || 'Use upper and lower case letters and a digit',
};

export default function ChangePasswordPage() {
  const { user, changePassword } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [error, setError] = useState(null);
  const { register, handleSubmit, watch, formState: { errors, isSubmitting } } = useForm();

  const onSubmit = async ({ currentPassword, newPassword }) => {
    setError(null);
    try {
      await changePassword(currentPassword, newPassword);
      toast.success('Password changed. Please sign in with your new password.');
      navigate('/login', { replace: true });
    } catch (e) {
      const err = toApiError(e);
      setError(err.details?.length ? err.details.map((d) => d.message).join(' ') : err.message);
    }
  };

  return (
    <AuthLayout
      title="Change your password"
      subtitle={user?.mustChangePassword ? 'For security, you must set a new password before continuing.' : 'You will be signed out on all devices afterwards.'}
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        {error && <div role="alert" className="rounded-lg border border-danger-600/30 bg-danger-50 p-3 text-sm text-danger-600">{error}</div>}
        <Field label="Current password" type="password" autoComplete="current-password" required error={errors.currentPassword?.message}
          {...register('currentPassword', { required: 'Enter your current password' })} />
        <Field label="New password" type="password" autoComplete="new-password" required hint="Min. 10 characters with upper case, lower case and a digit."
          error={errors.newPassword?.message} {...register('newPassword', passwordRules)} />
        <Field label="Confirm new password" type="password" autoComplete="new-password" required error={errors.confirm?.message}
          {...register('confirm', { validate: (v) => v === watch('newPassword') || 'Passwords do not match' })} />
        <Button type="submit" loading={isSubmitting} className="w-full">Change password</Button>
        {!user?.mustChangePassword && <Link to="/" className="block text-center text-sm text-primary-700">Cancel</Link>}
      </form>
    </AuthLayout>
  );
}
