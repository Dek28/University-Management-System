/**
 * Demo seeding: plan in memory -> validate -> pre-flight checks -> (execute only) reserve counters, write the registry
 * first, then insert stage by stage in short transactions. Any failure rolls the batch back using the registry.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const { buildPlan } = require('./plan');
const { PrerequisiteError } = require('./plan/context');
const { DemoBatch, registerPlanned } = require('./registry');
const { runCleanup } = require('./cleaner');
const { valuesAt } = require('./refs');
const { withTransaction } = require('../../utilities/helpers');

class AlreadySeededError extends Error {}
const INSERT_CHUNK = 500;
const PLACEHOLDER_HASH = '$2b$04$000000000000000000000.000000000000000000000000000000000';

const newBatchId = () => `demo-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(3).toString('hex')}`;

async function validatePlan(stages, limit = 15) {
  const errors = [];
  for (const { model, docs } of stages) {
    const Model = mongoose.model(model);
    for (let i = 0; i < docs.length && errors.length < limit; i += 1) {
      try { await new Model(docs[i]).validate(); } catch (e) { errors.push(`${model}[${i}]: ${e.message}`); }
    }
  }
  return errors;
}

/** Natural keys (codes, usernames, e-mails...) that already exist in the database would break the insert half-way: find them first. */
async function preflight(stages) {
  const conflicts = [];
  for (const { model, docs } of stages) {
    const Model = mongoose.model(model);
    const fields = new Set();
    Model.schema.eachPath((p, t) => { if (t.options?.unique && p !== '_id') fields.add(p); });
    for (const [spec, o] of Model.schema.indexes()) { const k = Object.keys(spec); if (o?.unique && k.length === 1 && spec[k[0]] !== 'text') fields.add(k[0]); }
    for (const f of fields) {
      const vals = [...new Set(docs.flatMap((d) => valuesAt(d, f)).filter((v) => typeof v === 'string'))];
      let n = 0;
      for (let i = 0; i < vals.length; i += 1000) n += await Model.collection.countDocuments({ [f]: { $in: vals.slice(i, i + 1000) } });
      if (n) conflicts.push({ model, field: f, existing: n });
    }
  }
  return conflicts;
}

/** Compare-and-set reservation: fails (and gives back what it took) when another process used a counter since planning. */
async function reserveCounters(counters) {
  const Counter = mongoose.model('Counter');
  const taken = [];
  const giveBack = async () => { for (const c of taken.reverse()) await Counter.updateOne({ key: c.key, seq: c.read + c.used }, { $set: { seq: c.read } }); };
  for (const c of counters) {
    const r = await Counter.updateOne({ key: c.key, seq: c.read }, { $inc: { seq: c.used } });
    if (r.matchedCount === 1) { taken.push(c); continue; }
    if (c.read === 0) {
      try { await Counter.create({ key: c.key, seq: c.used }); taken.push(c); continue; } catch { /* created by someone else meanwhile */ }
    }
    await giveBack();
    throw new Error(`The numbering counter "${c.key}" changed while the data was being prepared (someone else is using the system). Run the command again.`);
  }
  return counters.map((c) => ({ key: c.key, from: c.read, to: c.read + c.used }));
}

async function insertStages(stages, log) {
  for (const { model, docs } of stages) {
    const Model = mongoose.model(model);
    for (let i = 0; i < docs.length; i += INSERT_CHUNK) {
      const chunk = docs.slice(i, i + INSERT_CHUNK);
      await withTransaction((session) => Model.insertMany(chunk, { session, ordered: true }));
    }
    log(`  ${model}: ${docs.length}`);
  }
}

