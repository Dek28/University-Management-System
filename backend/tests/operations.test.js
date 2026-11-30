const { startDb, stopDb, resetUsers } = require('./helpers');
const f = require('./fixtures');
const AuditLog = require('../models/AuditLog');
const { Faculty, Department, Course, Semester } = require('../models/academic');
const { TimetableLock, Enrollment, StudentAttendance } = require('../models/operations');
const Student = require('../models/Student');

beforeAll(startDb);
afterAll(stopDb);
beforeEach(resetUsers);

describe('Academic structure', () => {
  test('CRUD with audit; referential rules; dependents block deletion but deactivation works', async () => {
    const admin = await f.actor('super_admin');
    const a = await f.academic();
    const fac = await f.api('post', '/academic/faculties', admin.token).send({ university: String(a.faculty.university), code: 'tst', name: 'Test Faculty' });
    expect(fac.status).toBe(201);
    expect(fac.body.data.code).toBe('TST'); // normalised
    expect((await f.api('post', '/academic/faculties', admin.token).send({ university: String(a.faculty.university), code: 'TST', name: 'Dupe' })).status).toBe(409);

    const dep = await f.api('post', '/academic/departments', admin.token).send({ faculty: fac.body.data._id, code: 'TD', name: 'Test Dept' });
    expect(dep.status).toBe(201);
    const blocked = await f.api('delete', `/academic/faculties/${fac.body.data._id}`, admin.token);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe('HAS_DEPENDENTS');
    expect((await f.api('patch', `/academic/faculties/${fac.body.data._id}`, admin.token).send({ active: false })).body.data.active).toBe(false);
    // inactive faculty cannot receive new departments
    expect((await f.api('post', '/academic/departments', admin.token).send({ faculty: fac.body.data._id, code: 'TD2', name: 'Another' })).status).toBe(400);
    expect((await f.api('delete', `/academic/departments/${dep.body.data._id}`, admin.token)).status).toBe(204);
    expect((await f.api('delete', `/academic/faculties/${fac.body.data._id}`, admin.token)).status).toBe(204);
    expect(await AuditLog.findOne({ action: 'academic.faculties.create' })).toBeTruthy();
  });

  test('courses: credit validation, prerequisites exist and cannot form a cycle or point to themselves', async () => {
    const admin = await f.actor('super_admin');
    const a = await f.makeCourse(admin.token);
    const b = await f.makeCourse(admin.token, { prerequisites: [a._id] });
    expect((await f.api('post', '/academic/courses', admin.token).send({ code: 'BAD1', title: 'Bad', department: String(b.department._id || b.department), creditHours: 0 })).status).toBe(400);
    const cyc = await f.api('patch', `/academic/courses/${a._id}`, admin.token).send({ prerequisites: [b._id] });
    expect(cyc.status).toBe(422);
    expect(cyc.body.error.message).toMatch(/Circular/);
    const self = await f.api('patch', `/academic/courses/${a._id}`, admin.token).send({ prerequisites: [a._id] });
    expect(self.status).toBe(422);
    expect((await f.api('delete', `/academic/courses/${a._id}`, admin.token)).status).toBe(409); // b depends on a
  });

  test('semesters must sit inside the academic year; only one year is current', async () => {
    const admin = await f.actor('super_admin');
    const a = await f.academic();
    const bad = await f.api('post', '/academic/semesters', admin.token).send({ academicYear: String(a.year._id), number: 3, name: 'Semester Three', startDate: '2025-01-01', endDate: '2025-03-01' });
    expect(bad.status).toBe(422);
    const y2 = await f.api('post', '/academic/academic-years', admin.token).send({ label: '2027-2028', startDate: '2027-09-01', endDate: '2028-08-31', isCurrent: true });
    expect(y2.status).toBe(201);
    const { AcademicYear } = require('../models/academic');
    expect(await AcademicYear.countDocuments({ isCurrent: true })).toBe(1);
    await AcademicYear.deleteOne({ label: '2027-2028' });
    await AcademicYear.updateOne({ label: '2026-2027' }, { isCurrent: true });
  });

  test('curriculum: class year must belong to the program', async () => {
    const admin = await f.actor('super_admin');
    const a = await f.academic();
    const course = await f.makeCourse(admin.token);
    expect((await f.api('post', `/programs/${a.program._id}/curriculum`, admin.token).send({ course: course._id, classYear: 'Year Nine', semesterNo: 1 })).status).toBe(422);
    const ok = await f.api('post', `/programs/${a.program._id}/curriculum`, admin.token).send({ course: course._id, classYear: 'Year One', semesterNo: 2 });
    expect(ok.status).toBe(201);
    expect((await f.api('post', `/programs/${a.program._id}/curriculum`, admin.token).send({ course: course._id, classYear: 'Year One', semesterNo: 1 })).status).toBe(409);
    expect((await f.api('get', `/programs/${a.program._id}/curriculum`, admin.token)).body.data.length).toBeGreaterThan(0);
  });

  test('only authorised roles manage the structure; lookups are managed through settings permission', async () => {
    const lect = await f.actor('lecturer');
    const a = await f.academic();
    expect((await f.api('post', '/academic/degrees', lect.token).send({ code: 'MSC', name: 'Master' })).status).toBe(403);
    expect((await f.api('get', '/academic/programs', lect.token)).status).toBe(200);
    expect((await f.api('post', '/lookups', lect.token).send({ type: 'district', label: 'New District' })).status).toBe(403);
    const admin = await f.actor('super_admin');
    const created = await f.api('post', '/lookups', admin.token).send({ type: 'district', label: 'New District' });
    expect(created.status).toBe(201);
    expect((await f.api('post', '/lookups', admin.token).send({ type: 'district', label: 'new district' })).status).toBe(409);
    // new value is immediately accepted by the admission form; deactivating it rejects it again
    const s = await f.api('post', '/students', admin.token).send(await f.studentPayload({ address: { district: 'New District' } }));
    expect(s.status).toBe(201);
    await f.api('patch', `/lookups/${created.body.data._id}`, admin.token).send({ active: false });
    expect((await f.api('post', '/students', admin.token).send(await f.studentPayload({ address: { district: 'New District' } }))).status).toBe(400);
    expect(a).toBeTruthy();
  });
});

