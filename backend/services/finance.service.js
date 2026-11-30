const Student = require('../models/Student');
const { Program, AcademicYear, Semester } = require('../models/academic');
const {
  FeeCategory, FeeStructure, Invoice, Payment, PaymentAllocation, Scholarship, ScholarshipAward, FinancialExemption,
} = require('../models/finance');
const Counter = require('../models/Counter');
const AppError = require('../utilities/AppError');
const { parsePagination, pageMeta, escapeRegex, withTransaction } = require('../utilities/helpers');
const { getSetting } = require('./settings.helper');
const audit = require('./audit.service');

const pad = (n, w = 6) => String(n).padStart(w, '0');
const nextNo = async (prefix, key, session) => `${prefix}-${new Date().getUTCFullYear()}-${pad(await Counter.next(`${key}:${new Date().getUTCFullYear()}`, session))}`;

// ---------- Setup: fee categories and structures ----------
const listCategories = () => FeeCategory.find().sort({ name: 1 });
async function createCategory(req, data) {
  if (await FeeCategory.exists({ code: data.code.toUpperCase() })) throw AppError.conflict('Fee category code already exists', 'DUPLICATE');
  const c = await FeeCategory.create(data);
  await audit.record(req, { action: 'finance.category.create', entityType: 'FeeCategory', entityId: c._id, after: c });
  return c;
}
async function updateCategory(req, id, data) {
  const c = await FeeCategory.findById(id);
  if (!c) throw AppError.notFound('Fee category not found');
  const before = c.toObject(); c.set(data); await c.save();
  await audit.record(req, { action: 'finance.category.update', entityType: 'FeeCategory', entityId: id, before, after: c });
  return c;
}

const STRUCT_POPULATE = [{ path: 'program', select: 'name code' }, { path: 'academicYear', select: 'label' }, { path: 'semester', select: 'name' }, { path: 'items.category', select: 'code name' }];

async function checkStructure(d) {
  const [program, year, semester, cats] = await Promise.all([Program.findById(d.program), AcademicYear.findById(d.academicYear), d.semester ? Semester.findById(d.semester) : null, FeeCategory.find({ _id: { $in: d.items.map((i) => i.category) } })]);
  const bad = [];
  if (!program) bad.push({ field: 'program', message: 'Program not found' });
  if (!year) bad.push({ field: 'academicYear', message: 'Academic year not found' });
  if (d.semester && (!semester || (year && String(semester.academicYear) !== String(year._id)))) bad.push({ field: 'semester', message: 'Semester not found in this academic year' });
  if (cats.length !== new Set(d.items.map((i) => String(i.category))).size) bad.push({ field: 'items', message: 'Unknown or repeated fee category' });
  if (bad.length) throw AppError.badRequest('Validation failed', bad);
}

async function createStructure(req, data) {
  await checkStructure(data);
  const s = await FeeStructure.create(data);
  await audit.record(req, { action: 'finance.structure.create', entityType: 'FeeStructure', entityId: s._id, after: data });
  return FeeStructure.findById(s._id).populate(STRUCT_POPULATE);
}
async function updateStructure(req, id, data) {
  const s = await FeeStructure.findById(id);
  if (!s) throw AppError.notFound('Fee structure not found');
  const before = s.toObject();
  const merged = { ...before, ...data };
  await checkStructure({ ...merged, program: merged.program, academicYear: merged.academicYear });
  s.set(data); await s.save();
  await audit.record(req, { action: 'finance.structure.update', entityType: 'FeeStructure', entityId: id, before: { items: before.items }, after: { items: s.items }, reason: 'Existing invoices are not changed' });
  return FeeStructure.findById(id).populate(STRUCT_POPULATE);
}
async function listStructures(query) {
  const filter = {};
  ['program', 'academicYear', 'semester'].forEach((f) => { if (query[f]) filter[f] = query[f]; });
  return FeeStructure.find(filter).populate(STRUCT_POPULATE).sort({ createdAt: -1 });
}

