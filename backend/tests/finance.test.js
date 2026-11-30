const request = require('supertest');
const { startDb, stopDb, resetUsers, app } = require('./helpers');
const f = require('./fixtures2');
const { Invoice, Payment, PaymentAllocation } = require('../models/finance');
const AuditLog = require('../models/AuditLog');

beforeAll(startDb);
afterAll(stopDb);
beforeEach(resetUsers);

async function setup(items) {
  const admin = await f.actor('super_admin');
  const fin1 = await f.actor('finance_officer');
  const fin2 = await f.actor('finance_officer');
  const student = await f.activeStudent(admin.token);
  const fee = await f.feeSetup(fin1.token, items);
  return { admin, fin1, fin2, student, fee };
}

describe('Fee structures and invoices', () => {
  test('invoice from a fee structure: gross/total in cents, numbered, audited; one per student per structure; applicants cannot be invoiced', async () => {
    const { admin, fin1, student, fee } = await setup([{ code: 'TUI', name: 'Tuition', amount: 45000 }, { code: 'EXM', name: 'Exam fee', amount: 5000 }]);
    const inv = await f.invoiceFor(fin1.token, student, fee.structure);
    expect(inv).toMatchObject({ gross: 50000, creditTotal: 0, total: 50000, balance: 50000, paidAmount: 0, status: 'issued' });
    expect(inv.invoiceNo).toMatch(/^INV-\d{4}-\d{6}$/);
    expect(await AuditLog.findOne({ action: 'finance.invoice.create', entityId: String(inv._id) })).toBeTruthy();
    const dup = await f.api('post', '/finance/invoices', fin1.token).send({ student: student._id, feeStructure: fee.structure._id });
    expect(dup.status).toBe(409);
    const applicant = await f.createStudent(admin.token);
    expect((await f.api('post', '/finance/invoices', fin1.token).send({ student: applicant._id, feeStructure: fee.structure._id })).status).toBe(422);
  });

  test('amounts must be positive whole cents; unknown categories and structures are rejected', async () => {
    const { fin1, student, fee } = await setup();
    const cat = fee.categories[0].category;
    expect((await f.api('post', '/finance/invoices', fin1.token).send({ student: student._id, lines: [{ category: cat, amount: 10.5 }] })).status).toBe(400);
    expect((await f.api('post', '/finance/invoices', fin1.token).send({ student: student._id, lines: [{ category: cat, amount: 0 }] })).status).toBe(400);
    expect((await f.api('post', '/finance/invoices', fin1.token).send({ student: student._id, lines: [{ category: '5f0000000000000000000001', amount: 100 }] })).status).toBe(400);
    expect((await f.api('post', '/finance/invoices', fin1.token).send({ student: student._id })).status).toBe(400);
    const ok = await f.api('post', '/finance/invoices', fin1.token).send({ student: student._id, lines: [{ category: cat, amount: 1234 }] });
    expect(ok.status).toBe(201);
    expect(ok.body.data.total).toBe(1234);
  });

  test('bulk generation invoices eligible students once and skips those already invoiced', async () => {
    const { admin, fin1, fee } = await setup();
    await f.activeStudent(admin.token); await f.activeStudent(admin.token);
    const first = await f.api('post', '/finance/invoices/generate', fin1.token).send({ feeStructure: fee.structure._id });
    expect(first.status).toBe(200);
    expect(first.body.data.created).toBeGreaterThanOrEqual(3);
    expect(first.body.data.errors).toHaveLength(0);
    const again = await f.api('post', '/finance/invoices/generate', fin1.token).send({ feeStructure: fee.structure._id });
    expect(again.body.data.created).toBe(0);
    expect(again.body.data.skipped).toBe(first.body.data.created);
  });

  test('scholarship credits (percent, fixed, full) reduce the invoice and never exceed it', async () => {
    const { admin, fin1, student, fee } = await setup([{ code: 'TUI', name: 'Tuition', amount: 40000 }]);
    const half = await f.api('post', '/finance/scholarships', fin1.token).send({ name: 'Merit 50%', type: 'percent', value: 50 });
    expect(half.status).toBe(201);
    expect((await f.api('post', '/finance/scholarships', fin1.token).send({ name: 'Bad', type: 'percent', value: 150 })).status).toBe(400);
    const award = await f.api('post', '/finance/awards', fin1.token).send({ student: student._id, scholarship: half.body.data._id });
    expect(award.status).toBe(201);
    expect((await f.api('post', '/finance/awards', fin1.token).send({ student: student._id, scholarship: half.body.data._id })).status).toBe(409);
    const inv = await f.invoiceFor(fin1.token, student, fee.structure);
    expect(inv).toMatchObject({ gross: 40000, creditTotal: 20000, total: 20000, balance: 20000 });
    expect(inv.credits[0].description).toBe('Merit 50%');

    const full = await f.api('post', '/finance/scholarships', fin1.token).send({ name: 'Full', type: 'full' });
    const s2 = await f.activeStudent(admin.token);
    await f.api('post', '/finance/awards', fin1.token).send({ student: s2._id, scholarship: full.body.data._id });
    const inv2 = await f.invoiceFor(fin1.token, s2, fee.structure);
    expect(inv2).toMatchObject({ total: 0, balance: 0, status: 'paid' });

    const fixed = await f.api('post', '/finance/scholarships', fin1.token).send({ name: 'Grant', type: 'fixed', value: 99999999 });
    const s3 = await f.activeStudent(admin.token);
    await f.api('post', '/finance/awards', fin1.token).send({ student: s3._id, scholarship: fixed.body.data._id });
    expect((await f.invoiceFor(fin1.token, s3, fee.structure)).creditTotal).toBe(40000); // capped at the gross
    expect(await AuditLog.findOne({ action: 'finance.scholarship.award' })).toBeTruthy();
  });

  test('cancellation: allowed only without payments, needs a reason and is audited', async () => {
    const { fin1, fin2, student, fee } = await setup();
    const inv = await f.invoiceFor(fin1.token, student, fee.structure);
    await f.pay(fin1, fin2, student, 1000);
    const blocked = await f.api('post', `/finance/invoices/${inv._id}/cancel`, fin1.token).send({ reason: 'Entered by mistake' });
    expect(blocked.status).toBe(422);
    const paidInv = await f.api('get', `/finance/invoices/${inv._id}`, fin1.token);
    expect(paidInv.body.data.status).toBe('partially_paid');
    const student2 = await f.activeStudent((await f.actor('super_admin')).token);
    const clean = await f.invoiceFor(fin1.token, student2, fee.structure);
    expect((await f.api('post', `/finance/invoices/${clean._id}/cancel`, fin1.token).send({ reason: 'x' })).status).toBe(400);
    const done = await f.api('post', `/finance/invoices/${clean._id}/cancel`, fin1.token).send({ reason: 'Entered by mistake' });
    expect(done.body.data).toMatchObject({ status: 'cancelled', balance: 0 });
    expect((await f.api('post', `/finance/invoices/${clean._id}/cancel`, fin1.token).send({ reason: 'Again please' })).status).toBe(409);
  });
});

