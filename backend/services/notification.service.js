const Notification = require('../models/Notification');
const User = require('../models/User');
const Role = require('../models/Role');
const AppError = require('../utilities/AppError');
const { parsePagination, pageMeta } = require('../utilities/helpers');
const { getSetting } = require('./settings.helper');
const logger = require('../utilities/logger');

/** Inserts notifications (optionally inside a transaction). Never throws: a failed notice must not block the real action. */
async function notify(userIds, { type, title, body, link }, { session } = {}) {
  try {
    const ids = [...new Set((userIds || []).filter(Boolean).map(String))];
    if (!ids.length) return 0;
    await Notification.insertMany(ids.map((user) => ({ user, type, title, body, link })), { session });
    return ids.length;
  } catch (err) { logger.warn({ err: err.message }, 'Notification could not be stored'); return 0; }
}

/** Active users holding a permission (through their role), optionally limited to a faculty (global scope always matches). */
async function usersWithPermission(permission, { facultyId, session } = {}) {
  const roles = await Role.find({ $or: [{ permissions: permission }, { permissions: '*' }] }).session(session || null).select('scopeType key');
  const users = await User.find({ role: { $in: roles.map((r) => r._id) }, status: 'active' }).session(session || null).select('role scope');
  const byId = new Map(roles.map((r) => [String(r._id), r]));
  return users.filter((u) => {
    if (!facultyId) return true;
    const scope = byId.get(String(u.role)).scopeType;
    return scope === 'global' || (u.scope?.facultyIds || []).some((f) => String(f) === String(facultyId));
  }).map((u) => u._id);
}

async function usersWithRoles(keys, { session } = {}) {
  const roles = await Role.find({ key: { $in: keys } }).session(session || null).select('_id');
  return User.find({ role: { $in: roles.map((r) => r._id) }, status: 'active' }).session(session || null).distinct('_id');
}

/** Who should act on this approval step. */
async function approversFor(step, { studentFaculty, destinationFaculty }, session) {
  if (step === 'dean') return usersWithPermission('workflow.recommend', { facultyId: studentFaculty, session });
  if (step === 'receiving') return usersWithPermission('workflow.recommend', { facultyId: destinationFaculty, session });
  const roles = (await getSetting('workflow.finalApproverRoles', ['registrar', 'super_admin'])).filter((r) => r !== 'super_admin');
  return usersWithRoles(roles.length ? roles : ['super_admin'], { session });
}

async function list(req, query) {
  const { page, limit, skip } = parsePagination(query, { defaultSort: '-createdAt', allowedSort: ['createdAt'] });
  const filter = { user: req.user._id, ...(query.unread === 'true' ? { readAt: { $exists: false } } : {}) };
  const [items, total, unread] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit), Notification.countDocuments(filter),
    Notification.countDocuments({ user: req.user._id, readAt: { $exists: false } }),
  ]);
  return { items, meta: { ...pageMeta(page, limit, total), unread } };
}

const unreadCount = (req) => Notification.countDocuments({ user: req.user._id, readAt: { $exists: false } });

async function markRead(req, id) {
  const n = await Notification.findOneAndUpdate({ _id: id, user: req.user._id }, { $set: { readAt: new Date() } }, { new: true });
  if (!n) throw AppError.notFound('Notification not found');
  return n;
}

const markAllRead = async (req) => (await Notification.updateMany({ user: req.user._id, readAt: { $exists: false } }, { $set: { readAt: new Date() } })).modifiedCount;

module.exports = { notify, usersWithPermission, usersWithRoles, approversFor, list, unreadCount, markRead, markAllRead };
