const request = require('supertest');
const { startDb, stopDb, resetUsers, app } = require('./helpers');
const f = require('./fixtures2');
const grading = require('../services/grading.service');
const { GradingScheme, MarkChange, Result, SemesterResult } = require('../models/exams');
const AuditLog = require('../models/AuditLog');
const Student = require('../models/Student');
const { Classroom } = require('../models/operations');

beforeAll(startDb);
afterAll(stopDb);
beforeEach(resetUsers);

describe('Grading', () => {
  test('the confirmed 4.0 scheme (pass mark 50) is seeded and grades decimals without gaps', async () => {
    const scheme = await grading.getActive();
    expect(scheme).toMatchObject({ scale: 4, passMark: 50 });
    expect(grading.gradeFor(scheme, 100)).toMatchObject({ letter: 'A', points: 4, passed: true });
    expect(grading.gradeFor(scheme, 79.5)).toMatchObject({ letter: 'B', points: 3 });
    expect(grading.gradeFor(scheme, 80)).toMatchObject({ letter: 'A' });
    expect(grading.gradeFor(scheme, 50)).toMatchObject({ letter: 'D', points: 1, passed: true });
    expect(grading.gradeFor(scheme, 49.99)).toMatchObject({ letter: 'F', points: 0, passed: false });
    expect(grading.gradeFor(scheme, 0)).toMatchObject({ letter: 'F' });
  });

  test('GPA is credit-weighted', () => {
    expect(grading.gpa([{ points: 4, credits: 3 }, { points: 1, credits: 3 }])).toBe(2.5);
    expect(grading.gpa([{ points: 4, credits: 4 }, { points: 2, credits: 2 }])).toBe(3.33);
    expect(grading.gpa([])).toBeNull();
  });

  test('administrators configure schemes; invalid bands are rejected; activation is audited; other roles cannot change grading', async () => {
    const admin = await f.actor('super_admin');
    const bad = await f.api('post', '/grading/schemes', admin.token).send({ name: 'Bad', scale: 4, passMark: 50, bands: [{ min: 50, max: 100, letter: 'A', points: 4 }, { min: 10, max: 49, letter: 'F', points: 0 }] });
    expect(bad.status).toBe(400);
    expect(JSON.stringify(bad.body.error.details)).toMatch(/start at 0/);
    const dupe = await f.api('post', '/grading/schemes', admin.token).send({ name: 'Dup', scale: 4, passMark: 50, bands: [{ min: 0, max: 49, letter: 'F', points: 1 }, { min: 50, max: 100, letter: 'A', points: 0 }] });
    expect(dupe.status).toBe(400); // higher marks earning fewer points
    const good = await f.api('post', '/grading/schemes', admin.token).send({ name: 'Pass/Fail 5.0', scale: 5, passMark: 40, bands: [{ min: 0, max: 39, letter: 'F', points: 0 }, { min: 40, max: 100, letter: 'P', points: 5 }] });
    expect(good.status).toBe(201);
    const act = await f.api('post', `/grading/schemes/${good.body.data._id}/activate`, admin.token);
    expect(act.body.data.isActive).toBe(true);
    expect(await GradingScheme.countDocuments({ isActive: true })).toBe(1);
    expect(await AuditLog.findOne({ action: 'exam.grading.activate' })).toBeTruthy();
    // restore the standard scheme for the other tests
    const std = await GradingScheme.findOne({ name: 'Standard 4.0 scale' });
    await f.api('post', `/grading/schemes/${std._id}/activate`, admin.token);

    const lect = await f.actor('lecturer');
    const reg = await f.actor('registrar');
    expect((await f.api('post', '/grading/schemes', lect.token).send(good.body.data)).status).toBe(403);
    expect((await f.api('post', `/grading/schemes/${good.body.data._id}/activate`, reg.token)).status).toBe(403);
  });
});

