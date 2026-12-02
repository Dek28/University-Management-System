/** Academic structure, staff and staff accounts. */
const CLASS_YEARS = ['Year One', 'Year Two'];

const FACULTIES = [
  { code: 'DM-FAHS', name: 'Faculty of Allied Health Sciences', depts: ['MLS', 'PHT'] },
  { code: 'DM-FPH', name: 'Faculty of Public Health', depts: ['COH', 'ENV'] },
  { code: 'DM-FMIT', name: 'Faculty of Management and Health Informatics', depts: ['HIA'] },
];

// 10 courses per program: [classYear, semesterNo, title]
const DEPARTMENTS = {
  MLS: { name: 'Medical Laboratory Science', program: 'Diploma in Medical Laboratory Science', courses: [
    ['Year One', 1, 'Anatomy and Physiology'], ['Year One', 1, 'General Chemistry'], ['Year One', 1, 'Medical Terminology and Ethics'],
    ['Year One', 2, 'Haematology I'], ['Year One', 2, 'Clinical Biochemistry I'], ['Year One', 2, 'Medical Microbiology'],
    ['Year Two', 1, 'Parasitology'], ['Year Two', 1, 'Immunology and Serology'],
    ['Year Two', 2, 'Histopathology Techniques'], ['Year Two', 2, 'Laboratory Management and Quality Assurance']] },
  PHT: { name: 'Pharmacy Technology', program: 'Diploma in Pharmacy Technology', courses: [
    ['Year One', 1, 'Human Anatomy and Physiology'], ['Year One', 1, 'Introduction to Pharmacy Practice'], ['Year One', 1, 'Pharmaceutical Calculations'],
    ['Year One', 2, 'Pharmacology I'], ['Year One', 2, 'Pharmaceutics I'], ['Year One', 2, 'Pharmacognosy'],
    ['Year Two', 1, 'Dispensing and Compounding'], ['Year Two', 1, 'Pharmacy Law and Ethics'],
    ['Year Two', 2, 'Drug Supply Chain Management'], ['Year Two', 2, 'Clinical Pharmacy Practicum']] },
  COH: { name: 'Community Health', program: 'Diploma in Community Health', courses: [
    ['Year One', 1, 'Introduction to Public Health'], ['Year One', 1, 'Epidemiology I'], ['Year One', 1, 'Health Communication'],
    ['Year One', 2, 'Maternal and Child Health'], ['Year One', 2, 'Nutrition and Food Security'], ['Year One', 2, 'Community Diagnosis'],
    ['Year Two', 1, 'Health Promotion Strategies'], ['Year Two', 1, 'Primary Health Care Systems'],
    ['Year Two', 2, 'Health Programme Planning'], ['Year Two', 2, 'Community Field Practicum']] },
  ENV: { name: 'Environmental Health', program: 'Diploma in Environmental Health', courses: [
    ['Year One', 1, 'Environmental Science Basics'], ['Year One', 1, 'Water Supply and Sanitation'], ['Year One', 1, 'Occupational Health and Safety'],
    ['Year One', 2, 'Solid Waste Management'], ['Year One', 2, 'Vector Control'], ['Year One', 2, 'Food Hygiene and Safety'],
    ['Year Two', 1, 'Environmental Impact Assessment'], ['Year Two', 1, 'Public Health Law'],
    ['Year Two', 2, 'Emergency Sanitation'], ['Year Two', 2, 'Environmental Health Practicum']] },
  HIA: { name: 'Health Informatics and Administration', program: 'Diploma in Health Informatics', courses: [
    ['Year One', 1, 'Introduction to Health Informatics'], ['Year One', 1, 'Computer Applications'], ['Year One', 1, 'Health Records Management'],
    ['Year One', 2, 'Database Fundamentals'], ['Year One', 2, 'Health Statistics'], ['Year One', 2, 'Medical Coding Basics'],
    ['Year Two', 1, 'Health Information Systems'], ['Year Two', 1, 'Healthcare Management Principles'],
    ['Year Two', 2, 'Health Data Analytics'], ['Year Two', 2, 'Informatics Practicum']] },
};

const ADMIN_STAFF = [
  ['registrar', 'demo.registrar', 'Registrar'], ['registrar', 'demo.registrar2', 'Assistant Registrar'],
  ['admissions_officer', 'demo.admissions', 'Admissions Officer'], ['academic_affairs_officer', 'demo.academic', 'Academic Affairs Officer'],
  ['examination_officer', 'demo.exams', 'Examination Officer'], ['finance_officer', 'demo.finance', 'Finance Officer'],
  ['finance_officer', 'demo.finance2', 'Cashier'], ['student_affairs_officer', 'demo.affairs', 'Student Affairs Officer'],
  ['event_manager', 'demo.events', 'Events Coordinator'], ['university_management', 'demo.management', 'Vice Chancellor Office'],
];

