const express = require('express');
const { authorize, authorizeAny } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { z, idParams, objectId } = require('../validators/common');
const { asyncHandler } = require('../utilities/helpers');
const reports = require('../services/report.service');
const notifications = require('../services/notification.service');

const router = express.Router();
const ok = (res, data, meta) => res.json({ success: true, data, ...(meta ? { meta } : {}) });
const anyReport = authorizeAny('report.student.view', 'report.academic.view', 'report.financial.view', 'report.institutional.view');
const reportParams = { params: z.object({ key: z.string().regex(/^[a-z-]{3,40}$/) }), query: z.object({ format: z.enum(['json', 'xlsx', 'pdf']).optional(), status: z.string().max(30).optional(), semester: objectId.optional() }) };

// ---- Reports (each report checks its own permission; exports also need report.export) ----
router.get('/reports', anyReport, (req, res) => ok(res, reports.catalog(req)));
router.get('/reports/:key', anyReport, validate(reportParams), asyncHandler(async (req, res) => {
  const { format = 'json', ...query } = req.query;
  if (format === 'json') return ok(res, await reports.run(req, req.params.key, query));
  const file = await reports.exportReport(req, req.params.key, format, query);
  res.setHeader('Content-Type', file.type);
  res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  return res.send(file.buffer);
}));

// ---- Notifications (always the caller's own) ----
router.get('/notifications', authorize('notification.view'), validate({ query: z.object({ page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional(), unread: z.enum(['true', 'false']).optional() }) }), asyncHandler(async (req, res) => { const { items, meta } = await notifications.list(req, req.query); ok(res, items, meta); }));
router.get('/notifications/unread-count', authorize('notification.view'), asyncHandler(async (req, res) => ok(res, { unread: await notifications.unreadCount(req) })));
router.post('/notifications/read-all', authorize('notification.view'), asyncHandler(async (req, res) => ok(res, { updated: await notifications.markAllRead(req) })));
router.post('/notifications/:id/read', authorize('notification.view'), validate({ params: idParams }), asyncHandler(async (req, res) => ok(res, await notifications.markRead(req, req.params.id))));

module.exports = router;
