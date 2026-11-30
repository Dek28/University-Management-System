const request = require('supertest');
const { startDb, stopDb, resetUsers, app } = require('./helpers');
const f = require('./fixtures');
const AuditLog = require('../models/AuditLog');
const Student = require('../models/Student');
const { StudentStatusHistory } = require('../models/operations');
const { Faculty, Department } = require('../models/academic');

beforeAll(startDb);
afterAll(stopDb);
beforeEach(resetUsers);

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 2)]);

describe('Student admission and registration', () => {
  test('registers a student with a generated permanent ID, initial status history and audit entry', async () => {
    const { token } = await f.actor('registrar');
    const s = await f.createStudent(token);
    expect(s.studentId).toMatch(/^STU2026\d{4}$/);
    expect(s.status).toBe('Applicant');
    expect(s.placements).toHaveLength(1);
    const hist = await StudentStatusHistory.find({ student: s._id });
    expect(hist).toHaveLength(1);
    expect(hist[0]).toMatchObject({ from: null, to: 'Applicant', sourceType: 'admission' });
    expect(await AuditLog.findOne({ action: 'student.create', entityId: s._id })).toBeTruthy();
  });

  test('concurrent registrations never produce duplicate student IDs', async () => {
    const { token } = await f.actor('registrar');
    const payloads = await Promise.all(Array.from({ length: 8 }, () => f.studentPayload()));
    const results = await Promise.all(payloads.map((p) => f.api('post', '/students', token).send(p)));
    expect(results.every((r) => r.status === 201)).toBe(true);
    const ids = results.map((r) => r.body.data.studentId);
    expect(new Set(ids).size).toBe(8);
  });

  test('manual IDs are validated and cannot duplicate an existing ID', async () => {
    const { token } = await f.actor('registrar');
    await f.createStudent(token, { studentId: 'STU2026777' });
    const dup = await f.api('post', '/students', token).send(await f.studentPayload({ studentId: 'STU2026777' }));
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('DUPLICATE');
    const bad = await f.api('post', '/students', token).send(await f.studentPayload({ studentId: 'ABC1' }));
    expect(bad.status).toBe(400);
  });

  test('duplicate email/phone is blocked; same name + mother needs an override reason that is audited', async () => {
    const { token } = await f.actor('registrar');
    const first = await f.createStudent(token);
    const sameEmail = await f.api('post', '/students', token).send(await f.studentPayload({ email: first.email }));
    expect(sameEmail.status).toBe(409);
    expect(sameEmail.body.error.code).toBe('DUPLICATE');

    const twin = await f.studentPayload({ fullName: first.fullName, motherName: first.motherName });
    const suspected = await f.api('post', '/students', token).send(twin);
    expect(suspected.status).toBe(409);
    expect(suspected.body.error.code).toBe('DUPLICATE_SUSPECTED');
    expect(suspected.body.error.details[0].studentId).toBe(first.studentId);

    const forced = await f.api('post', '/students', token).send({ ...twin, overrideReason: 'Different person, same names' });
    expect(forced.status).toBe(201);
    expect((await AuditLog.findOne({ action: 'student.create', entityId: forced.body.data._id })).reason).toMatch(/Different person/);
  });

  test('rejects inconsistent academic placement and unknown lookup values', async () => {
    const { token } = await f.actor('registrar');
    const a = await f.academic();
    const otherDept = await Department.findOne({ code: 'MID' });
    const wrongDept = await f.api('post', '/students', token).send(await f.studentPayload({ department: String(otherDept._id) }));
    expect(wrongDept.status).toBe(400);
    expect(JSON.stringify(wrongDept.body.error.details)).toMatch(/Program does not belong/);

    const otherFaculty = await Faculty.create({ university: a.faculty.university, code: 'OTH', name: 'Other Faculty' });
    const wrongFaculty = await f.api('post', '/students', token).send(await f.studentPayload({ faculty: String(otherFaculty._id) }));
    expect(JSON.stringify(wrongFaculty.body.error.details)).toMatch(/Department does not belong/);

    const badClassYear = await f.api('post', '/students', token).send(await f.studentPayload({ classYear: 'Year Nine' }));
    expect(badClassYear.status).toBe(400);
    const badDistrict = await f.api('post', '/students', token).send(await f.studentPayload({ address: { district: 'Atlantis' } }));
    expect(JSON.stringify(badDistrict.body.error.details)).toMatch(/not an allowed district/);
  });

  test('required fields from the admission form are enforced', async () => {
    const { token } = await f.actor('registrar');
    const p = await f.studentPayload();
    delete p.motherName; delete p.address; delete p.admission;
    const res = await f.api('post', '/students', token).send(p);
    expect(res.status).toBe(400);
    const fields = res.body.error.details.map((d) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['body.motherName', 'body.address', 'body.admission']));
  });

  test('update works, is audited with before/after, and cannot change status or ID', async () => {
    const { token } = await f.actor('registrar');
    const s = await f.createStudent(token);
    const upd = await f.api('patch', `/students/${s._id}`, token).send({ address: { district: 'Hodan', street: 'New street' }, version: s.__v });
    expect(upd.status).toBe(200);
    expect(upd.body.data.address.district).toBe('Hodan');
    const entry = await AuditLog.findOne({ action: 'student.update', entityId: s._id });
    expect(entry.before.address.district).toBe('Huriwa');
    expect(entry.after.address.district).toBe('Hodan');

    expect((await f.api('patch', `/students/${s._id}`, token).send({ status: 'Graduated' })).status).toBe(400);
    expect((await f.api('patch', `/students/${s._id}`, token).send({ studentId: 'STU20269999' })).status).toBe(400);
    const stale = await f.api('patch', `/students/${s._id}`, token).send({ fullName: 'Someone Else Entirely', version: s.__v });
    expect(stale.status).toBe(409);
  });

  test('changing academic placement keeps the placement history', async () => {
    const { token } = await f.actor('registrar');
    const s = await f.createStudent(token);
    const res = await f.api('patch', `/students/${s._id}`, token).send({ classYear: 'Year One' });
    expect(res.status).toBe(200);
    expect(res.body.data.placements).toHaveLength(2);
    expect(res.body.data.placements[0].to).toBeTruthy();
  });

  test('search, filter, sort and server-side pagination', async () => {
    const { token } = await f.actor('registrar');
    const a = await f.createStudent(token, { fullName: 'Zeta Searchable Person' });
    await f.createStudent(token);
    const q = await f.api('get', '/students?q=zeta searchable', token);
    expect(q.body.data.map((s) => s.studentId)).toContain(a.studentId);
    const byId = await f.api('get', `/students?q=${a.studentId}`, token);
    expect(byId.body.data).toHaveLength(1);
    const page = await f.api('get', '/students?limit=1&page=2&sort=fullName', token);
    expect(page.body.data).toHaveLength(1);
    expect(page.body.meta).toMatchObject({ page: 2, limit: 1 });
    expect(page.body.meta.total).toBeGreaterThan(1);
    expect((await f.api('get', '/students?status=Graduated', token)).body.data).toHaveLength(0);
  });
});

