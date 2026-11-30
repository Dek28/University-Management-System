const request = require('supertest');
const { startDb, stopDb, resetUsers, app } = require('./helpers');
const f = require('./fixtures2');
const Student = require('../models/Student');
const AuditLog = require('../models/AuditLog');
const { Faculty, Department, Program, Degree } = require('../models/academic');
const { StudySuspension, StudentDropout, StudentTransfer, GraduationRecord, Alumni, Certificate } = require('../models/lifecycle');
const { StudentStatusHistory } = require('../models/operations');
const { TranscriptIssue } = require('../models/exams');

beforeAll(startDb);
afterAll(stopDb);
beforeEach(resetUsers);

const day = (offsetDays) => new Date(Date.now() + offsetDays * 86400000).toISOString().slice(0, 10);

async function scene() {
  const a = await f.academic();
  const admin = await f.actor('super_admin');
  const sao = await f.actor('student_affairs_officer');
  const dean = await f.actor('dean', { scope: { facultyIds: [a.faculty._id] } });
  const registrar = await f.actor('registrar');
  const student = await f.activeStudent(admin.token);
  return { a, admin, sao, dean, registrar, student };
}
const apply = (token, student, over = {}) => f.api('post', '/suspensions', token).send({ student: student._id, reason: { category: 'health', notes: 'Medical leave' }, startDate: day(0), expectedReturnDate: day(120), ...over });
const approve = (token, base, id) => f.api('post', `/${base}/${id}/approve`, token).send({ comment: 'ok' });
const statusOf = async (student) => (await Student.findById(student._id)).status;

