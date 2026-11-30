const jwt = require('jsonwebtoken');
const env = require('../config/env');
const User = require('../models/User');
const AppError = require('../utilities/AppError');
const { asyncHandler } = require('../utilities/helpers');
const { resolvePermissions, hasPermission } = require('../services/permission.service');
const audit = require('../services/audit.service');

/** Verifies the bearer token and loads the user, role and effective permissions on every request. */
const authenticate = asyncHandler(async (req, _res, next) => {
  const header = req.get('authorization') || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) throw AppError.unauthenticated();

  let payload;
  try {
    payload = jwt.verify(token, env.JWT_ACCESS_SECRET);
  } catch {
    throw AppError.unauthenticated('Invalid or expired token');
  }

  const user = await User.findById(payload.sub).populate('role');
  if (!user || user.status !== 'active') throw AppError.unauthenticated('Account unavailable');
  if (user.lockUntil && user.lockUntil > new Date()) throw AppError.unauthenticated('Account is locked');

  user.roleKey = user.role.key;
  req.user = user;
  req.permissions = resolvePermissions(user, user.role);
  next();
});

/** Blocks users who still must change their initial password (except for the routes that allow it). */
const requirePasswordChanged = (req, _res, next) => {
  if (req.user.mustChangePassword) {
    return next(new AppError(403, 'PASSWORD_CHANGE_REQUIRED', 'You must change your password before continuing'));
  }
  next();
};

/** Requires ALL listed permissions. Deny by default. */
const authorize = (...required) => (req, _res, next) => {
  const missing = required.filter((p) => !hasPermission(req.permissions || [], p));
  if (missing.length) {
    audit.record(req, { action: 'auth.access_denied', entityType: 'Route', entityId: req.originalUrl, outcome: 'failure', reason: `missing: ${missing.join(',')}` });
    return next(AppError.forbidden());
  }
  next();
};

/** Requires ANY of the listed permissions. */
const authorizeAny = (...options) => (req, _res, next) => {
  if (options.some((p) => hasPermission(req.permissions || [], p))) return next();
  next(AppError.forbidden());
};

module.exports = { authenticate, authorize, authorizeAny, requirePasswordChanged };
