const mongoose = require('mongoose');
const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');
const Student = require('../models/Student');
const { Faculty, Program, Course } = require('../models/academic');
const { Result } = require('../models/exams');
const { Invoice, Payment } = require('../models/finance');
const { StudentAttendance, CourseOffering } = require('../models/operations');
const { StudySuspension, StudyResumption, StudentDropout, StudentTransfer, GraduationRecord, Alumni } = require('../models/lifecycle');
const { Event, EventRegistration } = require('../models/events');
const AppError = require('../utilities/AppError');
const { hasPermission } = require('./permission.service');
const { studentScope } = require('./scope.service');
const audit = require('./audit.service');

const oid = (v) => new mongoose.Types.ObjectId(String(v));
const round = (n, d = 1) => (n === null || n === undefined || Number.isNaN(n) ? null : Math.round(n * 10 ** d) / 10 ** d);
const pct = (a, b) => (b ? round((a / b) * 100) : null);
const nameMap = async (Model, ids, field = 'name') => new Map((await Model.find({ _id: { $in: ids } }).select(`${field} code`)).map((d) => [String(d._id), d]));

/** Student ids the user may report on (same scope as every other student query). Null = unrestricted. */
async function scopedStudentIds(req) {
  const scope = await studentScope(req.user);
  return Object.keys(scope).length ? Student.find(scope).distinct('_id') : null;
}
const inScope = (ids, field = 'student') => (ids ? { [field]: { $in: ids } } : {});

const text = (key, label) => ({ key, label });
const num = (key, label) => ({ key, label, type: 'number' });
const money = (key, label) => ({ key, label, type: 'money' });
const percent = (key, label) => ({ key, label, type: 'percent' });

