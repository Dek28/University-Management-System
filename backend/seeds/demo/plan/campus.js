/** Student affairs, clubs, ID cards, events, announcements and in-app notifications. No e-mail, SMS or payment request is ever sent. */
const fieldCrypto = require('../../../utilities/fieldCrypto');

const CASE_SUBJECTS = {
  complaint: ['Overcrowded classroom', 'Delay in publishing results', 'Library opening hours'], suggestion: ['Extend laboratory hours', 'Add a study room'], feedback: ['Lecturer feedback form', 'Orientation week feedback'],
  welfare: ['Request for textbook support', 'Transport difficulty'], disciplinary: ['Late submission of coursework', 'Misconduct in the laboratory'], conduct: ['Classroom disturbance'], counseling: ['Exam stress', 'Family concerns'],
};
const CLUBS = [['Health Awareness Club', 'Community health outreach and campaigns'], ['Debate Society', 'Public speaking and debate'], ['Football Club', 'Inter-faculty football'], ['Entrepreneurship Club', 'Student start-up support']];
const EVENTS = [
  ['Orientation Day', 'orientation'], ['Hand Hygiene Workshop', 'workshop'], ['Public Health Seminar', 'seminar'], ['Research Methods Training', 'training'], ['Career Fair', 'conference'],
  ['Graduation Ceremony', 'graduation'], ['Inter-faculty Sports Day', 'celebration'], ['Curriculum Review Meeting', 'academic'],
];