async function runSeed({ options = {}, execute = false, target = {}, log = () => {}, env = process.env } = {}) {
  const report = { mode: execute ? 'EXECUTE' : 'DRY-RUN', problems: [], conflicts: [], notes: [] };

  const open = await DemoBatch.find({ status: { $ne: 'cleaned' } }).lean();
  if (open.length) throw new AlreadySeededError(`Demo data is already registered (${open.map((b) => `${b.batchId}: ${b.status}`).join(', ')}). Run "npm run demo:cleanup" first; a second batch is never created.`);

  // Password for every demo account (hashed once with the application's own bcrypt settings).
  let password = env.DEMO_ACCOUNT_PASSWORD;
  const generated = !password;
  if (password && password.length < 10) throw new Error('DEMO_ACCOUNT_PASSWORD must have at least 10 characters.');
  if (!password) password = `${crypto.randomBytes(9).toString('base64url')}#9a`;
  const { hashPassword } = require('../../services/auth.service');
  const passwordHash = execute ? await hashPassword(password) : PLACEHOLDER_HASH;

  const plan = await buildPlan(options, { passwordHash });
  report.counts = plan.counts; report.total = Object.values(plan.counts).reduce((a, n) => a + n, 0);
  report.accounts = plan.accounts.length + (plan.studentAccounts || 0); report.staffAccounts = plan.accounts; report.studentAccounts = plan.studentAccounts;
  report.notes.push(...plan.notes);
  report.reused = plan.reused; report.options = plan.opts;
  report.counters = plan.counters.map((c) => ({ key: c.key, from: c.read + 1, to: c.read + c.used }));

  report.problems = await validatePlan(plan.stages);
  report.conflicts = await preflight(plan.stages);
  if (report.problems.length) { report.aborted = 'Some generated documents failed schema validation. Nothing was written.'; return report; }
  if (report.conflicts.length) { report.aborted = 'Some values already exist in the database. Nothing was written.'; return report; }
  if (!execute) { report.note = 'Preview only. The data above passes validation and the uniqueness checks. Add --execute to write it.'; return report; }

  const batchId = newBatchId();
  report.batchId = batchId;
  const counters = await reserveCounters(plan.counters);
  try {
    await DemoBatch.create({
      batchId, label: options.label, status: 'seeding', database: target.dbName || mongoose.connection.name, environment: target.environment, seed: plan.opts.seed, asOf: plan.asOf,
      options: plan.opts, plannedCounts: plan.counts, counters,
    });
  } catch (e) {
    for (const c of counters) await mongoose.model('Counter').updateOne({ key: c.key, seq: c.to }, { $set: { seq: c.from } });
    throw e;
  }
  try {
    await registerPlanned(batchId, plan.stages);
    await insertStages(plan.stages, log);
    await DemoBatch.updateOne({ batchId }, { $set: { status: 'complete', completedAt: new Date(), counts: plan.counts } });
    try { await mongoose.model('AuditLog').create({ action: 'demo.seed', actorUsername: 'demo-seed-script', entityType: 'DemoBatch', entityId: batchId, after: { total: report.total } }); } catch { /* best effort */ }
  } catch (err) {
    report.aborted = `Seeding failed: ${err.message}. Rolling back this batch...`;
    const rb = await runCleanup({ batchIds: [batchId], execute: true });
    await DemoBatch.updateOne({ batchId }, { $set: { error: `Seeding failed and was rolled back: ${String(err.message).slice(0, 200)}` } });
    report.rollback = { verified: rb.verified, aborted: rb.aborted };
    report.aborted += rb.verified ? ' Rolled back completely.' : ` Rollback incomplete (${rb.aborted}). Run "npm run demo:cleanup -- --execute ...".`;
    return report;
  }

  if (generated) {
    const dir = path.join(__dirname, '..', '..', 'backups');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `demo-credentials-${batchId}.txt`);
    const lines = ['SOS UMS demo accounts', `Batch: ${batchId}`, `Password (all demo accounts): ${password}`, '', ...plan.accounts.map((a) => `${a.username}\t${a.role}\t${a.name}`),
      '', `Student portal: username = student ID in lower case (for example stu20260001), same password. ${plan.studentAccounts} accounts.`];
    fs.writeFileSync(file, lines.join('\n'), { mode: 0o600 });
    report.credentialsFile = file;
  } else report.credentialsFile = null;
  report.passwordSource = generated ? 'generated (see credentials file)' : 'DEMO_ACCOUNT_PASSWORD environment variable';
  return report;
}

module.exports = { runSeed, AlreadySeededError, PrerequisiteError, preflight, validatePlan };
