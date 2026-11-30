import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { KeyRound, Lock, Pencil, Plus, Unlock } from 'lucide-react';
import { Button, Card, ConfirmDialog, DataTable, Field, Modal, PageHeader, PermissionGate, SearchInput, StatusBadge } from '../../components/ui';
import { useApiQuery, useDebounced } from '../../hooks/useApi';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { roleService, userService } from '../../services/adminService';
import { toApiError } from '../../services/api';
import { passwordRules } from '../../pages/ChangePasswordPage';

function UserFormModal({ open, onClose, user, roles, onSaved }) {
  const toast = useToast();
  const editing = !!user;
  const { register, handleSubmit, reset, setError, formState: { errors, isSubmitting } } = useForm({ values: user
    ? { fullName: user.fullName, email: user.email || '', role: user.role.key, username: user.username, password: '' }
    : { fullName: '', email: '', role: '', username: '', password: '' } });

  const submit = async (v) => {
    try {
      if (editing) await userService.update(user._id, { fullName: v.fullName, role: v.role, ...(v.email ? { email: v.email } : {}) });
      else await userService.create({ username: v.username, fullName: v.fullName, password: v.password, role: v.role, ...(v.email ? { email: v.email } : {}) });
      toast.success(editing ? 'User updated' : 'User created. They must change the password at first login.');
      reset();
      onSaved();
    } catch (e) {
      const err = toApiError(e);
      err.details.forEach((d) => setError(d.field.replace(/^body\./, ''), { message: d.message }));
      toast.error(err.message);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={editing ? 'Edit user' : 'New user'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={isSubmitting} onClick={handleSubmit(submit)}>{editing ? 'Save changes' : 'Create user'}</Button></>}>
      <form onSubmit={handleSubmit(submit)} noValidate className="grid gap-4 sm:grid-cols-2">
        <Field label="Full name" required className="sm:col-span-2" error={errors.fullName?.message} {...register('fullName', { required: 'Required', minLength: { value: 2, message: 'Too short' } })} />
        <Field label="Username" required disabled={editing} error={errors.username?.message} hint="Letters, digits, . _ -" {...register('username', { required: !editing && 'Required', pattern: !editing && { value: /^[a-z0-9._-]{3,40}$/i, message: '3–40 letters, digits, . _ -' } })} />
        <Field label="Email" type="email" error={errors.email?.message} {...register('email')} />
        <Field as="select" label="Role" required error={errors.role?.message} {...register('role', { required: 'Select a role' })}>
          <option value="">Select…</option>
          {roles.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}
        </Field>
        {!editing && <Field label="Temporary password" type="password" autoComplete="new-password" required error={errors.password?.message} {...register('password', passwordRules)} />}
      </form>
    </Modal>
  );
}

function ResetPasswordModal({ user, onClose }) {
  const toast = useToast();
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm();
  const submit = async ({ newPassword }) => {
    try { await userService.resetPassword(user._id, newPassword); toast.success('Password reset. The user must change it at next login.'); onClose(); }
    catch (e) { toast.error(toApiError(e).message); }
  };
  return (
    <Modal open={!!user} onClose={onClose} title={`Reset password — ${user?.username}`} size="sm"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={isSubmitting} onClick={handleSubmit(submit)}>Reset password</Button></>}>
      <Field label="Temporary password" type="password" autoComplete="new-password" required error={errors.newPassword?.message} {...register('newPassword', passwordRules)} />
    </Modal>
  );
}

