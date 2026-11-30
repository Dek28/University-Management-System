const request = require('supertest');
const { startDb, stopDb, resetUsers, app } = require('./helpers');
const f = require('./fixtures2');
const { ExaminationClearance, ClearancePolicy, ClearanceApproval, Invoice } = require('../models/finance');
const AuditLog = require('../models/AuditLog');

beforeAll(startDb);
afterAll(stopDb);
beforeEach(resetUsers);

/** Exam with one course and `n` registered Active students; each student is invoiced `amount` cents. */
async function scene({ n = 1, amount = 50000 } = {}) {
  const admin = await f.actor('super_admin');
  const fin1 = await f.actor('finance_officer');
  const fin2 = await f.actor('finance_officer');
  const exOfficer = await f.actor('examination_officer');
  const ctx = await f.courseWithStudents(admin, n);
  const fee = await f.feeSetup(fin1.token, [{ code: 'TUI', name: 'Tuition', amount }]);
  for (const s of ctx.students) await f.invoiceFor(fin1.token, s, fee.structure);
  const { exam, examCourse } = await f.examSetup(exOfficer.token, ctx.offering);
  return { admin, fin1, fin2, exOfficer, ctx, fee, exam, examCourse, students: ctx.students };
}
const approve = (token, exam, students) => f.api('post', '/clearance/approve', token).send({ exam: exam._id, students: students.map((s) => s._id) });
const setPolicy = async (token, code, body) => {
  const policies = (await f.api('get', '/clearance/policies', token)).body.data;
  const p = policies.find((x) => x.clearanceType.code === code);
  return f.api('patch', `/clearance/policies/${p._id}`, token).send(body);
};