const REPORTS = {
  'students-by-status': {
    title: 'Students by status', group: 'Students', permission: 'report.student.view',
    columns: [text('status', 'Status'), num('count', 'Students'), percent('share', 'Share')],
    async run(req) {
      const ids = await scopedStudentIds(req);
      const rows = await Student.aggregate([{ $match: inScope(ids, '_id') }, { $group: { _id: '$status', count: { $sum: 1 } } }, { $sort: { count: -1 } }]);
      const total = rows.reduce((s, r) => s + r.count, 0);
      return { rows: rows.map((r) => ({ status: r._id, count: r.count, share: pct(r.count, total) })), totals: { count: total } };
    },
  },
  'students-by-program': {
    title: 'Students by faculty, program and class year', group: 'Students', permission: 'report.student.view',
    columns: [text('faculty', 'Faculty'), text('program', 'Program'), text('classYear', 'Class year'), num('male', 'Male'), num('female', 'Female'), num('count', 'Total')],
    async run(req, q) {
      const ids = await scopedStudentIds(req);
      const match = { ...inScope(ids, '_id'), ...(q.status ? { status: q.status } : { status: 'Active' }) };
      const g = await Student.aggregate([{ $match: match }, { $group: { _id: { f: '$faculty', p: '$program', y: '$classYear' }, male: { $sum: { $cond: [{ $eq: ['$sex', 'Male'] }, 1, 0] } }, female: { $sum: { $cond: [{ $eq: ['$sex', 'Female'] }, 1, 0] } }, count: { $sum: 1 } } }]);
      const [fs, ps] = await Promise.all([nameMap(Faculty, g.map((r) => r._id.f)), nameMap(Program, g.map((r) => r._id.p))]);
      const rows = g.map((r) => ({ faculty: fs.get(String(r._id.f))?.name || '—', program: ps.get(String(r._id.p))?.name || '—', classYear: r._id.y, male: r.male, female: r.female, count: r.count }))
        .sort((a, b) => a.faculty.localeCompare(b.faculty) || a.program.localeCompare(b.program) || String(a.classYear).localeCompare(String(b.classYear)));
      return { rows, totals: { male: rows.reduce((s, r) => s + r.male, 0), female: rows.reduce((s, r) => s + r.female, 0), count: rows.reduce((s, r) => s + r.count, 0) }, note: `Status: ${q.status || 'Active'}` };
    },
  },
  'pass-rates': {
    title: 'Pass rates by course (published results)', group: 'Academic', permission: 'report.academic.view',
    columns: [text('code', 'Code'), text('course', 'Course'), num('results', 'Results'), num('passed', 'Passed'), percent('passRate', 'Pass rate'), num('average', 'Average mark')],
    async run(req, q) {
      const ids = await scopedStudentIds(req);
      const match = { status: 'published', complete: true, ...inScope(ids), ...(q.semester ? { semester: oid(q.semester) } : {}) };
      const g = await Result.aggregate([{ $match: match }, { $group: { _id: '$course', results: { $sum: 1 }, passed: { $sum: { $cond: ['$passed', 1, 0] } }, avg: { $avg: '$total' } } }]);
      const cs = new Map((await Course.find({ _id: { $in: g.map((r) => r._id) } })).map((c) => [String(c._id), c]));
      const rows = g.map((r) => { const c = cs.get(String(r._id)); return { code: c?.code || '', course: c?.title || c?.name || '—', results: r.results, passed: r.passed, passRate: pct(r.passed, r.results), average: round(r.avg) }; }).sort((a, b) => a.code.localeCompare(b.code));
      const results = rows.reduce((s, r) => s + r.results, 0); const passed = rows.reduce((s, r) => s + r.passed, 0);
      return { rows, totals: { results, passed, passRate: pct(passed, results) } };
    },
  },
  'cgpa-distribution': {
    title: 'CGPA distribution (active students)', group: 'Academic', permission: 'report.academic.view',
    columns: [text('band', 'CGPA band'), num('count', 'Students'), percent('share', 'Share')],
    async run(req) {
      const ids = await scopedStudentIds(req);
      const bands = [['0.00 – 0.99', 0, 1], ['1.00 – 1.99', 1, 2], ['2.00 – 2.99', 2, 3], ['3.00 – 4.00', 3, 4.0001]];
      const students = await Student.find({ ...inScope(ids, '_id'), status: 'Active', cgpa: { $gte: 0 } }).select('cgpa');
      const rows = bands.map(([band, lo, hi]) => ({ band, count: students.filter((s) => s.cgpa >= lo && s.cgpa < hi).length }));
      const total = rows.reduce((s, r) => s + r.count, 0);
      return { rows: rows.map((r) => ({ ...r, share: pct(r.count, total) })), totals: { count: total }, note: 'Only students who already have published results are included.' };
    },
  },
  'attendance-by-course': {
    title: 'Attendance rate by course offering', group: 'Academic', permission: 'report.academic.view',
    columns: [text('code', 'Code'), text('course', 'Course'), num('records', 'Records'), num('present', 'Present/Late/Excused'), percent('rate', 'Attendance rate')],
    async run(req) {
      const ids = await scopedStudentIds(req);
      const g = await StudentAttendance.aggregate([{ $match: inScope(ids) }, { $group: { _id: '$offering', records: { $sum: 1 }, present: { $sum: { $cond: [{ $eq: ['$status', 'Absent'] }, 0, 1] } } } }]);
      const offs = await CourseOffering.find({ _id: { $in: g.map((r) => r._id) } }).select('course');
      const cs = new Map((await Course.find({ _id: { $in: offs.map((o) => o.course) } })).map((c) => [String(c._id), c]));
      const course = new Map(offs.map((o) => [String(o._id), cs.get(String(o.course))]));
      const rows = g.map((r) => { const c = course.get(String(r._id)); return { code: c?.code || '', course: c?.title || c?.name || '—', records: r.records, present: r.present, rate: pct(r.present, r.records) }; }).sort((a, b) => a.code.localeCompare(b.code));
      return { rows, totals: {} };
    },
  },
  'fees-by-faculty': {
    title: 'Invoiced, collected and outstanding by faculty', group: 'Finance', permission: 'report.financial.view',
    columns: [text('faculty', 'Faculty'), num('invoices', 'Invoices'), money('invoiced', 'Invoiced'), money('collected', 'Collected'), money('outstanding', 'Outstanding'), percent('rate', 'Collection rate')],
    async run(req) {
      const ids = await scopedStudentIds(req);
      const g = await Invoice.aggregate([{ $match: { status: { $ne: 'cancelled' }, ...inScope(ids) } }, { $lookup: { from: 'students', localField: 'student', foreignField: '_id', as: 's' } }, { $unwind: '$s' },
        { $group: { _id: '$s.faculty', invoices: { $sum: 1 }, invoiced: { $sum: '$total' }, collected: { $sum: '$paidAmount' }, outstanding: { $sum: '$balance' } } }]);
      const fs = await nameMap(Faculty, g.map((r) => r._id));
      const rows = g.map((r) => ({ faculty: fs.get(String(r._id))?.name || '—', invoices: r.invoices, invoiced: r.invoiced, collected: r.collected, outstanding: r.outstanding, rate: pct(r.collected, r.invoiced) })).sort((a, b) => a.faculty.localeCompare(b.faculty));
      const t = (k) => rows.reduce((s, r) => s + r[k], 0);
      return { rows, totals: { invoices: t('invoices'), invoiced: t('invoiced'), collected: t('collected'), outstanding: t('outstanding'), rate: pct(t('collected'), t('invoiced')) } };
    },
  },
  'payments-by-month': {
    title: 'Verified payments by month', group: 'Finance', permission: 'report.financial.view',
    columns: [text('month', 'Month'), num('payments', 'Payments'), money('amount', 'Amount')],
    async run(req) {
      const ids = await scopedStudentIds(req);
      const g = await Payment.aggregate([{ $match: { status: 'verified', ...inScope(ids) } }, { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$paidAt' } }, payments: { $sum: 1 }, amount: { $sum: '$amount' } } }, { $sort: { _id: 1 } }]);
      const rows = g.map((r) => ({ month: r._id, payments: r.payments, amount: r.amount }));
      return { rows, totals: { payments: rows.reduce((s, r) => s + r.payments, 0), amount: rows.reduce((s, r) => s + r.amount, 0) } };
    },
  },
  debtors: {
    title: 'Students with outstanding balances', group: 'Finance', permission: 'report.financial.view',
    columns: [text('studentId', 'Student ID'), text('name', 'Student'), text('faculty', 'Faculty'), num('invoices', 'Open invoices'), money('balance', 'Balance')],
    async run(req) {
      const ids = await scopedStudentIds(req);
      const g = await Invoice.aggregate([{ $match: { status: { $in: ['issued', 'partially_paid'] }, balance: { $gt: 0 }, ...inScope(ids) } }, { $group: { _id: '$student', invoices: { $sum: 1 }, balance: { $sum: '$balance' } } }, { $sort: { balance: -1 } }, { $limit: 500 }]);
      const ss = new Map((await Student.find({ _id: { $in: g.map((r) => r._id) } }).select('studentId fullName faculty')).map((s) => [String(s._id), s]));
      const fs = await nameMap(Faculty, [...ss.values()].map((s) => s.faculty));
      const rows = g.map((r) => { const s = ss.get(String(r._id)); return { studentId: s?.studentId, name: s?.fullName, faculty: fs.get(String(s?.faculty))?.name || '—', invoices: r.invoices, balance: r.balance }; });
      return { rows, totals: { balance: rows.reduce((s, r) => s + r.balance, 0) }, note: 'Largest 500 balances.' };
    },
  },
  'workflow-cases': {
    title: 'Student status cases (suspensions, transfers, dropouts, graduations)', group: 'Institutional', permission: 'report.institutional.view',
    columns: [text('type', 'Case type'), num('open', 'Awaiting approval'), num('approved', 'Approved'), num('rejected', 'Rejected'), num('cancelled', 'Cancelled'), num('total', 'Total')],
    async run() {
      const defs = [['Suspensions & extensions', StudySuspension], ['Resumptions', StudyResumption], ['Dropouts', StudentDropout], ['Transfers', StudentTransfer], ['Graduations', GraduationRecord]];
      const rows = [];
      for (const [type, M] of defs) {
        const g = await M.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]); const n = (s) => g.filter((x) => s.includes(x._id)).reduce((a, x) => a + x.n, 0);
        rows.push({ type, open: n(['submitted', 'in_review', 'candidate']), approved: n(['approved', 'active', 'completed']), rejected: n(['rejected']), cancelled: n(['cancelled']), total: g.reduce((a, x) => a + x.n, 0) });
      }
      return { rows, totals: { total: rows.reduce((s, r) => s + r.total, 0) } };
    },
  },
  'alumni-by-year': {
    title: 'Alumni by graduation year and faculty', group: 'Institutional', permission: 'report.institutional.view',
    columns: [text('year', 'Graduation year'), text('faculty', 'Faculty'), num('count', 'Graduates')],
    async run() {
      const g = await Alumni.aggregate([{ $group: { _id: { y: '$snapshot.graduationYear', f: '$snapshot.faculty' }, count: { $sum: 1 } } }, { $sort: { '_id.y': -1, '_id.f': 1 } }]);
      const rows = g.map((r) => ({ year: String(r._id.y ?? ''), faculty: r._id.f || '—', count: r.count }));
      return { rows, totals: { count: rows.reduce((s, r) => s + r.count, 0) } };
    },
  },
  'events-summary': {
    title: 'Events and participation', group: 'Institutional', permission: 'report.institutional.view',
    columns: [text('title', 'Event'), text('type', 'Type'), text('date', 'Date'), text('status', 'Status'), num('registered', 'Registered'), num('attended', 'Attended')],
    async run() {
      const events = await Event.find().sort({ startAt: -1 }).limit(200);
      const regs = await EventRegistration.aggregate([{ $match: { event: { $in: events.map((e) => e._id) }, status: 'registered' } }, { $group: { _id: '$event', registered: { $sum: 1 }, attended: { $sum: { $cond: ['$attended', 1, 0] } } } }]);
      const m = new Map(regs.map((r) => [String(r._id), r]));
      const rows = events.map((e) => ({ title: e.title, type: e.type, date: e.startAt.toISOString().slice(0, 10), status: e.status, registered: m.get(String(e._id))?.registered || 0, attended: m.get(String(e._id))?.attended || 0 }));
      return { rows, totals: { registered: rows.reduce((s, r) => s + r.registered, 0), attended: rows.reduce((s, r) => s + r.attended, 0) } };
    },
  },
};

const visibleTo = (req) => Object.entries(REPORTS).filter(([, r]) => hasPermission(req.permissions, r.permission));

function catalog(req) {
  return visibleTo(req).map(([key, r]) => ({ key, title: r.title, group: r.group, columns: r.columns }));
}

async function run(req, key, query = {}) {
  const def = REPORTS[key];
  if (!def) throw AppError.notFound('Unknown report');
  if (!hasPermission(req.permissions, def.permission)) throw AppError.forbidden('You do not have access to this report');
  const out = await def.run(req, query);
  return { key, title: def.title, group: def.group, columns: def.columns, generatedAt: new Date().toISOString(), ...out };
}

const cell = (col, v) => {
  if (v === null || v === undefined || v === '') return '';
  if (col.type === 'money') return (v / 100).toFixed(2);
  if (col.type === 'percent') return `${v}%`;
  return String(v);
};

async function toExcel(report) {
  const wb = new ExcelJS.Workbook(); wb.creator = 'SOS UMS';
  const ws = wb.addWorksheet(report.title.slice(0, 31).replace(/[\\/?*[\]:]/g, ' '));
  ws.addRow([report.title]).font = { bold: true, size: 14 };
  ws.addRow([`Generated ${report.generatedAt}${report.note ? ` · ${report.note}` : ''}`]).font = { italic: true, color: { argb: 'FF5B6785' } };
  ws.addRow([]);
  const head = ws.addRow(report.columns.map((c) => c.label)); head.font = { bold: true };
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBE8FE' } };
  report.rows.forEach((r) => ws.addRow(report.columns.map((c) => (c.type === 'money' && typeof r[c.key] === 'number' ? r[c.key] / 100 : r[c.key] ?? ''))));
  if (report.totals && Object.keys(report.totals).length) {
    const t = ws.addRow(report.columns.map((c, i) => (i === 0 ? 'Total' : (c.type === 'money' && report.totals[c.key] !== undefined ? report.totals[c.key] / 100 : report.totals[c.key] ?? ''))));
    t.font = { bold: true };
  }
  report.columns.forEach((c, i) => { const col = ws.getColumn(i + 1); col.width = Math.max(14, c.label.length + 4); if (c.type === 'money') col.numFmt = '#,##0.00'; if (c.type === 'percent') col.numFmt = '0.0"%"'; });
  ws.getColumn(1).width = 32;
  ws.views = [{ state: 'frozen', ySplit: 4 }];
  return wb.xlsx.writeBuffer();
}

async function toPdf(report) {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36 });
  const chunks = []; doc.on('data', (c) => chunks.push(c));
  const done = new Promise((r) => doc.on('end', () => r(Buffer.concat(chunks))));
  const width = doc.page.width - 72; const colW = width / report.columns.length;
  doc.rect(0, 0, doc.page.width, 56).fill('#0b1f4b');
  doc.fillColor('#fff').fontSize(16).text('SOS University', 36, 14).fontSize(10).text(report.title, 36, 36);
  doc.fillColor('#5b6785').fontSize(8).text(`Generated ${new Date(report.generatedAt).toLocaleString()}${report.note ? ` - ${report.note}` : ''}`, 36, 64);
  let y = 84;
  const row = (vals, bold, shade) => {
    if (y > doc.page.height - 60) { doc.addPage(); y = 36; }
    if (shade) doc.rect(36, y - 2, width, 16).fill('#dbe8fe');
    doc.fillColor('#0f1b3d').font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5);
    vals.forEach((v, i) => doc.text(String(v), 36 + i * colW + 3, y, { width: colW - 6, height: 12, ellipsis: true, lineBreak: false }));
    y += 16;
  };
  row(report.columns.map((c) => c.label), true, true);
  report.rows.forEach((r) => row(report.columns.map((c) => cell(c, r[c.key])), false, false));
  if (!report.rows.length) row(['No data for this report.'], false, false);
  else if (report.totals && Object.keys(report.totals).length) row(report.columns.map((c, i) => (i === 0 ? 'Total' : cell(c, report.totals[c.key]))), true, true);
  doc.end();
  return done;
}

/** Export requires `report.export` in addition to the report's own permission; every export is audited. */
async function exportReport(req, key, format, query) {
  if (!hasPermission(req.permissions, 'report.export')) throw AppError.forbidden('You do not have permission to export reports');
  const report = await run(req, key, query);
  await audit.record(req, { action: 'report.export', entityType: 'Report', entityId: key, after: { format, rows: report.rows.length } });
  const safe = key.replace(/[^a-z-]/g, '');
  if (format === 'pdf') return { buffer: await toPdf(report), type: 'application/pdf', filename: `${safe}.pdf` };
  return { buffer: Buffer.from(await toExcel(report)), type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', filename: `${safe}.xlsx` };
}

module.exports = { catalog, run, exportReport, REPORTS };
