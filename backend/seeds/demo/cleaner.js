/**
 * Safe removal of demo data.
 *   1. Load the registered ids of the selected batches (the ONLY source of truth for "this is demo data").
 *   2. Look for other documents that reference those records. Records created later by using the demo (for example a
 *      notification, a session token or a mark entered for a demo student) are "derived" and are removed with them,
 *      but ONLY when every record they point at is demo data or baseline configuration.
 *   3. Anything else that points at demo data (a real record linked to a demo record) is a BLOCKER: nothing is deleted.
 *   4. Delete strictly by _id lists, children first, in short transactions. Verify nothing remains and nothing dangles.
 * Never uses dropDatabase, dropping a collection, or a filter-less deleteMany.
 */
const mongoose = require('mongoose');
const { DemoBatch, DemoRegistry, loadRegistered } = require('./registry');
const { edgesOf, appModels, valuesAt, CONFIG_MODELS, PROTECTED_MODELS, HISTORY_MODELS } = require('./refs');
const { remainingByModel, danglingAfterDelete, loadBatches, oid, col } = require('./inspect');
const { withTransaction } = require('../../utilities/helpers');

const DELETE_CHUNK = 1000;

const newSet = () => new Map();
const has = (map, model, id) => map.get(model)?.has(String(id));
const put = (map, model, id) => { if (!map.has(model)) map.set(model, new Set()); map.get(model).add(String(id)); };