describe('Student lifecycle (Phase 4 part)', () => {
  test('Applicant -> Admitted -> Active with full status history; illegal jumps are rejected', async () => {
    const { token } = await f.actor('registrar');
    const s = await f.createStudent(token);
    const early = await f.api('post', `/students/${s._id}/activate`, token).send({ reason: 'Too early' });
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe('INVALID_STATUS_TRANSITION');

    const admitted = await f.api('post', `/students/${s._id}/admit`, token).send({ reason: 'Admission approved' });
    expect(admitted.body.data.status).toBe('Admitted');
    expect((await f.api('post', `/students/${s._id}/admit`, token).send({ reason: 'again' })).status).toBe(409);
    const active = await f.api('post', `/students/${s._id}/activate`, token).send({ reason: 'Registered' });
    expect(active.body.data.status).toBe('Active');

    const hist = await f.api('get', `/students/${s._id}/status-history`, token);
    expect(hist.body.data.map((h) => `${h.from}>${h.to}`).reverse()).toEqual(['null>Applicant', 'Applicant>Admitted', 'Admitted>Active']);
    expect(hist.body.data[0].initiatedBy.fullName).toBeTruthy();
    expect(await AuditLog.countDocuments({ action: 'student.status.change', entityId: s._id })).toBe(2);
  });

  test('cannot become Active without a date of birth; reason is mandatory', async () => {
    const { token } = await f.actor('registrar');
    const s = await f.createStudent(token, { dateOfBirth: '' });
    await f.api('post', `/students/${s._id}/admit`, token).send({ reason: 'ok ok' });
    const res = await f.api('post', `/students/${s._id}/activate`, token).send({ reason: 'Registered' });
    expect(res.status).toBe(422);
    expect((await f.api('post', `/students/${s._id}/admit`, token).send({})).status).toBe(400);
    const direct = await f.api('post', '/students', token).send(await f.studentPayload({ dateOfBirth: '', status: 'Active' }));
    expect(direct.status).toBe(422);
  });

  test('status is only writable through the lifecycle service (no generic route can set it)', async () => {
    const { token } = await f.actor('super_admin');
    const s = await f.createStudent(token);
    expect((await f.api('patch', `/students/${s._id}`, token).send({ status: 'Active' })).status).toBe(400);
    const lifecycle = require('../services/lifecycle.service');
    expect(lifecycle.canTransition('Graduated', 'Active')).toBe(false);
    expect(lifecycle.canTransition('Suspended', 'DroppedOut')).toBe(true);
    expect(lifecycle.canTransition('Active', 'Applicant')).toBe(false);
  });
});

