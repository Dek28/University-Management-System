/** Classes, course offerings, enrolments, timetable (with its conflict locks) and attendance. */
const { CLASS_YEARS } = require('./structure');

const UNIT = 15; // minutes per timetable lock unit (same as the application)
const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

async function teaching(ctx) {
  const { s, rng, opts, today, addDays } = ctx;
  const curSemNo = s.curSem.number;
  const registrar = s.actor('registrar');

  // ---- Classes (current academic year) ----
  s.classes = new Map();
  for (const prog of s.programs) {
    const advisor = s.lecturers.find((l) => String(l.employment.department) === String(prog.dept._id));
    for (const cy of CLASS_YEARS) {
      s.classes.set(`${prog.key}|${cy}`, ctx.add('SchoolClass', {
        name: `${prog.key} ${cy} ${s.cur.doc.label}`, program: prog.doc._id, classYear: cy, academicYear: s.cur.doc._id, students: [], advisor: advisor?._id,
      }));
    }
  }
  s.students.forEach((r) => {
    if (r.status === 'Active') s.classes.get(`${r.prog.key}|${r.cohort === 'c26' ? 'Year One' : 'Year Two'}`)?.students.push(r.doc._id);
  });

  // ---- Offerings (assignments of lecturers to courses) ----
  const load = new Map(s.lecturers.map((l) => [String(l._id), 0]));
  const lecturerFor = (prog) => {
    const pool = s.lecturers.filter((l) => String(l.employment.department) === String(prog.dept._id));
    const l = pool.sort((a, b) => load.get(String(a._id)) - load.get(String(b._id)))[0];
    load.set(String(l._id), load.get(String(l._id)) + 1);
    return l;
  };
  s.offerings = [];
  s.offeringsBy = new Map(); // `${progKey}|${classYear}|${semNo}|${period}` -> offerings
  const key = (prog, cy, semNo, period) => `${prog.key}|${cy}|${semNo}|${period}`;
  for (const prog of s.programs) {
    for (const spec of prog.courses) {
      const periods = [['past', s.past.sems[spec.semNo]]];
      if (spec.semNo === curSemNo) periods.push(['cur', s.curSem]);
      for (const [period, sem] of periods) {
        const lec = lecturerFor(prog);
        const lecturers = [lec._id];
        if (rng.chance(0.12)) { const other = s.lecturers.find((l) => l !== lec && String(l.employment.department) === String(prog.dept._id)); if (other) lecturers.push(other._id); }
        const offering = ctx.add('CourseOffering', {
          course: spec.course._id, semester: sem._id, section: 'A', lecturers, capacity: 60,
          classGroup: period === 'cur' ? s.classes.get(`${prog.key}|${spec.classYear}`)._id : undefined,
        });
        const rec = { doc: offering, prog, spec, sem, period, lec, enrollments: [] };
        s.offerings.push(rec);
        const k = key(prog, spec.classYear, spec.semNo, period);
        if (!s.offeringsBy.has(k)) s.offeringsBy.set(k, []);
        s.offeringsBy.get(k).push(rec);
      }
    }
  }

  // ---- Enrolments ----
  const enrol = (rec, off, status) => {
    const e = ctx.add('Enrollment', { student: rec.doc._id, offering: off.doc._id, course: off.spec.course._id, semester: off.sem._id, status, registeredBy: registrar._id });
    rec.enrollments.push({ doc: e, off });
    off.enrollments.push({ doc: e, student: rec, status });
  };
  const offs = (prog, cy, semNo, period) => s.offeringsBy.get(key(prog, cy, semNo, period)) || [];
  for (const r of s.students) {
    if (r.status === 'Applicant' || r.status === 'Admitted') continue;
    if (r.cohort === 'grad') { for (const n of [1, 2]) offs(r.prog, 'Year Two', n, 'past').forEach((o) => enrol(r, o, 'completed')); }
    if (r.cohort === 'c25') {
      for (const n of [1, 2]) offs(r.prog, 'Year One', n, 'past').forEach((o) => enrol(r, o, 'completed'));
      if (r.status === 'Active') offs(r.prog, 'Year Two', curSemNo, 'cur').forEach((o) => enrol(r, o, 'registered'));
    }
    if (r.cohort === 'c26' && r.status === 'Active') offs(r.prog, 'Year One', curSemNo, 'cur').forEach((o) => enrol(r, o, 'registered'));
  }

  // ---- Timetable for the current semester: two weekly sessions per offering, conflict-free ----
  const locks = new Set();
  const lockKey = (t, id, day, unit) => `${t}|${id}|${day}|${unit}`;
  const DAYS = [6, 0, 1, 2, 3, 4]; const STARTS = [480, 600, 720, 840]; const DUR = 90;
  const curOffs = s.offerings.filter((o) => o.period === 'cur');
  s.slots = [];
  for (const o of curOffs) {
    const cls = s.classes.get(`${o.prog.key}|${o.spec.classYear}`);
    const rooms = s.rooms.filter((r) => r.capacity >= cls.students.length).concat(s.rooms.filter((r) => r.capacity < cls.students.length).slice(0, 0));
    const candidates = rng.shuffle(DAYS.flatMap((d) => STARTS.map((st) => [d, st])));
    const usedDays = new Set();
    let made = 0;
    for (const [day, start] of candidates) {
      if (made >= 2) break;
      if (usedDays.has(day)) continue;
      const units = []; for (let u = start / UNIT; u < (start + DUR) / UNIT; u += 1) units.push(u);
      const room = rooms.find((r) => units.every((u) => !locks.has(lockKey('room', r._id, day, u))));
      const free = room && units.every((u) => !o.doc.lecturers.some((l) => locks.has(lockKey('lecturer', l, day, u))) && !locks.has(lockKey('group', cls._id, day, u)));
      if (!free) continue;
      const slot = ctx.add('TimetableSlot', { offering: o.doc._id, semester: o.sem._id, day, startMin: start, endMin: start + DUR, room: room._id, lecturers: o.doc.lecturers, classGroup: cls._id });
      units.forEach((u) => {
        const resources = [['room', room._id], ...o.doc.lecturers.map((l) => ['lecturer', l]), ['group', cls._id]];
        resources.forEach(([t, id]) => { locks.add(lockKey(t, id, day, u)); ctx.add('TimetableLock', { resourceType: t, resourceId: id, semester: o.sem._id, day, unit: u, slot: slot._id }); });
      });
      usedDays.add(day); made += 1; o.slots = [...(o.slots || []), slot]; s.slots.push(slot);
    }
  }

  // ---- Attendance (current semester, most recent class days up to today) ----
  const semStart = new Date(s.curSem.startDate);
  const totalEnrol = curOffs.reduce((a, o) => a + o.enrollments.length, 0);
  const perStudent = totalEnrol ? opts.attendance / totalEnrol : 0; // average sessions each student is recorded for
  s.sessions = [];
  for (const o of curOffs) {
    const perOffering = Math.min(14, Math.floor(perStudent) + (rng.next() < perStudent - Math.floor(perStudent) ? 1 : 0));
    if (!o.slots?.length || !perOffering) continue;
    const dates = [];
    for (let back = 0; back < 120 && dates.length < perOffering * 2; back += 1) {
      const d = addDays(today, -back);
      if (d < semStart) break;
      const slot = o.slots.find((x) => x.day === d.getUTCDay());
      if (slot) dates.push({ d, slot });
    }
    for (const { d, slot } of dates.slice(0, perOffering)) {
      const session = ctx.add('AttendanceSession', {
        offering: o.doc._id, date: d, slotLabel: `${hhmm(slot.startMin)}-${hhmm(slot.endMin)}`, takenBy: s.userByStaff.get(String(o.lec._id))._id, topic: `Lecture ${dates.length}`,
      });
      s.sessions.push(session);
      for (const en of o.enrollments) {
        const r = en.student; const p = r.attendRate;
        const roll = rng.next();
        const status = roll < p * 0.93 ? 'Present' : roll < p ? 'Late' : rng.chance(0.18) ? 'Excused' : 'Absent';
        ctx.add('StudentAttendance', { session: session._id, offering: o.doc._id, student: r.doc._id, date: d, status, recordedBy: session.takenBy });
      }
    }
  }

  // ---- Staff attendance: last 5 working days ----
  const recorder = s.actor('registrar');
  for (const st of s.staffDocs) {
    let days = 0;
    for (let back = 0; back < 10 && days < 5; back += 1) {
      const d = addDays(today, -back);
      if (d.getUTCDay() === 5) continue; // Friday
      ctx.add('StaffAttendance', { staff: st._id, date: d, status: rng.weighted([['present', 90], ['late', 5], ['leave', 3], ['absent', 2]]), recordedBy: recorder._id });
      days += 1;
    }
  }
}

module.exports = teaching;
