import { useSearchParams } from 'react-router-dom';

/** Accessible tab strip whose active tab lives in the URL (?tab=...), so reload and links keep the place. */
export function useTab(tabs, param = 'tab') {
  const [params, setParams] = useSearchParams();
  const ids = tabs.map((t) => t.id);
  const current = ids.includes(params.get(param)) ? params.get(param) : ids[0];
  const set = (id) => setParams((p) => { const n = new URLSearchParams(p); n.set(param, id); return n; }, { replace: true });
  return [current, set];
}

export default function Tabs({ tabs, value, onChange, label = 'Sections' }) {
  return (
    <div role="tablist" aria-label={label} className="mb-4 flex gap-1 overflow-x-auto border-b border-line">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}
          className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium ${value === t.id ? 'border-primary-600 text-primary-700' : 'border-transparent text-muted hover:text-ink'}`}>
          {t.label}
        </button>
      ))}
    </div>
  );
}