describe('Payments', () => {
  test('payment is allocated oldest-invoice-first; balances, statuses and receipt numbers stay consistent; overpayment becomes credit', async () => {
    const { fin1, fin2, student, fee } = await setup([{ code: 'TUI', name: 'Tuition', amount: 30000 }]);
    const inv1 = await f.invoiceFor(fin1.token, student, fee.structure);
    const second = await f.api('post', '/finance/invoices', fin1.token).send({ student: student._id, lines: [{ category: fee.categories[0].category, amount: 20000 }] });
    const inv2 = second.body.data;

    const p1 = await f.pay(fin1, fin2, student, 40000);
    expect(p1.receiptNo).toMatch(/^RCT-\d{4}-\d{6}$/);
    expect(p1).toMatchObject({ allocatedAmount: 40000, creditRemaining: 0 });
    const a = (await f.api('get', `/finance/invoices/${inv1._id}`, fin1.token)).body.data;
    const b = (await f.api('get', `/finance/invoices/${inv2._id}`, fin1.token)).body.data;
    expect([a.status, a.balance, a.paidAmount]).toEqual(['paid', 0, 30000]);
    expect([b.status, b.balance, b.paidAmount]).toEqual(['partially_paid', 10000, 10000]);

    const p2 = await f.pay(fin1, null, student, 25000); // 10000 settles inv2, 15000 stays as credit
    expect(p2).toMatchObject({ allocatedAmount: 10000, creditRemaining: 15000 });
    const st = (await f.api('get', `/students/${student._id}/statement`, fin1.token)).body.data.totals;
    expect(st).toMatchObject({ gross: 50000, paid: 50000, balance: 0, creditOnAccount: 15000 });
    // invariant: invoice.paidAmount == sum of live allocations
    for (const inv of await Invoice.find({ student: student._id })) {
      const sum = (await PaymentAllocation.find({ invoice: inv._id, reversedAt: null })).reduce((x, y) => x + y.amount, 0);
      expect(inv.paidAmount).toBe(sum);
      expect(inv.paidAmount + inv.balance).toBe(inv.total);
    }
  });

  test('manual allocation: validated against the invoice balance and the payment amount', async () => {
    const { fin1, student, fee } = await setup([{ code: 'TUI', name: 'Tuition', amount: 30000 }]);
    const inv = await f.invoiceFor(fin1.token, student, fee.structure);
    const base = { student: student._id, amount: 10000, method: 'cash' };
    const over = await f.api('post', '/finance/payments', fin1.token).send({ ...base, amount: 50000, allocations: [{ invoice: inv._id, amount: 40000 }] });
    expect(over.status).toBe(422);
    expect(over.body.error.code).toBe('OVER_ALLOCATION');
    expect((await f.api('post', '/finance/payments', fin1.token).send({ ...base, allocations: [{ invoice: inv._id, amount: 20000 }] })).status).toBe(422); // more than the payment
    const other = await f.activeStudent((await f.actor('super_admin')).token);
    expect((await f.api('post', '/finance/payments', fin1.token).send({ ...base, student: other._id, allocations: [{ invoice: inv._id, amount: 5000 }] })).status).toBe(422); // someone else's invoice
    expect(await Payment.countDocuments({ student: student._id })).toBe(0); // failed attempts leave nothing behind
    const ok = await f.api('post', '/finance/payments', fin1.token).send({ ...base, allocations: [{ invoice: inv._id, amount: 4000 }] });
    expect(ok.status).toBe(201);
    expect(ok.body.data).toMatchObject({ allocatedAmount: 4000, creditRemaining: 6000 });
  });

  test('duplicate prevention: same method + reference is refused; an idempotency key replays the original payment', async () => {
    const { fin1, student, fee } = await setup();
    await f.invoiceFor(fin1.token, student, fee.structure);
    const body = { student: student._id, amount: 12000, method: 'bank_transfer', externalReference: 'BANK-REF-2026-001' };
    const first = await f.api('post', '/finance/payments', fin1.token).send(body);
    expect(first.status).toBe(201);
    const dup = await f.api('post', '/finance/payments', fin1.token).send(body);
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('DUPLICATE_PAYMENT');
    expect(dup.body.error.message).toMatch(first.body.data.receiptNo);
    expect((await f.api('post', '/finance/payments', fin1.token).send({ ...body, method: 'mobile_money' })).status).toBe(201); // same text, different method is a different payment

    const key = { 'Idempotency-Key': 'retry-key-0001' };
    const send = () => f.api('post', '/finance/payments', fin1.token).set(key).send({ student: student._id, amount: 5000, method: 'cash' });
    const a = await send(); const b = await send();
    expect(a.status).toBe(201);
    expect(b.status).toBe(200);
    expect(b.body.data.replayed).toBe(true);
    expect(b.body.data._id).toBe(a.body.data._id);
    const mismatch = await f.api('post', '/finance/payments', fin1.token).set(key).send({ student: student._id, amount: 9999, method: 'cash' });
    expect(mismatch.status).toBe(409);
    expect(mismatch.body.error.code).toBe('IDEMPOTENCY_MISMATCH');
  });

  test('concurrent identical requests create exactly one payment; concurrent different payments never over-pay an invoice', async () => {
    const { fin1, student, fee } = await setup([{ code: 'TUI', name: 'Tuition', amount: 10000 }]);
    const inv = await f.invoiceFor(fin1.token, student, fee.structure);
    const same = await Promise.all([1, 2, 3].map(() => f.api('post', '/finance/payments', fin1.token).set({ 'Idempotency-Key': 'race-key-12345' }).send({ student: student._id, amount: 4000, method: 'cash' })));
    expect(same.every((r) => [200, 201].includes(r.status))).toBe(true);
    expect(new Set(same.map((r) => r.body.data._id)).size).toBe(1);
    expect(await Payment.countDocuments({ student: student._id, idempotencyKey: 'race-key-12345' })).toBe(1);

    const dist = await Promise.all([1, 2, 3, 4].map((i) => f.api('post', '/finance/payments', fin1.token).send({ student: student._id, amount: 3000, method: 'cash', externalReference: `CASH-${i}-${Date.now()}` })));
    expect(dist.every((r) => r.status === 201)).toBe(true);
    const after = await Invoice.findById(inv._id);
    expect(after.paidAmount).toBeLessThanOrEqual(after.total);
    expect(after.paidAmount + after.balance).toBe(after.total);
    const alloc = (await PaymentAllocation.find({ invoice: inv._id, reversedAt: null })).reduce((x, y) => x + y.amount, 0);
    expect(alloc).toBe(after.paidAmount);
    const credit = (await Payment.find({ student: student._id })).reduce((x, p) => x + p.creditRemaining, 0);
    expect(credit + alloc).toBe(4000 + 4 * 3000); // every cent is either allocated or held as credit
  });

  test('verification needs a different person; verified payments can be reversed with a reason, restoring invoices; reversal is audited and final', async () => {
    const { fin1, fin2, student, fee } = await setup([{ code: 'TUI', name: 'Tuition', amount: 20000 }]);
    const inv = await f.invoiceFor(fin1.token, student, fee.structure);
    const p = await f.pay(fin1, null, student, 20000);
    const self = await f.api('post', `/finance/payments/${p._id}/verify`, fin1.token);
    expect(self.status).toBe(403);
    expect(self.body.error.code).toBe('SEPARATION_OF_DUTIES');
    expect((await f.api('post', `/finance/payments/${p._id}/verify`, fin2.token)).body.data.status).toBe('verified');
    expect((await f.api('post', `/finance/payments/${p._id}/verify`, fin2.token)).status).toBe(409);

    expect((await f.api('post', `/finance/payments/${p._id}/reverse`, fin1.token).send({ reason: 'oops' })).status).toBe(400);
    expect((await f.api('post', `/finance/payments/${p._id}/reverse`, fin1.token).send({ reason: 'Cheque bounced at the bank' })).body.data.status).toBe('reversed');
    const restored = (await f.api('get', `/finance/invoices/${inv._id}`, fin1.token)).body.data;
    expect([restored.status, restored.balance, restored.paidAmount]).toEqual(['issued', 20000, 0]);
    expect((await f.api('post', `/finance/payments/${p._id}/reverse`, fin1.token).send({ reason: 'Cheque bounced at the bank' })).status).toBe(409);
    const entry = await AuditLog.findOne({ action: 'finance.payment.reverse', entityId: String(p._id) });
    expect(entry.reason).toMatch(/Cheque bounced/);
    expect(await Payment.countDocuments({ _id: p._id })).toBe(1); // never deleted
  });

  test('finance operations are restricted: only the right roles can record, verify, reverse or manage fees', async () => {
    const { fin1, student, fee } = await setup();
    await f.invoiceFor(fin1.token, student, fee.structure);
    const body = { student: student._id, amount: 1000, method: 'cash' };
    for (const role of ['lecturer', 'registrar', 'examination_officer', 'student_affairs_officer']) {
      const u = await f.actor(role);
      expect((await f.api('post', '/finance/payments', u.token).send(body)).status).toBe(403);
      expect((await f.api('get', '/finance/invoices', u.token)).status).toBe(403);
      expect((await f.api('post', '/finance/categories', u.token).send({ code: 'ZZ', name: 'Zed' })).status).toBe(403);
    }
    const p = await f.pay(fin1, null, student, 1000);
    expect((await f.api('post', `/finance/payments/${p._id}/reverse`, (await f.actor('university_management')).token).send({ reason: 'Not allowed to do this' })).status).toBe(403);
    expect((await f.api('post', `/finance/payments/${p._id}/verify`, (await f.actor('registrar')).token)).status).toBe(403);
    expect((await f.api('get', '/finance/invoices')).status).toBe(401);
  });

  test('receipt PDF, student portal statement (own data only), and dashboard totals', async () => {
    const { admin, fin1, fin2, student, fee } = await setup([{ code: 'TUI', name: 'Tuition', amount: 50000 }]);
    const other = await f.activeStudent(admin.token);
    await f.invoiceFor(fin1.token, student, fee.structure);
    await f.invoiceFor(fin1.token, other, fee.structure);
    const p = await f.pay(fin1, fin2, student, 30000);
    const pdf = await request(app).get(`/api/v1/finance/payments/${p._id}/receipt`).set('Authorization', `Bearer ${fin1.token}`).buffer().parse((res, cb) => { const d = []; res.on('data', (c) => d.push(c)); res.on('end', () => cb(null, Buffer.concat(d))); });
    expect(pdf.status).toBe(200);
    expect(pdf.body.slice(0, 5).toString()).toBe('%PDF-');

    const portal = await f.portalToken(admin, student);
    const mine = await f.api('get', '/portal/finance', portal);
    expect(mine.body.data.totals).toMatchObject({ gross: 50000, paid: 30000, balance: 20000 });
    expect(mine.body.data.invoices).toHaveLength(1);
    expect((await f.api('get', `/portal/payments/${p._id}/receipt`, portal)).status).toBe(200);
    const otherPay = await f.pay(fin1, null, other, 1000);
    expect((await f.api('get', `/portal/payments/${otherPay._id}/receipt`, portal)).status).toBe(404);
    expect((await f.api('get', `/students/${other._id}/statement`, portal)).status).toBe(403);

    const dash = (await f.api('get', '/finance/dashboard', fin1.token)).body.data;
    expect(dash.totalPaid).toBeGreaterThanOrEqual(31000);
    expect(dash.totalOutstanding).toBeGreaterThan(0);
    expect(dash.unverifiedPayments).toBeGreaterThanOrEqual(1);
    expect(dash.paymentRate).toBeGreaterThan(0);
  });
});