describe('Clearance policy and evaluation', () => {
  test('seeded policy is 100% for every exam type; evaluation lists registered students with their payment status', async () => {
    const s = await scene({ n: 2 });
    const policies = (await f.api('get', '/clearance/policies', s.fin1.token)).body.data;
    expect(policies.map((p) => [p.clearanceType.code, p.requiredPercent]).sort()).toEqual([['final', 100], ['midterm', 100], ['practical', 100]]);
    await f.pay(s.fin1, s.fin2, s.students[0], 50000);
    const run = await f.api('post', '/clearance/runs', s.exOfficer.token).send({ exam: s.exam._id });
    expect(run.status).toBe(200);
    expect(run.body.data.summary).toMatchObject({ registered: 2, eligible: 1, cleared: 0 });
    const rows = Object.fromEntries(run.body.data.rows.map((r) => [r.student.studentId, r]));
    expect(rows[s.students[0].studentId].evaluation).toMatchObject({ paidPercent: 100, grossDue: 50000, outstanding: 0 });
    expect(rows[s.students[1].studentId]).toMatchObject({ eligible: false });
    expect(rows[s.students[1].studentId].evaluation.reasons[0]).toMatch(/Paid 0% but 100% is required/);
  });

  test('a clearance is never assumed to need 100%: the policy is editable, audited and applies at once; only authorised roles change it', async () => {
    const s = await scene();
    await f.pay(s.fin1, s.fin2, s.students[0], 25000); // 50%
    expect((await approve(s.fin1.token, s.exam, s.students)).body.data.results[0].code).toBe('NOT_ELIGIBLE');
    expect((await setPolicy(s.exOfficer.token, 'final', { requiredPercent: 50 })).status).toBe(403);
    expect((await setPolicy(s.fin1.token, 'final', { requiredPercent: 150 })).status).toBe(400);
    const upd = await setPolicy(s.fin1.token, 'final', { requiredPercent: 50 });
    expect(upd.body.data).toMatchObject({ requiredPercent: 50, version: 2 });
    expect((await approve(s.fin1.token, s.exam, s.students)).body.data.results[0].result).toBe('cleared');
    const audit = await AuditLog.findOne({ action: 'clearance.policy.update' });
    expect(audit.before.requiredPercent).toBe(100);
    expect(audit.after.requiredPercent).toBe(50);
    await setPolicy(s.fin1.token, 'final', { requiredPercent: 100 });
  });

  test('only VERIFIED payments count (policy); unverified become eligible once verified', async () => {
    const s = await scene();
    await f.pay(s.fin1, null, s.students[0], 50000); // recorded, not verified
    expect((await approve(s.fin1.token, s.exam, s.students)).body.data.results[0].code).toBe('NOT_ELIGIBLE');
    const p = (await f.api('get', `/finance/payments?student=${s.students[0]._id}`, s.fin1.token)).body.data[0];
    await f.api('post', `/finance/payments/${p._id}/verify`, s.fin2.token);
    expect((await approve(s.fin1.token, s.exam, s.students)).body.data.cleared).toBe(1);
  });

  test('scholarships count as paid (policy switch); reversed payments stop counting; later-semester invoices are not counted', async () => {
    const s = await scene({ amount: 40000 });
    const sch = (await f.api('post', '/finance/scholarships', s.fin1.token).send({ name: 'Half', type: 'percent', value: 50 })).body.data;
    // student whose invoice was already issued without scholarship: add a second student with scholarship before invoicing
    const lucky = await f.activeStudent(s.admin.token);
    await f.api('post', `/enrollments`, s.admin.token).send({ student: lucky._id, offering: s.ctx.offering._id });
    await f.api('post', '/finance/awards', s.fin1.token).send({ student: lucky._id, scholarship: sch._id });
    await f.invoiceFor(s.fin1.token, lucky, s.fee.structure); // gross 40000, credit 20000
    await f.pay(s.fin1, s.fin2, lucky, 20000);
    expect((await approve(s.fin1.token, s.exam, [lucky])).body.data.cleared).toBe(1);

    // reversal: a student who paid in full, then the payment bounces
    const p = await f.pay(s.fin1, s.fin2, s.students[0], 40000);
    await f.api('post', `/finance/payments/${p._id}/reverse`, s.fin1.token).send({ reason: 'Bank transfer failed' });
    const run = await f.api('post', '/clearance/runs', s.fin1.token).send({ exam: s.exam._id });
    expect(run.body.data.rows.find((r) => r.student._id === s.students[0]._id).eligible).toBe(false);

    // an invoice for the NEXT semester is not part of this exam's amount due
    const { Semester } = require('../models/academic');
    const sem2 = await Semester.findOne({ number: 2 });
    await f.api('post', '/finance/invoices', s.fin1.token).send({ student: lucky._id, semester: String(sem2._id), lines: [{ category: s.fee.categories[0].category, amount: 99900 }] });
    const run2 = await f.api('post', '/clearance/runs', s.fin1.token).send({ exam: s.exam._id });
    expect(run2.body.data.rows.find((r) => r.student._id === lucky._id).evaluation.grossDue).toBe(40000);
  });
});