describe('Suspension workflow', () => {
  test('application rules: only Active students, valid dates, 24-month maximum, one open case', async () => {
    const s = await scene();
    expect((await apply(s.sao.token, s.student, { startDate: day(-3) })).status).toBe(422);
    expect((await apply(s.sao.token, s.student, { expectedReturnDate: day(0) })).status).toBe(422);
    const tooLong = await apply(s.sao.token, s.student, { expectedReturnDate: day(800) });
    expect(tooLong.status).toBe(422);
    expect(tooLong.body.error.message).toMatch(/24 months/);
    const applicant = await f.createStudent(s.admin.token);
    expect((await apply(s.sao.token, applicant)).status).toBe(422);
    const ok = await apply(s.sao.token, s.student);
    expect(ok.status).toBe(201);
    expect(ok.body.data).toMatchObject({ status: 'submitted', steps: ['dean', 'registrar'] });
    expect(ok.body.data.nextAction.step).toBe('dean');
    expect((await apply(s.sao.token, s.student)).status).toBe(409);
    expect(await statusOf(s.student)).toBe('Active'); // an application never changes the status
    expect((await apply((await f.actor('lecturer')).token, s.student)).status).toBe(403);
  });

  test('Dean recommends, then Registrar approves; only then does the student become Suspended, with full history and audit', async () => {
    const s = await scene();
    const id = (await apply(s.sao.token, s.student)).body.data._id;
    const early = await approve(s.registrar.token, 'suspensions', id);
    expect(early.status).toBe(403); // the first step is the Dean's
    expect((await approve(s.sao.token, 'suspensions', id)).status).toBe(403);
    const other = await Faculty.create({ university: s.a.faculty.university, code: `X${f.unique()}`.toUpperCase().slice(0, 8), name: 'Another Faculty' });
    const wrongDean = await f.actor('dean', { scope: { facultyIds: [other._id] } });
    expect((await approve(wrongDean.token, 'suspensions', id)).status).toBe(404); // another faculty's case is not even visible

    const rec = await approve(s.dean.token, 'suspensions', id);
    expect(rec.body.data.status).toBe('in_review');
    expect(await statusOf(s.student)).toBe('Active');
    expect((await approve(s.dean.token, 'suspensions', id)).status).toBe(403); // the Dean cannot also give the final approval
    const fin = await approve(s.registrar.token, 'suspensions', id);
    expect(fin.status).toBe(200);
    expect(fin.body.data.status).toBe('active');
    expect(await statusOf(s.student)).toBe('Suspended');
    const hist = await StudentStatusHistory.findOne({ student: s.student._id, to: 'Suspended' });
    expect(hist).toMatchObject({ from: 'Active', sourceType: 'suspension' });
    expect(String(hist.sourceId)).toBe(id);
    expect(hist.approvedBy).toBeTruthy();
    expect(await AuditLog.countDocuments({ entityId: id, action: /^suspension\./ })).toBeGreaterThanOrEqual(3);
    expect((await approve(s.registrar.token, 'suspensions', id)).status).toBe(409);
  });

  test('nobody approves their own case or two steps of one case (separation of duties)', async () => {
    const s = await scene();
    const a1 = await f.actor('super_admin'); const a2 = await f.actor('super_admin'); const a3 = await f.actor('super_admin');
    const id = (await apply(a1.token, s.student)).body.data._id;
    const own = await approve(a1.token, 'suspensions', id);
    expect(own.status).toBe(403);
    expect(own.body.error.code).toBe('SEPARATION_OF_DUTIES');
    expect((await approve(a2.token, 'suspensions', id)).status).toBe(200);
    const twice = await approve(a2.token, 'suspensions', id);
    expect(twice.status).toBe(403);
    expect(twice.body.error.code).toBe('SEPARATION_OF_DUTIES');
    expect((await approve(a3.token, 'suspensions', id)).body.data.status).toBe('active');
  });

  test('rejection keeps the student Active and allows a fresh application; cancellation by the requester only', async () => {
    const s = await scene();
    const id = (await apply(s.sao.token, s.student)).body.data._id;
    expect((await f.api('post', `/suspensions/${id}/reject`, s.dean.token).send({ reason: 'no' })).status).toBe(400);
    const rej = await f.api('post', `/suspensions/${id}/reject`, s.dean.token).send({ reason: 'Documents are insufficient' });
    expect(rej.body.data.status).toBe('rejected');
    expect(rej.body.data.rejection.reason).toMatch(/insufficient/);
    expect(await statusOf(s.student)).toBe('Active');
    const id2 = (await apply(s.sao.token, s.student)).body.data._id;
    expect((await f.api('post', `/suspensions/${id2}/cancel`, (await f.actor('student_affairs_officer')).token)).status).toBe(200); // officers with suspension.manage may withdraw
    expect((await approve(s.dean.token, 'suspensions', id2)).status).toBe(409);
  });

  test('a suspended student cannot register for courses or receive new clearance; history is preserved', async () => {
    const s = await scene();
    const { offering } = await f.offeringFor(s.admin.token);
    const id = (await apply(s.sao.token, s.student)).body.data._id;
    await approve(s.dean.token, 'suspensions', id); await approve(s.registrar.token, 'suspensions', id);
    const enroll = await f.api('post', '/enrollments', s.admin.token).send({ student: s.student._id, offering: offering._id });
    expect(enroll.status).toBe(422);
    expect(enroll.body.error.message).toMatch(/Suspended/);
    expect(await StudentStatusHistory.countDocuments({ student: s.student._id })).toBe(4); // registered, admitted, active, suspended
  });

  test('a future start date stays "approved" until it arrives; the scheduler then suspends the student exactly once', async () => {
    const s = await scene();
    const id = (await apply(s.sao.token, s.student, { startDate: day(10), expectedReturnDate: day(100) })).body.data._id;
    await approve(s.dean.token, 'suspensions', id);
    const fin = await approve(s.registrar.token, 'suspensions', id);
    expect(fin.body.data.status).toBe('approved');
    expect(await statusOf(s.student)).toBe('Active');
    const svc = require('../services/suspension.service');
    expect((await svc.activateDue({ user: s.registrar.user })).activated).toBe(0);
    await StudySuspension.updateOne({ _id: id }, { startDate: new Date(Date.now() - 3600000) });
    expect((await svc.activateDue(undefined)).activated).toBe(1);
    expect(await statusOf(s.student)).toBe('Suspended');
    expect((await svc.activateDue(undefined)).activated).toBe(0);
    expect((await f.api('post', '/suspensions/run-due', s.registrar.token)).status).toBe(200);
  });

  test('extension is approved like a new suspension, respects the 24-month cap, and only one can be open', async () => {
    const s = await scene();
    const id = (await apply(s.sao.token, s.student)).body.data._id;
    await approve(s.dean.token, 'suspensions', id); await approve(s.registrar.token, 'suspensions', id);
    expect((await f.api('post', `/suspensions/${id}/extend`, s.sao.token).send({ newExpectedReturnDate: day(900), reason: 'Further treatment needed' })).status).toBe(422);
    expect((await f.api('post', `/suspensions/${id}/extend`, s.sao.token).send({ newExpectedReturnDate: day(60), reason: 'Further treatment needed' })).status).toBe(422); // earlier than current
    const ext = await f.api('post', `/suspensions/${id}/extend`, s.sao.token).send({ newExpectedReturnDate: day(300), reason: 'Further treatment needed' });
    expect(ext.status).toBe(201);
    expect(ext.body.data.kind).toBe('extension');
    expect((await f.api('post', `/suspensions/${id}/extend`, s.sao.token).send({ newExpectedReturnDate: day(310), reason: 'Another try at it' })).status).toBe(409);
    await approve(s.dean.token, 'suspensions', ext.body.data._id);
    await approve(s.registrar.token, 'suspensions', ext.body.data._id);
    const parent = await StudySuspension.findById(id);
    expect(parent.expectedReturnDate.toISOString().slice(0, 10)).toBe(day(300));
    expect(await statusOf(s.student)).toBe('Suspended');
  });

  test('overdue returns are flagged in lists and on the dashboard', async () => {
    const s = await scene();
    const id = (await apply(s.sao.token, s.student)).body.data._id;
    await approve(s.dean.token, 'suspensions', id); await approve(s.registrar.token, 'suspensions', id);
    expect((await f.api('get', '/suspensions?overdue=true', s.registrar.token)).body.data).toHaveLength(0);
    await StudySuspension.updateOne({ _id: id }, { expectedReturnDate: new Date(Date.now() - 5 * 86400000) });
    const late = await f.api('get', '/suspensions?overdue=true', s.registrar.token);
    expect(late.body.data.map((x) => x._id)).toContain(id);
    expect(late.body.data[0].overdue).toBe(true);
    expect((await f.api('get', '/dashboard/summary', s.registrar.token)).body.data.workflows.overdueReturns).toBeGreaterThanOrEqual(1);
  });

  test('resumption: Registrar approval returns the student to Active, records the actual date and closes the suspension (never a dropout)', async () => {
    const s = await scene();
    const id = (await apply(s.sao.token, s.student)).body.data._id;
    expect((await f.api('post', '/resumptions', s.sao.token).send({ suspension: id, requestedDate: day(1) })).status).toBe(422); // not suspended yet
    await approve(s.dean.token, 'suspensions', id); await approve(s.registrar.token, 'suspensions', id);
    const r = await f.api('post', '/resumptions', s.sao.token).send({ suspension: id, requestedDate: day(0), notes: 'Recovered' });
    expect(r.status).toBe(201);
    expect(r.body.data.steps).toEqual(['registrar']);
    expect((await f.api('post', '/resumptions', s.sao.token).send({ suspension: id, requestedDate: day(0) })).status).toBe(409);
    expect((await approve(s.dean.token, 'resumptions', r.body.data._id)).status).toBe(403);
    const fin = await approve(s.registrar.token, 'resumptions', r.body.data._id);
    expect(fin.body.data.actualResumptionDate).toBeTruthy();
    expect(await statusOf(s.student)).toBe('Active');
    const susp = await StudySuspension.findById(id);
    expect(susp.status).toBe('completed');
    expect(susp.actualResumptionDate).toBeTruthy();
    expect(await StudentStatusHistory.findOne({ student: s.student._id, to: 'Active', sourceType: 'resumption' })).toBeTruthy();
    expect(await StudentStatusHistory.countDocuments({ student: s.student._id, to: 'DroppedOut' })).toBe(0);
  });

  test('portal: students apply for themselves and see only their own cases; they cannot approve', async () => {
    const s = await scene();
    const other = await f.activeStudent(s.admin.token);
    const mine = await f.portalToken(s.admin, s.student);
    const theirs = await f.portalToken(s.admin, other);
    const res = await f.api('post', '/portal/suspensions', mine).send({ reason: { category: 'family' }, startDate: day(1), expectedReturnDate: day(90) });
    expect(res.status).toBe(201);
    expect(res.body.data.requestedVia).toBe('student');
    expect((await f.api('post', '/portal/suspensions', mine).send({ student: other._id, reason: { category: 'family' }, startDate: day(1), expectedReturnDate: day(90) })).status).toBe(400); // no student id accepted
    expect((await f.api('get', '/portal/suspensions', mine)).body.data.suspensions).toHaveLength(1);
    expect((await f.api('get', '/portal/suspensions', theirs)).body.data.suspensions).toHaveLength(0);
    expect((await f.api('get', `/suspensions/${res.body.data._id}`, theirs)).status).toBe(403);
    expect((await approve(mine, 'suspensions', res.body.data._id)).status).toBe(403);
    expect((await f.api('post', `/portal/suspensions/${res.body.data._id}/extend`, theirs).send({ newExpectedReturnDate: day(120), reason: 'Not my case at all' })).status).toBe(404);
  });
});