// ---------- Scholarships & exemptions ----------
const listScholarships = () => Scholarship.find().populate('appliesToCategories', 'name').sort({ name: 1 });
async function createScholarship(req, data) {
  if (data.type === 'percent' && (data.value <= 0 || data.value > 100)) throw AppError.badRequest('Validation failed', [{ field: 'value', message: 'Percentage must be between 1 and 100' }]);
  if (data.type === 'fixed' && (!Number.isInteger(data.value) || data.value <= 0)) throw AppError.badRequest('Validation failed', [{ field: 'value', message: 'Fixed amount must be a positive whole number of cents' }]);
  const s = await Scholarship.create(data);
  await audit.record(req, { action: 'finance.scholarship.create', entityType: 'Scholarship', entityId: s._id, after: data });
  return s;
}
async function awardScholarship(req, { student, scholarship, from, to }) {
  const [st, sch] = await Promise.all([Student.findById(student), Scholarship.findOne({ _id: scholarship, active: true })]);
  if (!st) throw AppError.notFound('Student not found');
  if (!sch) throw AppError.badRequest('Validation failed', [{ field: 'scholarship', message: 'Scholarship not found or inactive' }]);
  if (await ScholarshipAward.exists({ student, scholarship, status: 'active' })) throw AppError.conflict('This student already holds this scholarship', 'DUPLICATE');
  const a = await ScholarshipAward.create({ student, scholarship, from, to, approvedBy: req.user._id });
  await audit.record(req, { action: 'finance.scholarship.award', entityType: 'ScholarshipAward', entityId: a._id, after: { student: st.studentId, scholarship: sch.name } });
  return a;
}
async function endAward(req, id) {
  const a = await ScholarshipAward.findById(id);
  if (!a) throw AppError.notFound('Award not found');
  a.status = 'ended'; await a.save();
  await audit.record(req, { action: 'finance.scholarship.end', entityType: 'ScholarshipAward', entityId: id });
  return a;
}
const listAwards = (studentId) => ScholarshipAward.find(studentId ? { student: studentId } : {}).populate('student', 'studentId fullName').populate('scholarship', 'name type value').sort({ createdAt: -1 });

async function createExemption(req, data) {
  if (!(await Student.exists({ _id: data.student }))) throw AppError.notFound('Student not found');
  const e = await FinancialExemption.create({ ...data, approvedBy: req.user._id });
  await audit.record(req, { action: 'finance.exemption.create', entityType: 'FinancialExemption', entityId: e._id, after: { student: data.student, exam: data.exam }, reason: data.reason });
  return e;
}
async function revokeExemption(req, id) {
  const e = await FinancialExemption.findById(id);
  if (!e) throw AppError.notFound('Exemption not found');
  e.status = 'revoked'; await e.save();
  await audit.record(req, { action: 'finance.exemption.revoke', entityType: 'FinancialExemption', entityId: id });
  return e;
}
const listExemptions = (studentId) => FinancialExemption.find(studentId ? { student: studentId } : {}).populate('student', 'studentId fullName').populate('exam', 'name').sort({ createdAt: -1 });

// ---------- Invoices ----------
/** Scholarship credits for the lines (percent / fixed / full), never exceeding the gross. */
async function creditsFor(studentId, lines, session) {
  const now = new Date();
  const awards = await ScholarshipAward.find({ student: studentId, status: 'active', from: { $lte: now }, $or: [{ to: null }, { to: { $gte: now } }] }).populate('scholarship').session(session || null);
  let remaining = lines.reduce((a, l) => a + l.amount, 0);
  const credits = [];
  for (const a of awards) {
    const s = a.scholarship;
    if (!s?.active || remaining <= 0) continue;
    const eligible = lines.filter((l) => !s.appliesToCategories.length || s.appliesToCategories.some((c) => String(c) === String(l.category))).reduce((x, l) => x + l.amount, 0);
    let amount = s.type === 'full' ? eligible : s.type === 'percent' ? Math.round((eligible * s.value) / 100) : Math.min(s.value, eligible);
    amount = Math.min(amount, remaining);
    if (amount > 0) { credits.push({ type: 'scholarship', award: a._id, description: s.name, amount }); remaining -= amount; }
  }
  return credits;
}

