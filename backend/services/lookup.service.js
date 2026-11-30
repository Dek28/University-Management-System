const Lookup = require('../models/Lookup');
const AppError = require('../utilities/AppError');
const audit = require('./audit.service');

const norm = (s) => String(s || '').trim().toLowerCase();
const codeOf = (label) => norm(label).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

async function list(type, { includeInactive = false } = {}) {
  const filter = type ? { type } : {};
  if (!includeInactive) filter.active = true;
  return Lookup.find(filter).sort({ type: 1, order: 1, label: 1 });
}

async function create(req, { type, label }) {
  const code = codeOf(label);
  if (await Lookup.exists({ type, code })) throw AppError.conflict('This value already exists', 'DUPLICATE');
  const max = await Lookup.findOne({ type }).sort({ order: -1 });
  const doc = await Lookup.create({ type, code, label: label.trim(), order: (max?.order ?? -1) + 1 });
  await audit.record(req, { action: 'settings.lookup.create', entityType: 'Lookup', entityId: doc._id, after: doc });
  return doc;
}

async function update(req, id, data) {
  const doc = await Lookup.findById(id);
  if (!doc) throw AppError.notFound('Lookup value not found');
  const before = doc.toObject();
  if (data.label !== undefined) doc.label = data.label.trim();
  if (data.active !== undefined) doc.active = data.active;
  if (data.order !== undefined) doc.order = data.order;
  await doc.save();
  await audit.record(req, { action: 'settings.lookup.update', entityType: 'Lookup', entityId: id, before, after: doc });
  return doc;
}

/** Throws a field-level validation error unless `value` is an active lookup label of `type` (skips empty values). */
async function assertValue(type, value, field) {
  if (value === undefined || value === null || value === '') return;
  const all = await Lookup.find({ type, active: true }).select('label');
  if (!all.some((l) => norm(l.label) === norm(value))) {
    throw AppError.badRequest('Validation failed', [{ field, message: `"${value}" is not an allowed ${type} value` }]);
  }
}

/** Returns the canonical label for a (case-insensitive) value, or null. */
async function canonical(type, value) {
  const all = await Lookup.find({ type, active: true }).select('label');
  return all.find((l) => norm(l.label) === norm(value))?.label || null;
}

module.exports = { list, create, update, assertValue, canonical };