async function structure(ctx) {
  const { M, rng, namer, opts, today, s } = ctx;
  const { utc } = ctx;

  // ---- University, degree, academic years (reuse the existing baseline whenever it exists) ----
  let university = await M('University').findOne().sort({ createdAt: 1 }).lean();
  if (!university) university = ctx.add('University', { code: 'DM-U', name: 'SOS University', active: true });
  let degree = await M('Degree').findOne({ code: 'DIP' }).lean();
  if (!degree) degree = ctx.add('Degree', { code: 'DIP', name: 'Diploma', level: 'Diploma', durationYears: 2, active: true });
  s.university = university; s.degree = degree;

  const currentYear = await M('AcademicYear').findOne({ isCurrent: true }).lean();
  const startY = currentYear ? new Date(currentYear.startDate).getUTCFullYear() : (today.getUTCMonth() >= 7 ? today.getUTCFullYear() : today.getUTCFullYear() - 1);
  async function year(y, makeCurrent) {
    const label = `${y}-${y + 1}`;
    let doc = await M('AcademicYear').findOne({ label }).lean();
    if (!doc) doc = ctx.add('AcademicYear', { label, startDate: utc(y, 8, 1), endDate: utc(y + 1, 7, 31), isCurrent: makeCurrent });
    const have = await M('Semester').find({ academicYear: doc._id }).lean();
    const sems = {};
    for (const [n, name, a, b] of [[1, 'Semester One', utc(y, 8, 1), utc(y + 1, 0, 31)], [2, 'Semester Two', utc(y + 1, 1, 1), utc(y + 1, 7, 31)]]) {
      sems[n] = have.find((x) => x.number === n) || ctx.add('Semester', { academicYear: doc._id, number: n, name, startDate: a, endDate: b, registrationOpen: n === 1 });
    }
    return { doc, sems };
  }
  s.cur = await year(startY, !currentYear);
  s.past = await year(startY - 1, false);
  const sems = Object.values(s.cur.sems);
  const inside = sems.find((x) => new Date(x.startDate) <= today && today <= new Date(x.endDate));
  s.curSem = inside || (today > new Date(s.cur.sems[2].endDate) ? s.cur.sems[2] : s.cur.sems[1]);
  s.startY = startY;
  s.phase = (sem) => (new Date(sem.endDate) < today ? 'completed' : new Date(sem.startDate) <= today ? 'ongoing' : 'future');

  // ---- Staff (created first so deans/heads can be linked) ----
  const lecturerCount = Math.max(5, opts.lecturers);
  const adminCount = Math.max(1, opts.adminStaff);
  const deptKeys = Object.keys(DEPARTMENTS);
  const staffDocs = [];
  const employeeNo = () => `EMP${ctx.pad(ctx.next('employee'), 4)}`;
  const mkStaff = (type, position, sex, dept, faculty, { deptKey, ...extra } = {}) => {
    const fullName = namer.person(sex);
    return ctx.add('Staff', {
      employeeId: employeeNo(), type, fullName, sex, dateOfBirth: utc(1965 + rng.int(0, 28), rng.int(0, 11), rng.int(1, 28)),
      contact: { phone: `+252901${ctx.pad(100000 + staffDocs.length * 7 + 1, 6)}`, email: `${namer.slug(fullName)}.${staffDocs.length + 1}@staff.demo.sos.example`, address: namer.street() },
      qualifications: [{ degree: type === 'lecturer' ? 'MSc' : 'BA', field: deptKey ? DEPARTMENTS[deptKey].name : 'Administration', institution: 'Fictional Institute of Higher Learning', year: rng.int(2005, 2020) }],
      employment: { hireDate: utc(startY - rng.int(0, 8), rng.int(0, 11), 1), contractType: rng.pick(['full_time', 'full_time', 'part_time', 'contract']), position, status: 'active', faculty, department: dept },
      ...extra,
    });
  };

  // Faculties and departments first (their heads are filled in afterwards).
  const faculties = FACULTIES.map((f) => ctx.add('Faculty', { university: university._id, code: f.code, name: f.name, active: true }));
  const departments = {};
  FACULTIES.forEach((f, fi) => f.depts.forEach((code) => {
    departments[code] = ctx.add('Department', { faculty: faculties[fi]._id, code: `DM-${code}`, name: DEPARTMENTS[code].name, active: true });
  }));
  s.faculties = faculties; s.departments = departments; s.deptKeys = deptKeys;

  const lecturers = [];
  for (let i = 0; i < lecturerCount; i += 1) {
    const dk = deptKeys[i % deptKeys.length];
    const dept = departments[dk];
    const sex = rng.chance(0.35) ? 'Female' : 'Male';
    const lec = mkStaff('lecturer', i < 3 ? 'Senior Lecturer' : 'Lecturer', sex, dept._id, dept.faculty, {
      deptKey: dk, lecturer: { rank: i < 3 ? 'Senior Lecturer' : 'Lecturer', specialization: DEPARTMENTS[dk].name, maxWeeklyHours: 24 },
    });
    lec.deptKey = dk; staffDocs.push(lec); lecturers.push(lec);
  }
  const admins = [];
  for (let i = 0; i < adminCount; i += 1) {
    const [roleKey, , position] = ADMIN_STAFF[i % ADMIN_STAFF.length];
    const a = mkStaff('administrative', position, rng.chance(0.5) ? 'Female' : 'Male', undefined, undefined);
    a.roleKey = roleKey; admins.push(a); staffDocs.push(a);
  }
  s.lecturers = lecturers; s.admins = admins; s.staffDocs = staffDocs;

  // ---- Programs, courses, curriculum ----
  s.programs = [];
  deptKeys.forEach((dk) => {
    const spec = DEPARTMENTS[dk];
    const dept = departments[dk];
    const program = ctx.add('Program', {
      department: dept._id, degree: degree._id, code: `DM-DIP-${dk}`, name: spec.program, durationYears: 2, semestersPerYear: 2,
      classYears: CLASS_YEARS, legacyAliases: [], active: true, totalCredits: 0,
    });
    const courses = spec.courses.map(([classYear, semNo, title], i) => {
      const credits = /Practicum|Ethics|Law/.test(title) ? (/Practicum/.test(title) ? 4 : 2) : rng.pick([3, 3, 3, 4]);
      const course = ctx.add('Course', {
        code: `${dk}${classYear === 'Year One' ? 1 : 2}${semNo}${i % 4 + 1}${i}`, title, department: dept._id, creditHours: credits, contactHours: credits * 15,
        type: /Practicum|Techniques|Dispensing/.test(title) ? 'practical' : 'theory', prerequisites: [], active: true,
      });
      ctx.add('CurriculumItem', { program: program._id, course: course._id, classYear, semesterNo: semNo, category: 'core' });
      return { course, classYear, semNo };
    });
    program.totalCredits = courses.reduce((a, c) => a + c.course.creditHours, 0);
    s.programs.push({ key: dk, doc: program, dept, courses });
  });

  // ---- Classrooms ----
  s.rooms = [];
  for (let i = 0; i < 12; i += 1) {
    s.rooms.push(ctx.add('Classroom', { code: `DM-R${101 + i}`, building: i < 8 ? 'Main Block' : 'Science Block', capacity: [40, 60, 80][i % 3], type: i >= 9 ? 'lab' : 'lecture', active: true }));
  }

  // ---- Staff accounts ----
  const hash = s.passwordHash;
  const accounts = [];
  const user = (staff, roleKey, username, extra = {}) => {
    const u = ctx.add('User', {
      username, fullName: staff.fullName, email: staff.contact.email, passwordHash: hash, role: ctx.roles[roleKey]._id, staffId: staff._id,
      status: 'active', mustChangePassword: !!opts.forcePasswordChange, ...extra,
    });
    accounts.push({ username, role: roleKey, name: staff.fullName });
    return u;
  };
  s.userByStaff = new Map();
  s.users = {};
  admins.forEach((a, i) => {
    const [roleKey, username] = ADMIN_STAFF[i % ADMIN_STAFF.length];
    const uname = i < ADMIN_STAFF.length ? username : `${username}.${i}`;
    const u = user(a, roleKey, uname);
    s.userByStaff.set(String(a._id), u); (s.users[roleKey] ||= []).push(u);
  });
  // Deans (first lecturer of each faculty's first department), heads of department (second lecturer of each department)
  const deptLecturers = (dk) => lecturers.filter((l) => l.deptKey === dk);
  FACULTIES.forEach((f, fi) => {
    const dean = deptLecturers(f.depts[0])[0];
    faculties[fi].dean = dean._id;
    const u = user(dean, 'dean', `demo.dean${fi + 1}`, { scope: { facultyIds: [faculties[fi]._id], departmentIds: [] } });
    dean.position = 'Dean'; s.userByStaff.set(String(dean._id), u); (s.users.dean ||= []).push(u);
  });
  deptKeys.forEach((dk, di) => {
    const hod = deptLecturers(dk)[1] || deptLecturers(dk)[0];
    departments[dk].head = hod._id;
    if (s.userByStaff.has(String(hod._id))) return;
    const u = user(hod, 'head_of_department', `demo.hod${di + 1}`, { scope: { facultyIds: [], departmentIds: [departments[dk]._id] } });
    s.userByStaff.set(String(hod._id), u); (s.users.head_of_department ||= []).push(u);
  });
  let n = 0;
  lecturers.forEach((l) => {
    if (s.userByStaff.has(String(l._id))) return;
    n += 1;
    const u = user(l, 'lecturer', `demo.lecturer${ctx.pad(n, 2)}`);
    s.userByStaff.set(String(l._id), u); (s.users.lecturer ||= []).push(u);
  });
  s.accounts = accounts;
  s.actor = (roleKey, i = 0) => (s.users[roleKey] || [])[i] || s.users.registrar[0];
}

module.exports = structure;
module.exports.CLASS_YEARS = CLASS_YEARS;
