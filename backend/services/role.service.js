const Role = require('../models/Role');
const User = require('../models/User');
const Permission = require('../models/Permission');
const AppError = require('../utilities/AppError');
const { ALL_KEYS } = require('../constants/permissions');
const audit = require('./audit.service');

function assertKnown(keys) {
  const bad = keys.filter((k) => k !== '*' && !ALL_KEYS.includes(k));
  if (bad.length) throw AppError.badRequest('Unknown permission keys', bad.map((b) => ({ field: 'permissions', message: b })));
}

const list = () => Role.find().sort({ isSystem: -1, name: 1 });

async function get(id) {
  const role = await Role.findById(id);
  if (!role) throw AppError.notFound('Role not found');
  return role;
}

async function create(req, data) {
  if (await Role.findOne({ key: data.key })) throw AppError.conflict('Role key already exists', 'DUPLICATE');
  assertKnown(data.permissions || []);
  if ((data.permissions || []).includes('*')) throw AppError.forbidden('Wildcard permission is reserved for the Super Administrator role');
  const role = await Role.create({ ...data, isSystem: false });
  await audit.record(req, { action: 'auth.role.create', entityType: 'Role', entityId: role._id, after: role });
  return role;
}

async function update(req, id, data) {
  const role = await get(id);
  const before = role.toObject();
  if (role.key === 'super_admin') throw AppError.businessRule('The Super Administrator role cannot be modified');
  ['name', 'description', 'scopeType'].forEach((f) => { if (data[f] !== undefined) role[f] = data[f]; });
  await role.save();
  await audit.record(req, { action: 'auth.role.update', entityType: 'Role', entityId: id, before, after: role });
  return role;
}

async function setPermissions(req, id, permissions) {
  const role = await get(id);
  if (role.key === 'super_admin') throw AppError.businessRule('The Super Administrator role cannot be modified');
  assertKnown(permissions);
  if (permissions.includes('*')) throw AppError.forbidden('Wildcard permission is reserved for the Super Administrator role');
  const before = { permissions: role.permissions };
  role.permissions = [...new Set(permissions)];
  await role.save();
  await audit.record(req, { action: 'auth.role.permissions.change', entityType: 'Role', entityId: id, before, after: { permissions: role.permissions } });
  return role;
}

async function remove(req, id) {
  const role = await get(id);
  if (role.isSystem) throw AppError.businessRule('System roles cannot be deleted');
  if (await User.exists({ role: role._id })) throw AppError.conflict('Role is assigned to users and cannot be deleted', 'ROLE_IN_USE');
  await role.deleteOne();
  await audit.record(req, { action: 'auth.role.delete', entityType: 'Role', entityId: id, before: role });
}

const listPermissions = () => Permission.find().sort({ module: 1, key: 1 });

module.exports = { list, get, create, update, setPermissions, remove, listPermissions };
