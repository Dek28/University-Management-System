const mongoose = require('mongoose');
const { startDb, stopDb, resetUsers } = require('./helpers');
const f = require('./fixtures2');
const AuditLog = require('../models/AuditLog');
const { CounselingNote, StudentIdCard } = require('../models/affairs');
const { EventRegistration } = require('../models/events');

beforeAll(startDb);
afterAll(stopDb);
beforeEach(resetUsers);

const day = (n, h = 10) => { const d = new Date(Date.now() + n * 86400000); d.setUTCHours(h, 0, 0, 0); return d.toISOString(); };

async function affairsScene() {
  const admin = await f.actor('super_admin');
  const officer = await f.actor('student_affairs_officer');
  const officer2 = await f.actor('student_affairs_officer');
  const student = await f.activeStudent(admin.token);
  return { admin, officer, officer2, student };
}

describe('Student Affairs cases and confidentiality', () => {
  test('cases get numbers; counseling/welfare/disciplinary are confidential by default; complaints are not', async () => {
    const s = await affairsScene();
    const c = await f.api('post', '/affairs/cases', s.officer.token).send({ type: 'complaint', student: s.student._id, subject: 'Lab equipment is missing', description: 'Details' });
    expect(c.status).toBe(201);
    expect(c.body.data.caseNo).toMatch(/^SA-\d{4}-\d{5}$/);
    expect(c.body.data.confidential).toBe(false);
    const k = await f.api('post', '/affairs/cases', s.officer.token).send({ type: 'counseling', student: s.student._id, subject: 'Counseling session', assignedTo: s.officer.user._id });
    expect(k.body.data.confidential).toBe(true);
    expect((await f.api('post', '/affairs/cases', s.officer.token).send({ type: 'counseling', subject: 'No student given' })).status).toBe(400);
    expect((await f.api('post', '/affairs/cases', (await f.actor('lecturer')).token).send({ type: 'complaint', subject: 'Not allowed to open' })).status).toBe(403);
  });

  test('counseling notes are encrypted at rest, readable only by authorised staff, and every read is audited', async () => {
    const s = await affairsScene();
    const secret = 'Student reports severe anxiety about exams and family conflict';
    const c = (await f.api('post', '/affairs/cases', s.officer.token).send({ type: 'counseling', student: s.student._id, subject: 'Counseling session', assignedTo: s.officer.user._id })).body.data;
    expect((await f.api('post', `/affairs/cases/${c._id}/counseling`, s.officer.token).send({ text: secret })).status).toBe(201);

    const raw = await mongoose.connection.collection('counselingnotes').findOne({ case: new mongoose.Types.ObjectId(c._id) });
    expect(JSON.stringify(raw)).not.toMatch(/anxiety|family conflict/);
    expect(raw.ciphertext).toBeTruthy();
    expect(await CounselingNote.countDocuments({ case: c._id })).toBe(1);

    const read = await f.api('get', `/affairs/cases/${c._id}/counseling`, s.officer.token);
    expect(read.body.data[0].text).toBe(secret);
    expect(await AuditLog.findOne({ action: 'affairs.counseling.read', entityId: c._id, actor: s.officer.user._id })).toBeTruthy();

    // other roles, including the Super Administrator (counseling permission is explicit-only), cannot see the case or its notes
    expect((await f.api('get', `/affairs/cases/${c._id}`, s.admin.token)).status).toBe(404);
    expect((await f.api('get', `/affairs/cases/${c._id}/counseling`, s.admin.token)).status).toBe(403);
    const dean = await f.actor('dean');
    expect((await f.api('get', `/affairs/cases/${c._id}/counseling`, dean.token)).status).toBe(403);
    const list = await f.api('get', '/affairs/cases?type=counseling', s.admin.token);
    expect(list.body.data).toHaveLength(0);
    const granted = await f.actor('super_admin', { extraPermissions: ['affairs.counseling.view'] });
    expect((await f.api('get', `/affairs/cases/${c._id}/counseling`, granted.token)).body.data[0].text).toBe(secret);
    expect(await AuditLog.countDocuments({ action: 'affairs.counseling.read', entityId: c._id })).toBeGreaterThanOrEqual(2);
  });

  test('students submit requests through the portal and see only their own, without staff-internal notes', async () => {
    const s = await affairsScene();
    const other = await f.activeStudent(s.admin.token);
    const mine = await f.portalToken(s.admin, s.student);
    const theirs = await f.portalToken(s.admin, other);
    const c = await f.api('post', '/portal/affairs/cases', mine).send({ type: 'complaint', subject: 'Classroom is too hot', description: 'Room 3 has no fans' });
    expect(c.status).toBe(201);
    expect((await f.api('post', '/portal/affairs/cases', mine).send({ type: 'counseling', subject: 'Not a student option' })).status).toBe(400);
    expect((await f.api('post', '/portal/affairs/cases', mine).send({ type: 'welfare', subject: 'Need housing support' })).body.data.confidential).toBe(true);

    await f.api('post', `/affairs/cases/${c.body.data._id}/notes`, s.officer.token).send({ note: 'Internal: facilities already informed', internal: true });
    await f.api('post', `/affairs/cases/${c.body.data._id}/notes`, s.officer.token).send({ note: 'We are fixing the fans this week' });
    await f.api('patch', `/affairs/cases/${c.body.data._id}`, s.officer.token).send({ status: 'in_progress', assignedTo: s.officer.user._id });
    const view = await f.api('get', `/portal/affairs/cases/${c.body.data._id}`, mine);
    expect(JSON.stringify(view.body.data)).not.toMatch(/Internal: facilities/);
    expect(JSON.stringify(view.body.data)).toMatch(/fixing the fans/);
    expect(view.body.data.assignedTo).toBeUndefined();
    expect((await f.api('get', `/portal/affairs/cases/${c.body.data._id}`, theirs)).status).toBe(404);
    expect((await f.api('get', '/portal/affairs/cases', theirs)).body.data).toHaveLength(0);
    expect((await f.api('get', '/affairs/cases', mine)).status).toBe(403);
  });

  test('disciplinary records are restricted to authorised staff and audited', async () => {
    const s = await affairsScene();
    const rec = await f.api('post', '/affairs/disciplinary', s.officer.token).send({ student: s.student._id, offence: 'Cheating in a quiz', sanction: 'Written warning', examBan: false });
    expect(rec.status).toBe(201);
    expect((await f.api('post', '/affairs/disciplinary', s.officer.token).send({ student: s.student._id, offence: 'Late', sanction: 'Warning', startDate: day(5), endDate: day(1) })).status).toBe(400);
    expect((await f.api('get', `/affairs/disciplinary?student=${s.student._id}`, s.officer.token)).body.data).toHaveLength(1);
    expect((await f.api('get', '/affairs/disciplinary', s.admin.token)).status).toBe(403); // confidential, even for the Super Administrator
    expect(await AuditLog.findOne({ action: 'affairs.disciplinary.create' })).toBeTruthy();
  });

  test('clubs: unique names, only Admitted/Active members, leaders must be members; ID cards: one active card, reissue needs a reason', async () => {
    const s = await affairsScene();
    const club = await f.api('post', '/affairs/clubs', s.officer.token).send({ name: `Debate Club ${f.unique()}`, description: 'Weekly debates' });
    expect(club.status).toBe(201);
    expect((await f.api('post', '/affairs/clubs', s.officer.token).send({ name: club.body.data.name.toUpperCase() })).status).toBe(409);
    const applicant = await f.createStudent(s.admin.token);
    expect((await f.api('post', `/affairs/clubs/${club.body.data._id}/members`, s.officer.token).send({ student: applicant._id })).status).toBe(422);
    expect((await f.api('post', `/affairs/clubs/${club.body.data._id}/leaders`, s.officer.token).send({ student: s.student._id, role: 'President' })).status).toBe(422); // not a member yet
    expect((await f.api('post', `/affairs/clubs/${club.body.data._id}/members`, s.officer.token).send({ student: s.student._id })).status).toBe(201);
    expect((await f.api('post', `/affairs/clubs/${club.body.data._id}/leaders`, s.officer.token).send({ student: s.student._id, role: 'President' })).status).toBe(200);
    const listed = (await f.api('get', '/affairs/clubs', s.officer.token)).body.data.find((c) => c._id === club.body.data._id);
    expect(listed.members).toBe(1);

    const card = await f.api('post', `/affairs/id-cards/${s.student._id}`, s.officer.token).send({});
    expect(card.status).toBe(201);
    expect(card.body.data.cardNo).toMatch(/^IDC-\d{4}-\d{6}$/);
    expect((await f.api('post', `/affairs/id-cards/${s.student._id}`, s.officer.token).send({})).status).toBe(409);
    const re = await f.api('post', `/affairs/id-cards/${s.student._id}`, s.officer.token).send({ reason: 'Card lost on campus' });
    expect(re.status).toBe(201);
    expect(await StudentIdCard.countDocuments({ student: s.student._id, status: 'active' })).toBe(1);
    expect((await StudentIdCard.findById(card.body.data._id)).status).toBe('lost');
    expect((await f.api('get', '/affairs/report', s.officer.token)).body.data.activeClubs).toBeGreaterThanOrEqual(1);
  });

  test('printable ID card PDF: staff and the card owner only', async () => {
    const s = await affairsScene();
    const other = await f.activeStudent(s.admin.token);
    const mine = await f.portalToken(s.admin, s.student);
    const theirs = await f.portalToken(s.admin, other);
    expect((await f.api('get', '/portal/id-card.pdf', mine)).status).toBe(404); // nothing issued yet
    const card = (await f.api('post', `/affairs/id-cards/${s.student._id}`, s.officer.token).send({})).body.data;
    const bin = (r) => r.buffer(true).parse((res, cb) => { const d = []; res.on('data', (c) => d.push(c)); res.on('end', () => cb(null, Buffer.concat(d))); });
    const staff = await bin(f.api('get', `/affairs/id-cards/${card._id}/pdf`, s.officer.token));
    expect(staff.status).toBe(200);
    expect(staff.headers['content-type']).toMatch(/application\/pdf/);
    expect(staff.body.slice(0, 4).toString()).toBe('%PDF');
    const own = await bin(f.api('get', '/portal/id-card.pdf', mine));
    expect(own.status).toBe(200);
    expect(own.body.slice(0, 4).toString()).toBe('%PDF');
    const details = (await f.api('get', '/portal/id-card', mine)).body.data;
    expect(details).toHaveLength(1);
    expect(details[0]).toMatchObject({ cardNo: card.cardNo, status: 'active' });
    expect(details[0].issuedBy).toBeUndefined(); // only card details, nothing about staff
    expect((await f.api('get', '/portal/id-card', theirs)).body.data).toHaveLength(0);
    expect((await f.api('get', '/portal/id-card.pdf', theirs)).status).toBe(404); // another student never gets this card
    expect((await f.api('get', `/affairs/id-cards/${card._id}/pdf`, mine)).status).toBe(403); // students cannot use the staff route
  });

  test('public QR verification: signed link, minimal data, reflects replacement', async () => {
    const s = await affairsScene();
    const card = (await f.api('post', `/affairs/id-cards/${s.student._id}`, s.officer.token).send({})).body.data;
    const url = new URL(require('../services/affairs.service').idCardVerifyUrl(card.cardNo));
    const check = (no, sig) => f.api('get', `/verify/idcard/${no}${sig ? `?s=${sig}` : ''}`); // no token: public
    const sig = url.searchParams.get('s');
    const ok = await check(card.cardNo, sig);
    expect(ok.status).toBe(200);
    expect(ok.body.data).toMatchObject({ valid: true, status: 'active', cardNo: card.cardNo });
    expect(JSON.stringify(ok.body.data)).not.toMatch(new RegExp(s.student.studentId)); // no student number on a public page
    expect((await check(card.cardNo)).body.data.valid).toBe(false); // unsigned
    expect((await check(card.cardNo, 'deadbeefdeadbeef')).body.data.valid).toBe(false); // wrong signature
    await f.api('post', `/affairs/id-cards/${s.student._id}`, s.officer.token).send({ reason: 'Card damaged' });
    expect((await check(card.cardNo, sig)).body.data).toMatchObject({ valid: false, status: 'replaced' }); // the old card stops verifying
  });
});

