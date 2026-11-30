import { useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { Button, Card, ConfirmDialog, DataTable, Field, Modal, SearchInput } from './ui';
import { useApiQuery, useDebounced } from '../hooks/useApi';
import { useAcademicOptions, invalidateOptions } from '../hooks/useLookups';
import { useToast } from '../context/ToastContext';
import { academicService } from '../services/universityService';
import { toApiError } from '../services/api';

const idOf = (v) => (v && typeof v === 'object' ? v._id : v);

/** Options for a select field: static list, or loaded from an academic entity. */
function useFieldOptions(field) {
  const loaded = useAcademicOptions(field.optionsFrom?.slug || '__none__', field.optionsFrom?.label, field.optionsFrom?.params);
  if (field.options) return field.options;
  return field.optionsFrom ? loaded : [];
}

function FieldInput({ field, register, control, error, editing }) {
  const options = useFieldOptions(field);
  const disabled = editing && field.createOnly;
  if (field.type === 'select') {
    return (
      <Field as="select" label={field.label} required={field.required} disabled={disabled} error={error} hint={field.hint} {...register(field.name, { required: field.required && `${field.label} is required` })}>
        <option value="">Select…</option>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </Field>
    );
  }
  if (field.type === 'checkbox') {
    return (
      <label className="flex items-center gap-2 pt-6 text-sm"><input type="checkbox" {...register(field.name)} /> {field.label}</label>
    );
  }
  if (field.type === 'multi') {
    return (
      <Controller control={control} name={field.name} render={({ field: f }) => (
        <fieldset className="sm:col-span-2">
          <legend className="mb-1 text-sm font-medium">{field.label}</legend>
          <div className="max-h-36 space-y-1 overflow-y-auto rounded-lg border border-line p-2">
            {options.length === 0 && <p className="text-xs text-muted">No options available.</p>}
            {options.map((o) => (
              <label key={o.value} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={(f.value || []).includes(o.value)} onChange={(e) => f.onChange(e.target.checked ? [...(f.value || []), o.value] : (f.value || []).filter((v) => v !== o.value))} /> {o.label}
              </label>
            ))}
          </div>
        </fieldset>
      )} />
    );
  }
  return (
    <Field label={field.label} type={field.type || 'text'} step={field.step} required={field.required} disabled={disabled} error={error} hint={field.hint}
      {...register(field.name, {
        required: field.required && `${field.label} is required`,
        ...(field.type === 'number' ? { setValueAs: (v) => (v === '' || v === null || v === undefined ? undefined : Number(v)) } : {}),
        ...(field.pattern ? { pattern: { value: field.pattern, message: field.patternMessage || 'Invalid format' } } : {}),
      })} />
  );
}

/**
 * Generic list + create/edit/delete screen over /academic/:slug.
 * fields: [{ name, label, type: text|number|date|select|checkbox|multi, required, createOnly, options | optionsFrom:{slug,label,params}, hint }]
 */
export default function ResourceManager({ slug, singular, columns, fields, canManage, filters = [], searchPlaceholder, toPayload, defaults = {}, canDelete = true, extraRowActions }) {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [filterValues, setFilterValues] = useState({});
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState('');
  const [editing, setEditing] = useState(null); // null | 'new' | record
  const [removing, setRemoving] = useState(null);
  const [busy, setBusy] = useState(false);
  const dq = useDebounced(q);

  const list = useApiQuery(() => academicService.list(slug, { q: dq, page, limit: 10, sort, ...filterValues }), [slug, dq, page, sort, JSON.stringify(filterValues)]);
  const isNew = editing === 'new';

  const initial = useMemo(() => {
    const rec = editing && editing !== 'new' ? editing : null;
    return Object.fromEntries(fields.map((f) => {
      let v = rec ? rec[f.name] : defaults[f.name];
      if (f.type === 'select') v = idOf(v) ?? '';
      else if (f.type === 'multi') v = (v || []).map(idOf);
      else if (f.type === 'date') v = v ? String(v).slice(0, 10) : '';
      else if (f.type === 'checkbox') v = v ?? true;
      else v = v ?? '';
      return [f.name, v];
    }));
  }, [editing, fields, defaults]);

  const { register, control, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm({ values: initial });

  const submit = async (values) => {
    let body = Object.fromEntries(Object.entries(values).filter(([k, v]) => v !== '' && v !== undefined && !Number.isNaN(v) && !(!isNew && fields.find((f) => f.name === k)?.createOnly)));
    if (toPayload) body = toPayload(body, !isNew);
    try {
      if (isNew) await academicService.create(slug, body); else await academicService.update(slug, editing._id, body);
      toast.success(`${singular} ${isNew ? 'created' : 'updated'}`);
      invalidateOptions(`academic:${slug}`);
      setEditing(null); list.reload();
    } catch (e) {
      const err = toApiError(e);
      err.details.forEach((d) => d.field && setError(d.field.replace(/^body\./, ''), { message: d.message }));
      toast.error(err.message);
    }
  };

  const remove = async () => {
    setBusy(true);
    try { await academicService.remove(slug, removing._id); toast.success(`${singular} deleted`); invalidateOptions(`academic:${slug}`); setRemoving(null); list.reload(); }
    catch (e) { toast.error(toApiError(e).message); setRemoving(null); } finally { setBusy(false); }
  };

  const cols = canManage ? [...columns, { key: '_actions', header: 'Actions', render: (r) => (
    <div className="flex gap-1">
      {extraRowActions?.(r)}
      <Button variant="ghost" aria-label={`Edit ${singular}`} title="Edit" onClick={() => setEditing(r)}><Pencil size={15} /></Button>
      {canDelete && <Button variant="ghost" aria-label={`Delete ${singular}`} title="Delete" onClick={() => setRemoving(r)}><Trash2 size={15} className="text-danger-600" /></Button>}
    </div>
  ) }] : columns;

  const select = 'rounded-lg border border-line bg-white px-3 py-2 text-sm';
  return (
    <>
      <Card className="!p-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-4">
          <SearchInput className="min-w-48 flex-1" value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder={searchPlaceholder || `Search ${singular.toLowerCase()}s`} />
          {filters.map((f) => <FilterSelect key={f.key} filter={f} value={filterValues[f.key] || ''} onChange={(v) => { setFilterValues((s) => ({ ...s, [f.key]: v })); setPage(1); }} className={select} />)}
          {canManage && <Button onClick={() => setEditing('new')}><Plus size={16} /> New {singular.toLowerCase()}</Button>}
        </div>
        <DataTable columns={cols} rows={list.data?.data} meta={list.data?.meta} loading={list.loading} error={list.error} onRetry={list.reload} sort={sort} onSort={(s) => { setSort(s); setPage(1); }} onPage={setPage} />
      </Card>

      <Modal open={!!editing} onClose={() => setEditing(null)} title={isNew ? `New ${singular.toLowerCase()}` : `Edit ${singular.toLowerCase()}`} size="lg"
        footer={<><Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button><Button loading={isSubmitting} onClick={handleSubmit(submit)}>{isNew ? 'Create' : 'Save changes'}</Button></>}>
        <form onSubmit={handleSubmit(submit)} noValidate className="grid gap-4 sm:grid-cols-2">
          {fields.map((f) => <FieldInput key={f.name} field={f} register={register} control={control} editing={!isNew} error={errors[f.name]?.message} />)}
        </form>
      </Modal>
      <ConfirmDialog open={!!removing} danger loading={busy} title={`Delete ${singular.toLowerCase()}?`}
        message={`This permanently deletes "${removing?.name || removing?.title || removing?.label || removing?.code}". Items that are in use cannot be deleted — deactivate them instead.`}
        confirmLabel="Delete" onConfirm={remove} onCancel={() => setRemoving(null)} />
    </>
  );
}

function FilterSelect({ filter, value, onChange, className }) {
  const loaded = useAcademicOptions(filter.optionsFrom?.slug || '__none__', filter.optionsFrom?.label, filter.optionsFrom?.params);
  const options = filter.options || (filter.optionsFrom ? loaded : []);
  return (
    <select aria-label={filter.label} className={className} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{filter.label}: all</option>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}