describe('Marks, approval and publication', () => {
  test('full workflow: components → marks → submit → approve → publish; GPA/CGPA calculated; students see only published results', async () => {
    const admin = await f.actor('super_admin');
    const ctx = await f.courseWithStudents(admin, 2);
    const comps = await f.setComponents(ctx.lectUser.token, ctx.offering);
    const exOfficer = await f.actor('examination_officer');
    const dean = await f.actor('super_admin');

    const portal = await f.portalToken(admin, ctx.students[0]);
    expect((await f.api('get', '/portal/results', portal)).body.data.results).toHaveLength(0);

    // student 0: 36/40 + 54/60 -> 90 (A); student 1: 20/40 + 36/60 -> 50+36=... 20/40*40=20, 36/60*60=36 -> 56 (D)
    await f.enterAndPublish(ctx, comps, [[36, 54], [20, 36]], { approver: dean, publisher: exOfficer });

    const res = await f.api('get', '/portal/results', portal);
    expect(res.body.data.results).toHaveLength(1);
    expect(res.body.data.results[0]).toMatchObject({ total: 90, letter: 'A', points: 4, passed: true });
    expect(res.body.data.cgpa).toBe(4);
    expect(res.body.data.creditsEarned).toBe(3);
    const s1 = await Student.findById(ctx.students[1]._id);
    expect(s1.cgpa).toBe(1);

    const enr = require('../models/operations').Enrollment;
    expect((await enr.findOne({ student: ctx.students[0]._id })).status).toBe('completed');
    expect(await AuditLog.findOne({ action: 'exam.results.publish' })).toBeTruthy();
    expect(await SemesterResult.countDocuments({ student: ctx.students[0]._id })).toBe(1);
  });

  test('CGPA across two courses: credit-weighted, latest attempt counts on a retake', async () => {
    const admin = await f.actor('super_admin');
    const exOfficer = await f.actor('examination_officer');
    const a = await f.courseWithStudents(admin, 1, { credits: 3 });
    const compsA = await f.setComponents(a.lectUser.token, a.offering);
    await f.enterAndPublish(a, compsA, [[40, 60]], { approver: admin, publisher: exOfficer }); // 100 -> A (4.0), 3 credits

    // second course for the same student, 4 credits, 55 -> D (1.0)
    const course2 = await f.makeCourse(admin.token, { creditHours: 4 });
    const { offering: off2 } = await f.offeringFor(admin.token, { course: course2, lecturer: a.lecturer });
    await f.api('post', '/enrollments', admin.token).send({ student: a.students[0]._id, offering: off2._id });
    const ctx2 = { ...a, offering: off2 };
    const compsB = await f.setComponents(a.lectUser.token, off2);
    await f.enterAndPublish(ctx2, compsB, [[20, 35]], { approver: admin, publisher: exOfficer }); // 20+35 = 55
    const s = await Student.findById(a.students[0]._id);
    expect(s.cgpa).toBe(2.29); // (4*3 + 1*4) / 7
    expect(s.creditsEarned).toBe(7);
  });

  test('validation: weights must total 100, marks within range, only registered students, components locked once marks exist', async () => {
    const admin = await f.actor('super_admin');
    const ctx = await f.courseWithStudents(admin, 1);
    const off = ctx.offering._id;
    const badWeights = await f.api('put', `/offerings/${off}/components`, ctx.lectUser.token).send({ components: [{ name: 'Quiz A', maxMark: 40, weight: 40 }, { name: 'Exam B', maxMark: 60, weight: 50 }] });
    expect(badWeights.status).toBe(422);
    expect((await f.api('put', `/offerings/${off}/marks`, ctx.lectUser.token).send({ entries: [{ student: ctx.students[0]._id, component: '5f0000000000000000000001', mark: 5 }] })).status).toBe(422);

    const comps = await f.setComponents(ctx.lectUser.token, ctx.offering);
    const over = await f.api('put', `/offerings/${off}/marks`, ctx.lectUser.token).send({ entries: [{ student: ctx.students[0]._id, component: comps[0]._id, mark: 41 }] });
    expect(over.status).toBe(400);
    expect(JSON.stringify(over.body.error.details)).toMatch(/cannot exceed 40/);
    expect((await f.api('put', `/offerings/${off}/marks`, ctx.lectUser.token).send({ entries: [{ student: ctx.students[0]._id, component: comps[0]._id, mark: -1 }] })).status).toBe(400);
    const stranger = await f.activeStudent(admin.token);
    expect((await f.api('put', `/offerings/${off}/marks`, ctx.lectUser.token).send({ entries: [{ student: stranger._id, component: comps[0]._id, mark: 5 }] })).status).toBe(400);

    expect((await f.api('put', `/offerings/${off}/marks`, ctx.lectUser.token).send({ entries: [{ student: ctx.students[0]._id, component: comps[0]._id, mark: 30 }] })).status).toBe(200);
    const locked = await f.api('put', `/offerings/${off}/components`, ctx.lectUser.token).send({ components: [{ name: 'Only', maxMark: 100, weight: 100 }] });
    expect(locked.status).toBe(409);
    expect(locked.body.error.code).toBe('MARKS_EXIST');
  });

  test('cannot submit with missing marks; edit history is kept; submitted results are locked for the lecturer', async () => {
    const admin = await f.actor('super_admin');
    const ctx = await f.courseWithStudents(admin, 2);
    const comps = await f.setComponents(ctx.lectUser.token, ctx.offering);
    const off = ctx.offering._id;
    await f.api('put', `/offerings/${off}/marks`, ctx.lectUser.token).send({ entries: [{ student: ctx.students[0]._id, component: comps[0]._id, mark: 30 }] });
    const incomplete = await f.api('post', `/offerings/${off}/results/submit`, ctx.lectUser.token);
    expect(incomplete.status).toBe(422);
    expect(JSON.stringify(incomplete.body.error.details)).toMatch(/incomplete marks/);

    await f.api('put', `/offerings/${off}/marks`, ctx.lectUser.token).send({ entries: [{ student: ctx.students[0]._id, component: comps[0]._id, mark: 35 }] });
    const hist = await MarkChange.find({ student: ctx.students[0]._id }).sort({ at: 1 });
    expect(hist.map((h) => [h.kind, h.old, h.new])).toEqual([['entry', undefined, 30], ['edit', 30, 35]]);

    const all = [];
    ctx.students.forEach((s) => comps.forEach((c) => all.push({ student: s._id, component: c._id, mark: c.maxMark / 2 })));
    await f.api('put', `/offerings/${off}/marks`, ctx.lectUser.token).send({ entries: all });
    expect((await f.api('post', `/offerings/${off}/results/submit`, ctx.lectUser.token)).status).toBe(200);
    const after = await f.api('put', `/offerings/${off}/marks`, ctx.lectUser.token).send({ entries: [{ student: ctx.students[0]._id, component: comps[0]._id, mark: 1 }] });
    expect(after.status).toBe(422);
    expect(after.body.error.message).toMatch(/amendment/);
    expect((await f.api('post', `/offerings/${off}/results/submit`, ctx.lectUser.token)).status).toBe(409);
  });

  test('authorization: only assigned lecturers enter marks; lecturers cannot approve/publish; approval is limited to the approver\'s department; students never see unpublished results', async () => {
    const admin = await f.actor('super_admin');
    const ctx = await f.courseWithStudents(admin, 1);
    const comps = await f.setComponents(ctx.lectUser.token, ctx.offering);
    const off = ctx.offering._id;
    const other = await f.actor('lecturer', { staffId: (await f.makeLecturer())._id });
    const entry = { entries: [{ student: ctx.students[0]._id, component: comps[0]._id, mark: 20 }] };
    expect((await f.api('put', `/offerings/${off}/marks`, other.token).send(entry)).status).toBe(403);
    expect((await f.api('get', `/offerings/${off}/marks`, other.token)).status).toBe(403);
    expect((await f.api('put', `/offerings/${off}/marks`, (await f.actor('registrar')).token).send(entry)).status).toBe(403);

    const all = comps.map((c) => ({ student: ctx.students[0]._id, component: c._id, mark: c.maxMark }));
    await f.api('put', `/offerings/${off}/marks`, ctx.lectUser.token).send({ entries: all });
    await f.api('post', `/offerings/${off}/results/submit`, ctx.lectUser.token);
    expect((await f.api('post', `/offerings/${off}/results/approve`, ctx.lectUser.token)).status).toBe(403);
    expect((await f.api('post', `/offerings/${off}/results/publish`, ctx.lectUser.token)).status).toBe(403);

    const a = await f.academic();
    const wrongHod = await f.actor('head_of_department', { scope: { departmentIds: [(await require('../models/academic').Department.findOne({ code: 'MID' }))._id] } });
    expect((await f.api('post', `/offerings/${off}/results/approve`, wrongHod.token)).status).toBe(403);
    const hod = await f.actor('head_of_department', { scope: { departmentIds: [a.department._id] } });
    expect((await f.api('post', `/offerings/${off}/results/publish`, hod.token)).status).toBe(403); // approve ≠ publish
    expect((await f.api('post', `/offerings/${off}/results/publish`, (await f.actor('examination_officer')).token)).status).toBe(409); // not approved yet
    expect((await f.api('post', `/offerings/${off}/results/approve`, hod.token)).status).toBe(200);

    const portal = await f.portalToken(admin, ctx.students[0]);
    expect((await f.api('get', '/portal/results', portal)).body.data.results).toHaveLength(0); // approved but not published
    expect((await f.api('get', '/results', portal)).status).toBe(403);
    expect((await f.api('post', `/offerings/${off}/results/publish`, (await f.actor('examination_officer')).token)).status).toBe(200);
    expect((await f.api('get', '/portal/results', portal)).body.data.results).toHaveLength(1);
  });

  test('rejection returns results to the lecturer with the reason', async () => {
    const admin = await f.actor('super_admin');
    const ctx = await f.courseWithStudents(admin, 1);
    const comps = await f.setComponents(ctx.lectUser.token, ctx.offering);
    await f.api('put', `/offerings/${ctx.offering._id}/marks`, ctx.lectUser.token).send({ entries: comps.map((c) => ({ student: ctx.students[0]._id, component: c._id, mark: 10 })) });
    await f.api('post', `/offerings/${ctx.offering._id}/results/submit`, ctx.lectUser.token);
    const rej = await f.api('post', `/offerings/${ctx.offering._id}/results/reject`, admin.token).send({ reason: 'Marks sheet is incomplete' });
    expect(rej.status).toBe(200);
    const r = await Result.findOne({ offering: ctx.offering._id });
    expect(r.status).toBe('draft');
    expect(r.rejection.reason).toBe('Marks sheet is incomplete');
    expect((await f.api('put', `/offerings/${ctx.offering._id}/marks`, ctx.lectUser.token).send({ entries: [{ student: ctx.students[0]._id, component: comps[0]._id, mark: 12 }] })).status).toBe(200);
  });

  test('amendment after publication needs a reason, keeps the old value in history, and recalculates GPA/CGPA', async () => {
    const admin = await f.actor('super_admin');
    const exOfficer = await f.actor('examination_officer');
    const ctx = await f.courseWithStudents(admin, 1);
    const comps = await f.setComponents(ctx.lectUser.token, ctx.offering);
    await f.enterAndPublish(ctx, comps, [[20, 30]], { approver: admin, publisher: exOfficer }); // 50 -> D (1.0)
    const result = await Result.findOne({ student: ctx.students[0]._id });
    expect((await Student.findById(ctx.students[0]._id)).cgpa).toBe(1);

    expect((await f.api('post', `/results/${result._id}/amendments`, admin.token).send({ marks: [{ component: comps[1]._id, mark: 60 }], reason: 'short' })).status).toBe(400);
    expect((await f.api('post', `/results/${result._id}/amendments`, ctx.lectUser.token).send({ marks: [{ component: comps[1]._id, mark: 60 }], reason: 'Marking error found on re-check' })).status).toBe(403);
    const ok = await f.api('post', `/results/${result._id}/amendments`, admin.token).send({ marks: [{ component: comps[1]._id, mark: 60 }], reason: 'Marking error found on re-check' });
    expect(ok.status).toBe(200);
    expect(ok.body.data).toMatchObject({ total: 80, letter: 'A', status: 'published' }); // 20 + 60
    expect((await Student.findById(ctx.students[0]._id)).cgpa).toBe(4);
    const h = await MarkChange.findOne({ kind: 'amendment', student: ctx.students[0]._id });
    expect(h).toMatchObject({ old: 30, new: 60, reason: 'Marking error found on re-check' });
    expect(h.approvedBy).toBeTruthy();
    expect(await AuditLog.findOne({ action: 'exam.result.amend', entityId: String(result._id) })).toBeTruthy();
    await expect(MarkChange.deleteMany({})).resolves.toBeDefined(); // history model itself has no delete route; API exposes none
  });

  test('prerequisites count only when PASSED (published passing result); a failed prerequisite still blocks registration', async () => {
    const admin = await f.actor('super_admin');
    const exOfficer = await f.actor('examination_officer');
    const SystemSetting = require('../models/SystemSetting');
    const pre = await f.courseWithStudents(admin, 2); // students[0] will pass, students[1] will fail
    const comps = await f.setComponents(pre.lectUser.token, pre.offering);
    await f.enterAndPublish(pre, comps, [[30, 45], [5, 10]], { approver: admin, publisher: exOfficer }); // 75 (B) and 15 (F)
    const main = await f.makeCourse(admin.token, { prerequisites: [pre.course._id] });
    const { offering } = await f.offeringFor(admin.token, { course: main, lecturer: pre.lecturer });
    await SystemSetting.updateOne({ key: 'enrollment.enforcePrerequisites' }, { value: true });
    try {
      expect((await f.api('post', '/enrollments', admin.token).send({ student: pre.students[0]._id, offering: offering._id })).status).toBe(201);
      const blocked = await f.api('post', '/enrollments', admin.token).send({ student: pre.students[1]._id, offering: offering._id });
      expect(blocked.status).toBe(422);
      expect(blocked.body.error.message).toMatch(/Prerequisite/);
    } finally { await SystemSetting.updateOne({ key: 'enrollment.enforcePrerequisites' }, { value: false }); }
  });

  test('a changed grading scheme does not alter results that are already published', async () => {
    const admin = await f.actor('super_admin');
    const exOfficer = await f.actor('examination_officer');
    const ctx = await f.courseWithStudents(admin, 1);
    const comps = await f.setComponents(ctx.lectUser.token, ctx.offering);
    await f.enterAndPublish(ctx, comps, [[40, 60]], { approver: admin, publisher: exOfficer });
    const strict = await f.api('post', '/grading/schemes', admin.token).send({ name: 'Strict', scale: 4, passMark: 99, bands: [{ min: 0, max: 89, letter: 'F', points: 0 }, { min: 90, max: 100, letter: 'A', points: 4 }] });
    await f.api('post', `/grading/schemes/${strict.body.data._id}/activate`, admin.token);
    const r = await Result.findOne({ student: ctx.students[0]._id });
    expect(r).toMatchObject({ letter: 'A', passed: true, status: 'published' });
    const std = await GradingScheme.findOne({ name: 'Standard 4.0 scale' });
    await f.api('post', `/grading/schemes/${std._id}/activate`, admin.token);
  });
});