describe('Issuing clearance cards', () => {
  test('approval issues a card with a unique EXC reference, approval record and audit entry; students with no dues are cleared', async () => {
    const s = await scene({ n: 2 });
    await f.pay(s.fin1, s.fin2, s.students[0], 50000);
    const res = await approve(s.fin1.token, s.exam, s.students);
    expect(res.body.data.cleared).toBe(1);
    const [cleared, skipped] = [res.body.data.results.find((r) => r.result === 'cleared'), res.body.data.results.find((r) => r.result === 'skipped')];
    expect(cleared.verificationNo).toMatch(/^EXC-\d{4}-\d{6}$/);
    expect(cleared.status).toBe('Cleared');
    expect(skipped.code).toBe('NOT_ELIGIBLE');
    const card = await ExaminationClearance.findOne({ verificationNo: cleared.verificationNo });
    expect(card.evaluation).toMatchObject({ paidPercent: 100, requiredPercent: 100 });
    expect((await ClearanceApproval.find({ clearance: card._id })).map((a) => a.action)).toEqual(['approve']);
    expect(await AuditLog.findOne({ action: 'clearance.approve', entityId: String(card._id) })).toBeTruthy();
    const detail = await f.api('get', `/clearance/${card._id}`, s.exOfficer.token);
    expect(detail.body.data.qrUrl).toContain(`/verify/${cleared.verificationNo}?s=`);
  });

  test('duplicate cards are impossible: repeated and concurrent approvals produce exactly one active clearance', async () => {
    const s = await scene();
    await f.pay(s.fin1, s.fin2, s.students[0], 50000);
    const results = await Promise.all([1, 2, 3].map(() => approve(s.fin1.token, s.exam, s.students)));
    const outcomes = results.flatMap((r) => r.body.data.results.map((x) => x.result));
    expect(outcomes.filter((o) => o === 'cleared')).toHaveLength(1);
    expect(await ExaminationClearance.countDocuments({ student: s.students[0]._id, exam: s.exam._id })).toBe(1);
    const again = await approve(s.fin1.token, s.exam, s.students);
    expect(again.body.data.results[0].code).toBe('ALREADY_CLEARED');
    // the database itself refuses a second active card
    await expect(ExaminationClearance.create({ student: s.students[0]._id, exam: s.exam._id, clearanceType: (await ExaminationClearance.findOne({ exam: s.exam._id })).clearanceType, status: 'Cleared', verificationNo: 'EXC-TEST-000001', issuedBy: s.fin1.user._id })).rejects.toThrow(/E11000/);
  });

  test('students who are not registered for the exam or not Active are skipped; only clearance approvers can approve', async () => {
    const s = await scene();
    const outsider = await f.activeStudent(s.admin.token);
    const r = await approve(s.fin1.token, s.exam, [outsider]);
    expect(r.body.data.results[0].code).toBe('NOT_REGISTERED');
    await f.pay(s.fin1, s.fin2, s.students[0], 50000);
    expect((await approve(s.exOfficer.token, s.exam, s.students)).status).toBe(403); // can run, cannot approve
    expect((await approve((await f.actor('registrar')).token, s.exam, s.students)).status).toBe(403);
    const lifecycle = require('../services/lifecycle.service');
    await lifecycle.changeStatus({ studentDocId: s.students[0]._id, to: 'Suspended', reason: 'Approved suspension', initiatedBy: s.admin.user });
    expect((await approve(s.fin1.token, s.exam, s.students)).body.data.results[0].code).toBe('NOT_ACTIVE');
  });

  test('financial exceptions and exemptions: documented, audited, flagged on the card; exam officers cannot grant them', async () => {
    const s = await scene({ n: 2 });
    const [a, b] = s.students;
    expect((await f.api('post', '/clearance/exceptions', s.exOfficer.token).send({ student: a._id, exam: s.exam._id, reason: 'Sponsor letter received' })).status).toBe(403);
    expect((await f.api('post', '/clearance/exceptions', s.fin1.token).send({ student: a._id, exam: s.exam._id, reason: 'short' })).status).toBe(400);
    const ex = await f.api('post', '/clearance/exceptions', s.fin1.token).send({ student: a._id, exam: s.exam._id, reason: 'Sponsor guarantee letter on file' });
    expect(ex.status).toBe(201);
    expect(ex.body.data.status).toBe('ClearedByException');
    expect(ex.body.data.exceptionReason).toMatch(/Sponsor/);
    expect((await f.api('post', '/clearance/exceptions', s.fin1.token).send({ student: a._id, exam: s.exam._id, reason: 'Second attempt at same exam' })).status).toBe(409);
    expect(await AuditLog.findOne({ action: 'clearance.exception', reason: /Sponsor/ })).toBeTruthy();

    // exemption: shown by the run and used by approve()
    expect((await f.api('post', '/finance/exemptions', s.fin1.token).send({ student: b._id, exam: s.exam._id, reason: 'Short' })).status).toBe(400);
    expect((await f.api('post', '/finance/exemptions', s.exOfficer.token).send({ student: b._id, exam: s.exam._id, reason: 'Approved by the Vice Chancellor' })).status).toBe(403);
    await f.api('post', '/finance/exemptions', s.fin1.token).send({ student: b._id, exam: s.exam._id, reason: 'Approved by the Vice Chancellor' });
    const run = await f.api('post', '/clearance/runs', s.fin1.token).send({ exam: s.exam._id });
    expect(run.body.data.rows.find((r) => r.student._id === b._id)).toMatchObject({ eligible: true, byExemption: true });
    expect((await approve(s.fin1.token, s.exam, [b])).body.data.results[0].status).toBe('ClearedByException');
  });

  test('revocation and reissue: the old card becomes invalid, history is kept, the new card supersedes it', async () => {
    const s = await scene();
    const p = await f.pay(s.fin1, s.fin2, s.students[0], 50000);
    const issued = (await approve(s.fin1.token, s.exam, s.students)).body.data.results[0];
    const card = await ExaminationClearance.findOne({ verificationNo: issued.verificationNo });
    expect((await f.api('post', `/clearance/${card._id}/reissue`, s.fin1.token)).status).toBe(409); // not revoked yet
    expect((await f.api('post', `/clearance/${card._id}/revoke`, s.fin1.token).send({ reason: 'x' })).status).toBe(400);
    expect((await f.api('post', `/clearance/${card._id}/revoke`, s.exOfficer.token).send({ reason: 'Payment was bounced' })).status).toBe(403);
    const rev = await f.api('post', `/clearance/${card._id}/revoke`, s.fin1.token).send({ reason: 'Payment was bounced' });
    expect(rev.body.data.status).toBe('Revoked');
    expect((await f.api('post', `/clearance/${card._id}/revoke`, s.fin1.token).send({ reason: 'Payment was bounced' })).status).toBe(409);

    // student no longer meets the policy -> cannot be reissued
    await f.api('post', `/finance/payments/${p._id}/reverse`, s.fin1.token).send({ reason: 'Bank transfer failed' });
    const blocked = await f.api('post', `/clearance/${card._id}/reissue`, s.fin1.token);
    expect(blocked.status).toBe(422);
    await f.pay(s.fin1, s.fin2, s.students[0], 50000);
    const re = await f.api('post', `/clearance/${card._id}/reissue`, s.fin1.token);
    expect(re.status).toBe(201);
    expect(re.body.data.verificationNo).not.toBe(issued.verificationNo);
    expect(String(re.body.data.supersedes)).toBe(String(card._id));
    expect(await ExaminationClearance.countDocuments({ student: s.students[0]._id, exam: s.exam._id })).toBe(2); // history kept
    expect((await ExaminationClearance.find({ student: s.students[0]._id, status: { $in: ['Cleared', 'ClearedByException'] } }))).toHaveLength(1);
    expect(await Invoice.countDocuments()).toBeGreaterThan(0);
  });

  test('search and filters', async () => {
    const s = await scene({ n: 2 });
    for (const st of s.students) await f.pay(s.fin1, s.fin2, st, 50000);
    await approve(s.fin1.token, s.exam, s.students);
    const all = await f.api('get', `/clearance?exam=${s.exam._id}`, s.exOfficer.token);
    expect(all.body.meta.total).toBe(2);
    const byId = await f.api('get', `/clearance?q=${s.students[0].studentId}`, s.exOfficer.token);
    expect(byId.body.data).toHaveLength(1);
    const byNo = await f.api('get', `/clearance?q=${all.body.data[0].verificationNo}`, s.exOfficer.token);
    expect(byNo.body.data).toHaveLength(1);
    expect((await f.api('get', `/clearance?exam=${s.exam._id}&status=Revoked`, s.exOfficer.token)).body.data).toHaveLength(0);
    expect((await f.api('get', '/clearance', (await f.actor('lecturer')).token)).status).toBe(403);
  });
});

