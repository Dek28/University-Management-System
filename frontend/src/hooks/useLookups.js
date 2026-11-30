import { useEffect, useState } from 'react';
import { academicService, lookupService } from '../services/universityService';

const cache = new Map();
const inflight = new Map();

/** Loads and caches option lists (small, rarely-changing data) shared by many forms. */
function useCached(key, loader) {
  const [data, setData] = useState(cache.get(key) || []);
  useEffect(() => {
    if (cache.has(key)) { setData(cache.get(key)); return undefined; }
    let alive = true;
    const p = inflight.get(key) || loader().then((d) => { cache.set(key, d); return d; }).finally(() => inflight.delete(key));
    inflight.set(key, p);
    p.then((d) => alive && setData(d)).catch(() => {});
    return () => { alive = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return data;
}

export const invalidateOptions = (prefix = '') => [...cache.keys()].filter((k) => k.startsWith(prefix)).forEach((k) => cache.delete(k));

/** Active lookup labels, e.g. useLookup('district') -> ['Abdiaziz', ...]. */
export const useLookup = (type) => useCached(`lookup:${type}`, async () => (await lookupService.list(type)).data.map((l) => l.label));

/** Default semester for pickers: the one containing today, else the most recent one that has started, else the first. */
export function pickCurrentSemester(options = []) {
  const now = Date.now();
  const raw = (o) => o.raw || {};
  const current = options.find((o) => new Date(raw(o).startDate) <= now && now <= new Date(raw(o).endDate));
  if (current) return current.value;
  const started = options.filter((o) => new Date(raw(o).startDate) <= now).sort((a, b) => new Date(raw(b).startDate) - new Date(raw(a).startDate))[0];
  return (started || options[0])?.value || '';
}

/** Records of an academic entity as { value, label } options (first 100, sorted by name). */
export const useAcademicOptions = (slug, label = (r) => r.name || r.title || r.label, params = {}) =>
  useCached(`academic:${slug}:${JSON.stringify(params)}`, async () => {
    if (slug === '__none__') return []; // placeholder used by components that may not need options
    return (await academicService.list(slug, { limit: 100, ...params })).data.map((r) => ({ value: r._id, label: label(r), raw: r }));
  });
