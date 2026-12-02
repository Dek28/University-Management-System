/** Assessment components, marks, results (with the application's own grading maths), GPAs and examination periods. */
const grading = require('../../../services/grading.service');

const COMPONENTS = [['Midterm Exam', 40, 30], ['Coursework', 20, 20], ['Final Exam', 100, 50]]; // [name, max mark, weight] - weights total 100
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

async function assessment(ctx) {
  const { s, rng, today, utc, addDays, scheme } = ctx;
  const examsOfficer = s.actor('examination_officer');
  const dean = (o) => s.users.dean.find((u) => String(u.scope.facultyIds[0]) === String(o.prog.dept.faculty)) || s.users.dean[0];
  const hod = (o) => s.users.head_of_department.find((u) => String(u.scope.departmentIds[0]) === String(o.prog.dept._id)) || s.users.head_of_department[0];

  const window = (sem) => {
    const a = new Date(sem.startDate); const b = new Date(sem.endDate);
    return { mid: [addDays(a, 70), addDays(a, 74)], fin: [addDays(b, -21), addDays(b, -10)] };
  };
  const semOf = (o) => o.sem;

  // ---- Components and marks ----
  const markIndex = []; // [{ enrollment, student rec, offering rec, marks: Map(componentId -> mark) }]
  s.resultsByStudent = new Map();
  const pastS2Y1 = s.offerings.filter((o) => o.period === 'past' && o.sem.number === 2 && o.spec.classYear === 'Year One');
  let amendments = 0;

  for (const o of s.offerings) {
    o.components = COMPONENTS.map(([name, maxMark, weight]) => ctx.add('AssessmentComponent', { offering: o.doc._id, name, maxMark, weight }));
    const w = window(semOf(o));
    const isPast = o.period === 'past';
    const present = isPast ? [true, true, true] : [today > w.mid[1], today > addDays(new Date(o.sem.startDate), 45), today > w.fin[1]];
    const lecUser = s.userByStaff.get(String(o.lec._id));
    for (const en of o.enrollments) {
      if (!present.some(Boolean)) continue;
      const marks = new Map();
      const noise = rng.normal(0, 8);
      o.components.forEach((c, i) => {
        if (!present[i]) return;
        const pct = clamp(en.student.theta + noise + rng.normal(0, 4), en.student.cohort === 'grad' ? 62 : 0, 100); // graduates always reach the pass standard
        let mark = Math.round(((pct / 100) * c.maxMark) * 2) / 2;
        let amended;
        if (isPast && i === 2 && amendments < 20 && rng.chance(0.02) && mark + 5 <= c.maxMark) { amended = mark + 5; amendments += 1; }
        const finalMark = amended ?? mark;
        marks.set(String(c._id), finalMark);
        const m = ctx.add('StudentMark', { enrollment: en.doc._id, student: en.student.doc._id, offering: o.doc._id, component: c._id, mark: finalMark, enteredBy: lecUser._id });
        if (!isPast || amended !== undefined) {
          ctx.add('MarkChange', { mark: m._id, enrollment: en.doc._id, student: en.student.doc._id, component: c._id, new: mark, changedBy: lecUser._id, kind: 'entry' });
          if (amended !== undefined) ctx.add('MarkChange', { mark: m._id, enrollment: en.doc._id, student: en.student.doc._id, component: c._id, old: mark, new: amended, reason: 'Re-marking after student appeal', changedBy: lecUser._id, approvedBy: dean(o)._id, kind: 'amendment' });
        }
      });
      const total = grading.computeTotal(o.components, marks);
      const g = grading.gradeFor(scheme, total);
      let status = 'draft';
      if (isPast) {
        const idx = pastS2Y1.indexOf(o);
        status = idx >= 0 && idx < 2 ? 'submitted' : idx >= 0 && idx < 4 ? 'approved' : 'published';
      }
      const doneAt = addDays(new Date(o.sem.endDate), 10);
      const result = ctx.add('Result', {
        enrollment: en.doc._id, student: en.student.doc._id, offering: o.doc._id, course: o.spec.course._id, semester: o.sem._id, credits: o.spec.course.creditHours,
        total, letter: g.letter, points: g.points, passed: g.passed, complete: total !== null, status, gradingScheme: scheme._id,
        ...(['submitted', 'approved', 'published'].includes(status) ? { submittedBy: lecUser._id, submittedAt: addDays(doneAt, -5) } : {}),
        ...(['approved', 'published'].includes(status) ? { approvedBy: hod(o)._id, approvedAt: addDays(doneAt, -3) } : {}),
        ...(status === 'published' ? { publishedBy: examsOfficer._id, publishedAt: doneAt } : {}),
      });
      const list = s.resultsByStudent.get(String(en.student.doc._id)) || [];
      list.push(result); s.resultsByStudent.set(String(en.student.doc._id), list);
      markIndex.push({ en, o, result });
    }
  }

  // ---- GPA snapshots: same algorithm as marks.service.recomputeStudentGpa (published results, one attempt per course) ----
  for (const rec of s.students) {
    const published = (s.resultsByStudent.get(String(rec.doc._id)) || []).filter((r) => r.status === 'published');
    if (!published.length) continue;
    const bySem = new Map();
    published.forEach((r) => { const k = String(r.semester); bySem.set(k, [...(bySem.get(k) || []), r]); });
    const cgpa = grading.gpa(published);
    const creditsEarned = published.filter((r) => r.passed).reduce((a, r) => a + r.credits, 0);
    for (const [semester, rs] of bySem) {
      ctx.add('SemesterResult', { student: rec.doc._id, semester, gpa: grading.gpa(rs), cgpa, credits: rs.reduce((a, r) => a + r.credits, 0), creditsEarned: rs.filter((r) => r.passed).reduce((a, r) => a + r.credits, 0) });
    }
    rec.doc.cgpa = cgpa; rec.doc.creditsEarned = creditsEarned;
  }

  // ---- Examination periods and schedules ----
  s.exams = {};
  const periods = [['pastS1', s.past, s.past.sems[1]], ['pastS2', s.past, s.past.sems[2]], ['cur', s.cur, s.curSem]];
  const rooms = s.rooms;
  for (const [tag, y, sem] of periods) {
    const w = window(sem);
    const mk = (type, name, [a, b]) => {
      const status = b < today ? 'closed' : a <= today ? 'ongoing' : 'scheduled';
      const exam = ctx.add('Exam', { name: `${name} - ${sem.name} ${y.doc.label}`, assessmentType: ctx.assessmentTypes[type]._id, academicYear: y.doc._id, semester: sem._id, startDate: a, endDate: b, status, createdBy: examsOfficer._id });
      const days = Math.max(1, Math.round((b - a) / 86400000));
      const list = s.offerings.filter((o) => String(o.sem._id) === String(sem._id));
      list.forEach((o, i) => {
        let d = addDays(a, i % (days + 1)); if (d.getUTCDay() === 5) d = addDays(d, 1);
        const inv = s.lecturers.filter((l) => !o.doc.lecturers.some((x) => String(x) === String(l._id))).slice(i % 5, (i % 5) + 2).map((l) => l._id);
        const ec = ctx.add('ExamCourse', { exam: exam._id, offering: o.doc._id, schedule: { date: d, startMin: i % 2 ? 780 : 540, endMin: (i % 2 ? 780 : 540) + 120, room: rooms[i % rooms.length]._id, invigilators: inv } });
        (o.examCourses ||= {})[type] = ec;
      });
      return exam;
    };
    s.exams[tag] = { mid: mk('midterm', 'Midterm Examination', w.mid), fin: mk('final', 'Final Examination', w.fin), sem };
  }

  // A few documented exceptions to the 75% attendance rule for the current final examination.
  const low = s.students.filter((r) => r.status === 'Active' && r.attendRate < 0.7 && r.enrollments.some((e) => e.off.period === 'cur')).slice(0, 3);
  for (const r of low) {
    const en = r.enrollments.find((e) => e.off.period === 'cur');
    ctx.add('EligibilityOverride', { student: r.doc._id, examCourse: en.off.examCourses.final._id, reason: 'Documented medical absence; approved by the Examination Officer', by: examsOfficer._id });
  }
}

module.exports = assessment;