describe('Authorization and data scope', () => {
  test('roles without student permissions are refused; admissions officer can register but registrar-only actions need the permission', async () => {
    const lect = await f.actor('lecturer');
    expect((await f.api('post', '/students', lect.token).send(await f.studentPayload())).status).toBe(403);
    const fin = await f.actor('finance_officer');
    expect((await f.api('post', '/students', fin.token).send(await f.studentPayload())).status).toBe(403);
    const adm = await f.actor('admissions_officer');
    const s = await f.createStudent(adm.token);
    expect((await f.api('post', `/students/${s._id}/admit`, adm.token).send({ reason: 'Approved' })).status).toBe(200);
    const mgmt = await f.actor('university_management');
    expect((await f.api('post', `/students/${s._id}/activate`, mgmt.token).send({ reason: 'x y z' })).status).toBe(403);
    expect((await f.api('patch', `/students/${s._id}`, mgmt.token).send({ classYear: 'Year One' })).status).toBe(403);
  });

  test('dean sees only students of the faculty in their scope; without scope sees none', async () => {
    const admin = await f.actor('super_admin');
    const s = await f.createStudent(admin.token);
    const a = await f.academic();
    const dean = await f.actor('dean', { scope: { facultyIds: [a.faculty._id] } });
    expect((await f.api('get', '/students', dean.token)).body.data.map((x) => x._id)).toContain(s._id);
    expect((await f.api('get', `/students/${s._id}`, dean.token)).status).toBe(200);

    const other = await Faculty.create({ university: a.faculty.university, code: 'ZZZ', name: 'Zed Faculty' });
    const otherDean = await f.actor('dean', { scope: { facultyIds: [other._id] } });
    expect((await f.api('get', '/students', otherDean.token)).body.data).toHaveLength(0);
    expect((await f.api('get', `/students/${s._id}`, otherDean.token)).status).toBe(404);
    const noScope = await f.actor('dean');
    expect((await f.api('get', '/students', noScope.token)).body.meta.total).toBe(0);
  });

  test('scope cannot be widened by request filters, and an out-of-scope id never returns a different record', async () => {
    const admin = await f.actor('super_admin');
    const a = await f.academic();
    const mine = await f.createStudent(admin.token);
    const other = await Faculty.create({ university: a.faculty.university, code: 'SCP', name: 'Scope Faculty' });
    const dean = await f.actor('dean', { scope: { facultyIds: [other._id] } });
    // dean of ANOTHER faculty asks for the first faculty's students explicitly
    const widened = await f.api('get', `/students?faculty=${a.faculty._id}`, dean.token);
    expect(widened.body.data).toHaveLength(0);
    expect((await f.api('get', `/students/${mine._id}`, dean.token)).status).toBe(404);

    // lecturer scope ("assigned") also constrains _id: a stranger's id must be 404, not another student's record
    const lecturer = await f.makeLecturer();
    const { offering } = await f.offeringFor(admin.token, { lecturer });
    const enrolled = await f.activeStudent(admin.token);
    await f.api('post', '/enrollments', admin.token).send({ student: enrolled._id, offering: offering._id });
    const lect = await f.actor('lecturer', { staffId: lecturer._id });
    const stranger = await f.createStudent(admin.token);
    expect((await f.api('get', `/students/${stranger._id}`, lect.token)).status).toBe(404);
    const own = await f.api('get', `/students/${enrolled._id}`, lect.token);
    expect(own.status).toBe(200);
    expect(own.body.data._id).toBe(enrolled._id);
  });

  test('a student account cannot use staff student endpoints or read another student\'s data', async () => {
    const admin = await f.actor('super_admin');
    const mine = await f.activeStudent(admin.token);
    const theirs = await f.activeStudent(admin.token);
    const acct = await f.api('post', `/students/${mine._id}/account`, admin.token).send({ password: 'Str0ngPassw0rd!' });
    expect(acct.status).toBe(201);
    const login = await f.api('post', '/auth/login').send({ username: acct.body.data.username, password: 'Str0ngPassw0rd!' });
    const { token } = { token: login.body.data.accessToken };
    expect(login.body.data.user.mustChangePassword).toBe(true);
    await f.api('post', '/auth/change-password', token).send({ currentPassword: 'Str0ngPassw0rd!', newPassword: 'N3wStrongPassword' });
    const t2 = (await f.api('post', '/auth/login').send({ username: acct.body.data.username, password: 'N3wStrongPassword' })).body.data.accessToken;

    expect((await f.api('get', '/students', t2)).status).toBe(403);
    expect((await f.api('get', `/students/${theirs._id}`, t2)).status).toBe(403);
    const me = await f.api('get', '/portal/me', t2);
    expect(me.status).toBe(200);
    expect(me.body.data.studentId).toBe(mine.studentId);
    expect(me.body.data.admission.verifiedBy).toBeUndefined();
    // Staff cannot use the portal endpoints either.
    expect((await f.api('get', '/portal/me', admin.token)).status).toBe(403);
  });

  test('portal contact update is limited to contact fields and is audited', async () => {
    const admin = await f.actor('super_admin');
    const s = await f.activeStudent(admin.token);
    await f.api('post', `/students/${s._id}/account`, admin.token).send({ password: 'Str0ngPassw0rd!' });
    const User = require('../models/User');
    await User.updateOne({ studentId: s._id }, { mustChangePassword: false });
    const tok = (await f.api('post', '/auth/login').send({ username: s.studentId.toLowerCase(), password: 'Str0ngPassw0rd!' })).body.data.accessToken;
    const ok = await f.api('patch', '/portal/me/contact', tok).send({ phone: '0617111222', street: 'Updated street' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.address.street).toBe('Updated street');
    expect((await f.api('patch', '/portal/me/contact', tok).send({ status: 'Graduated', fullName: 'Hacker' })).status).toBe(400);
    expect(await AuditLog.findOne({ action: 'portal.contact.update', entityId: s._id })).toBeTruthy();
  });
});

describe('Uploads', () => {
  test('photo upload validates content (not the file name), size and stores securely; access follows scope', async () => {
    const admin = await f.actor('super_admin');
    const s = await f.createStudent(admin.token);
    const post = (buf, name) => request(app).post(`/api/v1/students/${s._id}/photo`).set('Authorization', `Bearer ${admin.token}`).attach('file', buf, name);

    expect((await post(Buffer.from('MZ executable pretending to be an image'.padEnd(300, 'x')), 'virus.jpg')).status).toBe(415);
    expect((await post(Buffer.concat([JPEG, Buffer.alloc(3 * 1024 * 1024)]), 'big.jpg')).status).toBe(413);
    const ok = await post(JPEG, 'me.exe'); // wrong extension but real JPEG content
    expect(ok.status).toBe(200);
    expect(ok.body.data.mime).toBe('image/jpeg');
    expect(ok.body.data.storageKey).toMatch(/\.jpg$/);

    const file = await f.api('get', `/files/${ok.body.data._id}`, admin.token);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toMatch(/image\/jpeg/);
    expect(file.headers['x-content-type-options']).toBe('nosniff');

    const lect = await f.actor('lecturer'); // lecturer has no assigned students -> out of scope
    expect((await f.api('get', `/files/${ok.body.data._id}`, lect.token)).status).toBe(404);
    expect((await f.api('get', `/files/${ok.body.data._id}`)).status).toBe(401);
  });

  test('documents: PDF accepted, confidential ones need document permission, removal is soft', async () => {
    const admin = await f.actor('super_admin');
    const s = await f.createStudent(admin.token);
    const PDF = Buffer.from('%PDF-1.4\n' + 'x'.repeat(100));
    const up = await request(app).post(`/api/v1/students/${s._id}/documents`).set('Authorization', `Bearer ${admin.token}`)
      .field('type', 'medical').field('confidential', 'true').attach('file', PDF, 'report.pdf');
    expect(up.status).toBe(201);
    const fileId = up.body.data.file._id;

    const reg = await f.actor('registrar');
    expect((await f.api('get', `/files/${fileId}`, reg.token)).status).toBe(200); // registrar holds student.document.view
    const dean = await f.actor('dean', { scope: { facultyIds: [(await f.academic()).faculty._id] } });
    expect((await f.api('get', `/files/${fileId}`, dean.token)).status).toBe(404); // dean has no document permission

    expect((await f.api('delete', `/students/${s._id}/documents/${up.body.data._id}`, admin.token)).status).toBe(204);
    expect((await f.api('get', `/students/${s._id}/documents`, admin.token)).body.data).toHaveLength(0);
    expect(await require('../models/operations').StudentDocument.countDocuments({ _id: up.body.data._id })).toBe(1);
  });
});

describe('Export and print', () => {
  test('Excel export contains the 32 form columns and respects filters; PDF profile renders', async () => {
    const admin = await f.actor('super_admin');
    const s = await f.createStudent(admin.token);
    const xl = await request(app).get('/api/v1/students?format=xlsx&limit=100').set('Authorization', `Bearer ${admin.token}`).buffer().parse((res, cb) => { const d = []; res.on('data', (c) => d.push(c)); res.on('end', () => cb(null, Buffer.concat(d))); });
    expect(xl.status).toBe(200);
    expect(xl.body.slice(0, 2).toString()).toBe('PK');
    const ExcelJS = require('exceljs');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xl.body);
    const header = wb.worksheets[0].getRow(1).values.slice(1);
    expect(header).toHaveLength(32);
    expect(header).toEqual(expect.arrayContaining(['Student ID Number', "Mother's Name", 'Language of Instruction', 'Student Status']));
    const ids = []; wb.worksheets[0].eachRow((r) => ids.push(r.getCell(3).value));
    expect(ids).toContain(s.studentId);

    const pdf = await request(app).get(`/api/v1/students/${s._id}/print`).set('Authorization', `Bearer ${admin.token}`).buffer().parse((res, cb) => { const d = []; res.on('data', (c) => d.push(c)); res.on('end', () => cb(null, Buffer.concat(d))); });
    expect(pdf.status).toBe(200);
    expect(pdf.body.slice(0, 5).toString()).toBe('%PDF-');
    const lect = await f.actor('lecturer');
    expect((await f.api('get', `/students/${s._id}/print`, lect.token)).status).toBe(403);
  });
});