describe('Staff, offerings and enrollment', () => {
  test('staff registration generates unique employee IDs and links department to faculty', async () => {
    const admin = await f.actor('super_admin');
    const a = await f.academic();
    const body = (n) => ({ type: 'lecturer', fullName: `Dr Staff ${n}`, sex: 'Male', employment: { status: 'active', faculty: String(a.faculty._id), department: String(a.department._id) }, lecturer: { maxWeeklyHours: 10 } });
    const results = await Promise.all([1, 2, 3, 4].map((n) => f.api('post', '/staff', admin.token).send(body(n))));
    const ids = results.map((r) => r.body.data.employeeId);
    expect(ids.every((i) => /^EMP\d{4}$/.test(i))).toBe(true);
    expect(new Set(ids).size).toBe(4);
    const other = await Faculty.create({ university: a.faculty.university, code: 'QQ', name: 'Q Faculty' });
    expect((await f.api('post', '/staff', admin.token).send({ ...body(9), employment: { faculty: String(other._id), department: String(a.department._id) } })).status).toBe(400);
    const reg = await f.actor('registrar');
    expect((await f.api('post', '/staff', reg.token).send(body(10))).status).toBe(403);
  });

  test('lecturer assignment: must be an active lecturer of the course department', async () => {
    const admin = await f.actor('super_admin');
    const a = await f.academic();
    const midwifery = await Department.findOne({ code: 'MID' });
    const wrongDept = await f.makeLecturer({ employment: { status: 'active', faculty: a.faculty._id, department: midwifery._id } });
    const admin2 = admin.token;
    const course = await f.makeCourse(admin2);
    const res = await f.api('post', '/offerings', admin2).send({ course: course._id, semester: String(a.semester._id), lecturers: [String(wrongDept._id)] });
    expect(res.status).toBe(422);
    const admin_ = await f.makeLecturer({ type: 'administrative' });
    expect((await f.api('post', '/offerings', admin2).send({ course: course._id, semester: String(a.semester._id), lecturers: [String(admin_._id)] })).status).toBe(422);
    const ok = await f.offeringFor(admin2, { course });
    expect(ok.offering.lecturers).toHaveLength(1);
    expect((await f.api('post', '/offerings', admin2).send({ course: course._id, semester: String(a.semester._id), section: 'A' })).status).toBe(409);
  });

  test('enrollment rules: Active student, curriculum, duplicates, capacity, closed registration; drop and re-register', async () => {
    const admin = await f.actor('super_admin');
    const { offering } = await f.offeringFor(admin.token, { capacity: 1 });
    const applicant = await f.createStudent(admin.token);
    const refuse = await f.api('post', '/enrollments', admin.token).send({ student: applicant._id, offering: offering._id });
    expect(refuse.status).toBe(422);
    expect(refuse.body.error.message).toMatch(/Only Active students/);

    const s1 = await f.activeStudent(admin.token);
    const s2 = await f.activeStudent(admin.token);
    const first = await f.api('post', '/enrollments', admin.token).send({ student: s1._id, offering: offering._id });
    expect(first.status).toBe(201);
    expect((await f.api('post', '/enrollments', admin.token).send({ student: s1._id, offering: offering._id })).status).toBe(409);
    const full = await f.api('post', '/enrollments', admin.token).send({ student: s2._id, offering: offering._id });
    expect(full.status).toBe(422);
    expect(full.body.error.message).toMatch(/full/);

    const dropped = await f.api('post', `/enrollments/${first.body.data._id}/drop`, admin.token);
    expect(dropped.body.data.status).toBe('dropped');
    expect((await f.api('post', '/enrollments', admin.token).send({ student: s2._id, offering: offering._id })).status).toBe(201);
    expect((await f.api('post', '/enrollments', admin.token).send({ student: s1._id, offering: offering._id })).status).toBe(422); // now full again

    // course outside the student's curriculum
    const stray = await f.makeCourse(admin.token);
    const { CourseOffering } = require('../models/operations');
    const a = await f.academic();
    const strayOffering = await CourseOffering.create({ course: stray._id, semester: a.semester._id, lecturers: [] });
    const notInCurriculum = await f.api('post', '/enrollments', admin.token).send({ student: s1._id, offering: String(strayOffering._id) });
    expect(notInCurriculum.status).toBe(422);
    expect(notInCurriculum.body.error.message).toMatch(/curriculum/);

    await Semester.updateOne({ _id: a.semester._id }, { registrationOpen: false });
    expect((await f.api('post', '/enrollments', admin.token).send({ student: s1._id, offering: offering._id })).body.error.message).toMatch(/closed/);
    await Semester.updateOne({ _id: a.semester._id }, { registrationOpen: true });
  });

  test('suspended students cannot register for courses', async () => {
    const admin = await f.actor('super_admin');
    const { offering } = await f.offeringFor(admin.token);
    const s = await f.activeStudent(admin.token);
    const lifecycle = require('../services/lifecycle.service');
    const { user } = admin;
    await lifecycle.changeStatus({ studentDocId: s._id, to: 'Suspended', reason: 'Approved suspension', initiatedBy: user });
    const res = await f.api('post', '/enrollments', admin.token).send({ student: s._id, offering: offering._id });
    expect(res.status).toBe(422);
  });

  test('prerequisites are enforced only when the setting is switched on', async () => {
    const admin = await f.actor('super_admin');
    const SystemSetting = require('../models/SystemSetting');
    const pre = await f.makeCourse(admin.token);
    const main = await f.makeCourse(admin.token, { prerequisites: [pre._id] });
    const { offering } = await f.offeringFor(admin.token, { course: main });
    const s = await f.activeStudent(admin.token);
    expect((await f.api('post', '/enrollments', admin.token).send({ student: s._id, offering: offering._id })).status).toBe(201);
    await f.api('post', `/enrollments/${(await Enrollment.findOne({ student: s._id }))._id}/drop`, admin.token);
    await SystemSetting.updateOne({ key: 'enrollment.enforcePrerequisites' }, { value: true });
    const blocked = await f.api('post', '/enrollments', admin.token).send({ student: s._id, offering: offering._id });
    expect(blocked.status).toBe(422);
    expect(blocked.body.error.message).toMatch(/Prerequisite/);
    await SystemSetting.updateOne({ key: 'enrollment.enforcePrerequisites' }, { value: false });
  });
});

