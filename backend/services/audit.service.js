const AuditLog = require('../models/AuditLog');
const logger = require('../utilities/logger');

const SENSITIVE = /password|hash|token|secret/i;

function mask(value) {
  if (Array.isArray(value)) return value.map(mask);
  if (value && typeof value === 'object') {
    const plain = typeof value.toObject === 'function' ? value.toObject() : value;
    return Object.fromEntries(
      Object.entries(plain).map(([k, v]) => [k, SENSITIVE.test(k) ? '[MASKED]' : mask(v)]),
    );
  }
  return value;
}

/**
 * Appends an audit entry. `req` supplies actor, IP and request id.
 * Pass `session` to write inside the caller's transaction.
 * Audit failures never break the main flow unless `strict` is set (used for critical operations).
 */
async function record(req, { action, entityType, entityId, before, after, reason, outcome = 'success', actor, session, strict = false }) {
  const user = actor || req?.user;
  const entry = {
    actor: user?._id || user?.id,
    actorUsername: user?.username,
    actorRole: user?.roleKey,
    action,
    entityType,
    entityId: entityId ? String(entityId) : undefined,
    before: before === undefined ? undefined : mask(before),
    after: after === undefined ? undefined : mask(after),
    reason,
    outcome,
    ip: req?.ip,
    requestId: req?.id,
  };
  try {
    await AuditLog.create([entry], { session });
  } catch (err) {
    logger.error({ err, action }, 'Failed to write audit log');
    if (strict) throw err;
  }
}

module.exports = { record };