async function runCleanup({ batchIds, execute = false, keepCounters = false, purgeAudit = false, log = () => {} } = {}) {
  const report = { mode: execute ? 'EXECUTE' : 'DRY-RUN', batches: [], deleted: {}, derived: {}, blockers: [], suspicious: [], counters: [], dangling: [], remaining: {}, verified: false, aborted: null };
  const batches = await loadBatches(batchIds);
  report.batches = batches.map((b) => ({ batchId: b.batchId, status: b.status, createdAt: b.createdAt }));
  if (!batches.length) { report.note = 'No registered demo batches to clean (nothing to do).'; report.verified = true; return report; }
  const ids = batches.map((b) => b.batchId);
  const registered = await loadRegistered(ids);

  // Hard guards: protected collections can never be deleted, whatever the registry says.
  for (const model of registered.keys()) {
    if (!mongoose.modelNames().includes(model)) { report.aborted = `The registry names an unknown model "${model}".`; return report; }
    if (PROTECTED_MODELS.has(model)) { report.aborted = `The registry lists the protected collection "${model}". Refusing to continue.`; return report; }
  }

  // ---- Derived records and blockers ----
  const selected = new Map([...registered].map(([m, v]) => [m, new Set(v.ids)]));
  const derived = newSet();
  const blocked = new Set();
  const isDemo = (model, id) => has(selected, model, id) || has(derived, model, id);
  const names = appModels().filter((m) => !HISTORY_MODELS.has(m));

  for (let changed = true; changed;) {
    changed = false;
    for (const model of names) {
      const edges = edgesOf(model).filter((e) => (selected.get(e.target)?.size || derived.get(e.target)?.size));
      if (!edges.length) continue;
      const or = edges.map((e) => {
        const all = [...(selected.get(e.target) || []), ...(derived.get(e.target) || [])].map(oid);
        return { [e.path]: { $in: all }, ...(e.when || {}) };
      });
      const found = await col(model).find({ $or: or }).toArray();
      for (const doc of found) {
        const key = String(doc._id);
        if (isDemo(model, key) || blocked.has(`${model}:${key}`)) continue;
        let demoEntity = false; let mixed = null;
        for (const e of edgesOf(model)) {
          if (e.when && Object.entries(e.when).some(([k, v]) => doc[k] !== v)) continue;
          for (const v of valuesAt(doc, e.path)) {
            if (e.actor) continue;
            if (isDemo(e.target, v)) demoEntity = true;
            else if (!CONFIG_MODELS.has(e.target) && mongoose.Types.ObjectId.isValid(String(v))) mixed = `${e.path} -> ${e.target}`;
          }
        }
        if (demoEntity && !mixed) { put(derived, model, key); changed = true; }
        else {
          blocked.add(`${model}:${key}`);
          report.blockers.push({ model, id: key, reason: demoEntity ? `Also references non-demo data (${mixed})` : 'Points at a demo record only as the acting user (e.g. recorded/approved by a demo account)' });
        }
      }
    }
  }
  derived.forEach((set, model) => { report.derived[model] = set.size; });

  // Records that merely look like demo data but are not registered: reported, never deleted.
  const looks = [['User', { $or: [{ username: /^demo\./ }, { email: /@(students|staff)\.demo\.sos\.example$/ }] }], ['Student', { email: /@students\.demo\.sos\.example$/ }]];
  for (const [model, q] of looks) {
    const rows = await col(model).find(q, { projection: { _id: 1, username: 1, studentId: 1 } }).toArray();
    rows.filter((r) => !isDemo(model, r._id)).forEach((r) => report.suspicious.push({ model, id: String(r._id), label: r.username || r.studentId }));
  }

  // Protected identities: a registered or derived User must never be an administrator.
  const userIds = [...(selected.get('User') || []), ...(derived.get('User') || [])].map(oid);
  if (userIds.length) {
    const admins = await col('User').aggregate([
      { $match: { _id: { $in: userIds } } }, { $lookup: { from: 'roles', localField: 'role', foreignField: '_id', as: 'r' } }, { $unwind: '$r' },
      { $match: { $or: [{ 'r.key': 'super_admin' }, { 'r.permissions': '*' }] } }, { $project: { username: 1 } },
    ]).toArray();
    if (admins.length) { report.aborted = `Refusing to delete ${admins.length} administrator account(s) found among the registered records.`; return report; }
  }

  // ---- Deletion plan: derived-only models first, then registered models from the last created to the first ----
  const plan = new Map();
  for (const model of new Set([...selected.keys(), ...derived.keys()])) {
    plan.set(model, [...new Set([...(selected.get(model) || []), ...(derived.get(model) || [])])]);
  }
  const order = (m) => (registered.has(m) ? registered.get(m).order : Number.POSITIVE_INFINITY);
  const sequence = [...plan.keys()].sort((a, b) => order(b) - order(a));
  const existing = await remainingByModel(new Map([...plan].map(([m, list]) => [m, { ids: new Set(list) }])));
  sequence.forEach((m) => { report.deleted[m] = existing[m] || 0; });
  report.totalToDelete = Object.values(report.deleted).reduce((a, n) => a + n, 0);

  if (report.blockers.length) { report.aborted = `${report.blockers.length} record(s) outside the demo registry are linked to demo data. Nothing was deleted.`; return report; }
  if (!execute) { report.note = 'Preview only. Add --execute to delete.'; return report; }

  // ---- Execute ----
  await DemoBatch.updateMany({ batchId: { $in: ids } }, { $set: { status: 'cleaning', 'cleanup.startedAt': new Date() } });
  const deletedIds = new Map();
  try {
    for (const model of sequence) {
      const list = plan.get(model).map(oid);
      let removed = 0;
      for (let i = 0; i < list.length; i += DELETE_CHUNK) {
        const chunk = list.slice(i, i + DELETE_CHUNK);
        if (!chunk.length) continue;
        await withTransaction(async (session) => { const r = await col(model).deleteMany({ _id: { $in: chunk } }, { session }); removed += r.deletedCount; });
      }
      deletedIds.set(model, list);
      report.deleted[model] = removed;
      log(`  ${model}: ${removed} deleted`);
    }
    // Optional: the audit trail is kept by default; --purge-audit removes entries written by registered demo users only.
    if (purgeAudit && userIds.length) {
      const r = await col('AuditLog').deleteMany({ actor: { $in: userIds } });
      report.auditPurged = r.deletedCount;
    }
    // Verification
    report.remaining = Object.fromEntries(Object.entries(await remainingByModel(registered)).filter(([, n]) => n > 0));
    report.dangling = await danglingAfterDelete(deletedIds, appModels());
    report.verified = !Object.keys(report.remaining).length && !report.dangling.length;
  } catch (err) {
    await DemoBatch.updateMany({ batchId: { $in: ids } }, { $set: { status: 'partial_cleanup', error: String(err.message).slice(0, 300) } });
    report.aborted = `Cleanup stopped part-way (${err.message}). It is safe to run the same command again.`;
    return report;
  }

  if (!report.verified) {
    await DemoBatch.updateMany({ batchId: { $in: ids } }, { $set: { status: 'partial_cleanup', error: 'Verification failed' } });
    report.aborted = 'Verification failed: registered records or references remain. Registry kept; run the command again.';
    return report;
  }

  // Give back the counter numbers this demo consumed, but only if nobody used a later number meanwhile.
  if (!keepCounters) {
    const Counter = mongoose.model('Counter');
    for (const b of [...batches].reverse()) {
      for (const c of [...(b.counters || [])].reverse()) {
        // Compare-and-set on the exact value this batch left behind; a counter this batch created is removed again.
        const r = c.from === 0 ? await Counter.deleteOne({ key: c.key, seq: c.to }) : await Counter.updateOne({ key: c.key, seq: c.to }, { $set: { seq: c.from } });
        report.counters.push({ key: c.key, rewound: (r.modifiedCount || r.deletedCount) === 1 });
      }
    }
  }
  await DemoRegistry.deleteMany({ batchId: { $in: ids } });
  await DemoBatch.updateMany({ batchId: { $in: ids } }, { $set: { status: 'cleaned', cleanedAt: new Date(), 'cleanup.deleted': report.deleted, 'cleanup.derived': report.derived }, $unset: { error: 1 } });
  try { await mongoose.model('AuditLog').create({ action: 'demo.cleanup', actorUsername: 'demo-cleanup-script', entityType: 'DemoBatch', entityId: ids.join(','), after: { deleted: report.totalToDelete } }); } catch { /* audit is best effort */ }
  return report;
}

module.exports = { runCleanup };