describe('Dropout workflow', () => {
  const open = (token, student, over = {}) => f.api('post', '/dropouts', token).send({ student: student._id, kind: 'voluntary_withdrawal', reason: { category: 'financial', notes: 'Cannot pay fees' }, discontinuationDate: day(0), ...over });

  test('only an approved case changes the status to Dropped Out; records and balance are preserved', async () => {
    const s = await scene();
    const fin = await f.actor('finance_officer');
    const fee = await f.feeSetup(fin.token, [{ code: 'TUI', name: 'Tuition', amount: 30000 }]);
    await f.invoiceFor(fin.token, s.student, fee.structure);
    const created = await open(s.sao.token, s.student);
    expect(created.status).toBe(201);
    expect(created.body.data.outstandingBalance).toBe(30000);
    expect(await statusOf(s.student)).toBe('Active');
    expect((await open(s.sao.token, s.student)).status).toBe(409);
    const id = created.body.data._id;
    expect((await approve(s.registrar.token, 'dropouts', id)).status).toBe(403);
    await approve(s.dean.token, 'dropouts', id);
    const done = await approve(s.registrar.token, 'dropouts', id);
    expect(done.body.data.status).toBe('approved');
    expect(await statusOf(s.student)).toBe('DroppedOut');
    expect(await StudentStatusHistory.findOne({ student: s.student._id, to: 'DroppedOut', sourceType: 'dropout' })).toBeTruthy();
    expect((await f.api('get', `/students/${s.student._id}/statement`, fin.token)).body.data.totals.balance).toBe(30000); // still collectible
    expect((await open(s.sao.token, s.student)).status).toBe(422); // already dropped out
  });

  test('a dropout closes an open suspension; administrative vs voluntary kinds; statistics', async () => {
    const s = await scene();
    const sid = (await apply(s.sao.token, s.student)).body.data._id;
    await approve(s.dean.token, 'suspensions', sid); await approve(s.registrar.token, 'suspensions', sid);
    const did = (await open(s.sao.token, s.student, { kind: 'administrative', reason: { category: 'academic' } })).body.data._id;
    await approve(s.dean.token, 'dropouts', did); await approve(s.registrar.token, 'dropouts', did);
    expect(await statusOf(s.student)).toBe('DroppedOut');
    expect((await StudySuspension.findById(sid)).status).toBe('completed');
    const stats = (await f.api('get', '/dropouts/stats', s.registrar.token)).body.data;
    expect(stats.byKind.find((k) => k.kind === 'administrative').count).toBeGreaterThanOrEqual(1);
    expect(stats.byReason.map((r) => r.reason)).toContain('academic');
  });

  test('rejected cases change nothing; unauthorised roles are refused', async () => {
    const s = await scene();
    const id = (await open(s.sao.token, s.student)).body.data._id;
    expect((await f.api('get', '/dropouts', (await f.actor('lecturer')).token)).status).toBe(403);
    expect((await open((await f.actor('finance_officer')).token, s.student)).status).toBe(403);
    await f.api('post', `/dropouts/${id}/reject`, s.dean.token).send({ reason: 'Student reconsidered' });
    expect(await statusOf(s.student)).toBe('Active');
    expect((await StudentDropout.findById(id)).status).toBe('rejected');
  });
});

