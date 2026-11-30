// Mirrors backend/constants/permissions.js semantics. UX only — the server enforces every rule.
export const EXPLICIT_ONLY = ['affairs.counseling.view'];

export function hasPermission(permissions = [], key) {
  if (!key) return true;
  if (permissions.includes(key)) return true;
  return permissions.includes('*') && !EXPLICIT_ONLY.includes(key);
}

export const hasAny = (permissions, keys = []) => keys.length === 0 || keys.some((k) => hasPermission(permissions, k));
export const hasAll = (permissions, keys = []) => keys.every((k) => hasPermission(permissions, k));

export const isStudentUser = (user) => user?.role?.key === 'student';
export const homePathFor = (user) => (isStudentUser(user) ? '/portal' : '/');
