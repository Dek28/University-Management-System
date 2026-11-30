const f = require('./fixtures');
const { AssessmentType, Exam } = require('../models/exams');
const { Enrollment } = require('../models/operations');
const User = require('../models/User');

const { api, academic } = f;

/** Offering + registered Active students (via the real endpoints) + a lecturer user linked to the offering. */
async function courseWithStudents(admin, count = 2, { credits = 3 } = {}) {
  const course = await f.makeCourse(admin.token, { creditHours: credits });
  const lecturer = await f.makeLecturer();
  const { offering } = await f.offeringFor(admin.token, { lecturer, course });
  const students = [];
  for (let i = 0; i < count; i += 1) {
    const s = await f.activeStudent(admin.token);
    const r = await api('post', '/enrollments', admin.token).send({ student: s._id, offering: offering._id });
    if (r.status !== 201) throw new Error(`enroll failed ${JSON.stringify(r.body)}`);
    students.push(s);
  }
  const lectUser = await f.actor('lecturer', { staffId: lecturer._id });
  return { course, lecturer, offering, students, lectUser };
}

async function setComponents(token, offering, comps = [{ name: 'Continuous assessment', maxMark: 40, weight: 40 }, { name: 'Final exam', maxMark: 60, weight: 60 }]) {
  const r = await api('put', `/offerings/${offering._id}/components`, token).send({ components: comps });
  if (r.status !== 200) throw new Error(`components failed ${JSON.stringify(r.body)}`);
  return r.body.data;
}

/** Enters the marks and walks the results through submit -> approve -> publish with the given actors. */
async function enterAndPublish(ctx, comps, totals, { approver, publisher }) {
  const entries = [];
  ctx.students.forEach((s, i) => comps.forEach((c) => entries.push({ student: s._id, component: c._id, mark: totals[i][c.name === 'Continuous assessment' ? 0 : 1] })));
  const e = await api('put', `/offerings/${ctx.offering._id}/marks`, ctx.lectUser.token).send({ entries });
  if (e.status !== 200) throw new Error(`enter failed ${JSON.stringify(e.body)}`);
  const s = await api('post', `/offerings/${ctx.offering._id}/results/submit`, ctx.lectUser.token);
  if (s.status !== 200) throw new Error(`submit failed ${JSON.stringify(s.body)}`);
  const a = await api('post', `/offerings/${ctx.offering._id}/results/approve`, approver.token);
  if (a.status !== 200) throw new Error(`approve failed ${JSON.stringify(a.body)}`);
  const p = await api('post', `/offerings/${ctx.offering._id}/results/publish`, publisher.token);
  if (p.status !== 200) throw new Error(`publish failed ${JSON.stringify(p.body)}`);
}

/** Fee category + structure for BSc Nursing / Foundation Year / Semester One. Amounts are in cents. */
async function feeSetup(token, items = [{ code: 'TUI', name: 'Tuition', amount: 50000 }]) {
  const a = await academic();
  // Only one fee structure may exist per program/year/class/semester, and tests share a database.
  await require('../models/finance').FeeStructure.deleteMany({ program: a.program._id, academicYear: a.year._id, classYear: 'Foundation Year', semester: a.semester._id });
  const cats = [];
  for (const it of items) {
    const code = `${it.code}${f.unique()}`.toUpperCase().slice(0, 18);
    const c = await api('post', '/finance/categories', token).send({ code, name: it.name });
    if (c.status !== 201) throw new Error(`category failed ${JSON.stringify(c.body)}`);
    cats.push({ category: c.body.data._id, amount: it.amount });
  }
  const s = await api('post', '/finance/structures', token).send({ program: String(a.program._id), academicYear: String(a.year._id), classYear: 'Foundation Year', semester: String(a.semester._id), items: cats });
  if (s.status !== 201) throw new Error(`structure failed ${JSON.stringify(s.body)}`);
  return { structure: s.body.data, categories: cats };
}

const invoiceFor = async (token, student, structure) => {
  const r = await api('post', '/finance/invoices', token).send({ student: student._id, feeStructure: structure._id });
  if (r.status !== 201) throw new Error(`invoice failed ${JSON.stringify(r.body)}`);
  return r.body.data;
};

/** Payment recorded by `recorder` and (optionally) verified by `verifier`. */
async function pay(recorder, verifier, student, amount, over = {}) {
  const r = await api('post', '/finance/payments', recorder.token).send({ student: student._id, amount, method: 'cash', ...over });
  if (r.status !== 201) throw new Error(`payment failed ${JSON.stringify(r.body)}`);
  if (verifier) {
    const v = await api('post', `/finance/payments/${r.body.data._id}/verify`, verifier.token);
    if (v.status !== 200) throw new Error(`verify failed ${JSON.stringify(v.body)}`);
  }
  return r.body.data;
}

/** Final-exam period in the seeded semester with one exam course. */
async function examSetup(token, offering, { type = 'final', schedule } = {}) {
  const a = await academic();
  const t = await AssessmentType.findOne({ code: type });
  const e = await api('post', '/exams', token).send({ name: `Final ${f.unique()}`, assessmentType: String(t._id), academicYear: String(a.year._id), semester: String(a.semester._id), startDate: '2026-12-01', endDate: '2026-12-15' });
  if (e.status !== 201) throw new Error(`exam failed ${JSON.stringify(e.body)}`);
  const c = await api('post', `/exams/${e.body.data._id}/courses`, token).send({ offering: offering._id, ...(schedule ? { schedule } : {}) });
  if (c.status !== 201) throw new Error(`exam course failed ${JSON.stringify(c.body)}`);
  return { exam: e.body.data, examCourse: c.body.data };
}

async function portalToken(admin, student, password = 'Str0ngPassw0rd!') {
  await api('post', `/students/${student._id}/account`, admin.token).send({ password });
  await User.updateOne({ studentId: student._id }, { mustChangePassword: false });
  const r = await api('post', '/auth/login').send({ username: student.studentId.toLowerCase(), password });
  return r.body.data.accessToken;
}

module.exports = { ...f, courseWithStudents, setComponents, enterAndPublish, feeSetup, invoiceFor, pay, examSetup, portalToken, Enrollment, Exam };
