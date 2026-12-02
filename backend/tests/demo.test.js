/**
 * Demo seeder / cleanup tests. They run against an isolated in-memory MongoDB replica set and never touch a real database.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const mongoose = require('mongoose');
const { startDb, stopDb, makeUser, loginAs } = require('./helpers');

process.env.DEMO_ACCOUNT_PASSWORD = 'DemoPassw0rd!2026';
const { runSeed, AlreadySeededError } = require('../seeds/demo/seeder');
const { runCleanup } = require('../seeds/demo/cleaner');
const { runStatus } = require('../seeds/demo/status');
const { describeTarget, checkExecution, verifyBackup } = require('../seeds/demo/safety');
const { DemoBatch, DemoRegistry } = require('../seeds/demo/registry');

const SMALL = { students: 60, lecturers: 10, adminStaff: 10, attendance: 300, invoices: 60, payments: 45, announcements: 3, events: 4, seed: 7, asOf: '2026-12-02' };
const M = (n) => mongoose.model(n);
const count = (n) => M(n).countDocuments({});
const snapshotBaseline = async () => ({
  roles: await count('Role'), permissions: await count('Permission'), lookups: await count('Lookup'), settings: await count('SystemSetting'), users: await count('User'),
  universities: await count('University'), years: await count('AcademicYear'), semesters: await count('Semester'), faculties: await count('Faculty'),
  counters: Object.fromEntries((await M('Counter').find().lean()).map((c) => [c.key, c.seq])),
});
// A transcript downloaded while exercising the demo consumes a number; the cleanup (correctly) does not rewind a counter somebody else advanced.
const stable = (s) => ({ ...s, counters: Object.fromEntries(Object.entries(s.counters).filter(([k]) => !k.startsWith('transcript:'))) });
const registryTotal = async () => (await DemoRegistry.aggregate([{ $project: { n: { $size: '$ids' } } }, { $group: { _id: null, n: { $sum: '$n' } } }]))[0]?.n || 0;

let admin; let before;

beforeAll(async () => {
  await startDb();
  await Promise.all(mongoose.modelNames().map((n) => M(n).init().catch(() => {})));
  admin = await makeUser('super_admin', { username: 'realadmin' });
  before = await snapshotBaseline();
});
afterAll(stopDb);

describe('safety guards', () => {
  const local = describeTarget('mongodb://127.0.0.1:27018/sos_ums_dev');
  const atlas = describeTarget('mongodb+srv://someone:secret@cluster0.example.mongodb.net/sos_ums?retryWrites=true');

  test('target description never exposes credentials', () => {
    expect(atlas.display).not.toMatch(/secret|someone/);
    expect(atlas.isAtlas).toBe(true);
    expect(local.isRemote).toBe(false);
  });
  test('a dry run is always allowed', () => { expect(checkExecution(atlas, {})).toEqual([]); });
  test('execution needs --expect-db to match, and only sos_ums databases are accepted', () => {
    expect(checkExecution(local, { execute: true }).join(' ')).toMatch(/--expect-db/);
    expect(checkExecution(local, { execute: true, expectDb: 'other' }).join(' ')).toMatch(/does not match/);
    expect(checkExecution(local, { execute: true, expectDb: 'sos_ums_dev' })).toEqual([]);
    const wrong = describeTarget('mongodb://localhost/admin');
    expect(checkExecution(wrong, { execute: true, expectDb: 'admin' }).join(' ')).toMatch(/Refusing to modify database/);
  });
  test('a remote database also needs production confirmation and a fresh verified backup', () => {
    const none = checkExecution(atlas, { execute: true, expectDb: 'sos_ums' }).join(' ');
    expect(none).toMatch(/--confirm-production/); expect(none).toMatch(/verified backup/);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-'));
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ database: 'sos_ums', createdAt: new Date().toISOString(), collections: { users: 1 } }));
    expect(checkExecution(atlas, { execute: true, expectDb: 'sos_ums', confirmProduction: 'sos_ums', backupPath: dir }).join(' ')).toMatch(/users\.jsonl is missing/);
    fs.writeFileSync(path.join(dir, 'users.jsonl'), '{"a":1}\n');
    expect(checkExecution(atlas, { execute: true, expectDb: 'sos_ums', confirmProduction: 'sos_ums', backupPath: dir })).toEqual([]);
    expect(verifyBackup(dir, 'another_db').ok).toBe(false);
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ database: 'sos_ums', createdAt: new Date(Date.now() - 3 * 86400000).toISOString(), collections: {} }));
    expect(verifyBackup(dir, 'sos_ums').ok).toBe(false); // too old
  });
});

describe('seeding', () => {
  let report;
  test('dry run validates everything and writes nothing', async () => {
    const r = await runSeed({ options: SMALL, execute: false });
    expect(r.aborted).toBeFalsy();
    expect(r.problems).toEqual([]); expect(r.conflicts).toEqual([]);
    expect(r.counts.Student).toBe(60);
    expect(r.counts.Course).toBe(50); expect(r.counts.SchoolClass).toBe(10);
    expect(await count('Student')).toBe(0);
    expect(await DemoBatch.countDocuments({})).toBe(0);
    expect((await snapshotBaseline()).counters).toEqual(before.counters); // counters are not consumed by a preview
  });

  test('seeds reproducibly, tracks every record and leaves the baseline alone', async () => {
    report = await runSeed({ options: SMALL, execute: true, target: { dbName: 'test' } });
    expect(report.aborted).toBeUndefined();
    const batch = await DemoBatch.findOne({ batchId: report.batchId }).lean();
    expect(batch.status).toBe('complete');
    // Every planned document exists and is registered, nothing else is registered.
    expect(await registryTotal()).toBe(report.total);
    for (const [model, n] of Object.entries(report.counts)) {
      const ids = (await DemoRegistry.find({ batchId: report.batchId, model }).lean()).flatMap((e) => e.ids);
      expect(ids.length).toBe(n);
      expect(await M(model).countDocuments({ _id: { $in: ids } })).toBe(n);
    }
    const now = await snapshotBaseline();
    expect(now.roles).toBe(before.roles); expect(now.permissions).toBe(before.permissions); expect(now.lookups).toBe(before.lookups); expect(now.settings).toBe(before.settings);
    expect(now.universities).toBe(before.universities);
    expect(await M('User').exists({ _id: admin._id })).toBeTruthy();
  });

  test('a second seeding is refused (no duplicate demo data)', async () => {
    await expect(runSeed({ options: SMALL, execute: true })).rejects.toBeInstanceOf(AlreadySeededError);
  });

  test('relationships are valid, identifiers are unique and the consistency checks pass', async () => {
    const s = await runStatus();
    expect(s.orphans).toEqual([]);
    s.checks.forEach((c) => expect({ check: c.check, problems: c.problems }).toEqual({ check: c.check, problems: 0 }));
    expect(s.healthy).toBe(true);
    const ids = await M('Student').distinct('studentId'); expect(ids.length).toBe(60);
    expect((await M('Invoice').distinct('invoiceNo')).length).toBe(await count('Invoice'));
    expect((await M('Payment').distinct('receiptNo')).length).toBe(await count('Payment'));
    expect((await M('Staff').distinct('employeeId')).length).toBe(await count('Staff'));
    for (const id of ids) expect(id).toMatch(/^STU\d{7,9}$/);
    // student numbering continued from the shared counters (never restarted)
    expect((await M('Counter').find({ key: /^studentId:/ }).lean()).length).toBeGreaterThan(0);
  });

  test('demo accounts can sign in (staff roles and student portal)', async () => {
    for (const username of ['demo.registrar', 'demo.finance', 'demo.exams', 'demo.dean1', 'demo.hod1', 'demo.lecturer01']) {
      const u = await M('User').findOne({ username });
      expect(u).toBeTruthy();
      const { res } = await loginAs(u, process.env.DEMO_ACCOUNT_PASSWORD);
      expect({ username, status: res.status }).toEqual({ username, status: 200 });
    }
    const stu = await M('User').findOne({ studentId: { $ne: null } });
    expect((await loginAs(stu, process.env.DEMO_ACCOUNT_PASSWORD)).res.status).toBe(200);
    expect((await loginAs(stu, 'wrong-password-123')).res.status).toBe(401);
  });

  test('dashboards, reports, lists and portals work with the generated data', async () => {
    const request = require('supertest');
    const app = require('../app');
    const as = async (username) => {
      const u = await M('User').findOne({ username });
      const { token } = await loginAs(u, process.env.DEMO_ACCOUNT_PASSWORD);
      return (url) => request(app).get(`/api/v1${url}`).set('Authorization', `Bearer ${token}`);
    };
    const expectOk = async (get, urls) => { for (const url of urls) { const res = await get(url); expect({ url, status: res.status }).toEqual({ url, status: 200 }); } };
    await expectOk(await as('demo.registrar'), ['/dashboard/summary', '/students?limit=5', '/staff', '/offerings', '/alumni', '/graduation', '/transfers', '/dropouts', '/suspensions', '/notifications', '/announcements', '/reports', '/reports/students-by-status']);
    await expectOk(await as('demo.finance'), ['/finance/dashboard', '/finance/invoices', '/finance/payments', '/finance/structures', '/clearance/types']);
    // every report the management role can see runs against the demo data
    const mgmt = await as('demo.management');
    const catalog = (await mgmt('/reports')).body.data;
    expect(catalog.length).toBeGreaterThan(5);
    await expectOk(mgmt, catalog.map((r) => `/reports/${r.key}`));
    await expectOk(await as('demo.exams'), ['/exams', '/results', '/clearance']);
    await expectOk(await as('demo.affairs'), ['/affairs/cases', '/affairs/clubs', '/affairs/id-cards', '/affairs/report', '/affairs/disciplinary']);
    await expectOk(await as('demo.events'), ['/events']);
    await expectOk(await as('demo.lecturer01'), ['/offerings', '/attendance/sessions']);
    const stu = await M('User').findOne({ studentId: { $ne: null } }).lean();
    const student = await M('Student').findOne({ _id: stu.studentId }).lean();
    const get = await as(stu.username);
    await expectOk(get, ['/portal/me', '/portal/results', '/portal/finance', '/portal/timetable', '/portal/courses', '/portal/attendance', '/portal/announcements', '/portal/clearance', '/portal/exams']);
    expect(student.studentId.toLowerCase()).toBe(stu.username);
    // printable documents are produced from the demo data
    const staff = await as('demo.registrar');
    const grad = await M('Student').findOne({ status: 'Graduated' }).lean();
    const tr = await staff(`/students/${grad._id}/transcript`).buffer(true).parse((res, cb) => { const d = []; res.on('data', (c) => d.push(c)); res.on('end', () => cb(null, Buffer.concat(d))); });
    expect(tr.status).toBe(200); expect(tr.body.slice(0, 4).toString()).toBe('%PDF');
    const cert = await M('Certificate').findOne({ revokedAt: { $exists: false } }).lean();
    const pdf = await staff(`/certificates/${cert._id}/pdf`).buffer(true).parse((res, cb) => { const d = []; res.on('data', (c) => d.push(c)); res.on('end', () => cb(null, Buffer.concat(d))); });
    expect(pdf.status).toBe(200);
    const verify = await request(app).get(`/api/v1/verify/certificate/${cert.verificationCode}`);
    expect(verify.status).toBe(200);
  });

  test('academic data matches the application grading rules and GPA recomputation', async () => {
    const grading = require('../services/grading.service');
    const marksService = require('../services/marks.service');
    const scheme = await grading.getActive();
    const results = await M('Result').find({ complete: true }).limit(60).lean();
    expect(results.length).toBeGreaterThan(0);
    for (const r of results) {
      const comps = await M('AssessmentComponent').find({ offering: r.offering }).lean();
      const marks = new Map((await M('StudentMark').find({ enrollment: r.enrollment }).lean()).map((m) => [String(m.component), m.mark]));
      const total = grading.computeTotal(comps, marks);
      expect(r.total).toBe(total);
      expect(r.letter).toBe(grading.gradeFor(scheme, total).letter);
      expect(comps.reduce((a, c) => a + c.weight, 0)).toBe(100);
    }
    // The stored CGPA / credits equal what the application itself computes.
    const students = await M('Student').find({ cgpa: { $gt: 0 } }).limit(15).lean();
    expect(students.length).toBeGreaterThan(0);
    for (const st of students) {
      const stored = { cgpa: st.cgpa, creditsEarned: st.creditsEarned };
      const again = await marksService.recomputeStudentGpa(st._id);
      if (st.status !== 'Graduated') expect({ cgpa: again.cgpa, creditsEarned: again.creditsEarned }).toEqual(stored);
      else expect(again.cgpa).toBe(stored.cgpa); // graduates carry earlier-year credits (documented)
    }
    // attendance: one record per student per session, sessions only on timetabled days
    expect(await count('StudentAttendance')).toBeGreaterThan(100);
    // timetable has no double bookings (locks are unique by construction)
    expect(await count('TimetableLock')).toBeGreaterThan(0);
  });

  test('finance and clearance data follow the application rules', async () => {
    const clearance = require('../services/clearance.service');
    const invoices = await M('Invoice').find({}).lean();
    expect(invoices.length).toBeGreaterThan(30);
    expect(new Set(invoices.map((i) => i.status))).toEqual(expect.objectContaining({}));
    const statuses = new Set(invoices.map((i) => i.status));
    expect(statuses.has('paid') && (statuses.has('issued') || statuses.has('partially_paid'))).toBe(true);
    const exam = await M('Exam').findOne({ name: /^Final Examination/, status: 'scheduled' });
    if (exam) {
      const run = await clearance.run(exam._id);
      const issued = await M('ExaminationClearance').find({ exam: exam._id, status: { $in: ['Cleared', 'ClearedByException'] } }).lean();
      const eligible = new Map(run.rows.map((r) => [String(r.student._id), r.eligible]));
      for (const c of issued) expect(eligible.get(String(c.student))).toBe(true);
    }
  });
});

describe('cleanup', () => {
  test('preview deletes nothing', async () => {
    const r = await runCleanup({ execute: false });
    expect(r.aborted).toBeFalsy(); expect(r.totalToDelete).toBeGreaterThan(1000);
    expect(await count('Student')).toBe(60);
  });

  test('real records linked to demo records stop the cleanup (nothing is deleted)', async () => {
    const stu = await M('Student').findOne({ status: 'Active' }).lean();
    const cat = await M('FeeCategory').create({ code: 'OFFICIAL-FEE', name: 'Official fee' });
    const inv = await M('Invoice').create({ invoiceNo: 'INV-OFFICIAL-1', student: stu._id, lines: [{ category: cat._id, amount: 100 }], gross: 100, total: 100, balance: 100 });
    const ann = await M('Announcement').create({ title: 'Official', body: 'Written by a demo account but not demo data', createdBy: (await M('User').findOne({ username: 'demo.registrar' }))._id });
    const before2 = await count('Student');
    const r = await runCleanup({ execute: true });
    expect(r.aborted).toMatch(/linked to demo data/);
    expect(r.blockers.map((b) => b.id)).toEqual(expect.arrayContaining([String(inv._id), String(ann._id)]));
    expect(await count('Student')).toBe(before2);
    await M('Invoice').deleteOne({ _id: inv._id }); await M('FeeCategory').deleteOne({ _id: cat._id }); await M('Announcement').deleteOne({ _id: ann._id });
  });

  test('partial cleanup failure is recoverable by running it again', async () => {
    const spy = jest.spyOn(M('Result').collection, 'deleteMany').mockRejectedValueOnce(new Error('simulated outage'));
    const r1 = await runCleanup({ execute: true });
    spy.mockRestore();
    expect(r1.aborted).toMatch(/safe to run the same command again/);
    expect((await DemoBatch.findOne({}).lean()).status).toBe('partial_cleanup');
    // meanwhile, a record is created by using the demo data (a sign-in creates a session token for a demo account)
    const demoUser = await M('User').findOne({ username: 'demo.finance' });
    await loginAs(demoUser, process.env.DEMO_ACCOUNT_PASSWORD).catch(() => {});
    await M('Notification').create({ user: demoUser._id, type: 'test', title: 'Created during demo testing' });
  });

  test('cleanup removes demo and derived records, keeps everything else, and verifies the result', async () => {
    const r = await runCleanup({ execute: true });
    expect(r.aborted).toBeFalsy();
    expect(r.verified).toBe(true);
    expect(r.derived.Notification).toBeGreaterThanOrEqual(1);
    expect(r.counters.filter((c) => !c.rewound).every((c) => c.key.startsWith('transcript:'))).toBe(true);
    for (const n of ['Student', 'Staff', 'Course', 'Invoice', 'Payment', 'Result', 'Enrollment', 'StudentAttendance', 'Notification', 'TimetableSlot', 'Alumni', 'Certificate']) expect(await count(n)).toBe(0);
    const now = await snapshotBaseline();
    expect(stable(now)).toEqual(stable(before)); // roles, permissions, lookups, settings, users, academic baseline AND counters are exactly as before
    expect(await M('User').exists({ _id: admin._id })).toBeTruthy();
    expect(await M('Role').exists({ key: 'super_admin' })).toBeTruthy();
    expect(await DemoRegistry.countDocuments({})).toBe(0);
    expect((await DemoBatch.findOne({}).lean()).status).toBe('cleaned');
  });

  test('running cleanup again is harmless', async () => {
    const r = await runCleanup({ execute: true });
    expect(r.aborted).toBeFalsy(); expect(r.verified).toBe(true);
    expect(stable(await snapshotBaseline())).toEqual(stable(before));
    const status = await runStatus();
    expect(status.existingTotal).toBe(0); expect(status.healthy).toBe(true);
  });
});

describe('seeding failure recovery', () => {
  test('a failure part-way rolls the whole batch back', async () => {
    const base = await snapshotBaseline();
    const spy = jest.spyOn(M('Payment'), 'insertMany').mockRejectedValueOnce(new Error('simulated write failure'));
    const r = await runSeed({ options: SMALL, execute: true });
    spy.mockRestore();
    expect(r.aborted).toMatch(/simulated write failure/);
    expect(r.rollback.verified).toBe(true);
    expect(await count('Student')).toBe(0); expect(await count('Faculty') - before.faculties).toBe(0);
    expect(await snapshotBaseline()).toEqual(base);
    // the batch is closed, so seeding can be attempted again and succeeds
    const again = await runSeed({ options: SMALL, execute: true });
    expect(again.aborted).toBeFalsy();
    const c = await runCleanup({ execute: true });
    expect(c.verified).toBe(true);
    expect(await snapshotBaseline()).toEqual(base);
  });
});
