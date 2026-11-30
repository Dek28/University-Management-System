const crypto = require('crypto');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const User = require('../models/User');
const Role = require('../models/Role');
const RefreshToken = require('../models/RefreshToken');
const AppError = require('../utilities/AppError');
const { sha256 } = require('../utilities/helpers');
const { resolvePermissions } = require('./permission.service');
const audit = require('./audit.service');

// Used to equalise timing when the username does not exist.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 4);

const signAccessToken = (user) =>
  jwt.sign({ sub: String(user._id) }, env.JWT_ACCESS_SECRET, { expiresIn: env.JWT_ACCESS_EXPIRES });

async function issueRefreshToken(user, req, family = crypto.randomUUID()) {
  const raw = crypto.randomBytes(48).toString('base64url');
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_DAYS * 86400000);
  await RefreshToken.create({
    user: user._id,
    tokenHash: sha256(raw),
    family,
    expiresAt,
    userAgent: req.get('user-agent'),
    ip: req.ip,
  });
  return { raw, expiresAt, family };
}

async function profileOf(user) {
  const role = await Role.findById(user.role);
  return {
    id: user._id,
    username: user.username,
    fullName: user.fullName,
    email: user.email,
    role: { key: role.key, name: role.name },
    permissions: resolvePermissions(user, role),
    scope: user.scope,
    mustChangePassword: user.mustChangePassword,
    staffId: user.staffId,
    studentId: user.studentId,
  };
}

async function login(req, { username, password }) {
  const user = await User.findOne({ username: username.toLowerCase() }).select('+passwordHash');
  const hash = user?.passwordHash || DUMMY_HASH;
  const ok = await bcrypt.compare(password, hash);

  const fail = async (message, reason) => {
    await audit.record(req, { action: 'auth.login', entityType: 'User', entityId: user?._id, outcome: 'failure', reason, actor: user ? { _id: user._id, username: user.username } : { username } });
    return AppError.unauthenticated(message);
  };

  if (!user) throw await fail('Invalid username or password', 'unknown_user');
  if (user.status === 'disabled') throw await fail('Account is disabled', 'disabled');
  if (user.lockUntil && user.lockUntil > new Date()) throw await fail('Account is temporarily locked. Try again later.', 'locked');
  if (user.status === 'locked' && !user.lockUntil) throw await fail('Account is locked. Contact an administrator.', 'locked_manual');

  if (!ok) {
    user.failedLogins += 1;
    if (user.failedLogins >= env.MAX_LOGIN_ATTEMPTS) {
      user.lockUntil = new Date(Date.now() + env.LOCK_MINUTES * 60000);
      user.failedLogins = 0;
    }
    await user.save();
    throw await fail('Invalid username or password', 'bad_password');
  }

  user.failedLogins = 0;
  user.lockUntil = undefined;
  user.lastLoginAt = new Date();
  await user.save();

  const refresh = await issueRefreshToken(user, req);
  await audit.record(req, { action: 'auth.login', entityType: 'User', entityId: user._id, actor: { _id: user._id, username: user.username } });
  return { accessToken: signAccessToken(user), refresh, user: await profileOf(user) };
}

async function refresh(req, rawToken) {
  if (!rawToken) throw AppError.unauthenticated('Missing refresh token');
  const stored = await RefreshToken.findOne({ tokenHash: sha256(rawToken) });
  if (!stored) throw AppError.unauthenticated('Invalid refresh token');

  if (stored.revokedAt) {
    // Reuse of a rotated token => assume theft, revoke the whole family.
    await RefreshToken.updateMany({ family: stored.family, revokedAt: null }, { revokedAt: new Date() });
    throw AppError.unauthenticated('Refresh token reuse detected');
  }
  if (stored.expiresAt < new Date()) throw AppError.unauthenticated('Refresh token expired');

  const user = await User.findById(stored.user);
  if (!user || user.status !== 'active') throw AppError.unauthenticated('Account unavailable');

  const next = await issueRefreshToken(user, req, stored.family);
  stored.revokedAt = new Date();
  stored.replacedBy = sha256(next.raw);
  await stored.save();
  return { accessToken: signAccessToken(user), refresh: next, user: await profileOf(user) };
}

async function logout(rawToken) {
  if (!rawToken) return;
  await RefreshToken.updateOne({ tokenHash: sha256(rawToken), revokedAt: null }, { revokedAt: new Date() });
}

async function changePassword(req, user, { currentPassword, newPassword }) {
  const full = await User.findById(user._id).select('+passwordHash');
  if (!(await bcrypt.compare(currentPassword, full.passwordHash))) {
    throw AppError.unauthenticated('Current password is incorrect');
  }
  if (await bcrypt.compare(newPassword, full.passwordHash)) {
    throw AppError.businessRule('New password must be different from the current password');
  }
  full.passwordHash = await bcrypt.hash(newPassword, env.BCRYPT_ROUNDS);
  full.mustChangePassword = false;
  full.passwordChangedAt = new Date();
  await full.save();
  // Invalidate every existing session.
  await RefreshToken.updateMany({ user: full._id, revokedAt: null }, { revokedAt: new Date() });
  await audit.record(req, { action: 'auth.password.change', entityType: 'User', entityId: full._id });
}

const hashPassword = (plain) => bcrypt.hash(plain, env.BCRYPT_ROUNDS);

module.exports = { login, refresh, logout, changePassword, profileOf, hashPassword };