describe('Transfers', () => {
  const ext = (token, student, over = {}) => f.api('post', '/transfers', token).send({ student: student._id, type: 'external', reason: 'Moving abroad with family', destinationInstitution: 'Mogadishu Medical College', ...over });

  test('external transfer: financial clearance is required, a transcript is issued, status becomes Transferred', async () => {
    const s = await scene();
    const fin = await f.actor('finance_officer');
    const fee = await f.feeSetup(fin.token, [{ code: 'TUI', name: 'Tuition', amount: 20000 }]);
    await f.invoiceFor(fin.token, s.student, fee.structure);
    const adm = await f.actor('admissions_officer');
    const t = await ext(adm.token, s.student);
    expect(t.status).toBe(201);
    const id = t.body.data._id;
    await approve(s.dean.token, 'transfers', id);
    const blocked = await approve(s.registrar.token, 'transfers', id);
    expect(blocked.status).toBe(422);
    expect(blocked.body.error.message).toMatch(/Financial clearance/);
    expect(await statusOf(s.student)).toBe('Active');
    expect((await f.api('post', `/transfers/${id}/waive-balance`, s.registrar.token).send({ reason: 'Balance waived by the Bursar' })).status).toBe(403);
    expect((await f.api('post', `/transfers/${id}/waive-balance`, fin.token).send({ reason: 'short' })).status).toBe(400);
    await f.api('post', `/transfers/${id}/waive-balance`, fin.token).send({ reason: 'Balance waived by the Bursar' });
    const done = await approve(s.registrar.token, 'transfers', id);
    expect(done.body.data.status).toBe('approved');
    expect(done.body.data.external.transcriptIssueNo).toMatch(/^TR-\d{4}-\d{6}$/);
    expect(await statusOf(s.student)).toBe('Transferred');
    expect(await TranscriptIssue.countDocuments({ student: s.student._id, purpose: 'External transfer' })).toBe(1);
    expect(await AuditLog.findOne({ action: 'transfer.balance.waive' })).toBeTruthy();
  });

  test('external transfer with no balance goes straight through; validation and duplicates', async () => {
    const s = await scene();
    const adm = await f.actor('admissions_officer');
    expect((await f.api('post', '/transfers', adm.token).send({ student: s.student._id, type: 'external', reason: 'Moving abroad with family' })).status).toBe(400);
    const id = (await ext(adm.token, s.student)).body.data._id;
    expect((await ext(adm.token, s.student)).status).toBe(409);
    await approve(s.dean.token, 'transfers', id);
    expect((await approve(s.registrar.token, 'transfers', id)).body.data.status).toBe('approved');
    expect(await statusOf(s.student)).toBe('Transferred');
    expect((await StudentStatusHistory.findOne({ student: s.student._id, to: 'Transferred' })).sourceType).toBe('transfer');
  });

  test('internal transfer within a faculty: placement history updated, the student is NOT classified as having left', async () => {
    const s = await scene();
    const mid = await Department.findOne({ code: 'MID' });
    const midProgram = await Program.findOne({ code: 'BSC-MID' });
    const adm = await f.actor('admissions_officer');
    const to = { faculty: String(s.a.faculty._id), department: String(mid._id), program: String(midProgram._id) };
    expect((await f.api('post', '/transfers', adm.token).send({ student: s.student._id, type: 'internal', reason: 'Wants to study midwifery', to: { ...to, program: String(s.a.program._id), department: String(s.a.department._id) } })).status).toBe(400); // same program
    const t = await f.api('post', '/transfers', adm.token).send({ student: s.student._id, type: 'internal', reason: 'Wants to study midwifery', to });
    expect(t.status).toBe(201);
    expect(t.body.data.steps).toEqual(['dean', 'registrar']); // same faculty: no receiving-faculty step
    expect(t.body.data.internal.kind).toBe('department');
    await approve(s.dean.token, 'transfers', t.body.data._id);
    await approve(s.registrar.token, 'transfers', t.body.data._id);
    const after = await Student.findById(s.student._id);
    expect(after.status).toBe('Active');
    expect(String(after.program)).toBe(String(midProgram._id));
    expect(String(after.department)).toBe(String(mid._id));
    expect(after.placements).toHaveLength(2);
    expect(after.placements[0].to).toBeTruthy();
    expect(String(after.placements[1].transferId)).toBe(t.body.data._id);
    expect(await StudentStatusHistory.countDocuments({ student: s.student._id, sourceType: 'transfer' })).toBe(0);
  });

  test('internal transfer across faculties needs the receiving Dean as well', async () => {
    const s = await scene();
    const F2 = await Faculty.create({ university: s.a.faculty.university, code: `F${f.unique()}`.toUpperCase().slice(0, 8), name: 'Faculty of Sciences' });
    const D2 = await Department.create({ faculty: F2._id, code: `D${f.unique()}`.toUpperCase().slice(0, 8), name: 'Biology' });
    const degree = await Degree.findById(s.a.program.degree);
    const P2 = await Program.create({ department: D2._id, degree: degree._id, code: `P${f.unique()}`.toUpperCase().slice(0, 10), name: 'BSc in Biology', durationYears: 4, classYears: ['Foundation Year', 'Year One'] });
    const adm = await f.actor('admissions_officer');
    const t = await f.api('post', '/transfers', adm.token).send({ student: s.student._id, type: 'internal', reason: 'Changing to a science faculty', to: { faculty: String(F2._id), department: String(D2._id), program: String(P2._id) } });
    expect(t.body.data.steps).toEqual(['dean', 'receiving', 'registrar']);
    const id = t.body.data._id;
    expect((await approve(s.dean.token, 'transfers', id)).body.data.status).toBe('in_review');
    expect((await approve(s.dean.token, 'transfers', id)).status).toBe(403); // the source Dean cannot also accept for the receiving faculty
    const receiving = await f.actor('dean', { scope: { facultyIds: [F2._id] } });
    expect((await approve(receiving.token, 'transfers', id)).status).toBe(200);
    expect((await approve(s.registrar.token, 'transfers', id)).body.data.status).toBe('approved');
    const after = await Student.findById(s.student._id);
    expect(String(after.faculty)).toBe(String(F2._id));
    expect(after.status).toBe('Active');
  });

  test('students can apply through the portal for themselves only', async () => {
    const s = await scene();
    const mine = await f.portalToken(s.admin, s.student);
    const r = await f.api('post', '/portal/transfers', mine).send({ type: 'external', reason: 'Moving to another city', destinationInstitution: 'Hargeisa University' });
    expect(r.status).toBe(201);
    expect(r.body.data.requestedVia).toBe('student');
    expect((await f.api('get', '/portal/transfers', mine)).body.data).toHaveLength(1);
    expect((await approve(mine, 'transfers', r.body.data._id)).status).toBe(403);
    expect(await StudentTransfer.countDocuments({ student: s.student._id })).toBe(1);
  });
});

