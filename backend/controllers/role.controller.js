const svc = require('../services/role.service');
const { asyncHandler } = require('../utilities/helpers');

exports.list = asyncHandler(async (_req, res) => res.json({ success: true, data: await svc.list() }));
exports.get = asyncHandler(async (req, res) => res.json({ success: true, data: await svc.get(req.params.id) }));
exports.create = asyncHandler(async (req, res) => res.status(201).json({ success: true, data: await svc.create(req, req.body) }));
exports.update = asyncHandler(async (req, res) => res.json({ success: true, data: await svc.update(req, req.params.id, req.body) }));
exports.setPermissions = asyncHandler(async (req, res) =>
  res.json({ success: true, data: await svc.setPermissions(req, req.params.id, req.body.permissions) }));
exports.remove = asyncHandler(async (req, res) => {
  await svc.remove(req, req.params.id);
  res.status(204).end();
});
exports.permissions = asyncHandler(async (_req, res) => res.json({ success: true, data: await svc.listPermissions() }));
