const { EXPLICIT_ONLY } = require('../constants/permissions');

/** Effective permission list = role permissions + user extras − user denials. */
function resolvePermissions(user, role) {
  const set = new Set(role?.permissions || []);
  (user.extraPermissions || []).forEach((p) => set.add(p));
  (user.deniedPermissions || []).forEach((p) => set.delete(p));
  return [...set];
}

function hasPermission(permissions, key) {
  if (permissions.includes(key)) return true;
  if (permissions.includes('*') && !EXPLICIT_ONLY.includes(key)) return true;
  return false;
}

module.exports = { resolvePermissions, hasPermission };