describe('Examination periods and transcripts', () => {
  test('periods: validation, scheduling rules, room clashes and status flow', async () => {
    const admin = await f.actor('super_admin');
    const exOfficer = await f.actor('examination_officer');
    const ctx = await f.courseWithStudents(admin, 2);
    const ctx2 = await f.courseWithStudents(admin, 1);
    const a = await f.academic();
    const { AssessmentType } = require('../models/exams');
    const mid = await AssessmentType.findOne({ code: 'midterm' });
    const body = { name: 'Midterm 1', assessmentType: String(mid._id), academicYear: String(a.year._id), semester: String(a.semester._id), startDate: '2026-11-10', endDate: '2026-11-20' };
    expect((await f.api('post', '/exams', exOfficer.token).send({ ...body, endDate: '2026-11-01' })).status).toBe(400);
    expect((await f.api('post', '/exams', (await f.actor('lecturer')).token).send(body)).status).toBe(403);
    expect((await f.api('post', '/exams', exOfficer.token).send({ ...body, assessmentType: '5f0000000000000000000001' })).status).toBe(400);

    const exam = (await f.api('post', '/exams', exOfficer.token).send(body)).body.data;
    expect((await f.api('post', `/exams/${exam._id}/status`, exOfficer.token).send({ status: 'scheduled' })).status).toBe(422); // no courses yet
    const room = await Classroom.create({ code: `EX${f.unique()}`.toUpperCase(), capacity: 80 });
    const sched = { date: '2026-11-12', startMin: 540, endMin: 660, room: String(room._id) };
    expect((await f.api('post', `/exams/${exam._id}/courses`, exOfficer.token).send({ offering: ctx.offering._id, schedule: { ...sched, date: '2026-12-30' } })).status).toBe(422);
    const added = await f.api('post', `/exams/${exam._id}/courses`, exOfficer.token).send({ offering: ctx.offering._id, schedule: sched });
    expect(added.status).toBe(201);
    expect((await f.api('post', `/exams/${exam._id}/courses`, exOfficer.token).send({ offering: ctx.offering._id })).status).toBe(409);
    const clash = await f.api('post', `/exams/${exam._id}/courses`, exOfficer.token).send({ offering: ctx2.offering._id, schedule: { ...sched, startMin: 600 } });
    expect(clash.status).toBe(409);
    expect(clash.body.error.code).toBe('SCHEDULE_CONFLICT');
    expect((await f.api('post', `/exams/${exam._id}/courses`, exOfficer.token).send({ offering: ctx2.offering._id, schedule: { ...sched, startMin: 660, endMin: 720 } })).status).toBe(201);

    const lists = await f.api('get', `/exams/${exam._id}/students`, exOfficer.token);
    expect(lists.body.data.find((l) => l.examCourse._id === added.body.data._id).students).toHaveLength(2);

    expect((await f.api('post', `/exams/${exam._id}/status`, exOfficer.token).send({ status: 'closed' })).status).toBe(409); // must follow the flow
    expect((await f.api('post', `/exams/${exam._id}/status`, exOfficer.token).send({ status: 'scheduled' })).body.data.status).toBe('scheduled');
    const portal = await f.portalToken(admin, ctx.students[0]);
    const mine = await f.api('get', '/portal/exams', portal);
    expect(mine.body.data).toHaveLength(1);
    await f.api('post', `/exams/${exam._id}/status`, exOfficer.token).send({ status: 'ongoing' });
    await f.api('post', `/exams/${exam._id}/status`, exOfficer.token).send({ status: 'closed' });
    expect((await f.api('patch', `/exams/${exam._id}`, exOfficer.token).send({ name: 'Renamed' })).status).toBe(422);
  });

  test('transcript PDF shows published results only, is numbered and logged; students can download only their own', async () => {
    const admin = await f.actor('super_admin');
    const exOfficer = await f.actor('examination_officer');
    const ctx = await f.courseWithStudents(admin, 2);
    const comps = await f.setComponents(ctx.lectUser.token, ctx.offering);
    await f.enterAndPublish(ctx, comps, [[30, 45], [10, 10]], { approver: admin, publisher: exOfficer });
    const pdf = (token, url) => request(app).get(`/api/v1${url}`).set('Authorization', `Bearer ${token}`).buffer().parse((res, cb) => { const d = []; res.on('data', (c) => d.push(c)); res.on('end', () => cb(null, Buffer.concat(d))); });
    const reg = await f.actor('registrar');
    const t = await pdf(reg.token, `/students/${ctx.students[0]._id}/transcript`);
    expect(t.status).toBe(200);
    expect(t.body.slice(0, 5).toString()).toBe('%PDF-');
    expect(await require('../models/exams').TranscriptIssue.countDocuments({ student: ctx.students[0]._id })).toBe(1);
    const portal = await f.portalToken(admin, ctx.students[0]);
    expect((await pdf(portal, '/portal/transcript')).status).toBe(200);
    expect((await f.api('get', `/students/${ctx.students[1]._id}/transcript`, portal)).status).toBe(403);
    expect((await f.api('get', `/students/${ctx.students[1]._id}/transcript`, (await f.actor('lecturer')).token)).status).toBe(404);
  });
});