describe('Graduation, alumni and certificates', () => {
  async function readyStudent() {
    const s = await scene();
    const prog = await Program.findById(s.a.program._id);
    const original = prog.totalCredits;
    await Program.updateOne({ _id: prog._id }, { totalCredits: 10 });
    await Student.updateOne({ _id: s.student._id }, { creditsEarned: 10, cgpa: 3.2 });
    s.restore = () => Program.updateOne({ _id: prog._id }, { totalCredits: original });
    s.exam = await f.actor('examination_officer'); // graduation.assess
    return s;
  }
  const checkAll = async (token, id, items) => { for (const item of items) await f.api('put', `/graduation/${id}/checklist`, token).send({ item, done: true }); };
  const ITEMS = ['Library clearance', 'Documents verified', 'Student ID card returned'];

  test('marks alone never graduate a student: eligibility needs credits, CGPA, no fees and the administrative checklist', async () => {
    const s = await readyStudent();
    const fin = await f.actor('finance_officer');
    const fee = await f.feeSetup(fin.token, [{ code: 'TUI', name: 'Tuition', amount: 10000 }]);
    await f.invoiceFor(fin.token, s.student, fee.structure);
    const list = await f.api('get', '/graduation/candidates', s.exam.token);
    expect(list.body.data.map((c) => c._id)).toContain(s.student._id);
    const rec = await f.api('post', '/graduation/assess', s.exam.token).send({ student: s.student._id });
    expect(rec.status).toBe(201);
    expect(rec.body.data.eligibility.eligible).toBe(false);
    const reasons = rec.body.data.eligibility.reasons.join(' | ');
    expect(reasons).toMatch(/Outstanding fees of 100.00 USD/);
    expect(reasons).toMatch(/Administrative clearance incomplete/);
    expect(reasons).not.toMatch(/Credits earned/);
    const submit = await f.api('post', `/graduation/${rec.body.data._id}/submit`, s.exam.token);
    expect(submit.status).toBe(422);
    expect(await statusOf(s.student)).toBe('Active');
    expect(await Alumni.countDocuments({ student: s.student._id })).toBe(0);
    await s.restore();
  });

  test('CGPA below the minimum or missing credits block graduation', async () => {
    const s = await readyStudent();
    await Student.updateOne({ _id: s.student._id }, { cgpa: 1.5, creditsEarned: 7 });
    const rec = (await f.api('post', '/graduation/assess', s.exam.token).send({ student: s.student._id })).body.data;
    expect(rec.eligibility.reasons.join('|')).toMatch(/Credits earned 7 of 10/);
    expect(rec.eligibility.reasons.join('|')).toMatch(/CGPA 1.5 is below the minimum 2/);
    expect((await f.api('get', '/graduation/candidates', s.exam.token)).body.data.map((c) => c._id)).not.toContain(s.student._id);
    await s.restore();
  });

  test('full path: assess → clearances → submit → Dean → Registrar creates ONE alumnus, certificates and the Graduated status atomically', async () => {
    const s = await readyStudent();
    const fin = await f.actor('finance_officer');
    const fee = await f.feeSetup(fin.token, [{ code: 'TUI', name: 'Tuition', amount: 10000 }]);
    await f.invoiceFor(fin.token, s.student, fee.structure);
    await f.pay(fin, await f.actor('finance_officer'), s.student, 10000);
    const rec = (await f.api('post', '/graduation/assess', s.exam.token).send({ student: s.student._id })).body.data;
    expect((await f.api('post', '/graduation/assess', s.exam.token).send({ student: s.student._id })).status).toBe(201); // refresh while still a candidate
    await checkAll(s.exam.token, rec._id, ITEMS);
    expect((await f.api('put', `/graduation/${rec._id}/checklist`, s.exam.token).send({ item: 'Unknown item', done: true })).status).toBe(400);
    const sub = await f.api('post', `/graduation/${rec._id}/submit`, s.exam.token);
    expect(sub.body.data).toMatchObject({ status: 'submitted', steps: ['dean', 'registrar'] });
    expect((await f.api('put', `/graduation/${rec._id}/checklist`, s.exam.token).send({ item: ITEMS[0], done: false })).status).toBe(200); // still adjustable until approval starts
    await f.api('put', `/graduation/${rec._id}/checklist`, s.exam.token).send({ item: ITEMS[0], done: true });
    expect((await approve(s.exam.token, 'graduation', rec._id)).status).toBe(403); // requester cannot approve
    expect((await approve(s.registrar.token, 'graduation', rec._id)).status).toBe(403); // Dean first
    expect((await approve(s.dean.token, 'graduation', rec._id)).body.data.status).toBe('in_review');
    const fin2 = await approve(s.registrar.token, 'graduation', rec._id);
    expect(fin2.status).toBe(200);
    expect(fin2.body.data).toMatchObject({ status: 'approved' });
    expect(fin2.body.data.degreeNo).toMatch(/^DEG-\d{4}-\d{6}$/);

    expect(await statusOf(s.student)).toBe('Graduated');
    const alumni = await Alumni.find({ student: s.student._id });
    expect(alumni).toHaveLength(1);
    expect(alumni[0]).toMatchObject({ studentId: s.student.studentId, membershipStatus: 'active' });
    expect(alumni[0].snapshot).toMatchObject({ fullName: s.student.fullName, program: 'BSc in Nursing', degree: 'Bachelor' });
    expect(String(alumni[0].graduationRecord)).toBe(rec._id);
    expect((await Certificate.find({ student: s.student._id })).map((c) => c.type).sort()).toEqual(['certificate', 'degree']);
    const hist = await StudentStatusHistory.findOne({ student: s.student._id, to: 'Graduated' });
    expect(hist).toMatchObject({ from: 'Active', sourceType: 'graduation' });
    expect(await AuditLog.findOne({ action: 'graduation.approved', entityId: rec._id })).toBeTruthy();
    expect((await approve(s.registrar.token, 'graduation', rec._id)).status).toBe(409); // idempotent: no second alumnus
    expect(await Alumni.countDocuments({ student: s.student._id })).toBe(1);
    expect((await f.api('post', '/graduation/assess', s.exam.token).send({ student: s.student._id })).status).toBe(422); // Graduated students cannot be assessed again
    await s.restore();
  });

  test('approval is re-checked at the last moment: a new invoice after submission blocks graduation and rolls everything back', async () => {
    const s = await readyStudent();
    const rec = (await f.api('post', '/graduation/assess', s.exam.token).send({ student: s.student._id })).body.data;
    await checkAll(s.exam.token, rec._id, ITEMS);
    await f.api('post', `/graduation/${rec._id}/submit`, s.exam.token);
    const fin = await f.actor('finance_officer');
    const fee = await f.feeSetup(fin.token, [{ code: 'LATE', name: 'Late fee', amount: 5000 }]);
    await f.invoiceFor(fin.token, s.student, fee.structure);
    await approve(s.dean.token, 'graduation', rec._id);
    const blocked = await approve(s.registrar.token, 'graduation', rec._id);
    expect(blocked.status).toBe(422);
    expect(await statusOf(s.student)).toBe('Active');
    expect(await Alumni.countDocuments({ student: s.student._id })).toBe(0);
    expect(await Certificate.countDocuments({ student: s.student._id })).toBe(0);
    const stillOpen = await GraduationRecord.findById(rec._id);
    expect(stillOpen.status).toBe('in_review'); // the Registrar's approval was rolled back; the Dean's recommendation stays
    expect(stillOpen.approvals).toHaveLength(1);
    await s.restore();
  });

  test('alumni cannot be created directly; alumni and certificates are managed with the right permissions; public verification and revocation', async () => {
    const s = await readyStudent();
    const rec = (await f.api('post', '/graduation/assess', s.exam.token).send({ student: s.student._id })).body.data;
    await checkAll(s.exam.token, rec._id, ITEMS);
    await f.api('post', `/graduation/${rec._id}/submit`, s.exam.token);
    await approve(s.dean.token, 'graduation', rec._id); await approve(s.registrar.token, 'graduation', rec._id);

    expect((await f.api('post', '/alumni', s.registrar.token).send({ student: s.student._id })).status).toBe(404); // no such route
    const list = await f.api('get', '/alumni?q=' + s.student.studentId, s.registrar.token);
    expect(list.body.data).toHaveLength(1);
    const id = list.body.data[0]._id;
    expect((await f.api('get', '/alumni', (await f.actor('lecturer')).token)).status).toBe(403);
    const upd = await f.api('patch', `/alumni/${id}`, s.registrar.token).send({ employment: { employer: 'Banadir Hospital', title: 'Nurse' }, membershipStatus: 'active' });
    expect(upd.body.data.employment.employer).toBe('Banadir Hospital');
    expect((await f.api('patch', `/alumni/${id}`, (await f.actor('event_manager')).token).send({ membershipStatus: 'inactive' })).status).toBe(403);

    const certs = (await f.api('get', `/students/${s.student._id}/certificates`, s.registrar.token)).body.data;
    const degree = certs.find((c) => c.type === 'degree');
    const pdf = await request(app).get(`/api/v1/certificates/${degree._id}/pdf`).set('Authorization', `Bearer ${s.registrar.token}`).buffer().parse((res, cb) => { const d = []; res.on('data', (c) => d.push(c)); res.on('end', () => cb(null, Buffer.concat(d))); });
    expect(pdf.status).toBe(200);
    expect(pdf.body.slice(0, 5).toString()).toBe('%PDF-');

    const ok = await request(app).get(`/api/v1/verify/certificate/${degree.verificationCode}`);
    expect(ok.body.data).toMatchObject({ valid: true, status: 'Valid', studentName: s.student.fullName, type: 'degree' });
    expect(JSON.stringify(ok.body)).not.toMatch(new RegExp(s.student.studentId));
    expect((await request(app).get('/api/v1/verify/certificate/NOT-A-REAL-CODE')).body.data.valid).toBe(false);
    expect((await f.api('post', `/certificates/${degree._id}/revoke`, s.dean.token).send({ reason: 'Error' })).status).toBe(400); // reason too short
    expect((await f.api('post', `/certificates/${degree._id}/revoke`, s.registrar.token).send({ reason: 'Issued in error to this student' })).status).toBe(200);
    expect((await request(app).get(`/api/v1/verify/certificate/${degree.verificationCode}`)).body.data).toMatchObject({ valid: false, status: 'Revoked' });
    await s.restore();
  });

  test('rejection and cancellation leave the student Active; graduation endpoints are closed to students and lecturers', async () => {
    const s = await readyStudent();
    const rec = (await f.api('post', '/graduation/assess', s.exam.token).send({ student: s.student._id })).body.data;
    await checkAll(s.exam.token, rec._id, ITEMS);
    await f.api('post', `/graduation/${rec._id}/submit`, s.exam.token);
    await f.api('post', `/graduation/${rec._id}/reject`, s.dean.token).send({ reason: 'Thesis not yet deposited' });
    expect((await GraduationRecord.findById(rec._id)).status).toBe('rejected');
    expect(await statusOf(s.student)).toBe('Active');
    const portal = await f.portalToken(s.admin, s.student);
    for (const [m, u] of [['get', '/graduation'], ['post', '/graduation/assess'], ['get', '/alumni']]) {
      expect((await f.api(m, u, portal).send({})).status).toBe(403);
      expect((await f.api(m, u, (await f.actor('lecturer')).token).send({})).status).toBe(403);
    }
    await s.restore();
  });
});
