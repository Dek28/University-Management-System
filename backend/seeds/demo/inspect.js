/** Read-only inspection helpers shared by the status command and the cleanup verification. */
const mongoose = require('mongoose');
const { loadRegistered, DemoBatch } = require('./registry');
const { edgesOf } = require('./refs');
require('./plan/context').loadModels(); // a fresh process (status / cleanup) must know every application model

const oid = (s) => new mongoose.Types.ObjectId(String(s));
const col = (model) => mongoose.model(model).collection;

/** How many registered documents still exist, per collection. */
async function remainingByModel(registered) {
  const out = {};
  for (const [model, { ids }] of registered) {
    const list = [...ids].map(oid);
    let n = 0;
    for (let i = 0; i < list.length; i += 5000) n += await col(model).countDocuments({ _id: { $in: list.slice(i, i + 5000) } });
    out[model] = n;
  }
  return out;
}

/**
 * Orphaned references inside the registered set: a reference that points at a document which no longer exists.
 * Returns [{ model, path, target, missing }].
 */
async function orphanedReferences(registered) {
  const problems = [];
  for (const [model, { ids }] of registered) {
    const list = [...ids].map(oid);
    const present = await col(model).find({ _id: { $in: list } }, { projection: { _id: 1 } }).toArray();
    if (!present.length) continue;
    const presentIds = present.map((d) => d._id);
    for (const e of edgesOf(model)) {
      const filter = { _id: { $in: presentIds }, ...(e.when || {}) };
      const refs = (await col(model).distinct(e.path, filter)).filter((v) => v != null);
      if (!refs.length) continue;
      let found = 0;
      for (let i = 0; i < refs.length; i += 5000) found += await col(e.target).countDocuments({ _id: { $in: refs.slice(i, i + 5000) } });
      if (found < refs.length) problems.push({ model, path: e.path, target: e.target, missing: refs.length - found });
    }
  }
  return problems;
}

/** References from ANY document (registered or not) to the given deleted ids: must be zero after a cleanup. */
async function danglingAfterDelete(deletedByModel, appModelNames) {
  const problems = [];
  for (const model of appModelNames) {
    if (model === 'AuditLog') continue;
    for (const e of edgesOf(model)) {
      const ids = deletedByModel.get(e.target);
      if (!ids?.length) continue;
      let n = 0;
      for (let i = 0; i < ids.length; i += 5000) n += await col(model).countDocuments({ [e.path]: { $in: ids.slice(i, i + 5000) }, ...(e.when || {}) });
      if (n) problems.push({ model, path: e.path, target: e.target, count: n });
    }
  }
  return problems;
}

async function loadBatches(batchIds) {
  const filter = batchIds?.length ? { batchId: { $in: batchIds } } : { status: { $ne: 'cleaned' } };
  return DemoBatch.find(filter).sort({ createdAt: 1 }).lean();
}

module.exports = { remainingByModel, orphanedReferences, danglingAfterDelete, loadBatches, loadRegistered, oid, col };
