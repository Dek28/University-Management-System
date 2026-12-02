/** Students, their initial status history and portal accounts. */

/** Splits n into the given statuses by share; rounding remainder goes to the first status. */
function split(n, shares) {
  const out = []; let left = n;
  shares.slice(1).forEach(([status, share]) => { const c = Math.min(left, Math.round(n * share)); for (let i = 0; i < c; i += 1) out.push(status); left -= c; });
  for (let i = 0; i < left; i += 1) out.unshift(shares[0][0]);
  return out;
}

async function students(ctx) {
  const { rng, namer, opts, s, lookups, utc, addDays, today } = ctx;
  const total = Math.max(10, opts.students);
  const nGrad = Math.round(total * 0.1);
  const n25 = Math.round(total * 0.4);
  const n26 = total - nGrad - n25;
  const plan = [
    ...split(nGrad, [['Graduated', 1]]).map((st) => ({ cohort: 'grad', status: st })),
    ...split(n25, [['Active', 0.84], ['Suspended', 0.07], ['DroppedOut', 0.05], ['Transferred', 0.04]]).map((st) => ({ cohort: 'c25', status: st })),
    ...split(n26, [['Active', 0.88], ['Admitted', 0.07], ['Applicant', 0.05]]).map((st) => ({ cohort: 'c26', status: st })),
  ];
  const programWeights = s.programs.map((p, i) => [i, [0.24, 0.2, 0.2, 0.18, 0.18][i] || 0.2]);
  const registrar = s.actor('registrar');
  const admissions = s.actor('admissions_officer');
  const curStart = new Date(s.cur.doc.startDate);
  let phone = 0;
  s.students = [];
  const pwHash = s.passwordHash;

  for (const p of rng.shuffle(plan)) {
    const prog = s.programs[rng.weighted(programWeights)];
    const sex = rng.chance(0.52) ? 'Female' : 'Male';
    const fullName = namer.person(sex);
    let enroll;
    if (p.cohort === 'grad') enroll = utc(s.startY - 2, 8, rng.int(1, 12));
    else if (p.cohort === 'c25') enroll = utc(s.startY - 1, 8, rng.int(1, 12));
    else if (p.status === 'Applicant') enroll = addDays(today, -rng.int(5, 40));
    else enroll = addDays(curStart, rng.int(0, 12));
    const year = enroll.getUTCFullYear();
    const studentId = `STU${year}${ctx.pad(ctx.next(`studentId:${year}`), 4)}`;
    phone += 1;
    const classYear = p.cohort === 'c26' ? 'Year One' : 'Year Two';
    const onPast = p.cohort === 'grad';
    const faculty = prog.dept.faculty;
    const base = { faculty, department: prog.dept._id, program: prog.doc._id };
    const placements = p.cohort === 'grad'
      ? [{ ...base, classYear: 'Year One', from: enroll, to: new Date(s.past.doc.startDate), reason: 'Initial placement' },
        { ...base, classYear: 'Year Two', academicYear: s.past.doc._id, semester: s.past.sems[1]._id, from: new Date(s.past.doc.startDate), to: utc(s.startY, 6, 15), reason: 'Promotion' }]
      : p.cohort === 'c25'
        ? [{ ...base, classYear: 'Year One', academicYear: s.past.doc._id, semester: s.past.sems[1]._id, from: enroll, to: curStart, reason: 'Initial placement' },
          { ...base, classYear: 'Year Two', academicYear: s.cur.doc._id, semester: s.curSem._id, from: curStart, reason: 'Promotion' }]
        : [{ ...base, classYear: 'Year One', academicYear: s.cur.doc._id, semester: s.curSem._id, from: enroll, reason: 'Initial placement' }];
    const dob = utc(s.startY - rng.int(19, 28), rng.int(0, 11), rng.int(1, 28));
    const email = `${namer.slug(fullName)}.${phone}@students.demo.sos.example`;
    const guardians = [{ name: namer.person('Male'), relationship: rng.pick(lookups.guardianRelationship), phones: [`+252902${ctx.pad(phone * 3, 6)}`], isPrimary: true }];
    if (rng.chance(0.4)) guardians.push({ name: namer.person('Female'), relationship: rng.pick(lookups.guardianRelationship), phones: [`+252903${ctx.pad(phone * 3 + 1, 6)}`], isPrimary: false });
    const doc = ctx.add('Student', {
      studentId, status: p.status, statusSince: enroll, fullName, motherName: namer.mother(), sex, dateOfBirth: dob,
      nationality: lookups.nationality[0], address: { district: rng.pick(lookups.district), street: namer.street() },
      phone: `+252904${ctx.pad(phone, 6)}`, email, guardians, emergencyContact: { name: guardians[0].name, phone: guardians[0].phones[0] },
      admission: {
        sourceOfInformation: rng.pick(lookups.sourceOfInformation), verifiedBy: admissions._id, enrollmentDate: enroll,
        certificate: { type: lookups.certificateType[0], schoolRollNumber: `DM${year}${ctx.pad(phone * 13 % 99999, 5)}` }, previousInstitution: 'Fictional Secondary School',
      },
      university: s.university._id, ...base, degree: s.degree._id,
      academicYear: (onPast ? s.past.doc : s.cur.doc)._id, classYear, semester: (onPast ? s.past.sems[2] : s.curSem)._id,
      modeOfStudy: rng.pick(lookups.modeOfStudy), languageOfInstruction: lookups.languageOfInstruction[0], placements, creditsEarned: 0,
      createdBy: registrar._id,
    });
    const theta = Math.max(p.cohort === 'grad' ? 68 : 28, Math.min(96, rng.normal(67, 13)));
    const rec = { doc, cohort: p.cohort, status: p.status, prog, enroll, theta, enrollments: [], attendRate: rng.chance(0.06) ? 0.5 + rng.next() * 0.2 : Math.min(1, Math.max(0.6, rng.normal(0.88, 0.07))) };
    s.students.push(rec);

    // Admission history
    const hist = (from, to, at, reason, sourceType, by) => ctx.add('StudentStatusHistory', {
      student: doc._id, studentId, from, to, reason, effectiveDate: at, initiatedBy: by._id, approvedBy: by._id, sourceType,
    });
    hist(null, 'Applicant', addDays(enroll, -30), 'Application received', 'admission', admissions);
    if (p.status !== 'Applicant') hist('Applicant', 'Admitted', addDays(enroll, -14), 'Admission approved', 'admission', admissions);
    if (!['Applicant', 'Admitted'].includes(p.status)) hist('Admitted', 'Active', enroll, 'Registration completed', 'registration', registrar);

    if (p.status !== 'Applicant') {
      rec.user = ctx.add('User', {
        username: studentId.toLowerCase(), fullName, email, passwordHash: pwHash, role: ctx.roles.student._id, studentId: doc._id,
        status: 'active', mustChangePassword: !!opts.forcePasswordChange,
      });
    }
  }
  s.studentAccounts = s.students.filter((x) => x.status !== 'Applicant').length;
}

module.exports = students;