async function buildAndSave(req, { student, lines, structure, academicYear, semester, dueDate }, session) {
  const gross = lines.reduce((a, l) => a + l.amount, 0);
  const credits = await creditsFor(student._id, lines, session);
  const creditTotal = credits.reduce((a, c) => a + c.amount, 0);
  const total = gross - creditTotal;
  const invoiceNo = await nextNo('INV', 'invoice', session);
  const [inv] = await Invoice.create([{
    invoiceNo, student: student._id, academicYear, semester, feeStructure: structure?._id, lines, credits, gross, creditTotal, total, paidAmount: 0, balance: total,
    status: total === 0 ? 'paid' : 'issued', dueDate, issuedBy: req.user._id,
  }], { session });
  await audit.record(req, { action: 'finance.invoice.create', entityType: 'Invoice', entityId: inv._id, after: { invoiceNo, student: student.studentId, gross, creditTotal, total }, session });
  return inv;
}

async function createInvoice(req, { student: studentId, feeStructure, lines, academicYear, semester, dueDate }) {
  const student = await Student.findById(studentId);
  if (!student) throw AppError.notFound('Student not found');
  if (['Applicant'].includes(student.status)) throw AppError.businessRule('Applicants cannot be invoiced until they are admitted');
  let ctx = { student, lines, academicYear, semester, dueDate };
  if (feeStructure) {
    const s = await FeeStructure.findOne({ _id: feeStructure, active: true });
    if (!s) throw AppError.badRequest('Validation failed', [{ field: 'feeStructure', message: 'Fee structure not found or inactive' }]);
    ctx = { student, structure: s, lines: s.items.map((i) => ({ category: i.category, description: i.description, amount: i.amount })), academicYear: s.academicYear, semester: s.semester, dueDate: dueDate || s.dueDate };
  } else {
    const cats = await FeeCategory.countDocuments({ _id: { $in: lines.map((l) => l.category) }, active: true });
    if (cats !== new Set(lines.map((l) => String(l.category))).size) throw AppError.badRequest('Validation failed', [{ field: 'lines', message: 'Unknown or inactive fee category' }]);
  }
  try {
    const inv = await withTransaction((session) => buildAndSave(req, ctx, session));
    return getInvoice(inv._id);
  } catch (e) {
    if (e.code === 11000 && feeStructure) throw AppError.conflict('This student already has an invoice for this fee structure', 'DUPLICATE');
    throw e;
  }
}

/** Invoices every Admitted/Active student of the structure's program, class year and academic year (skips those already invoiced). */
async function generateInvoices(req, { feeStructure, dueDate }) {
  const s = await FeeStructure.findOne({ _id: feeStructure, active: true });
  if (!s) throw AppError.badRequest('Validation failed', [{ field: 'feeStructure', message: 'Fee structure not found or inactive' }]);
  const students = await Student.find({ program: s.program, classYear: s.classYear, academicYear: s.academicYear, status: { $in: ['Admitted', 'Active'] } });
  const results = { created: 0, skipped: 0, errors: [] };
  for (const st of students) {
    try { await createInvoice(req, { student: st._id, feeStructure, dueDate }); results.created += 1; }
    catch (e) { if (e.code === 'DUPLICATE') results.skipped += 1; else results.errors.push({ student: st.studentId, message: e.message }); }
  }
  await audit.record(req, { action: 'finance.invoice.generate', entityType: 'FeeStructure', entityId: s._id, after: { ...results, errors: results.errors.length } });
  return { eligible: students.length, ...results };
}

const INVOICE_POPULATE = [{ path: 'student', select: 'studentId fullName' }, { path: 'lines.category', select: 'code name' }, { path: 'semester', select: 'name' }, { path: 'academicYear', select: 'label' }];

const decorate = (inv) => {
  const o = inv.toObject ? inv.toObject() : inv;
  o.overdue = !!(o.dueDate && o.balance > 0 && o.status !== 'cancelled' && new Date(o.dueDate) < new Date());
  return o;
};

async function getInvoice(id) {
  const inv = await Invoice.findById(id).populate(INVOICE_POPULATE);
  if (!inv) throw AppError.notFound('Invoice not found');
  const allocations = await PaymentAllocation.find({ invoice: id, reversedAt: null }).populate('payment', 'receiptNo method paidAt status');
  return { ...decorate(inv), allocations };
}

