import { forwardRef, useEffect, useId } from 'react';
import { AlertTriangle, Inbox, Loader2, Search, X, ChevronLeft, ChevronRight } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const cx = (...c) => c.filter(Boolean).join(' ');

const BTN = {
  primary: 'bg-primary-600 text-white hover:bg-primary-700',
  secondary: 'border border-line bg-white text-ink hover:bg-surface',
  danger: 'bg-danger-600 text-white hover:bg-red-700',
  ghost: 'text-primary-700 hover:bg-primary-50',
};

export const Button = forwardRef(function Button({ variant = 'primary', loading, className, children, disabled, type = 'button', ...rest }, ref) {
  return (
    <button
      ref={ref} type={type} disabled={disabled || loading}
      className={cx('inline-flex items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50', BTN[variant], className)}
      {...rest}
    >
      {loading && <Loader2 size={16} className="animate-spin" aria-hidden />}
      {children}
    </button>
  );
});

export const Spinner = ({ label = 'Loading…' }) => (
  <div role="status" className="flex items-center justify-center gap-2 py-12 text-muted">
    <Loader2 className="animate-spin" size={20} aria-hidden /> <span>{label}</span>
  </div>
);

export const EmptyState = ({ title = 'Nothing here yet', message, children }) => (
  <div className="flex flex-col items-center gap-2 py-12 text-center">
    <Inbox className="text-muted" size={32} aria-hidden />
    <p className="font-medium">{title}</p>
    {message && <p className="max-w-sm text-sm text-muted">{message}</p>}
    {children}
  </div>
);

export const ErrorState = ({ error, onRetry }) => (
  <div role="alert" className="flex flex-col items-center gap-2 py-12 text-center">
    <AlertTriangle className="text-danger-600" size={32} aria-hidden />
    <p className="font-medium">Something went wrong</p>
    <p className="max-w-md text-sm text-muted">{error?.message || 'Please try again.'}</p>
    {error?.requestId && <p className="text-xs text-muted">Reference: {error.requestId}</p>}
    {onRetry && <Button variant="secondary" onClick={onRetry}>Try again</Button>}
  </div>
);

const BADGE = {
  green: 'bg-success-50 text-success-600', blue: 'bg-primary-50 text-primary-700', amber: 'bg-warning-50 text-warning-600',
  red: 'bg-danger-50 text-danger-600', grey: 'bg-slate-100 text-slate-600', purple: 'bg-purple-50 text-purple-700', orange: 'bg-orange-50 text-orange-700',
};
export const Badge = ({ tone = 'grey', children }) => (
  <span className={cx('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium', BADGE[tone])}>{children}</span>
);

const STATUS_TONE = {
  Applicant: 'grey', Admitted: 'blue', Active: 'green', Suspended: 'amber', Graduated: 'purple', Transferred: 'orange', DroppedOut: 'red',
  active: 'green', locked: 'amber', disabled: 'red', success: 'green', failure: 'red',
};
export const StatusBadge = ({ status }) => <Badge tone={STATUS_TONE[status] || 'grey'}>{String(status).replace(/([a-z])([A-Z])/g, '$1 $2')}</Badge>;

export const Card = ({ title, actions, children, className }) => (
  <section className={cx('rounded-xl border border-line bg-white shadow-sm', className)}>
    {(title || actions) && (
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
        <h2 className="font-semibold">{title}</h2>
        <div className="flex gap-2">{actions}</div>
      </header>
    )}
    <div className="p-4">{children}</div>
  </section>
);

export const PageHeader = ({ title, subtitle, actions }) => (
  <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
    <div>
      <h1 className="text-xl font-bold sm:text-2xl">{title}</h1>
      {subtitle && <p className="text-muted">{subtitle}</p>}
    </div>
    <div className="flex flex-wrap gap-2">{actions}</div>
  </div>
);

export const StatCard = ({ icon: Icon, label, value, tone = 'blue' }) => (
  <div className="flex items-center gap-3 rounded-xl border border-line bg-white p-4 shadow-sm">
    <span className={cx('flex h-11 w-11 items-center justify-center rounded-lg', BADGE[tone])}>{Icon && <Icon size={22} aria-hidden />}</span>
    <div><p className="text-2xl font-bold leading-tight">{value}</p><p className="text-muted">{label}</p></div>
  </div>
);

/** Renders children only when the user holds the permission (UX only; server still enforces). */
export function PermissionGate({ permission, any, fallback = null, children }) {
  const { can, canAny } = useAuth();
  const ok = permission ? can(permission) : canAny(any || []);
  return ok ? children : fallback;
}

export const Field = forwardRef(function Field({ label, error, hint, className, as = 'input', children, ...rest }, ref) {
  const id = useId();
  const Tag = as;
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block text-sm font-medium">{label}{rest.required && <span className="text-danger-600"> *</span>}</label>
      <Tag
        id={id} ref={ref} aria-invalid={!!error} aria-describedby={error ? `${id}-e` : hint ? `${id}-h` : undefined}
        className={cx('w-full rounded-lg border bg-white px-3 py-2 text-sm', error ? 'border-danger-600' : 'border-line')}
        {...rest}
      >{children}</Tag>
      {hint && !error && <p id={`${id}-h`} className="mt-1 text-xs text-muted">{hint}</p>}
      {error && <p id={`${id}-e`} role="alert" className="mt-1 text-xs text-danger-600">{error}</p>}
    </div>
  );
});

