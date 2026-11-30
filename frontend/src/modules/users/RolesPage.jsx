import { useEffect, useMemo, useState } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import { Badge, Button, Card, ConfirmDialog, ErrorState, Field, Modal, PageHeader, PermissionGate, Spinner } from '../../components/ui';
import { useApiQuery } from '../../hooks/useApi';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { roleService } from '../../services/adminService';
import { toApiError } from '../../services/api';
import { useForm } from 'react-hook-form';

function NewRoleModal({ open, onClose, onCreated }) {
  const toast = useToast();
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm();
  const submit = async (v) => {
    try { const r = await roleService.create({ key: v.key, name: v.name, description: v.description || undefined, permissions: [] }); toast.success('Role created'); reset(); onCreated(r.data); }
    catch (e) { toast.error(toApiError(e).message); }
  };
  return (
    <Modal open={open} onClose={onClose} title="New role" size="sm" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={isSubmitting} onClick={handleSubmit(submit)}>Create role</Button></>}>
      <div className="space-y-4">
        <Field label="Name" required error={errors.name?.message} {...register('name', { required: 'Required', minLength: { value: 2, message: 'Too short' } })} />
        <Field label="Key" required hint="lowercase, digits, underscore (e.g. librarian)" error={errors.key?.message} {...register('key', { required: 'Required', pattern: { value: /^[a-z][a-z0-9_]{1,40}$/, message: 'Lowercase letters, digits, underscore' } })} />
        <Field label="Description" {...register('description')} />
      </div>
    </Modal>
  );
}

export default function RolesPage() {
  const toast = useToast();
  const { can } = useAuth();
  const roles = useApiQuery(() => roleService.list(), []);
  const perms = useApiQuery(() => roleService.permissions(), []);
  const [selectedId, setSelectedId] = useState(null);
  const [draft, setDraft] = useState([]);
  const [saving, setSaving] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const list = roles.data?.data || [];
  const role = list.find((r) => r._id === selectedId) || list[0];
  const canManage = can('auth.role.manage');
  const readOnly = !canManage || role?.key === 'super_admin';

  useEffect(() => { if (role) setDraft(role.permissions); }, [role?._id, role?.permissions]); // eslint-disable-line react-hooks/exhaustive-deps

  const grouped = useMemo(() => {
    const g = {};
    (perms.data?.data || []).forEach((p) => { (g[p.module] ||= []).push(p); });
    return g;
  }, [perms.data]);

  const dirty = role && JSON.stringify([...draft].sort()) !== JSON.stringify([...role.permissions].sort());
  const toggle = (key) => setDraft((d) => (d.includes(key) ? d.filter((k) => k !== key) : [...d, key]));
  const toggleModule = (items) => {
    const keys = items.map((i) => i.key);
    setDraft((d) => (keys.every((k) => d.includes(k)) ? d.filter((k) => !keys.includes(k)) : [...new Set([...d, ...keys])]));
  };

  const save = async () => {
    setSaving(true);
    try { await roleService.setPermissions(role._id, draft); toast.success('Permissions saved'); roles.reload(); }
    catch (e) { toast.error(toApiError(e).message); } finally { setSaving(false); }
  };
  const remove = async () => {
    setSaving(true);
    try { await roleService.remove(role._id); toast.success('Role deleted'); setDeleting(false); setSelectedId(null); roles.reload(); }
    catch (e) { toast.error(toApiError(e).message); setDeleting(false); } finally { setSaving(false); }
  };

  if (roles.loading || perms.loading) return <Spinner />;
  if (roles.error || perms.error) return <ErrorState error={roles.error || perms.error} onRetry={() => { roles.reload(); perms.reload(); }} />;

  return (
    <>
      <PageHeader title="Roles & Permissions" subtitle="Backend-enforced access control. Changes apply on the user's next request."
        actions={<PermissionGate permission="auth.role.manage"><Button onClick={() => setNewOpen(true)}><Plus size={16} /> New role</Button></PermissionGate>} />
      <div className="grid gap-4 lg:grid-cols-[16rem_1fr]">
        <Card title="Roles" className="h-fit">
          <ul className="space-y-1">
            {list.map((r) => (
              <li key={r._id}>
                <button onClick={() => setSelectedId(r._id)} aria-current={r._id === role?._id}
                  className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm ${r._id === role?._id ? 'bg-primary-50 font-semibold text-primary-700' : 'hover:bg-surface'}`}>
                  <span className="truncate">{r.name}</span>{!r.isSystem && <Badge tone="blue">custom</Badge>}
                </button>
              </li>
            ))}
          </ul>
        </Card>

        {role && (
          <Card title={role.name} actions={<>
            {canManage && !role.isSystem && <Button variant="secondary" onClick={() => setDeleting(true)}><Trash2 size={15} /> Delete</Button>}
            {!readOnly && <Button onClick={save} loading={saving} disabled={!dirty}><Save size={15} /> Save permissions</Button>}
          </>}>
            <p className="mb-3 text-sm text-muted">Scope: <strong>{role.scopeType}</strong> · {role.key === 'super_admin' ? 'Holds all permissions except confidential counseling records (must be granted explicitly).' : `${draft.length} permissions`}</p>
            {role.key === 'super_admin' ? <p className="rounded-lg bg-surface p-3 text-sm">The Super Administrator role is fixed and cannot be edited.</p> : (
              <div className="grid gap-4 md:grid-cols-2">
                {Object.entries(grouped).map(([module, items]) => (
                  <fieldset key={module} className="rounded-lg border border-line p-3" disabled={readOnly}>
                    <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-muted">
                      <label className="flex items-center gap-1.5"><input type="checkbox" checked={items.every((i) => draft.includes(i.key))} onChange={() => toggleModule(items)} /> {module}</label>
                    </legend>
                    <ul className="space-y-1.5">
                      {items.map((p) => (
                        <li key={p.key}><label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5" checked={draft.includes(p.key)} onChange={() => toggle(p.key)} />
                          <span>{p.description}<span className="block text-xs text-muted">{p.key}</span></span></label></li>
                      ))}
                    </ul>
                  </fieldset>
                ))}
              </div>
            )}
          </Card>
        )}
      </div>
      <NewRoleModal open={newOpen} onClose={() => setNewOpen(false)} onCreated={(r) => { setNewOpen(false); setSelectedId(r._id); roles.reload(); }} />
      <ConfirmDialog open={deleting} danger loading={saving} title="Delete role?" message={`Delete "${role?.name}"? This cannot be undone. Roles assigned to users cannot be deleted.`} confirmLabel="Delete" onConfirm={remove} onCancel={() => setDeleting(false)} />
    </>
  );
}