async function listInvoices(query) {
  const { page, limit, skip } = parsePagination(query, { defaultSort: '-createdAt', allowedSort: ['createdAt'] });
  const filter = {};
  ['student', 'status', 'semester', 'academicYear'].forEach((f) => { if (query[f]) filter[f] = query[f]; });
  if (query.q) {
    const ids = await Student.find({ $or: [{ studentId: new RegExp(escapeRegex(query.q), 'i') }, { searchKey: new RegExp(escapeRegex(query.q.toLowerCase()), 'i') }] }).distinct('_id');
    filter.$or = [{ invoiceNo: new RegExp(escapeRegex(query.q), 'i') }, { student: { $in: ids } }];
  }
  const [items, total] = await Promise.all([Invoice.find(filter).populate(INVOICE_POPULATE).sort({ createdAt: -1 }).skip(skip).limit(limit), Invoice.countDocuments(filter)]);
  return { items: items.map(decorate), meta: pageMeta(page, limit, total) };
}

async function cancelInvoice(req, id, reason) {
  const inv = await Invoice.findById(id);
  if (!inv) throw AppError.notFound('Invoice not found');
  if (inv.status === 'cancelled') throw AppError.conflict('Invoice is already cancelled', 'INVALID_STATE');
  if (inv.paidAmount > 0) throw AppError.businessRule('An invoice with payments cannot be cancelled. Reverse the payments first.');
  inv.status = 'cancelled'; inv.balance = 0; inv.cancelled = { by: req.user._id, reason, at: new Date() };
  await inv.save();
  await audit.record(req, { action: 'finance.invoice.cancel', entityType: 'Invoice', entityId: id, reason });
  return getInvoice(id);
}

// ---------- Payments ----------
const statusOf = (inv) => (inv.balance === 0 ? 'paid' : inv.paidAmount > 0 ? 'partially_paid' : 'issued');

async function planAllocations(student, amount, requested, session) {
  const payable = await Invoice.find({ student: student._id, status: { $in: ['issued', 'partially_paid'] }, balance: { $gt: 0 } }).sort({ createdAt: 1 }).session(session);
  const byId = new Map(payable.map((i) => [String(i._id), i]));
  const plan = [];
  if (requested?.length) {
    let sum = 0;
    for (const r of requested) {
      const inv = byId.get(String(r.invoice));
      if (!inv) throw AppError.businessRule('An invoice is not payable for this student (wrong student, cancelled or already paid)', [{ field: 'allocations', message: String(r.invoice) }]);
      if (r.amount > inv.balance) throw new AppError(422, 'OVER_ALLOCATION', `Allocation exceeds the balance of ${inv.invoiceNo}`, [{ field: 'allocations', message: inv.invoiceNo }]);
      sum += r.amount; plan.push({ inv, amount: r.amount });
    }
    if (sum > amount) throw AppError.businessRule('Allocated amounts exceed the payment amount', [{ field: 'allocations', message: 'over-allocated' }]);
    return plan;
  }
  let left = amount;
  for (const inv of payable) { if (left <= 0) break; const a = Math.min(left, inv.balance); plan.push({ inv, amount: a }); left -= a; }
  return plan;
}