export function SearchInput({ value, onChange, placeholder = 'Search…', className }) {
  return (
    <div className={cx('relative', className)}>
      <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
      <input
        type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder}
        className="w-full rounded-lg border border-line bg-white py-2 pl-9 pr-3 text-sm"
      />
    </div>
  );
}

export function Pagination({ meta, onPage }) {
  if (!meta || meta.total === 0) return null;
  const from = (meta.page - 1) * meta.limit + 1;
  const to = Math.min(meta.page * meta.limit, meta.total);
  return (
    <nav aria-label="Pagination" className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 text-sm">
      <span className="text-muted">Showing {from}–{to} of {meta.total}</span>
      <div className="flex items-center gap-1">
        <Button variant="secondary" disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)} aria-label="Previous page"><ChevronLeft size={16} /></Button>
        <span className="px-2">Page {meta.page} / {meta.totalPages}</span>
        <Button variant="secondary" disabled={meta.page >= meta.totalPages} onClick={() => onPage(meta.page + 1)} aria-label="Next page"><ChevronRight size={16} /></Button>
      </div>
    </nav>
  );
}

/**
 * Server-driven table. columns: [{ key, header, render?(row), sortable?, className? }].
 * On narrow screens each row becomes a card (header shown as label).
 */
export function DataTable({ columns, rows, loading, error, onRetry, sort, onSort, meta, onPage, empty, rowKey = (r) => r._id || r.id }) {
  if (loading && !rows?.length) return <Spinner />;
  if (error) return <ErrorState error={error} onRetry={onRetry} />;
  if (!rows?.length) return empty || <EmptyState title="No records found" message="Try changing the search or filters." />;
  const sortKey = sort?.replace(/^-/, '');
  const desc = sort?.startsWith('-');
  return (
    <div className={loading ? 'opacity-60 transition' : ''}>
      <div className="hidden overflow-x-auto xl:block">
        <table className="w-full text-left text-sm">
          <thead className="bg-surface text-xs uppercase tracking-wide text-muted">
            <tr>
              {columns.map((c) => (
                <th key={c.key} scope="col" className={cx('px-4 py-2.5 font-semibold', c.className)} aria-sort={c.sortable && sortKey === c.key ? (desc ? 'descending' : 'ascending') : undefined}>
                  {c.sortable ? (
                    <button className="inline-flex items-center gap-1 uppercase" onClick={() => onSort?.(sortKey === c.key && !desc ? `-${c.key}` : c.key)}>
                      {c.header}{sortKey === c.key ? (desc ? ' ↓' : ' ↑') : ''}
                    </button>
                  ) : c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => (
              <tr key={rowKey(r)} className="hover:bg-surface/60">
                {columns.map((c) => <td key={c.key} className={cx('px-4 py-3 align-middle', c.className)}>{c.render ? c.render(r) : r[c.key]}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="divide-y divide-line xl:hidden">
        {rows.map((r) => (
          <li key={rowKey(r)} className="space-y-1.5 p-4">
            {columns.map((c) => (
              <div key={c.key} className="flex justify-between gap-3">
                <span className="text-muted">{c.header}</span>
                <span className="text-right">{c.render ? c.render(r) : r[c.key]}</span>
              </div>
            ))}
          </li>
        ))}
      </ul>
      <Pagination meta={meta} onPage={onPage} />
    </div>
  );
}

export function Modal({ open, onClose, title, children, footer, size = 'md' }) {
  const titleId = useId();
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  const width = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-3xl' }[size];
  return (
    <div className="no-print fixed inset-0 z-50 flex items-end justify-center bg-navy-900/50 p-0 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className={cx('flex max-h-[92vh] w-full flex-col rounded-t-2xl bg-white shadow-xl sm:rounded-2xl', width)}>
        <header className="flex items-center justify-between border-b border-line px-5 py-3">
          <h2 id={titleId} className="text-base font-semibold">{title}</h2>
          <button onClick={onClose} aria-label="Close dialog" className="rounded p-1 text-muted hover:bg-surface"><X size={18} /></button>
        </header>
        <div className="overflow-y-auto p-5">{children}</div>
        {footer && <footer className="flex justify-end gap-2 border-t border-line px-5 py-3">{footer}</footer>}
      </div>
    </div>
  );
}

export function ConfirmDialog({ open, title, message, confirmLabel = 'Confirm', danger, loading, onConfirm, onCancel }) {
  return (
    <Modal
      open={open} onClose={onCancel} title={title} size="sm"
      footer={<><Button variant="secondary" onClick={onCancel}>Cancel</Button><Button variant={danger ? 'danger' : 'primary'} loading={loading} onClick={onConfirm}>{confirmLabel}</Button></>}
    >
      <p>{message}</p>
    </Modal>
  );
}
