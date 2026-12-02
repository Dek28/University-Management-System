/**
 * Demo-data registry. Two collections that belong ONLY to this tool (the application never reads them):
 *   demo_batches  - one document per seeding run (status, counts, counters reserved, target database)
 *   demo_registry - the exact _ids created by each run, per collection, in creation order
 * Cleanup deletes strictly by these ids, never by names, e-mail patterns or registration-number prefixes.
 */
const mongoose = require('mongoose');

const { Schema } = mongoose;
const STATUSES = ['seeding', 'complete', 'failed', 'rolling_back', 'cleaning', 'partial_cleanup', 'cleaned'];

const batchSchema = new Schema({
  batchId: { type: String, required: true, unique: true },
  label: String,
  status: { type: String, enum: STATUSES, required: true },
  database: String, environment: String, seed: Number, asOf: Date, options: Schema.Types.Mixed,
  plannedCounts: Schema.Types.Mixed, counts: Schema.Types.Mixed,
  counters: [{ key: String, from: Number, to: Number, _id: false }],
  completedAt: Date, cleanedAt: Date, error: String,
  cleanup: Schema.Types.Mixed,
}, { timestamps: true, collection: 'demo_batches' });

const entrySchema = new Schema({
  batchId: { type: String, required: true, index: true },
  model: { type: String, required: true },
  order: { type: Number, required: true },
  ids: [Schema.Types.ObjectId],
}, { timestamps: true, collection: 'demo_registry' });
entrySchema.index({ batchId: 1, model: 1, order: 1 });

const DemoBatch = mongoose.models.DemoBatch || mongoose.model('DemoBatch', batchSchema);
const DemoRegistry = mongoose.models.DemoRegistry || mongoose.model('DemoRegistry', entrySchema);
const CHUNK = 2000;

/** Writes the full list of ids a batch intends to create BEFORE any document is inserted (write-ahead). */
async function registerPlanned(batchId, stages) {
  const rows = [];
  stages.forEach((st, order) => {
    const ids = st.docs.map((d) => d._id);
    for (let i = 0; i < ids.length; i += CHUNK) rows.push({ batchId, model: st.model, order, ids: ids.slice(i, i + CHUNK) });
  });
  if (rows.length) await DemoRegistry.insertMany(rows, { ordered: true });
}

/** Map model -> { order, ids:Set<string> } for the given batches. */
async function loadRegistered(batchIds) {
  const rows = await DemoRegistry.find({ batchId: { $in: batchIds } }).lean();
  const map = new Map();
  for (const r of rows) {
    if (!map.has(r.model)) map.set(r.model, { order: r.order, ids: new Set() });
    const m = map.get(r.model);
    m.order = Math.max(m.order, r.order);
    r.ids.forEach((id) => m.ids.add(String(id)));
  }
  return map;
}

module.exports = { DemoBatch, DemoRegistry, registerPlanned, loadRegistered, STATUSES };