async function recordPayment(req, body, idempotencyKey) {
  const key = idempotencyKey || body.idempotencyKey;
  const replay = async () => {
    const ex = await Payment.findOne({ idempotencyKey: key });
    if (ex && (String(ex.student) !== String(body.student) || ex.amount !== body.amount)) throw AppError.conflict('This idempotency key was used for a different payment', 'IDEMPOTENCY_MISMATCH');
    return ex;
  };
  if (key) { const ex = await replay(); if (ex) return { payment: ex, replayed: true }; }
  const student = await Student.findById(body.student);
  if (!student) throw AppError.notFound('Student not found');
  if (body.externalReference) {
    const dup = await Payment.findOne({ method: body.method, externalReference: body.externalReference });
    if (dup) throw AppError.conflict(`This ${body.method.replace('_', ' ')} reference was already recorded (receipt ${dup.receiptNo})`, 'DUPLICATE_PAYMENT', [{ field: 'externalReference', message: dup.receiptNo }]);
  }
  try {
    const payment = await withTransaction(async (session) => {
      const receiptNo = await nextNo('RCT', 'receipt', session);
      const [p] = await Payment.create([{ receiptNo, student: student._id, amount: body.amount, method: body.method, externalReference: body.externalReference, idempotencyKey: key, paidAt: body.paidAt || new Date(), note: body.note, recordedBy: req.user._id }], { session });
      const plan = await planAllocations(student, body.amount, body.allocations, session);
      let allocated = 0;
      for (const { inv, amount } of plan) {
        await PaymentAllocation.create([{ payment: p._id, invoice: inv._id, student: student._id, amount }], { session });
        inv.paidAmount += amount; inv.balance -= amount; inv.status = statusOf(inv);
        await inv.save({ session });
        allocated += amount;
      }
      p.allocatedAmount = allocated; p.creditRemaining = body.amount - allocated;
      await p.save({ session });
      await audit.record(req, { action: 'finance.payment.record', entityType: 'Payment', entityId: p._id, after: { receiptNo, student: student.studentId, amount: body.amount, method: body.method, allocated, credit: p.creditRemaining }, session });
      return p;
    });
    return { payment, replayed: false };
  } catch (e) {
    if (e.code === 11000 || /E11000/.test(e.message || '')) {
      if (key) { const ex = await Payment.findOne({ idempotencyKey: key }); if (ex) return { payment: ex, replayed: true }; }
      if (body.externalReference) throw AppError.conflict('This payment reference was already recorded', 'DUPLICATE_PAYMENT', [{ field: 'externalReference', message: 'duplicate' }]);
    }
    throw e;
  }
}

async function verifyPayment(req, id) {
  const p = await Payment.findById(id);
  if (!p) throw AppError.notFound('Payment not found');
  if (p.status !== 'recorded') throw AppError.conflict(`Payment is already ${p.status}`, 'INVALID_STATE');
  if (String(p.recordedBy) === String(req.user._id) && !(await getSetting('finance.allowSelfVerify', false))) {
    throw new AppError(403, 'SEPARATION_OF_DUTIES', 'A payment must be verified by someone other than the person who recorded it');
  }
  p.status = 'verified'; p.verifiedBy = req.user._id; p.verifiedAt = new Date();
  await p.save();
  await audit.record(req, { action: 'finance.payment.verify', entityType: 'Payment', entityId: id, after: { receiptNo: p.receiptNo } });
  return p;
}

/** Reversal never deletes: the payment is marked reversed, its allocations are released and invoices recalculated, atomically. */
async function reversePayment(req, id, reason) {
  const existing = await Payment.findById(id);
  if (!existing) throw AppError.notFound('Payment not found');
  if (existing.status === 'reversed') throw AppError.conflict('Payment is already reversed', 'INVALID_STATE');
  await withTransaction(async (session) => {
    const p = await Payment.findById(id).session(session);
    const allocations = await PaymentAllocation.find({ payment: id, reversedAt: null }).session(session);
    for (const a of allocations) {
      const inv = await Invoice.findById(a.invoice).session(session);
      inv.paidAmount -= a.amount; inv.balance += a.amount; if (inv.status !== 'cancelled') inv.status = statusOf(inv);
      await inv.save({ session });
      a.reversedAt = new Date(); await a.save({ session });
    }
    p.status = 'reversed'; p.reversal = { by: req.user._id, reason, at: new Date() };
    await p.save({ session });
    await audit.record(req, { action: 'finance.payment.reverse', entityType: 'Payment', entityId: id, before: { status: existing.status, amount: existing.amount }, reason, session });
  });
  return Payment.findById(id);
}

const PAYMENT_POPULATE = [{ path: 'student', select: 'studentId fullName' }, { path: 'recordedBy', select: 'fullName' }, { path: 'verifiedBy', select: 'fullName' }];

