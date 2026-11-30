const mongoose = require('mongoose');
const ExcelJS = require('exceljs');
const { startDb, stopDb, resetUsers } = require('./helpers');
const f = require('./fixtures2');
const AuditLog = require('../models/AuditLog');
const Notification = require('../models/Notification');

beforeAll(startDb);
afterAll(stopDb);
beforeEach(resetUsers);

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const susp = (token, student) => f.api('post', '/suspensions', token).send({ student: student._id, reason: { category: 'health', notes: 'Medical leave' }, startDate: day(0), expectedReturnDate: day(60) });
const binary = (req) => req.buffer(true).parse((res, done) => { const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => done(null, Buffer.concat(c))); });

describe('Notifications', () => {
  test('next approver is told, then requester and student hear the outcome; read state is per user', async () => {
    const a = await f.academic();
    const admin = await f.actor('super_admin');
    const sao = await f.actor('student_affairs_officer');
    const dean = await f.actor('dean', { scope: { facultyIds: [a.faculty._id] } });
    const registrar = await f.actor('registrar');
    const student = await f.activeStudent(admin.token);

    const id = (await susp(sao.token, student)).body.data._id;
    const deanList = await f.api('get', '/notifications', dean.token);
    expect(deanList.status).toBe(200);
    expect(deanList.body.data.some((n) => n.type === 'workflow.pending' && /Dean recommendation/.test(n.body))).toBe(true);
    expect(deanList.body.meta.unread).toBeGreaterThan(0);
    expect((await f.api('get', '/notifications', registrar.token)).body.data.filter((n) => /Registrar approval/.test(n.body))).toHaveLength(0);

    await f.api('post', `/suspensions/${id}/approve`, dean.token).send({});
    expect((await f.api('get', '/notifications', registrar.token)).body.data.some((n) => /Registrar approval/.test(n.body))).toBe(true);

    await f.api('post', `/suspensions/${id}/approve`, registrar.token).send({});
    expect((await f.api('get', '/notifications', sao.token)).body.data.some((n) => n.type === 'workflow.approved')).toBe(true);

    const s2 = await f.activeStudent(admin.token);
    const id2 = (await susp(sao.token, s2)).body.data._id;
    await f.api('post', `/suspensions/${id2}/reject`, dean.token).send({ reason: 'Documents are incomplete' });
    expect((await f.api('get', '/notifications?unread=true', sao.token)).body.data.some((n) => n.type === 'workflow.rejected' && /incomplete/.test(n.body))).toBe(true);

    const one = deanList.body.data[0];
    expect((await f.api('post', `/notifications/${one._id}/read`, sao.token)).status).toBe(404);
    expect((await f.api('post', `/notifications/${one._id}/read`, dean.token)).body.data.readAt).toBeTruthy();
    const before = (await f.api('get', '/notifications/unread-count', dean.token)).body.data.unread;
    const all = await f.api('post', '/notifications/read-all', dean.token);
    expect(all.body.data.updated).toBe(before);
    expect((await f.api('get', '/notifications/unread-count', dean.token)).body.data.unread).toBe(0);
  });

  test('a Dean of another faculty is not notified', async () => {
    await f.academic();
    const admin = await f.actor('super_admin');
    const sao = await f.actor('student_affairs_officer');
    const otherDean = await f.actor('dean', { scope: { facultyIds: [new mongoose.Types.ObjectId()] } });
    const student = await f.activeStudent(admin.token);
    expect((await susp(sao.token, student)).status).toBe(201);
    expect(await Notification.countDocuments({ user: otherDean.user._id })).toBe(0);
  });
});

describe('Reports', () => {
  test('catalog depends on permissions; each report enforces its own permission', async () => {
    const admin = await f.actor('super_admin');
    const lecturer = await f.actor('lecturer');
    const finance = await f.actor('finance_officer');
    const full = await f.api('get', '/reports', admin.token);
    expect(full.status).toBe(200);
    expect(full.body.data.map((r) => r.key)).toEqual(expect.arrayContaining(['students-by-status', 'fees-by-faculty', 'workflow-cases']));
    expect((await f.api('get', '/reports', lecturer.token)).status).toBe(403);
    const fin = (await f.api('get', '/reports', finance.token)).body.data.map((r) => r.key);
    expect(fin).toContain('debtors');
    expect(fin).not.toContain('students-by-program');
    expect((await f.api('get', '/reports/students-by-program', finance.token)).status).toBe(403);
    expect((await f.api('get', '/reports/nope', admin.token)).status).toBe(404);
  });

  test('reports compute real numbers from the data and respect faculty scope', async () => {
    await f.academic();
    const admin = await f.actor('super_admin');
    await f.activeStudent(admin.token);
    await f.activeStudent(admin.token);
    const byStatus = (await f.api('get', '/reports/students-by-status', admin.token)).body.data;
    expect(byStatus.rows.find((r) => r.status === 'Active').count).toBeGreaterThanOrEqual(2);
    expect(byStatus.totals.count).toBe(byStatus.rows.reduce((s, r) => s + r.count, 0));
    const program = (await f.api('get', '/reports/students-by-program', admin.token)).body.data;
    expect(program.totals.count).toBe(program.totals.male + program.totals.female);
    const dean = await f.actor('dean', { scope: { facultyIds: [new mongoose.Types.ObjectId()] } });
    expect((await f.api('get', '/reports/students-by-status', dean.token)).body.data.totals.count).toBe(0);
    for (const key of ['pass-rates', 'cgpa-distribution', 'attendance-by-course', 'fees-by-faculty', 'payments-by-month', 'debtors', 'workflow-cases', 'alumni-by-year', 'events-summary']) {
      const r = await f.api('get', `/reports/${key}`, admin.token);
      expect(r.status).toBe(200);
      expect(Array.isArray(r.body.data.rows)).toBe(true);
    }
  });

  test('exports need report.export, give valid Excel and PDF files and are audited', async () => {
    const admin = await f.actor('super_admin');
    await f.activeStudent(admin.token);
    const fin = await f.actor('finance_officer');
    const noExport = await f.actor('admissions_officer');

    const x = await binary(f.api('get', '/reports/students-by-status?format=xlsx', admin.token));
    expect(x.status).toBe(200);
    expect(x.headers['content-type']).toMatch(/spreadsheetml/);
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(x.body);
    const ws = wb.worksheets[0];
    expect(ws.getRow(1).getCell(1).value).toBe('Students by status');
    expect(ws.getRow(4).getCell(1).value).toBe('Status');

    const p = await binary(f.api('get', '/reports/students-by-status?format=pdf', admin.token));
    expect(p.status).toBe(200);
    expect(p.body.slice(0, 4).toString()).toBe('%PDF');
    expect(await AuditLog.countDocuments({ action: 'report.export' })).toBe(2);

    expect((await f.api('get', '/reports/debtors?format=xlsx', fin.token)).status).toBe(200);
    expect((await f.api('get', '/reports/students-by-status?format=xlsx', fin.token)).status).toBe(403);
    expect((await f.api('get', '/reports/students-by-status?format=xlsx', noExport.token)).status).toBe(403);
  });
});