describe('Classes and timetable', () => {
  async function setup() {
    const admin = await f.actor('super_admin');
    const lecturer = await f.makeLecturer();
    const a = await f.offeringFor(admin.token, { lecturer });
    const b = await f.offeringFor(admin.token, { lecturer }); // same lecturer
    const c = await f.offeringFor(admin.token); // different lecturer
    const room = await f.makeRoom();
    return { admin, lecturer, a, b, c, room };
  }
  const slot = (offering, room, over = {}) => ({ offering: offering._id, room: String(room._id), day: 1, startMin: 540, endMin: 630, ...over });

  test('prevents double-booking of rooms and lecturers (with a clear message) but allows adjacent times', async () => {
    const { admin, a, b, c, room } = await setup();
    const first = await f.api('post', '/timetable/slots', admin.token).send(slot(a.offering, room));
    expect(first.status).toBe(201);

    const roomClash = await f.api('post', '/timetable/slots', admin.token).send(slot(c.offering, room, { startMin: 600, endMin: 660 }));
    expect(roomClash.status).toBe(409);
    expect(roomClash.body.error.code).toBe('SCHEDULE_CONFLICT');
    expect(roomClash.body.error.message).toMatch(/Room .* already booked on Monday/);

    const room2 = await f.makeRoom();
    const lecturerClash = await f.api('post', '/timetable/slots', admin.token).send(slot(b.offering, room2, { startMin: 570, endMin: 600 }));
    expect(lecturerClash.status).toBe(409);
    expect(lecturerClash.body.error.message).toMatch(/Lecturer .* already booked/);
    // the failed attempt left no partial slot or locks behind
    expect(await TimetableLock.countDocuments({ resourceId: room2._id })).toBe(0);

    expect((await f.api('post', '/timetable/slots', admin.token).send(slot(b.offering, room, { startMin: 630, endMin: 720 }))).status).toBe(201); // back-to-back is fine
    expect((await f.api('post', '/timetable/slots', admin.token).send(slot(c.offering, room, { day: 2 }))).status).toBe(201); // other day
  });

  test('concurrent requests for the same slot: exactly one wins', async () => {
    const { admin, a, c, room } = await setup();
    const results = await Promise.all([
      f.api('post', '/timetable/slots', admin.token).send(slot(a.offering, room, { day: 3 })),
      f.api('post', '/timetable/slots', admin.token).send(slot(c.offering, room, { day: 3 })),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  test('moving or deleting a slot frees the resources; validation of times and capacity', async () => {
    const { admin, a, c, room } = await setup();
    const s1 = await f.api('post', '/timetable/slots', admin.token).send(slot(a.offering, room, { day: 4 }));
    expect((await f.api('post', '/timetable/slots', admin.token).send(slot(c.offering, room, { day: 4 }))).status).toBe(409);
    expect((await f.api('patch', `/timetable/slots/${s1.body.data._id}`, admin.token).send({ day: 5 })).status).toBe(200);
    const s2 = await f.api('post', '/timetable/slots', admin.token).send(slot(c.offering, room, { day: 4 }));
    expect(s2.status).toBe(201);
    expect((await f.api('delete', `/timetable/slots/${s2.body.data._id}`, admin.token)).status).toBe(204);
    expect((await f.api('post', '/timetable/slots', admin.token).send(slot(a.offering, room, { day: 4 }))).status).toBe(201);

    expect((await f.api('post', '/timetable/slots', admin.token).send(slot(a.offering, room, { startMin: 545, endMin: 600 }))).status).toBe(400);
    expect((await f.api('post', '/timetable/slots', admin.token).send(slot(a.offering, room, { startMin: 600, endMin: 540 }))).status).toBe(400);
    const small = await f.makeRoom({ capacity: 5 });
    expect((await f.api('post', '/timetable/slots', admin.token).send(slot(a.offering, small, { day: 6 }))).status).toBe(422);
  });

  test('timetable views: by lecturer, by student; lecturers only see their own', async () => {
    const { admin, lecturer, a, c, room } = await setup();
    await f.api('post', '/timetable/slots', admin.token).send(slot(a.offering, room, { day: 1 }));
    await f.api('post', '/timetable/slots', admin.token).send(slot(c.offering, room, { day: 2 }));
    const a0 = await f.academic();
    const byLect = await f.api('get', `/timetable?semester=${a0.semester._id}&lecturer=${lecturer._id}`, admin.token);
    expect(byLect.body.data).toHaveLength(1);
    const s = await f.activeStudent(admin.token);
    await f.api('post', '/enrollments', admin.token).send({ student: s._id, offering: c.offering._id });
    const byStudent = await f.api('get', `/timetable?student=${s._id}`, admin.token);
    expect(byStudent.body.data).toHaveLength(1);
    expect(byStudent.body.data[0].offering._id).toBe(c.offering._id);

    const lectUser = await f.actor('lecturer', { staffId: lecturer._id });
    const mine = await f.api('get', '/timetable', lectUser.token);
    expect(mine.body.data.every((x) => x.lecturers.some((l) => l._id === String(lecturer._id)))).toBe(true);
    expect((await f.api('post', '/timetable/slots', lectUser.token).send(slot(a.offering, room, { day: 6 }))).status).toBe(403);
  });

  test('class groups only accept Admitted/Active students of the same program and class year', async () => {
    const admin = await f.actor('super_admin');
    const a = await f.academic();
    const cls = await f.api('post', '/classes', admin.token).send({ name: `Nursing FY ${f.unique()}`, program: String(a.program._id), classYear: 'Foundation Year', academicYear: String(a.year._id) });
    expect(cls.status).toBe(201);
    const good = await f.activeStudent(admin.token);
    const applicant = await f.createStudent(admin.token);
    const wrongYear = await f.activeStudent(admin.token, { classYear: 'Year One' });
    expect((await f.api('post', `/classes/${cls.body.data._id}/students`, admin.token).send({ add: [applicant._id] })).status).toBe(422);
    expect((await f.api('post', `/classes/${cls.body.data._id}/students`, admin.token).send({ add: [wrongYear._id] })).status).toBe(422);
    const ok = await f.api('post', `/classes/${cls.body.data._id}/students`, admin.token).send({ add: [good._id] });
    expect(ok.body.data.students).toHaveLength(1);
  });
});

describe('Attendance', () => {
  const today = () => new Date().toISOString().slice(0, 10);
  async function setup() {
    const admin = await f.actor('super_admin');
    const lecturer = await f.makeLecturer();
    const { offering } = await f.offeringFor(admin.token, { lecturer });
    const students = [await f.activeStudent(admin.token), await f.activeStudent(admin.token)];
    for (const s of students) await f.api('post', '/enrollments', admin.token).send({ student: s._id, offering: offering._id });
    const lectUser = await f.actor('lecturer', { staffId: lecturer._id });
    return { admin, lecturer, offering, students, lectUser };
  }

  test('assigned lecturer records attendance; summary percentages follow the rule; other lecturers are refused', async () => {
    const { offering, students, lectUser } = await setup();
    const sess = await f.api('post', '/attendance/sessions', lectUser.token).send({ offering: offering._id, date: today() });
    expect(sess.status).toBe(201);
    const again = await f.api('post', '/attendance/sessions', lectUser.token).send({ offering: offering._id, date: today() });
    expect(again.body.data._id).toBe(sess.body.data._id); // idempotent

    const roster = await f.api('get', `/attendance/sessions/${sess.body.data._id}`, lectUser.token);
    expect(roster.body.data.students).toHaveLength(2);

    const save = await f.api('put', `/attendance/sessions/${sess.body.data._id}/records`, lectUser.token).send({ records: [
      { student: students[0]._id, status: 'Present' }, { student: students[1]._id, status: 'Absent' },
    ] });
    expect(save.status).toBe(200);
    // second session: student0 Late, student1 Excused
    const d2 = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const s2 = await f.api('post', '/attendance/sessions', lectUser.token).send({ offering: offering._id, date: d2 });
    await f.api('put', `/attendance/sessions/${s2.body.data._id}/records`, lectUser.token).send({ records: [{ student: students[0]._id, status: 'Late' }, { student: students[1]._id, status: 'Excused' }] });

    const sum = await f.api('get', `/attendance/summary?offering=${offering._id}`, lectUser.token);
    const byId = Object.fromEntries(sum.body.data.map((r) => [r.student._id, r.percentage]));
    expect(byId[students[0]._id]).toBe(100); // Present + Late
    expect(byId[students[1]._id]).toBe(0); // Absent; Excused excluded from the denominator

    const other = await f.actor('lecturer', { staffId: (await f.makeLecturer())._id });
    expect((await f.api('post', '/attendance/sessions', other.token).send({ offering: offering._id, date: today() })).status).toBe(403);
    expect((await f.api('get', `/attendance/sessions/${sess.body.data._id}`, other.token)).status).toBe(403);
    expect((await f.api('put', `/attendance/sessions/${sess.body.data._id}/records`, other.token).send({ records: [{ student: students[0]._id, status: 'Present' }] })).status).toBe(403);
  });

  test('rejects future dates, non-enrolled students, invalid statuses and edits outside the window', async () => {
    const { admin, offering, students, lectUser } = await setup();
    const future = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
    expect((await f.api('post', '/attendance/sessions', lectUser.token).send({ offering: offering._id, date: future })).status).toBe(422);

    const sess = (await f.api('post', '/attendance/sessions', lectUser.token).send({ offering: offering._id, date: today() })).body.data;
    const outsider = await f.activeStudent(admin.token);
    expect((await f.api('put', `/attendance/sessions/${sess._id}/records`, lectUser.token).send({ records: [{ student: outsider._id, status: 'Present' }] })).status).toBe(422);
    expect((await f.api('put', `/attendance/sessions/${sess._id}/records`, lectUser.token).send({ records: [{ student: students[0]._id, status: 'Maybe' }] })).status).toBe(400);

    const old = new Date(Date.now() - 20 * 86400000).toISOString().slice(0, 10);
    const oldSess = (await f.api('post', '/attendance/sessions', lectUser.token).send({ offering: offering._id, date: old })).body.data;
    const late = await f.api('put', `/attendance/sessions/${oldSess._id}/records`, lectUser.token).send({ records: [{ student: students[0]._id, status: 'Present' }] });
    expect(late.status).toBe(422);
    expect(late.body.error.message).toMatch(/within 7 days/);
    // Academic affairs (timetable.manage) can amend
    const aa = await f.actor('academic_affairs_officer');
    expect((await f.api('put', `/attendance/sessions/${oldSess._id}/records`, aa.token).send({ records: [{ student: students[0]._id, status: 'Present' }] })).status).toBe(200);
  });

  test('students see only their own attendance through the portal', async () => {
    const { admin, students, offering, lectUser } = await setup();
    const sess = (await f.api('post', '/attendance/sessions', lectUser.token).send({ offering: offering._id, date: today() })).body.data;
    await f.api('put', `/attendance/sessions/${sess._id}/records`, lectUser.token).send({ records: [{ student: students[0]._id, status: 'Present' }, { student: students[1]._id, status: 'Absent' }] });
    await f.api('post', `/students/${students[0]._id}/account`, admin.token).send({ password: 'Str0ngPassw0rd!' });
    require('../models/User').updateOne({ studentId: students[0]._id }, { mustChangePassword: false }).exec();
    await new Promise((r) => setTimeout(r, 200));
    const tok = (await f.api('post', '/auth/login').send({ username: students[0].studentId.toLowerCase(), password: 'Str0ngPassw0rd!' })).body.data.accessToken;
    const att = await f.api('get', '/portal/attendance', tok);
    expect(att.status).toBe(200);
    expect(att.body.data).toHaveLength(1);
    expect(att.body.data[0].counts).toEqual({ Present: 1 });
    expect((await f.api('get', `/attendance/summary?offering=${offering._id}`, tok)).status).toBe(403);
    expect(await StudentAttendance.countDocuments({ student: students[1]._id })).toBe(1);
  });

  test('lecturer scope: sees only students enrolled in their own offerings', async () => {
    const { admin, lecturer, students, lectUser } = await setup();
    const stranger = await f.activeStudent(admin.token);
    const list = await f.api('get', '/students', lectUser.token);
    const ids = list.body.data.map((s) => s._id);
    expect(ids).toEqual(expect.arrayContaining(students.map((s) => s._id)));
    expect(ids).not.toContain(stranger._id);
    expect((await f.api('get', `/students/${stranger._id}`, lectUser.token)).status).toBe(404);
    expect(lecturer).toBeTruthy();
  });
});

describe('Dashboard', () => {
  test('statistics are computed from the database and limited to the user\'s permissions and scope', async () => {
    const admin = await f.actor('super_admin');
    const before = (await f.api('get', '/dashboard/summary', admin.token)).body.data;
    await f.activeStudent(admin.token, { sex: 'Male' });
    await f.createStudent(admin.token);
    const after = (await f.api('get', '/dashboard/summary', admin.token)).body.data;
    expect(after.students.total).toBe(before.students.total + 2);
    expect(after.students.byStatus.Active).toBe(before.students.byStatus.Active + 1);
    expect(after.students.byStatus.Applicant).toBe(before.students.byStatus.Applicant + 1);
    expect(after.students.newlyAdmitted).toBeGreaterThanOrEqual(0);
    expect(after.academic.faculties).toBeGreaterThan(0);
    expect(after.staff).toBeDefined();
    expect(after.students.byClassYearAndSex.reduce((a, r) => a + r.Male + r.Female, 0)).toBe(after.students.total);

    const lect = await f.actor('lecturer'); // has no staff.record.view
    const l = (await f.api('get', '/dashboard/summary', lect.token)).body.data;
    expect(l.staff).toBeUndefined();
    expect(l.students.total).toBe(0); // lecturer scope: no assigned students
    const aStudent = await f.actor('student');
    expect((await f.api('get', '/dashboard/summary', aStudent.token)).status).toBe(403);
    expect(await Student.countDocuments()).toBe(after.students.total);
  });
});
