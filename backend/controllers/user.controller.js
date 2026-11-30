const svc = require('../services/user.service');
const { asyncHandler } = require('../utilities/helpers');

exports.list = asyncHandler(async (req, res) => {
  const { items, meta } = await svc.list(req.query);
  res.json({ success: true, data: items, meta });
});
exports.get = asyncHandler(async (req, res) => res.json({ success: true, data: await svc.get(req.params.id) }));
exports.create = asyncHandler(async (req, res) => res.status(201).json({ success: true, data: await svc.create(req, req.body) }));
exports.update = asyncHandler(async (req, res) => res.json({ success: true, data: await svc.update(req, req.params.id, req.body) }));
exports.resetPassword = asyncHandler(async (req, res) => {
  await svc.resetPassword(req, req.params.id, req.body.newPassword);
  res.json({ success: true, data: { message: 'Password reset. User must change it at next login.' } });
});
exports.lock = asyncHandler(async (req, res) => res.json({ success: true, data: await svc.setLock(req, req.params.id, true) }));
exports.unlock = asyncHandler(async (req, res) => res.json({ success: true, data: await svc.setLock(req, req.params.id, false) }));
