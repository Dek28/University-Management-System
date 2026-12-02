/** Read-only inspection of registered demo data: batches, counts, orphaned references and consistency checks. */
const mongoose = require('mongoose');
const { DemoBatch } = require('./registry');
const { loadRegistered, remainingByModel, orphanedReferences, oid, col } = require('./inspect');

async function consistency(registered) {
  const checks = [];
  const ids = (m) => [...(registered.get(m)?.ids || [])].map(oid);
  const add = (name, bad, total) => checks.push({ check: name, ok: bad === 0, problems: bad, checked: total });

  const invoices = ids('Invoice');
  if (invoices.length) {
    const rows = await col('Invoice').find({ _id: { $in: invoices } }).toArray();
    const allocs = await col('PaymentAllocation').aggregate([{ $match: { invoice: { $in: invoices }, reversedAt: { $exists: false } } }, { $group: { _id: '$invoice', sum: { $sum: '$amount' } } }]).toArray();
    const paid = new Map(allocs.map((a) => [String(a._id), a.sum]));
    add('Invoice totals: gross - credits = total and paid + balance = total', rows.filter((r) => r.status !== 'cancelled' && (r.gross - r.creditTotal !== r.total || r.paidAmount + r.balance !== r.total)).length, rows.length);
    add('Invoice paid amount equals its non-reversed payment allocations', rows.filter((r) => (paid.get(String(r._id)) || 0) !== r.paidAmount).length, rows.length);
    add('Invoice status matches its balance', rows.filter((r) => r.status !== 'cancelled' && r.status !== (r.balance === 0 ? 'paid' : r.paidAmount > 0 ? 'partially_paid' : 'issued')).length, rows.length);
  }
  const payments = ids('Payment');
  if (payments.length) {
    const rows = await col('Payment').find({ _id: { $in: payments } }).toArray();
    const sums = new Map((await col('PaymentAllocation').aggregate([{ $match: { payment: { $in: payments } } }, { $group: { _id: '$payment', sum: { $sum: '$amount' } } }]).toArray()).map((a) => [String(a._id), a.sum]));
    add('Payments are fully allocated and never over-allocated', rows.filter((r) => (sums.get(String(r._id)) || 0) !== r.amount).length, rows.length);
  }
  const results = ids('Result');
  if (results.length) {
    const rows = await col('Result').find({ _id: { $in: results } }).toArray();
    add('Results: total, grade and pass flag are present exactly when marks are complete', rows.filter((r) => r.complete !== (r.total !== null && r.total !== undefined) || (r.complete && (!r.letter || typeof r.passed !== 'boolean'))).length, rows.length);
    const enr = new Set((await col('Enrollment').find({ _id: { $in: rows.map((r) => r.enrollment) } }, { projection: { _id: 1 } }).toArray()).map((e) => String(e._id)));
    add('Every result belongs to an existing enrolment', rows.filter((r) => !enr.has(String(r.enrollment))).length, rows.length);
  }
  const students = ids('Student');
  if (students.length) {
    const rows = await col('Student').find({ _id: { $in: students } }, { projection: { studentId: 1, status: 1 } }).toArray();
    const accounts = new Set((await col('User').find({ studentId: { $in: students } }, { projection: { studentId: 1 } }).toArray()).map((u) => String(u.studentId)));
    add('Every non-applicant student has a portal account', rows.filter((r) => r.status !== 'Applicant' && !accounts.has(String(r._id))).length, rows.length);
    add('Student numbers follow the system format (STU + year + sequence)', rows.filter((r) => !/^STU\d{7,9}$/.test(r.studentId)).length, rows.length);
  }
  return checks;
}

async function runStatus() {
  const batches = await DemoBatch.find({}).sort({ createdAt: 1 }).lean();
  const live = batches.filter((b) => b.status !== 'cleaned');
  const registered = await loadRegistered(live.map((b) => b.batchId));
  const remaining = await remainingByModel(registered);
  const registeredCounts = Object.fromEntries([...registered].map(([m, v]) => [m, v.ids.size]));
  const orphans = await orphanedReferences(registered);
  const checks = await consistency(registered);
  const stillThere = Object.values(remaining).reduce((a, n) => a + n, 0);
  return {
    database: mongoose.connection.name,
    batches: batches.map((b) => ({ batchId: b.batchId, status: b.status, createdAt: b.createdAt, completedAt: b.completedAt, cleanedAt: b.cleanedAt, seed: b.seed, asOf: b.asOf, error: b.error, totalPlanned: Object.values(b.plannedCounts || {}).reduce((a, n) => a + n, 0) })),
    registeredCounts, existingCounts: remaining, existingTotal: stillThere,
    missingFromRegistry: Object.fromEntries(Object.entries(registeredCounts).map(([m, n]) => [m, n - (remaining[m] || 0)]).filter(([, d]) => d > 0)),
    orphans, checks, healthy: orphans.length === 0 && checks.every((c) => c.ok),
  };
}

module.exports = { runStatus };