describe('Cards, verification and exam admission', () => {
  const pdf = (token, url) => request(app).get(`/api/v1${url}`).set('Authorization', `Bearer ${token}`).buffer().parse((res, cb) => { const d = []; res.on('data', (c) => d.push(c)); res.on('end', () => cb(null, Buffer.concat(d))); });

  test('card PDF renders; students see only their own cards and can download them', async () => {
    const s = await scene({ n: 2 });
    for (const st of s.students) await f.pay(s.fin1, s.fin2, st, 50000);
    await approve(s.fin1.token, s.exam, s.students);
    const mine = await f.portalToken(s.admin, s.students[0]);
    const cards = await f.api('get', '/portal/clearance', mine);
    expect(cards.body.data).toHaveLength(1);
    expect(cards.body.data[0].student._id).toBe(s.students[0]._id);
    const own = await pdf(mine, `/portal/clearance/${cards.body.data[0]._id}/card.pdf`);
    expect(own.status).toBe(200);
    expect(own.body.slice(0, 5).toString()).toBe('%PDF-');
    const theirs = (await f.api('get', `/clearance?student=${s.students[1]._id}`, s.fin1.token)).body.data[0];
    expect((await f.api('get', `/portal/clearance/${theirs._id}/card.pdf`, mine)).status).toBe(404);
    expect((await f.api('get', `/clearance/${theirs._id}`, mine)).status).toBe(403);
    const staff = await pdf(s.exOfficer.token, `/clearance/${theirs._id}/card.pdf`);
    expect(staff.body.slice(0, 5).toString()).toBe('%PDF-');
  });

  test('public verification needs no login, shows minimal data, rejects forged signatures and shows revoked cards as invalid', async () => {
    const s = await scene();
    await f.pay(s.fin1, s.fin2, s.students[0], 50000);
    const no = (await approve(s.fin1.token, s.exam, s.students)).body.data.results[0].verificationNo;
    const card = await ExaminationClearance.findOne({ verificationNo: no });
    const detail = (await f.api('get', `/clearance/${card._id}`, s.fin1.token)).body.data;
    const sig = new URL(detail.qrUrl).searchParams.get('s');

    const ok = await request(app).get(`/api/v1/verify/clearance/${no}?s=${sig}`);
    expect(ok.status).toBe(200);
    expect(ok.body.data).toMatchObject({ valid: true, status: 'Cleared', verificationNo: no, studentName: s.students[0].fullName });
    expect(JSON.stringify(ok.body)).not.toMatch(new RegExp(s.students[0].studentId));
    expect(ok.body.data.phone).toBeUndefined();
    expect((await request(app).get(`/api/v1/verify/clearance/${no}`)).body.data.valid).toBe(true); // reference alone also verifies
    expect((await request(app).get(`/api/v1/verify/clearance/${no}?s=deadbeefdeadbeef`)).body.data.valid).toBe(false);
    expect((await request(app).get('/api/v1/verify/clearance/EXC-2026-999999')).body.data.valid).toBe(false);

    await f.api('post', `/clearance/${card._id}/revoke`, s.fin1.token).send({ reason: 'Issued in error to this student' });
    const revoked = await request(app).get(`/api/v1/verify/clearance/${no}?s=${sig}`);
    expect(revoked.body.data).toMatchObject({ valid: false, status: 'Revoked' });
  });

  test('exam admission is decided by the server: needs Active + registered + clearance + attendance; revoked or missing cards are refused', async () => {
    const s = await scene({ n: 2 });
    const [a, b] = s.students;
    await f.pay(s.fin1, s.fin2, a, 50000);
    const no = (await approve(s.fin1.token, s.exam, [a])).body.data.results[0].verificationNo;
    const check = (body, token = s.exOfficer.token) => f.api('post', '/exam-admission/check', token).send(body);

    const ok = await check({ verificationNo: no, examCourse: s.examCourse._id });
    expect(ok.body.data).toMatchObject({ admitted: true, reasons: [] });
    expect(ok.body.data.checks).toMatchObject({ active: true, registered: true, clearance: 'Cleared' });

    const noCard = await check({ studentId: b.studentId, examCourse: s.examCourse._id });
    expect(noCard.body.data.admitted).toBe(false);
    expect(noCard.body.data.reasons.join()).toMatch(/No valid examination clearance/);
    expect((await check({ verificationNo: 'EXC-2026-000000' })).body.data.admitted).toBe(false);
    expect((await check({ verificationNo: no, examCourse: s.examCourse._id }, (await f.actor('lecturer')).token)).status).toBe(403); // lecturer not assigned
    expect((await check({ verificationNo: no, examCourse: s.examCourse._id }, s.ctx.lectUser.token)).body.data.admitted).toBe(true); // the course's own lecturer may check

    // attendance below 75% blocks admission; an authorised override allows it
    const today = new Date().toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    for (const [day, status] of [[today, 'Absent'], [yesterday, 'Present']]) {
      const sess = (await f.api('post', '/attendance/sessions', s.ctx.lectUser.token).send({ offering: s.ctx.offering._id, date: day })).body.data;
      await f.api('put', `/attendance/sessions/${sess._id}/records`, s.ctx.lectUser.token).send({ records: [{ student: a._id, status }, { student: b._id, status }] });
    }
    const low = await check({ verificationNo: no, examCourse: s.examCourse._id });
    expect(low.body.data.admitted).toBe(false);
    expect(low.body.data.checks.attendance).toMatchObject({ percentage: 50, required: 75, ok: false });
    expect((await f.api('post', '/exam-admission/override', s.ctx.lectUser.token).send({ student: a._id, examCourse: s.examCourse._id, reason: 'Medical leave approved' })).status).toBe(403);
    expect((await f.api('post', '/exam-admission/override', s.exOfficer.token).send({ student: a._id, examCourse: s.examCourse._id, reason: 'Medical leave approved by Dean' })).status).toBe(201);
    const allowed = await check({ verificationNo: no, examCourse: s.examCourse._id });
    expect(allowed.body.data).toMatchObject({ admitted: true });
    expect(allowed.body.data.checks.attendance.overridden).toBe(true);

    // revoked card or suspended student: refused
    const card = await ExaminationClearance.findOne({ verificationNo: no });
    await f.api('post', `/clearance/${card._id}/revoke`, s.fin1.token).send({ reason: 'Fraudulent payment proof' });
    const revoked = await check({ verificationNo: no, examCourse: s.examCourse._id });
    expect(revoked.body.data.admitted).toBe(false);
    expect(revoked.body.data.reasons.join()).toMatch(/revoked/i);
    expect(await AuditLog.countDocuments({ action: 'exam.admission.check' })).toBeGreaterThanOrEqual(5);
    expect((await check({}, s.exOfficer.token)).status).toBe(400);
  });

  test('clearance and finance endpoints are closed to students and anonymous callers', async () => {
    const s = await scene();
    const portal = await f.portalToken(s.admin, s.students[0]);
    for (const [m, u] of [['get', '/clearance'], ['post', '/clearance/runs'], ['get', '/finance/invoices'], ['get', '/finance/payments'], ['post', '/exam-admission/check'], ['get', '/exams']]) {
      expect((await f.api(m, u, portal).send({})).status).toBe(403);
      expect((await f.api(m, u).send({})).status).toBe(401);
    }
    expect((await ClearancePolicy.countDocuments()) >= 3).toBe(true);
  });
});