async function listPayments(query) {
  const { page, limit, skip } = parsePagination(query, { defaultSort: '-paidAt', allowedSort: ['paidAt'] });
  const filter = {};
  ['student', 'status', 'method'].forEach((f) => { if (query[f]) filter[f] = query[f]; });
  if (query.q) {
    const ids = await Student.find({ $or: [{ studentId: new RegExp(escapeRegex(query.q), 'i') }, { searchKey: new RegExp(escapeRegex(query.q.toLowerCase()), 'i') }] }).distinct('_id');
    filter.$or = [{ receiptNo: new RegExp(escapeRegex(query.q), 'i') }, { externalReference: new RegExp(escapeRegex(query.q), 'i') }, { student: { $in: ids } }];
  }
  const [items, total] = await Promise.all([Payment.find(filter).populate(PAYMENT_POPULATE).sort({ paidAt: -1 }).skip(skip).limit(limit), Payment.countDocuments(filter)]);
  return { items, meta: pageMeta(page, limit, total) };
}

async function getPayment(id) {
  const p = await Payment.findById(id).populate(PAYMENT_POPULATE);
  if (!p) throw AppError.notFound('Payment not found');
  const allocations = await PaymentAllocation.find({ payment: id, reversedAt: null }).populate('invoice', 'invoiceNo');
  return { payment: p, allocations };
}

/** Statement for one student: invoices, payments and totals (all amounts in cents). */
async function statement(studentId) {
  const [invoices, payments] = await Promise.all([
    Invoice.find({ student: studentId, status: { $ne: 'cancelled' } }).populate(INVOICE_POPULATE).sort({ createdAt: 1 }),
    Payment.find({ student: studentId, status: { $ne: 'reversed' } }).sort({ paidAt: -1 }),
  ]);
  const gross = invoices.reduce((a, i) => a + i.gross, 0);
  const credits = invoices.reduce((a, i) => a + i.creditTotal, 0);
  const paid = invoices.reduce((a, i) => a + i.paidAmount, 0);
  const balance = invoices.reduce((a, i) => a + i.balance, 0);
  return { invoices: invoices.map(decorate), payments, totals: { gross, credits, net: gross - credits, paid, balance, creditOnAccount: payments.reduce((a, p) => a + p.creditRemaining, 0) } };
}

async function dashboard() {
  const [paid, outstanding, invoiceCount, trend, byMethod] = await Promise.all([
    Payment.aggregate([{ $match: { status: { $ne: 'reversed' } } }, { $group: { _id: null, n: { $sum: '$amount' } } }]),
    Invoice.aggregate([{ $match: { status: { $in: ['issued', 'partially_paid'] } } }, { $group: { _id: null, n: { $sum: '$balance' } } }]),
    Invoice.countDocuments({ status: { $ne: 'cancelled' } }),
    Payment.aggregate([{ $match: { status: { $ne: 'reversed' } } }, { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$paidAt' } }, amount: { $sum: '$amount' } } }, { $sort: { _id: 1 } }, { $limit: 24 }]),
    Payment.aggregate([{ $match: { status: { $ne: 'reversed' } } }, { $group: { _id: '$method', amount: { $sum: '$amount' }, n: { $sum: 1 } } }]),
  ]);
  const totalPaid = paid[0]?.n || 0; const totalOutstanding = outstanding[0]?.n || 0;
  const unverified = await Payment.countDocuments({ status: 'recorded' });
  const recent = await Payment.find({ status: { $ne: 'reversed' } }).populate('student', 'studentId fullName').sort({ paidAt: -1 }).limit(8);
  return {
    totalPaid, totalOutstanding, invoiceCount, paymentRate: totalPaid + totalOutstanding ? Math.round((totalPaid / (totalPaid + totalOutstanding)) * 1000) / 10 : null,
    unverifiedPayments: unverified, trend: trend.map((t) => ({ month: t._id, amount: t.amount })), byMethod: byMethod.map((m) => ({ method: m._id, amount: m.amount, count: m.n })), recent,
  };
}

module.exports = {
  listCategories, createCategory, updateCategory, createStructure, updateStructure, listStructures,
  listScholarships, createScholarship, awardScholarship, endAward, listAwards, createExemption, revokeExemption, listExemptions,
  createInvoice, generateInvoices, getInvoice, listInvoices, cancelInvoice, recordPayment, verifyPayment, reversePayment, listPayments, getPayment, statement, dashboard,
};