describe('Events', () => {
  const body = (over = {}) => ({ title: `Seminar ${f.unique()}`, type: 'seminar', description: 'Innovation in education', venue: 'Main Hall', startAt: day(7), endAt: day(7, 12), ...over });

  test('create, edit, publish and cancel; drafts are invisible to participants; invalid dates and states are refused', async () => {
    const mgr = await f.actor('event_manager');
    const admin = await f.actor('super_admin');
    const student = await f.activeStudent(admin.token);
    const portal = await f.portalToken(admin, student);
    expect((await f.api('post', '/events', mgr.token).send(body({ endAt: day(6) }))).status).toBe(400);
    expect((await f.api('post', '/events', (await f.actor('lecturer')).token).send(body())).status).toBe(403);
    const ev = (await f.api('post', '/events', mgr.token).send(body())).body.data;
    expect(ev.status).toBe('draft');
    expect((await f.api('get', '/events/open', portal)).body.data.map((e) => e._id)).not.toContain(ev._id);
    expect((await f.api('post', `/events/${ev._id}/register`, portal)).status).toBe(404);
    expect((await f.api('post', `/events/${ev._id}/status`, mgr.token).send({ status: 'completed' })).status).toBe(409);
    expect((await f.api('post', `/events/${ev._id}/status`, mgr.token).send({ status: 'published' })).body.data.status).toBe('published');
    expect((await f.api('get', '/events/open', portal)).body.data.map((e) => e._id)).toContain(ev._id);
    expect((await f.api('patch', `/events/${ev._id}`, mgr.token).send({ venue: 'Auditorium' })).body.data.venue).toBe('Auditorium');
    expect((await f.api('get', '/events', portal)).status).toBe(403); // the full list (with drafts) is for event managers
    const c = await f.api('post', `/events/${ev._id}/status`, mgr.token).send({ status: 'cancelled', reason: 'Speaker unavailable' });
    expect(c.body.data.status).toBe('cancelled');
    expect((await f.api('patch', `/events/${ev._id}`, mgr.token).send({ venue: 'X' })).status).toBe(422);
    expect((await f.api('get', '/events/open', portal)).body.data.map((e) => e._id)).not.toContain(ev._id);
  });

  test('registration: students and staff register for themselves; capacity, deadline and duplicates are enforced; cancel and re-register', async () => {
    const mgr = await f.actor('event_manager');
    const admin = await f.actor('super_admin');
    const [s1, s2] = [await f.activeStudent(admin.token), await f.activeStudent(admin.token)];
    const [p1, p2] = [await f.portalToken(admin, s1), await f.portalToken(admin, s2)];
    const ev = (await f.api('post', '/events', mgr.token).send(body({ capacity: 1 }))).body.data;
    await f.api('post', `/events/${ev._id}/status`, mgr.token).send({ status: 'published' });
    expect((await f.api('post', `/events/${ev._id}/register`, p1)).status).toBe(201);
    expect((await f.api('post', `/events/${ev._id}/register`, p1)).status).toBe(201); // registering twice is idempotent, even when the event is full
    expect(await EventRegistration.countDocuments({ event: ev._id, participant: s1._id })).toBe(1);
    const full = await f.api('post', `/events/${ev._id}/register`, p2);
    expect(full.status).toBe(422);
    expect(full.body.error.message).toMatch(/full/);
    expect((await f.api('delete', `/events/${ev._id}/register`, p1)).body.data.status).toBe('cancelled');
    expect((await f.api('post', `/events/${ev._id}/register`, p2)).status).toBe(201);

    const lecturer = await f.makeLecturer();
    const lectUser = await f.actor('lecturer', { staffId: lecturer._id });
    const open = await f.api('post', '/events', mgr.token).send(body({ title: 'Staff workshop' }));
    await f.api('post', `/events/${open.body.data._id}/status`, mgr.token).send({ status: 'published' });
    expect((await f.api('post', `/events/${open.body.data._id}/register`, lectUser.token)).status).toBe(201);
    expect((await f.api('post', `/events/${open.body.data._id}/register`, mgr.token)).status).toBe(403); // account not linked to staff or student

    const closed = (await f.api('post', '/events', mgr.token).send(body({ registrationDeadline: day(1), startAt: day(7) }))).body.data;
    await f.api('post', `/events/${closed._id}/status`, mgr.token).send({ status: 'published' });
    await require('../models/events').Event.updateOne({ _id: closed._id }, { registrationDeadline: new Date(Date.now() - 3600000) });
    expect((await f.api('post', `/events/${closed._id}/register`, p1)).status).toBe(422);
  });

  test('audience: faculty-restricted and staff-only events are visible only to the right people', async () => {
    const mgr = await f.actor('event_manager');
    const admin = await f.actor('super_admin');
    const a = await f.academic();
    const { Faculty } = require('../models/academic');
    const other = await Faculty.create({ university: a.faculty.university, code: `Z${f.unique()}`.toUpperCase().slice(0, 8), name: 'Elsewhere' });
    const student = await f.activeStudent(admin.token);
    const portal = await f.portalToken(admin, student);
    const mine = (await f.api('post', '/events', mgr.token).send(body({ title: 'Health Science orientation', audience: { all: false, faculties: [String(a.faculty._id)] } }))).body.data;
    const notMine = (await f.api('post', '/events', mgr.token).send(body({ title: 'Other faculty orientation', audience: { all: false, faculties: [String(other._id)] } }))).body.data;
    const staffOnly = (await f.api('post', '/events', mgr.token).send(body({ title: 'Staff meeting', audience: { all: true, students: false } }))).body.data;
    for (const e of [mine, notMine, staffOnly]) await f.api('post', `/events/${e._id}/status`, mgr.token).send({ status: 'published' });
    const ids = (await f.api('get', '/events/open', portal)).body.data.map((e) => e._id);
    expect(ids).toContain(mine._id);
    expect(ids).not.toContain(notMine._id);
    expect(ids).not.toContain(staffOnly._id);
    expect((await f.api('post', `/events/${notMine._id}/register`, portal)).status).toBe(404);
  });

  test('participants, check-in attendance and the event report; announcements reach the right audience', async () => {
    const mgr = await f.actor('event_manager');
    const admin = await f.actor('super_admin');
    const student = await f.activeStudent(admin.token);
    const portal = await f.portalToken(admin, student);
    const ev = (await f.api('post', '/events', mgr.token).send(body())).body.data;
    await f.api('post', `/events/${ev._id}/status`, mgr.token).send({ status: 'published' });
    await f.api('post', `/events/${ev._id}/register`, portal);
    const parts = (await f.api('get', `/events/${ev._id}/participants`, mgr.token)).body.data;
    expect(parts).toHaveLength(1);
    expect(parts[0]).toMatchObject({ type: 'student', code: student.studentId });
    expect((await f.api('get', `/events/${ev._id}/participants`, portal)).status).toBe(403);
    const ci = await f.api('post', `/events/${ev._id}/attendance/${parts[0]._id}`, mgr.token).send({});
    expect(ci.body.data.attended).toBe(true);
    const rep = (await f.api('get', `/events/${ev._id}/report`, mgr.token)).body.data;
    expect(rep).toMatchObject({ registered: 1, attended: 1, attendanceRate: 100, students: 1, staff: 0 });

    await f.api('post', '/announcements', mgr.token).send({ title: 'Registration week', body: 'Registration opens Monday', audience: { students: true, staff: false } });
    await f.api('post', '/announcements', mgr.token).send({ title: 'Staff only note', body: 'Staff meeting Friday', audience: { students: false, staff: true } });
    const titles = (await f.api('get', '/portal/announcements', portal)).body.data.map((a) => a.title);
    expect(titles).toContain('Registration week');
    expect(titles).not.toContain('Staff only note');
    expect((await f.api('post', '/announcements', portal).send({ title: 'Hacked', body: 'x y z' })).status).toBe(403);
  });

  test('the dashboard lists upcoming published events and pending workflow cases for authorised roles', async () => {
    const mgr = await f.actor('event_manager');
    const ev = (await f.api('post', '/events', mgr.token).send(body({ title: 'Graduation ceremony', type: 'graduation', startAt: new Date(Date.now() + 3600000).toISOString(), endAt: new Date(Date.now() + 7200000).toISOString() }))).body.data;
    await f.api('post', `/events/${ev._id}/status`, mgr.token).send({ status: 'published' });
    const dash = (await f.api('get', '/dashboard/summary', mgr.token)).body.data;
    expect(dash.upcomingEvents.map((e) => e.title)).toContain('Graduation ceremony');
    expect(dash.workflows).toBeUndefined(); // event managers do not see student-case counts
    const registrar = await f.actor('registrar');
    expect((await f.api('get', '/dashboard/summary', registrar.token)).body.data.workflows).toMatchObject({ overdueReturns: expect.any(Number), pendingGraduations: expect.any(Number) });
  });
});