export default function UsersPage() {
  const toast = useToast();
  const { user: me } = useAuth();
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState('-createdAt');
  const [form, setForm] = useState(null); // null | 'new' | user
  const [resetFor, setResetFor] = useState(null);
  const [lockTarget, setLockTarget] = useState(null);
  const [busy, setBusy] = useState(false);
  const dq = useDebounced(q);

  const roles = useApiQuery(() => roleService.list(), []);
  const list = useApiQuery(() => userService.list({ q: dq || undefined, role: role || undefined, status: status || undefined, page, sort, limit: 10 }), [dq, role, status, page, sort]);

  const toggleLock = async () => {
    setBusy(true);
    try {
      await (lockTarget.status === 'locked' ? userService.unlock(lockTarget._id) : userService.lock(lockTarget._id));
      toast.success(lockTarget.status === 'locked' ? 'User unlocked' : 'User locked');
      setLockTarget(null); list.reload();
    } catch (e) { toast.error(toApiError(e).message); } finally { setBusy(false); }
  };

  const columns = [
    { key: 'fullName', header: 'Name', sortable: true, render: (u) => <div><p className="font-medium">{u.fullName}</p><p className="text-xs text-muted">@{u.username}</p></div> },
    { key: 'email', header: 'Email', render: (u) => u.email || '—' },
    { key: 'role', header: 'Role', render: (u) => u.role?.name },
    { key: 'status', header: 'Status', render: (u) => <StatusBadge status={u.status} /> },
    { key: 'lastLoginAt', header: 'Last login', sortable: true, render: (u) => (u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : 'Never') },
    {
      key: 'actions', header: 'Actions', render: (u) => (
        <PermissionGate permission="auth.user.manage">
          <div className="flex gap-1">
            <Button variant="ghost" aria-label={`Edit ${u.username}`} title="Edit" onClick={() => setForm(u)}><Pencil size={15} /></Button>
            <Button variant="ghost" aria-label={`Reset password for ${u.username}`} title="Reset password" onClick={() => setResetFor(u)}><KeyRound size={15} /></Button>
            {u._id !== me.id && (
              <Button variant="ghost" aria-label={u.status === 'locked' ? `Unlock ${u.username}` : `Lock ${u.username}`} title={u.status === 'locked' ? 'Unlock' : 'Lock'} onClick={() => setLockTarget(u)}>
                {u.status === 'locked' ? <Unlock size={15} /> : <Lock size={15} />}
              </Button>
            )}
          </div>
        </PermissionGate>
      ),
    },
  ];

  const select = 'rounded-lg border border-line bg-white px-3 py-2 text-sm';
  return (
    <>
      <PageHeader title="Users" subtitle="Staff and student accounts"
        actions={<PermissionGate permission="auth.user.manage"><Button onClick={() => setForm('new')}><Plus size={16} /> New user</Button></PermissionGate>} />
      <Card className="!p-0" >
        <div className="flex flex-wrap gap-2 border-b border-line p-4">
          <SearchInput className="min-w-52 flex-1" value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Search name, username, email" />
          <select aria-label="Filter by role" className={select} value={role} onChange={(e) => { setRole(e.target.value); setPage(1); }}>
            <option value="">All roles</option>{(roles.data?.data || []).map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}
          </select>
          <select aria-label="Filter by status" className={select} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">All statuses</option><option value="active">Active</option><option value="locked">Locked</option><option value="disabled">Disabled</option>
          </select>
        </div>
        <DataTable columns={columns} rows={list.data?.data} meta={list.data?.meta} loading={list.loading} error={list.error} onRetry={list.reload}
          sort={sort} onSort={(s) => { setSort(s); setPage(1); }} onPage={setPage} />
      </Card>

      <UserFormModal open={!!form} user={form && form !== 'new' ? form : null} roles={roles.data?.data || []} onClose={() => setForm(null)} onSaved={() => { setForm(null); list.reload(); }} />
      <ResetPasswordModal user={resetFor} onClose={() => setResetFor(null)} />
      <ConfirmDialog open={!!lockTarget} danger={lockTarget?.status !== 'locked'} loading={busy}
        title={lockTarget?.status === 'locked' ? 'Unlock user?' : 'Lock user?'}
        message={lockTarget?.status === 'locked' ? `${lockTarget?.fullName} will be able to sign in again.` : `${lockTarget?.fullName} will be signed out and unable to sign in until unlocked.`}
        confirmLabel={lockTarget?.status === 'locked' ? 'Unlock' : 'Lock'} onConfirm={toggleLock} onCancel={() => setLockTarget(null)} />
    </>
  );
}