async function campus(ctx) {
  const { s, rng, today, addDays, utc, opts } = ctx;
  const affairs = s.actor('student_affairs_officer');
  const events = s.actor('event_manager');
  const registrar = s.actor('registrar');
  const mgmt = s.actor('university_management');
  const withUser = s.students.filter((r) => r.user);

  // ---- Affairs cases ----
  const types = Object.keys(CASE_SUBJECTS);
  let counselingKey = true;
  for (let i = 0; i < 25; i += 1) {
    const type = types[i % types.length];
    const rec = type === 'suggestion' && rng.chance(0.5) ? null : rng.pick(withUser);
    const created = addDays(today, -rng.int(2, 90));
    const status = rng.weighted([['open', 30], ['in_progress', 30], ['resolved', 25], ['closed', 15]]);
    const timeline = [{ at: created, by: (rec?.user || affairs)._id, action: 'submitted', note: 'Case opened', internal: false }];
    if (status !== 'open') timeline.push({ at: addDays(created, 2), by: affairs._id, action: 'assigned', note: 'Assigned to the Student Affairs Officer', internal: true });
    if (['resolved', 'closed'].includes(status)) timeline.push({ at: addDays(created, 9), by: affairs._id, action: 'resolved', note: 'Resolution explained to the student', internal: false });
    const c = ctx.add('AffairsCase', {
      caseNo: ctx.nextNo('SA', 'affairs', created.getUTCFullYear(), 5), type, student: rec?.doc._id, submittedBy: (rec?.user || affairs)._id, submittedVia: rec?.user ? 'student' : 'staff',
      subject: CASE_SUBJECTS[type][i % CASE_SUBJECTS[type].length], description: 'Demonstration case created for training and evaluation.', status, assignedTo: status === 'open' ? undefined : affairs._id,
      confidential: ['welfare', 'disciplinary', 'counseling', 'conduct'].includes(type), timeline, createdAt: created, updatedAt: created,
    });
    if (type === 'counseling' && counselingKey) {
      try {
        const enc = fieldCrypto.encrypt('Demonstration counseling note: the student was encouraged to use the study-skills workshops.');
        ctx.add('CounselingNote', { case: c._id, author: affairs._id, ...enc });
      } catch { counselingKey = false; ctx.s.skipped = [...(ctx.s.skipped || []), 'Counseling notes skipped: FIELD_ENCRYPTION_KEY is not configured']; }
    }
    if (type === 'disciplinary' && rec) {
      ctx.add('DisciplinaryRecord', { student: rec.doc._id, case: c._id, offence: CASE_SUBJECTS[type][i % CASE_SUBJECTS[type].length], sanction: rng.pick(['Written warning', 'Community service (10 hours)', 'Final warning']), startDate: created, endDate: addDays(created, 30), examBan: false, decidedBy: affairs._id });
    }
  }

  // ---- Clubs and memberships ----
  CLUBS.forEach(([name, description], i) => {
    const members = rng.shuffle(withUser).slice(0, 10 + i * 3);
    const club = ctx.add('StudentClub', {
      name, description, advisor: s.lecturers[i % s.lecturers.length]._id, active: true,
      leaders: [{ student: members[0].doc._id, role: 'President', from: new Date(s.cur.doc.startDate) }, { student: members[1].doc._id, role: 'Secretary', from: new Date(s.cur.doc.startDate) }],
    });
    members.forEach((m) => ctx.add('ClubMembership', { club: club._id, student: m.doc._id, joinedAt: addDays(today, -rng.int(10, 90)) }));
  });

  // ---- Student ID cards (one active card per student; a few replaced after loss) ----
  const carded = rng.shuffle(s.students.filter((r) => ['Active', 'Admitted'].includes(r.status))).slice(0, Math.round(s.students.length * 0.6));
  carded.forEach((r, i) => {
    const issued = addDays(today, -rng.int(10, 100));
    const card = (status, at, reason) => ctx.add('StudentIdCard', { student: r.doc._id, cardNo: ctx.nextNo('IDC', 'idcard', at.getUTCFullYear()), issuedAt: at, expiresAt: utc(at.getUTCFullYear() + 4, 11, 31), status, reason, issuedBy: affairs._id });
    if (i % 12 === 0) { card('replaced', addDays(issued, -40), undefined); card('active', issued, 'Card lost'); } else card('active', issued, undefined);
  });

  // ---- Events and registrations ----
  EVENTS.slice(0, Math.max(3, opts.events)).forEach(([title, type], i) => {
    const status = ['completed', 'completed', 'published', 'published', 'published', 'draft', 'cancelled', 'published'][i % 8];
    const start = status === 'completed' ? addDays(today, -rng.int(10, 60)) : addDays(today, rng.int(5, 60));
    const ev = ctx.add('Event', {
      title, type, description: 'Demonstration event for system evaluation.', venue: i % 2 ? 'Main Hall' : 'Science Block Auditorium', startAt: start, endAt: addDays(start, 0.25), registrationDeadline: addDays(start, -2), capacity: 120,
      audience: { all: true, students: true, staff: true, faculties: [] }, status, ...(status === 'cancelled' ? { cancelReason: 'Venue unavailable on the planned date' } : {}), createdBy: events._id,
    });
    if (['completed', 'published'].includes(status)) {
      rng.shuffle(withUser).slice(0, 14).forEach((r) => ctx.add('EventRegistration', { event: ev._id, participantType: 'student', participant: r.doc._id, status: 'registered', attended: status === 'completed' && rng.chance(0.8), registeredBy: r.user._id }));
      s.lecturers.slice(0, 3).forEach((l) => ctx.add('EventRegistration', { event: ev._id, participantType: 'staff', participant: l._id, status: 'registered', attended: status === 'completed', registeredBy: events._id }));
    }
  });

  // ---- Announcements ----
  const ANN = ['Welcome to the new semester', 'Midterm results published', 'Fee payment deadline', 'Library extended hours', 'Public holiday notice', 'Final examination timetable', 'Orientation for new students', 'Laboratory safety reminder', 'Staff meeting', 'Career fair registration'];
  for (let i = 0; i < Math.max(1, opts.announcements); i += 1) {
    const at = addDays(today, -rng.int(1, 60));
    ctx.add('Announcement', { title: ANN[i % ANN.length], body: 'Demonstration announcement created for training and evaluation purposes.', audience: { students: i % 4 !== 3, staff: i % 4 !== 2 }, publishAt: at, expiresAt: i % 5 === 4 ? addDays(at, 10) : addDays(today, 45), createdBy: [registrar, events, mgmt][i % 3]._id });
  }

  // ---- In-app notifications ----
  const pending = ['StudySuspension', 'StudentDropout', 'StudentTransfer'].reduce((a, m) => a + (ctx.stages.get(m) || []).filter((d) => ['submitted', 'in_review'].includes(d.status)).length, 0);
  for (let i = 0; i < pending; i += 1) ctx.add('Notification', { user: registrar._id, type: 'workflow.pending', title: 'Request awaiting your action', body: 'A student request needs Registrar approval.', link: '/suspensions', readAt: i % 3 === 0 ? addDays(today, -1) : undefined });
  rng.shuffle(withUser).slice(0, 25).forEach((r, i) => ctx.add('Notification', { user: r.user._id, type: 'announcement', title: ANN[i % ANN.length], body: 'See the announcements page for details.', link: '/portal', readAt: i % 2 ? addDays(today, -1) : undefined }));
}

module.exports = campus;