describe('Excel import (admissions form)', () => {
  async function workbook(rows) {
    const ExcelJS = require('exceljs');
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Class 2026');
    ws.getCell('B1').value = 'SOS COLLEGE OF HEALTH SCIENCE UNIVERSITY';
    const headers = ['Source of information', 'Verified by', 'Student ID Number', 'Student Name', 'Mother Name', 'Sex', 'Birth Date', 'Student Photo', 'Nationality', 'District Adress', 'Street Adress', 'Student Phone', 'Student Email', 'Guardian 1 Phone#', 'Relationship', 'Emergence Contact Name', 'Emergence Contact Phone', 'Enrollment Date', 'Certificate Type', 'School Roll Number', 'Certifcate attachment', 'University', 'Faculty', 'Department', 'Program', 'Degree', 'Academic Year', 'Class Year', 'Semester', 'Mode Of Study', 'Language Of Instruction', 'Status'];
    ws.addRow([]); ws.addRow([]); ws.addRow([]);
    ws.addRow(headers);
    rows.forEach((r) => ws.addRow(headers.map((h) => r[h] ?? '')));
    return Buffer.from(await wb.xlsx.writeBuffer());
  }
  const row = (n, over = {}) => ({
    'Source of information': 'facebook', 'Verified by': 'Abukar', 'Student Name': `Import Person ${n}`, 'Mother Name': `Import Mother ${n}`, Sex: 'Female', 'Birth Date': '21/2/2007',
    Nationality: 'Somali', 'District Adress': 'Yaqshid', 'Street Adress': 'warshadaha', 'Student Email': `imp${n}${Date.now()}@example.com`, 'Guardian 1 Phone#': '619503300/615538490',
    Relationship: 'Brother', 'Certificate Type': 'Secondary Certificate', University: 'U144', Faculty: 'Faculty of Health Science', Department: 'Nursing', Program: 'Bachelor of Health Science',
    Degree: 'Bachelor', 'Academic Year': '2026-2027', 'Class Year': 'Foundation Year', Semester: 'Semester One', 'Mode Of Study': 'Full time', 'Language Of Instruction': 'English', Status: 'Learning', ...over,
  });

  test('dry run reports ready / error / warning rows without writing; commit imports only valid rows; re-import finds duplicates', async () => {
    const admin = await f.actor('super_admin');
    const buf = await workbook([row(1), row(2, { 'Birth Date': '' }), row(3, { Department: 'Astrology' })]);
    const before = await Student.countDocuments();
    const dry = await request(app).post('/api/v1/students/import/dry-run').set('Authorization', `Bearer ${admin.token}`).attach('file', buf, 'form.xlsx');
    expect(dry.status).toBe(200);
    expect(dry.body.data.summary).toMatchObject({ total: 3, ready: 2, errors: 1 });
    expect(dry.body.data.rows[1].warnings.join()).toMatch(/imported as Admitted/);
    expect(dry.body.data.rows[2].errors.join()).toMatch(/Unknown department/);
    expect(await Student.countDocuments()).toBe(before);

    const commit = await request(app).post('/api/v1/students/import').set('Authorization', `Bearer ${admin.token}`).attach('file', buf, 'form.xlsx');
    expect(commit.body.data.summary).toMatchObject({ imported: 2, skipped: 1 });
    expect(await Student.countDocuments()).toBe(before + 2);
    const imported = await Student.findOne({ fullName: 'Import Person 1' });
    expect(imported.status).toBe('Active'); // "Learning" -> Active
    expect(imported.guardians[0].phones).toEqual(['619503300', '615538490']);
    expect(imported.admission.verifiedByText).toBe('Abukar');
    expect((await Student.findOne({ fullName: 'Import Person 2' })).status).toBe('Admitted'); // no DOB

    const again = await request(app).post('/api/v1/students/import/dry-run').set('Authorization', `Bearer ${admin.token}`).attach('file', buf, 'form.xlsx');
    expect(again.body.data.summary.duplicates).toBe(2);
  });

  test('requires the import permission and a real admissions-form workbook', async () => {
    const lect = await f.actor('lecturer');
    expect((await request(app).post('/api/v1/students/import/dry-run').set('Authorization', `Bearer ${lect.token}`).attach('file', Buffer.from('x'), 'a.xlsx')).status).toBe(403);
    const admin = await f.actor('super_admin');
    const bad = await request(app).post('/api/v1/students/import/dry-run').set('Authorization', `Bearer ${admin.token}`).attach('file', Buffer.from('not excel'), 'a.xlsx');
    expect(bad.status).toBe(400);
  });
});
