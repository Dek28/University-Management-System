const express = require('express');
const mongoose = require('mongoose');
const { authenticate, authorize, requirePasswordChanged } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { authLimiter } = require('../middleware/security');
const { z, listQuery } = require('../validators/common');
const authV = require('../validators/auth.validators');
const userV = require('../validators/user.validators');
const roleV = require('../validators/role.validators');
const auth = require('../controllers/auth.controller');
const users = require('../controllers/user.controller');
const roles = require('../controllers/role.controller');
const audit = require('../controllers/audit.controller');

const router = express.Router();
const { publicLimiter } = require('../middleware/security');
const efc = require('../controllers/exam-finance.controller');
const efv = require('../validators/exam-finance.validators');

router.get('/health', (_req, res) =>
  res.json({ success: true, data: { status: 'ok', db: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected' } }));

// ---- Auth ----
router.post('/auth/login', authLimiter, validate(authV.login), auth.login);
router.post('/auth/refresh', authLimiter, auth.refresh);
router.post('/auth/logout', auth.logout);
router.get('/auth/me', authenticate, auth.me);
router.post('/auth/change-password', authenticate, validate(authV.changePassword), auth.changePassword);

// ---- Public: clearance card verification (rate-limited; returns minimal data) ----
router.get('/verify/clearance/:no', publicLimiter, validate(efv.clearance.verify), efc.C.verifyPublic);

router.get('/verify/idcard/:no', publicLimiter, validate({ params: z.object({ no: z.string().trim().min(6).max(30) }), query: z.object({ s: z.string().max(40).optional() }) }), require('../controllers/phase6.controller').A.verifyCard);

router.get('/verify/certificate/:code', publicLimiter, validate({ params: z.object({ code: z.string().trim().min(8).max(40) }) }), require('../controllers/phase6.controller').G.verify);

// Everything below requires an authenticated user who has completed the first-login password change.
router.use(authenticate, requirePasswordChanged);

// ---- Users ----
router.get('/users', authorize('auth.user.view'), validate(userV.list), users.list);
router.post('/users', authorize('auth.user.manage'), validate(userV.create), users.create);
router.get('/users/:id', authorize('auth.user.view'), validate(userV.get), users.get);
router.patch('/users/:id', authorize('auth.user.manage'), validate(userV.update), users.update);
router.post('/users/:id/reset-password', authorize('auth.user.manage'), validate(userV.resetPassword), users.resetPassword);
router.post('/users/:id/lock', authorize('auth.user.manage'), validate(userV.get), users.lock);
router.post('/users/:id/unlock', authorize('auth.user.manage'), validate(userV.get), users.unlock);

// ---- Roles & permissions ----
router.get('/roles', authorize('auth.role.view'), roles.list);
router.post('/roles', authorize('auth.role.manage'), validate(roleV.create), roles.create);
router.get('/roles/:id', authorize('auth.role.view'), validate(roleV.byId), roles.get);
router.patch('/roles/:id', authorize('auth.role.manage'), validate(roleV.update), roles.update);
router.put('/roles/:id/permissions', authorize('auth.role.manage'), validate(roleV.setPermissions), roles.setPermissions);
router.delete('/roles/:id', authorize('auth.role.manage'), validate(roleV.byId), roles.remove);
router.get('/permissions', authorize('auth.role.view'), roles.permissions);

// ---- Audit logs ----
const auditQuery = { query: listQuery.extend({
  actor: z.string().regex(/^[a-f\d]{24}$/i).optional(), action: z.string().max(80).optional(),
  entityType: z.string().max(50).optional(), entityId: z.string().max(60).optional(),
  outcome: z.enum(['success', 'failure']).optional(), from: z.coerce.date().optional(), to: z.coerce.date().optional(),
}) };
router.get('/audit-logs', authorize('audit.log.view'), validate(auditQuery), audit.list);

router.use(require('./university.routes'));
router.use(require('./exam-finance.routes'));
router.use(require('./phase6.routes'));
router.use(require('./phase7.routes'));

module.exports = router;


