const User = require('../models/User');
const Role = require('../models/Role');
const RefreshToken = require('../models/RefreshToken');
const AppError = require('../utilities/AppError');
const { parsePagination, pageMeta, escapeRegex } = require('../utilities/helpers');
const { ALL_KEYS } = require('../constants/permissions');
const { hashPassword } = require('./auth.service');
const audit = require('./audit.service');

const populateRole = { path: 'role', select: 'key name scopeType' };

function assertKnownPermissions(keys = []) {
  const bad = keys.filter((k) => k !== '*' && !ALL_KEYS.includes(k));
  if (bad.length) throw AppError.badRequest('Unknown permission keys', bad.map((b) => ({ field: 'permissions', message: b })));
}

async function list(query) {
  const { page, limit, skip, sort } = parsePagination(query, { allowedSort: ['createdAt', 'username', 'fullName', 'lastLoginAt'] });
  const filter = {};
  if (query.status) filter.status = query.status;
  if (query.role) {
    const role = await Role.findOne({ key: query.role });
    filter.role = role ? role._id : null;
  }
  if (query.q) {
    const rx = new RegExp(escapeRegex(query.q), 'i');
    filter.$or = [{ username: rx }, { fullName: rx }, { email: rx }];
  }
  const [items, total] = await Promise.all([
    User.find(filter).populate(populateRole).sort(sort).skip(skip).limit(limit),
    User.countDocuments(filter),
  ]);
  return { items, meta: pageMeta(page, limit, total) };
}

async function get(id) {
  const user = await User.findById(id).populate(populateRole);
  if (!user) throw AppError.notFound('User not found');
  return user;
}

async function create(req, data) {
  const role = await Role.findOne({ key: data.role });
  if (!role) throw AppError.badRequest('Unknown role', [{ field: 'role', message: data.role }]);
  assertKnownPermissions(data.extraPermissions);
  assertKnownPermissions(data.deniedPermissions);
  const dup = await User.findOne({ $or: [{ username: data.username.toLowerCase() }, ...(data.email ? [{ email: data.email.toLowerCase() }] : [])] });
  if (dup) throw AppError.conflict('Username or email already exists', 'DUPLICATE');

  const user = await User.create({
    username: data.username,
    fullName: data.fullName,
    email: data.email,
    passwordHash: await hashPassword(data.password),
    role: role._id,
    extraPermissions: data.extraPermissions || [],
    deniedPermissions: data.deniedPermissions || [],
    scope: data.scope,
    mustChangePassword: true,
  });
  await audit.record(req, { action: 'auth.user.create', entityType: 'User', entityId: user._id, after: { username: user.username, role: role.key } });
  return get(user._id);
}

async function activeSuperAdminCount() {
  const role = await Role.findOne({ key: 'super_admin' });
  return User.countDocuments({ role: role._id, status: 'active' });
}

async function update(req, id, data) {
  const user = await User.findById(id).populate('role');
  if (!user) throw AppError.notFound('User not found');
  const before = { role: user.role.key, status: user.status, extraPermissions: user.extraPermissions, deniedPermissions: user.deniedPermissions, fullName: user.fullName, email: user.email };

  const isSuper = user.role.key === 'super_admin';
  const losingSuper = isSuper && ((data.role && data.role !== 'super_admin') || (data.status && data.status !== 'active'));
  if (losingSuper && (await activeSuperAdminCount()) <= 1) {
    throw AppError.businessRule('The last active Super Administrator cannot be demoted or disabled');
  }
  if (String(user._id) === String(req.user._id) && (data.status || data.role)) {
    throw AppError.businessRule('You cannot change your own role or status');
  }

  if (data.role) {
    const role = await Role.findOne({ key: data.role });
    if (!role) throw AppError.badRequest('Unknown role', [{ field: 'role', message: data.role }]);
    user.role = role._id;
  }
  if (data.extraPermissions) { assertKnownPermissions(data.extraPermissions); user.extraPermissions = data.extraPermissions; }
  if (data.deniedPermissions) { assertKnownPermissions(data.deniedPermissions); user.deniedPermissions = data.deniedPermissions; }
  ['fullName', 'email', 'status', 'scope'].forEach((f) => { if (data[f] !== undefined) user[f] = data[f]; });
  if (data.status === 'active') { user.lockUntil = undefined; user.failedLogins = 0; }
  await user.save();

  if (data.role || data.status === 'disabled' || data.status === 'locked' || data.extraPermissions || data.deniedPermissions) {
    // Permissions are read per request; also drop refresh sessions when access is removed.
    if (data.status === 'disabled' || data.status === 'locked') await RefreshToken.updateMany({ user: user._id, revokedAt: null }, { revokedAt: new Date() });
  }
  const fresh = await get(id);
  await audit.record(req, {
    action: data.role || data.extraPermissions || data.deniedPermissions ? 'auth.user.role_permissions.change' : 'auth.user.update',
    entityType: 'User', entityId: id, before,
    after: { role: fresh.role.key, status: fresh.status, extraPermissions: fresh.extraPermissions, deniedPermissions: fresh.deniedPermissions, fullName: fresh.fullName, email: fresh.email },
  });
  return fresh;
}

async function resetPassword(req, id, newPassword) {
  const user = await User.findById(id);
  if (!user) throw AppError.notFound('User not found');
  user.passwordHash = await hashPassword(newPassword);
  user.mustChangePassword = true;
  user.passwordChangedAt = new Date();
  await user.save();
  await RefreshToken.updateMany({ user: user._id, revokedAt: null }, { revokedAt: new Date() });
  await audit.record(req, { action: 'auth.user.password_reset', entityType: 'User', entityId: id });
}

async function setLock(req, id, locked) {
  return update(req, id, { status: locked ? 'locked' : 'active' });
}

module.exports = { list, get, create, update, resetPassword, setLock };
