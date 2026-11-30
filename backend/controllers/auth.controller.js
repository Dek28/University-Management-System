const env = require('../config/env');
const authService = require('../services/auth.service');
const { asyncHandler } = require('../utilities/helpers');
const { profileOf } = authService;

const COOKIE = 'sos_refresh';
const cookieOptions = (expires) => ({
  httpOnly: true,
  secure: env.isProd,
  sameSite: 'strict',
  path: '/api/v1/auth',
  expires,
});

const send = (res, result, status = 200) => {
  res.cookie(COOKIE, result.refresh.raw, cookieOptions(result.refresh.expiresAt));
  res.status(status).json({ success: true, data: { accessToken: result.accessToken, user: result.user } });
};

exports.login = asyncHandler(async (req, res) => send(res, await authService.login(req, req.body)));

exports.refresh = asyncHandler(async (req, res) => send(res, await authService.refresh(req, req.cookies?.[COOKIE])));

exports.logout = asyncHandler(async (req, res) => {
  await authService.logout(req.cookies?.[COOKIE]);
  res.clearCookie(COOKIE, cookieOptions());
  res.json({ success: true, data: null });
});

exports.me = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await profileOf(req.user) });
});

exports.changePassword = asyncHandler(async (req, res) => {
  await authService.changePassword(req, req.user, req.body);
  res.clearCookie(COOKIE, cookieOptions());
  res.json({ success: true, data: { message: 'Password changed. Please sign in again.' } });
});
