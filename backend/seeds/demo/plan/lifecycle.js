/** Status workflows (suspension, resumption, dropout, transfer), graduation, alumni, certificates and transcripts. */
const crypto = require('crypto');

const REASONS = ['financial', 'health', 'personal', 'family', 'academic', 'employment'];
const DEST = ['Fictional Institute of Health Sciences', 'Example Medical College', 'Sample University of Technology'];
const verification = () => crypto.randomBytes(8).toString('hex').toUpperCase().match(/.{4}/g).join('-');

async function lifecycle(ctx) {
  const { s, rng, today, addDays, utc } = ctx;
  const registrar = s.actor('registrar');
  const mgmt = s.actor('university_management');
  const deanOf = (rec) => s.users.dean.find((u) => String(u.scope.facultyIds[0]) === String(rec.doc.faculty)) || s.users.dean[0];
  const curStart = new Date(s.cur.doc.startDate);
  const eventDate = () => { const d = addDays(today, -rng.int(7, 70)); return d < addDays(curStart, 7) ? addDays(curStart, 7) : d; };
  const approvals = (steps, rec, at) => steps.map((step, i) => ({ step, by: (step === 'dean' ? deanOf(rec) : registrar)._id, at: addDays(at, i + 1), comment: step === 'dean' ? 'Recommended' : 'Approved' }));
  const history = (rec, from, to, at, reason, sourceType, sourceId) => {
    ctx.add('StudentStatusHistory', { student: rec.doc._id, studentId: rec.doc.studentId, from, to, reason, effectiveDate: at, initiatedBy: registrar._id, approvedBy: registrar._id, sourceType, sourceId });
    rec.doc.status = to; rec.doc.statusSince = at;
  };
  const pool = rng.shuffle(s.students.filter((r) => r.status === 'Active' && r.cohort === 'c25'));
  const pool26 = rng.shuffle(s.students.filter((r) => r.status === 'Active' && r.cohort === 'c26'));
  const take = () => pool.pop() || pool26.pop();
  const takeN = (n) => Array.from({ length: n }, () => take()).filter(Boolean);
  const balanceOf = (rec) => (s.invoicesByStudent.get(String(rec.doc._id)) || []).reduce((a, x) => a + (x.inv.status === 'cancelled' ? 0 : x.inv.balance), 0);
  const transcript = (rec, purpose, by, at) => ctx.add('TranscriptIssue', {
    issueNo: ctx.nextNo('TR', 'transcript', at.getUTCFullYear()), student: rec.doc._id, issuedBy: by._id, purpose,
    snapshot: { cgpa: rec.doc.cgpa, creditsEarned: rec.doc.creditsEarned, courses: (s.resultsByStudent.get(String(rec.doc._id)) || []).filter((r) => r.status === 'published').length }, createdAt: at, updatedAt: at,
  });

  // ---- Suspensions ----
  for (const rec of s.students.filter((r) => r.status === 'Suspended')) {
    const at = eventDate();
    const doc = ctx.add('StudySuspension', {
      student: rec.doc._id, steps: ['dean', 'registrar'], applicationDate: addDays(at, -5), approvals: approvals(['dean', 'registrar'], rec, addDays(at, -4)), requestedBy: registrar._id, requestedVia: 'staff',
      kind: 'suspension', reason: { category: rng.pick(REASONS), notes: 'Demo suspension case' }, startDate: at, expectedReturnDate: addDays(at, 120), status: 'active', approvedAt: addDays(at, -2), activatedAt: at,
    });
    history(rec, 'Active', 'Suspended', at, 'Suspension approved', 'suspension', doc._id);
  }
  for (const rec of takeN(4)) { // completed: suspended and resumed
    const at = addDays(today, -rng.int(95, 120));
    const back = addDays(at, 45);
    const sus = ctx.add('StudySuspension', {
      student: rec.doc._id, steps: ['dean', 'registrar'], applicationDate: addDays(at, -5), approvals: approvals(['dean', 'registrar'], rec, addDays(at, -4)), requestedBy: registrar._id, requestedVia: 'staff',
      kind: 'suspension', reason: { category: rng.pick(REASONS), notes: 'Demo suspension case' }, startDate: at, expectedReturnDate: back, status: 'completed', approvedAt: addDays(at, -2), activatedAt: at, completedAt: back, actualResumptionDate: back,
    });
    const res = ctx.add('StudyResumption', { student: rec.doc._id, suspension: sus._id, steps: ['registrar'], approvals: approvals(['registrar'], rec, addDays(back, -3)), requestedBy: registrar._id, requestedVia: 'staff', requestedDate: back, status: 'approved', actualResumptionDate: back });
    ctx.add('StudentStatusHistory', { student: rec.doc._id, studentId: rec.doc.studentId, from: 'Active', to: 'Suspended', reason: 'Suspension approved', effectiveDate: at, initiatedBy: registrar._id, approvedBy: registrar._id, sourceType: 'suspension', sourceId: sus._id });
    ctx.add('StudentStatusHistory', { student: rec.doc._id, studentId: rec.doc.studentId, from: 'Suspended', to: 'Active', reason: 'Resumption approved', effectiveDate: back, initiatedBy: registrar._id, approvedBy: registrar._id, sourceType: 'resumption', sourceId: res._id });
  }
  for (const rec of takeN(3)) { // waiting for the Registrar
    const at = addDays(today, -rng.int(2, 9));
    ctx.add('StudySuspension', {
      student: rec.doc._id, steps: ['dean', 'registrar'], applicationDate: at, approvals: approvals(['dean'], rec, at), requestedBy: (rec.user || registrar)._id, requestedVia: rec.user ? 'student' : 'staff',
      kind: 'suspension', reason: { category: rng.pick(REASONS), notes: 'Request submitted from the student portal' }, startDate: addDays(today, 14), expectedReturnDate: addDays(today, 150), status: 'in_review',
    });
  }
  for (const rec of takeN(2)) {
    const at = addDays(today, -rng.int(15, 40));
    ctx.add('StudySuspension', {
      student: rec.doc._id, steps: ['dean', 'registrar'], applicationDate: at, approvals: approvals(['dean'], rec, at), requestedBy: registrar._id, requestedVia: 'staff',
      kind: 'suspension', reason: { category: 'personal', notes: 'Demo rejected request' }, startDate: addDays(at, 10), expectedReturnDate: addDays(at, 100), status: 'rejected',
      rejection: { by: registrar._id, reason: 'Supporting documents were not provided', at: addDays(at, 4) },
    });
  }

  // ---- Dropouts ----
  for (const rec of s.students.filter((r) => r.status === 'DroppedOut')) {
    const at = eventDate();
    const doc = ctx.add('StudentDropout', {
      student: rec.doc._id, steps: ['dean', 'registrar'], applicationDate: addDays(at, -6), approvals: approvals(['dean', 'registrar'], rec, addDays(at, -5)), requestedBy: registrar._id, requestedVia: 'staff',
      kind: rng.pick(['voluntary_withdrawal', 'administrative']), reason: { category: rng.pick(['financial', 'personal', 'employment', 'relocation']), notes: 'Demo dropout case' },
      lastAcademicYear: s.cur.doc._id, lastSemester: s.curSem._id, discontinuationDate: at, outstandingBalance: balanceOf(rec), status: 'approved',
    });
    history(rec, 'Active', 'DroppedOut', at, 'Dropout approved', 'dropout', doc._id);
  }
  for (const rec of takeN(2)) {
    const at = addDays(today, -rng.int(1, 6));
    ctx.add('StudentDropout', {
      student: rec.doc._id, steps: ['dean', 'registrar'], applicationDate: at, approvals: [], requestedBy: (rec.user || registrar)._id, requestedVia: rec.user ? 'student' : 'staff',
      kind: 'voluntary_withdrawal', reason: { category: 'financial', notes: 'Request submitted from the student portal' }, lastAcademicYear: s.cur.doc._id, lastSemester: s.curSem._id,
      discontinuationDate: addDays(at, 14), outstandingBalance: balanceOf(rec), status: 'submitted',
    });
  }

  // ---- Transfers ----
  for (const rec of s.students.filter((r) => r.status === 'Transferred')) {
    const at = eventDate(); const balance = balanceOf(rec);
    const t = transcript(rec, 'External transfer', registrar, at);
    const doc = ctx.add('StudentTransfer', {
      student: rec.doc._id, steps: ['dean', 'registrar'], applicationDate: addDays(at, -8), approvals: approvals(['dean', 'registrar'], rec, addDays(at, -6)), requestedBy: registrar._id, requestedVia: 'staff',
      type: 'external', reason: 'Relocating to another city', effectiveDate: at,
      external: { destinationInstitution: rng.pick(DEST), financialClearance: balance === 0 ? { ok: true, balance } : { ok: false, balance, waivedBy: mgmt._id, waiverReason: 'Balance waived by university management' }, transcriptIssueNo: t.issueNo }, status: 'approved',
    });
    history(rec, 'Active', 'Transferred', at, 'External transfer approved', 'transfer', doc._id);
  }
  const placement = (rec) => ({ faculty: rec.doc.faculty, department: rec.doc.department, program: rec.doc.program, classYear: rec.doc.classYear });
  for (const rec of takeN(2)) {
    const target = s.programs.find((p) => String(p.doc._id) !== String(rec.doc.program));
    const sameFaculty = String(target.dept.faculty) === String(rec.doc.faculty);
    const steps = sameFaculty ? ['dean', 'registrar'] : ['dean', 'receiving', 'registrar'];
    const at = addDays(today, -rng.int(3, 15));
    ctx.add('StudentTransfer', {
      student: rec.doc._id, steps, applicationDate: at, approvals: approvals(['dean'], rec, at), requestedBy: registrar._id, requestedVia: 'staff', type: 'internal', reason: 'Wishes to study a different programme',
      internal: { kind: 'program', from: placement(rec), to: { faculty: target.dept.faculty, department: target.dept._id, program: target.doc._id, classYear: rec.doc.classYear } }, status: 'in_review',
    });
  }
  { // one rejected internal transfer
    const rec = take();
    if (rec) {
      const target = s.programs.find((p) => String(p.doc._id) !== String(rec.doc.program)); const at = addDays(today, -30);
      ctx.add('StudentTransfer', {
        student: rec.doc._id, steps: ['dean', 'registrar'], applicationDate: at, approvals: approvals(['dean'], rec, at), requestedBy: registrar._id, requestedVia: 'staff', type: 'internal', reason: 'Prefers another programme',
        internal: { kind: 'program', from: placement(rec), to: { faculty: target.dept.faculty, department: target.dept._id, program: target.doc._id, classYear: rec.doc.classYear } }, status: 'rejected',
        rejection: { by: registrar._id, reason: 'The programme has no free places this semester', at: addDays(at, 5) },
      });
    }
  }
  const spare = rng.shuffle(s.students.filter((r) => ['Active', 'Graduated'].includes(r.status))).slice(0, Math.max(3, Math.round(s.students.length * 0.03)));
  spare.forEach((r, i) => transcript(r, ['Employment application', 'Scholarship application', 'Student request'][i % 3], registrar, addDays(today, -rng.int(1, 60))));

  // ---- Graduation, alumni, certificates ----
  const gradDate = addDays(new Date(s.past.doc.endDate), -30);
  const gradYear = gradDate.getUTCFullYear();
  let g = 0;
  for (const rec of s.students.filter((r) => r.cohort === 'grad')) {
    g += 1;
    const total = rec.prog.doc.totalCredits;
    const meta = { faculty: s.faculties.find((f) => String(f._id) === String(rec.doc.faculty)).name, department: rec.prog.dept.name, program: rec.prog.doc.name, degree: s.degree.name };
    const checklist = ['Library clearance', 'Documents verified', 'Student ID card returned'].map((item) => ({ item, done: true, by: registrar._id, at: addDays(gradDate, -10) }));
    rec.doc.creditsEarned = total; // Year One credits pre-date the demo window, so the full programme total is recorded
    const record = ctx.add('GraduationRecord', {
      student: rec.doc._id, program: rec.prog.doc._id, degree: s.degree._id,
      eligibility: { requiredCredits: total, creditsEarned: total, cgpa: rec.doc.cgpa, minCgpa: 2, outstanding: 0, eligible: true, reasons: [], assessedAt: addDays(gradDate, -20), checklist },
      status: 'approved', steps: ['dean', 'registrar'], approvals: approvals(['dean', 'registrar'], rec, addDays(gradDate, -8)), requestedBy: registrar._id,
      graduationDate: gradDate, degreeNo: ctx.nextNo('DEG', 'degree', gradYear),
    });
    history(rec, 'Active', 'Graduated', gradDate, 'Graduation approved', 'graduation', record._id);
    ctx.add('Alumni', {
      student: rec.doc._id, studentId: rec.doc.studentId, graduationRecord: record._id,
      snapshot: { fullName: rec.doc.fullName, email: rec.doc.email, phone: rec.doc.phone, ...meta, graduationDate: gradDate, graduationYear: gradYear },
      employment: rng.chance(0.55) ? { employer: rng.pick(['Fictional General Hospital', 'Example Community Clinic', 'Sample Health NGO']), title: 'Graduate Staff', since: addDays(gradDate, rng.int(30, 120)) } : undefined,
      membershipStatus: 'active',
    });
    for (const type of ['degree', 'certificate']) {
      const revoked = g === 3 && type === 'certificate';
      ctx.add('Certificate', {
        type, student: rec.doc._id, graduationRecord: record._id, number: ctx.nextNo('CRT', 'certificate', gradYear), verificationCode: verification(), issuedAt: gradDate,
        ...(revoked ? { revokedAt: addDays(today, -10), revokedReason: 'Issued with an incorrect name spelling; replacement prepared' } : {}),
      });
    }
  }
  for (const rec of takeN(6)) {
    const total = rec.prog.doc.totalCredits;
    const earned = (s.resultsByStudent.get(String(rec.doc._id)) || []).filter((r) => r.status === 'published' && r.passed).reduce((a, r) => a + r.credits, 0);
    ctx.add('GraduationRecord', {
      student: rec.doc._id, program: rec.prog.doc._id, degree: s.degree._id,
      eligibility: { requiredCredits: total, creditsEarned: earned, cgpa: rec.doc.cgpa, minCgpa: 2, outstanding: balanceOf(rec), eligible: false, reasons: [`Credits ${earned} of ${total} earned`], assessedAt: addDays(today, -3),
        checklist: ['Library clearance', 'Documents verified', 'Student ID card returned'].map((item) => ({ item, done: false })) },
      status: 'candidate', steps: [], approvals: [], requestedBy: registrar._id,
    });
  }
}

module.exports = lifecycle;
