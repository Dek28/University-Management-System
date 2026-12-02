/** Fees, scholarships, invoices, payments (with allocations), exemptions and examination clearance cards. All amounts are whole cents. */
const TUITION = [38000, 42000, 32000, 32000, 36000];
const stamp = (doc, at) => { doc.createdAt = at; doc.updatedAt = at; return doc; };

async function finance(ctx) {
  const { s, rng, opts, today, addDays, clearancePolicy, clearanceType } = ctx;
  const finance = s.actor('finance_officer', 0);
  const cashier = s.actor('finance_officer', 1);
  const mgmt = s.actor('university_management');
  const nonCash = ['bank_transfer', 'mobile_money'];

  // ---- Fee categories and structures ----
  const cat = {};
  [['DM-TUITION', 'Tuition'], ['DM-REG', 'Registration'], ['DM-EXAM', 'Examination fee'], ['DM-LIB', 'Library and ICT']].forEach(([code, name]) => { cat[code] = ctx.add('FeeCategory', { code, name, active: true }); });
  const structures = new Map(); // `${progKey}|${classYear}|${yearKey}|${semNo}`
  for (const [pi, prog] of s.programs.entries()) {
    const combos = [];
    for (const cy of ['Year One', 'Year Two']) for (const n of [1, 2]) combos.push([cy, 'past', s.past, s.past.sems[n], n]);
    for (const cy of ['Year One', 'Year Two']) combos.push([cy, 'cur', s.cur, s.curSem, s.curSem.number]);
    for (const [cy, yk, y, sem, n] of combos) {
      const items = [{ category: cat['DM-TUITION']._id, description: 'Tuition fee', amount: TUITION[pi % TUITION.length] },
        ...(n === 1 ? [{ category: cat['DM-REG']._id, description: 'Registration fee', amount: 5000 }] : []),
        { category: cat['DM-EXAM']._id, description: 'Examination fee', amount: 3000 }, { category: cat['DM-LIB']._id, description: 'Library and ICT fee', amount: 2000 }];
      const st = ctx.add('FeeStructure', { program: prog.doc._id, academicYear: y.doc._id, classYear: cy, semester: sem._id, items, dueDate: addDays(new Date(sem.startDate), 30), active: true });
      structures.set(`${prog.key}|${cy}|${yk}|${n}`, { doc: st, sem, items });
    }
  }

  // ---- Scholarships ----
  const scholarships = [
    ctx.add('Scholarship', { name: 'Merit Scholarship (50% tuition)', type: 'percent', value: 50, appliesToCategories: [cat['DM-TUITION']._id], active: true }),
    ctx.add('Scholarship', { name: 'Needs-based Grant ($150)', type: 'fixed', value: 15000, appliesToCategories: [], active: true }),
    ctx.add('Scholarship', { name: 'Full Sponsorship', type: 'full', value: 0, appliesToCategories: [], active: true }),
  ];
  const awards = new Map(); // student _id -> award
  const sponsored = s.students.filter((r) => r.status === 'Active');
  rng.shuffle(sponsored).slice(0, Math.max(1, Math.round(s.students.length * 0.06))).forEach((r, i) => {
    const sch = scholarships[i % 3];
    awards.set(String(r.doc._id), { award: ctx.add('ScholarshipAward', { student: r.doc._id, scholarship: sch._id, from: addDays(new Date(s.cur.doc.startDate), -30), status: 'active', approvedBy: mgmt._id }), sch });
  });

  // ---- Invoices ----
  const curTargets = s.students.filter((r) => ['c25', 'c26'].includes(r.cohort) && r.status !== 'Applicant');
  const pastCandidates = rng.shuffle(s.students.filter((r) => r.cohort === 'c25'));
  const pastCount = Math.max(0, Math.min(pastCandidates.length, opts.invoices - curTargets.length));
  const jobs = [...curTargets.map((r) => ({ r, period: 'cur' })), ...pastCandidates.slice(0, pastCount).map((r) => ({ r, period: 'past' }))];
  const payShare = Math.min(0.95, opts.payments / Math.max(1, jobs.length));
  s.invoices = []; s.payments = [];
  const byStudent = new Map();
  const credit = (r, lines) => {
    const a = awards.get(String(r.doc._id)); if (!a) return [];
    const { sch } = a; let remaining = lines.reduce((x, l) => x + l.amount, 0);
    const eligible = lines.filter((l) => !sch.appliesToCategories.length || sch.appliesToCategories.some((c) => String(c) === String(l.category))).reduce((x, l) => x + l.amount, 0);
    let amount = sch.type === 'full' ? eligible : sch.type === 'percent' ? Math.round((eligible * sch.value) / 100) : Math.min(sch.value, eligible);
    amount = Math.min(amount, remaining);
    return amount > 0 ? [{ type: 'scholarship', award: a.award._id, description: sch.name, amount }] : [];
  };
  let ref = 0;
  for (const { r, period } of jobs) {
    const cy = period === 'cur' ? (r.cohort === 'c26' ? 'Year One' : 'Year Two') : 'Year One';
    const st = period === 'cur' ? structures.get(`${r.prog.key}|${cy}|cur|${s.curSem.number}`) : structures.get(`${r.prog.key}|${cy}|past|2`);
    const lines = st.items.map((i) => ({ category: i.category, description: i.description, amount: i.amount }));
    const credits = period === 'cur' ? credit(r, lines) : [];
    const gross = lines.reduce((a, l) => a + l.amount, 0);
    const creditTotal = credits.reduce((a, c) => a + c.amount, 0);
    const total = gross - creditTotal;
    const issued = addDays(new Date(st.sem.startDate), -rng.int(5, 15));
    const inv = ctx.add('Invoice', stamp({
      invoiceNo: ctx.nextNo('INV', 'invoice', issued.getUTCFullYear()), student: r.doc._id, academicYear: (period === 'cur' ? s.cur : s.past).doc._id, semester: st.sem._id,
      feeStructure: st.doc._id, lines, credits, gross, creditTotal, total, paidAmount: 0, balance: total, status: total === 0 ? 'paid' : 'issued',
      dueDate: addDays(new Date(st.sem.startDate), 30), issuedBy: finance._id,
    }, issued));
    s.invoices.push(inv); (byStudent.get(String(r.doc._id)) || byStudent.set(String(r.doc._id), []).get(String(r.doc._id))).push({ inv, sem: st.sem });

    if (total > 0 && rng.chance(Math.min(0.97, payShare + (period === 'past' ? 0.12 : 0)))) {
      const full = rng.chance(period === 'past' ? 0.85 : 0.74);
      const amount = full ? total : Math.max(100, Math.round((total * (0.25 + rng.next() * 0.5)) / 100) * 100);
      let paidAt = addDays(issued, rng.int(2, 40)); if (paidAt > today) paidAt = addDays(today, -rng.int(0, 5));
      const method = rng.weighted([['cash', 35], ['bank_transfer', 30], ['mobile_money', 35]]);
      const fate = rng.weighted([['verified', 84], ['recorded', 11], ['reversed', 5]]);
      ref += 1;
      const pay = ctx.add('Payment', stamp({
        receiptNo: ctx.nextNo('RCT', 'receipt', paidAt.getUTCFullYear()), student: r.doc._id, amount: Math.min(amount, total), method,
        ...(nonCash.includes(method) ? { externalReference: `DM-${method === 'bank_transfer' ? 'BNK' : 'MM'}-${ctx.pad(ref, 7)}` } : {}),
        paidAt, status: fate, recordedBy: cashier._id, allocatedAmount: Math.min(amount, total), creditRemaining: 0, note: 'Demo payment',
        ...(fate === 'verified' ? { verifiedBy: finance._id, verifiedAt: addDays(paidAt, 1) } : {}),
        ...(fate === 'reversed' ? { verifiedBy: finance._id, verifiedAt: addDays(paidAt, 1), reversal: { by: finance._id, reason: 'Bank transfer not received', at: addDays(paidAt, 4) } } : {}),
      }, paidAt));
      const alloc = ctx.add('PaymentAllocation', stamp({ payment: pay._id, invoice: inv._id, student: r.doc._id, amount: pay.amount, ...(fate === 'reversed' ? { reversedAt: addDays(paidAt, 4) } : {}) }, paidAt));
      pay.alloc = alloc; pay.inv = inv; s.payments.push(pay);
      if (fate !== 'reversed') { inv.paidAmount = pay.amount; inv.balance = total - pay.amount; inv.status = inv.balance === 0 ? 'paid' : 'partially_paid'; }
    }
  }
  s.invoicesByStudent = byStudent;

  // ---- Exemptions for students with arrears ----
  const exempt = new Set();
  for (const [sid, list] of byStudent) {
    if (exempt.size >= Math.max(2, Math.round(opts.students * 0.03))) break;
    if (list.some((x) => x.inv.balance > 0 && x.inv.status !== 'cancelled') && rng.chance(0.2)) {
      ctx.add('FinancialExemption', { student: list[0].inv.student, scope: 'clearance', reason: 'Approved payment plan agreed with the Finance Office', validFrom: addDays(today, -20), status: 'active', approvedBy: mgmt._id });
      exempt.add(sid);
    }
  }

  // ---- Examination clearance cards (same financial rule as clearance.service.evaluate) ----
  const evaluate = (studentId, examSem) => {
    const due = (byStudent.get(String(studentId)) || []).filter((x) => new Date(x.sem.startDate) <= new Date(examSem.startDate) && x.inv.status !== 'cancelled');
    const grossDue = due.reduce((a, x) => a + x.inv.gross, 0);
    const credits = due.reduce((a, x) => a + x.inv.creditTotal, 0);
    const paid = s.payments.filter((p) => due.some((x) => x.inv === p.inv) && !p.alloc.reversedAt && (clearancePolicy.requireVerifiedPayment ? p.status === 'verified' : p.status !== 'reversed')).reduce((a, p) => a + p.alloc.amount, 0);
    const counted = paid + (clearancePolicy.countScholarshipAsPaid ? credits : 0);
    const paidPercent = grossDue > 0 ? Math.min(100, Math.round((counted / grossDue) * 10000) / 100) : 100;
    const meets = grossDue === 0 || counted * 100 >= clearancePolicy.requiredPercent * grossDue;
    return { grossDue, paid, credits, paidPercent, requiredPercent: clearancePolicy.requiredPercent, outstanding: Math.max(0, grossDue - counted), meets, reasons: meets ? [] : [`Paid ${paidPercent}% but ${clearancePolicy.requiredPercent}% is required`] };
  };
  s.clearances = [];
  for (const tag of ['pastS2', 'cur']) {
    const { fin, sem } = s.exams[tag];
    const period = tag === 'cur' ? 'cur' : 'past';
    const students = new Set();
    s.offerings.filter((o) => o.period === period && String(o.sem._id) === String(sem._id)).forEach((o) => o.enrollments.forEach((e) => { if (['Active', 'Graduated'].includes(e.student.status)) students.add(e.student); }));
    let k = 0;
    for (const r of students) {
      const ev = evaluate(r.doc._id, sem);
      const exemption = exempt.has(String(r.doc._id));
      if (!ev.meets && !exemption) continue;
      if (period === 'cur' && !rng.chance(0.88)) continue; // some eligible students have not yet been issued a card
      k += 1;
      const issued = tag === 'cur' ? addDays(today, -rng.int(1, 20)) : addDays(new Date(fin.startDate), -3);
      const byException = !ev.meets && exemption;
      const status = period === 'cur' && k % 25 === 0 ? 'Revoked' : byException ? 'ClearedByException' : 'Cleared';
      const c = ctx.add('ExaminationClearance', stamp({
        student: r.doc._id, exam: fin._id, clearanceType: clearanceType._id, status,
        evaluation: { grossDue: ev.grossDue, paid: ev.paid, credits: ev.credits, paidPercent: ev.paidPercent, requiredPercent: ev.requiredPercent, outstanding: ev.outstanding, reasons: ev.reasons },
        policy: clearancePolicy._id, verificationNo: ctx.nextNo('EXC', 'clearance', issued.getUTCFullYear()), issueDate: issued, issuedBy: finance._id,
        ...(byException ? { exceptionReason: 'Approved financial exemption' } : {}),
        ...(status === 'Revoked' ? { revoked: { by: finance._id, reason: 'Payment reversed after the card was issued', at: addDays(issued, 2) } } : {}),
      }, issued));
      ctx.add('ClearanceApproval', { clearance: c._id, action: byException ? 'exception' : 'approve', by: finance._id, reason: c.exceptionReason, at: issued });
      if (status === 'Revoked') ctx.add('ClearanceApproval', { clearance: c._id, action: 'revoke', by: finance._id, reason: c.revoked.reason, at: addDays(issued, 2) });
      s.clearances.push(c);
    }
  }
}

module.exports = finance;
