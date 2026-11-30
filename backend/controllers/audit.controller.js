const AuditLog = require('../models/AuditLog');
const { asyncHandler, parsePagination, pageMeta, escapeRegex } = require('../utilities/helpers');

exports.list = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const q = req.query;
  const filter = {};
  if (q.actor) filter.actor = q.actor;
  if (q.action) filter.action = new RegExp(`^${escapeRegex(q.action)}`);
  if (q.entityType) filter.entityType = q.entityType;
  if (q.entityId) filter.entityId = q.entityId;
  if (q.outcome) filter.outcome = q.outcome;
  if (q.from || q.to) filter.ts = { ...(q.from && { $gte: q.from }), ...(q.to && { $lte: q.to }) };
  const [items, total] = await Promise.all([
    AuditLog.find(filter).sort({ ts: -1 }).skip(skip).limit(limit).lean(),
    AuditLog.countDocuments(filter),
  ]);
  res.json({ success: true, data: items, meta: pageMeta(page, limit, total) });
});
