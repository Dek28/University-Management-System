const ExcelJS = require('exceljs');
const mongoose = require('mongoose');
const Student = require('../models/Student');
const User = require('../models/User');
const { University, Faculty, Department, Program, Degree, AcademicYear, Semester } = require('../models/academic');
const AppError = require('../utilities/AppError');
const studentService = require('./student.service');
const lookups = require('./lookup.service');
const audit = require('./audit.service');
const { createSchema } = require('./student.import.schema');

const key = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const SEM_NO = { one: 1, two: 2, three: 3, four: 4, 1: 1, 2: 2, 3: 3, 4: 4 };

// Header (normalised) -> field. Matches the "Class 2026" / "PGD 2026" sheets, including their spelling variants.
const HEADERS = {
  sourceofinformation: 'source', verifiedby: 'verifiedBy', studentidnumber: 'studentId', studentname: 'fullName', mothername: 'motherName', mothersname: 'motherName',
  sex: 'sex', birthdate: 'dob', dateofbirth: 'dob', studentphoto: 'photo', nationality: 'nationality', districtadress: 'district', districtaddress: 'district',
  streetadress: 'street', streetaddress: 'street', studentphone: 'phone', studentemail: 'email', guardian1phone: 'guardianPhone', guardianphone: 'guardianPhone',
  relationship: 'relationship', guardianrelationship: 'relationship', emergencecontactname: 'ecName', emergencycontactname: 'ecName',
  emergencecontactphone: 'ecPhone', emergencycontactphone: 'ecPhone', enrollmentdate: 'enrollmentDate', certificatetype: 'certType', schoolrollnumber: 'roll',
  certifcateattachment: 'certFile', certificateattachment: 'certFile', university: 'university', faculty: 'faculty', department: 'department', program: 'program',
  degree: 'degree', academicyear: 'academicYear', classyear: 'classYear', semester: 'semester', modeofstudy: 'mode', languageofinstruction: 'language',
  status: 'status', studentstatus: 'status',
};

function cellText(c) {
  const v = c?.value;
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') return String(v.text ?? v.result ?? (v.richText || []).map((r) => r.text).join('') ?? '').trim();
  return String(v).trim();
}

/** Parses d/m/yyyy, dd-mm-yyyy and ISO dates. Returns Date or null. */
function parseDate(s) {
  if (!s) return null;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  const [y, m, d] = iso ? [iso[1], iso[2], iso[3]] : dmy ? [dmy[3], dmy[2], dmy[1]] : [];
  if (!y) return null;
  const dt = new Date(Date.UTC(+y, +m - 1, +d));
  return dt.getUTCMonth() === +m - 1 && dt.getUTCDate() === +d ? dt : null;
}

async function readRows(buffer) {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buffer); } catch { throw AppError.badRequest('The file is not a valid .xlsx workbook'); }
  let sheet; let headerRow;
  for (const ws of wb.worksheets) {
    for (let r = 1; r <= Math.min(ws.rowCount, 15); r += 1) {
      const keys = ws.getRow(r).values.map((v) => key(typeof v === 'object' ? v?.text ?? v?.result : v));
      if (keys.includes('studentname') && keys.includes('mothername')) { sheet = ws; headerRow = r; break; }
    }
    if (sheet) break;
  }
  if (!sheet) throw AppError.badRequest('No sheet with the admissions form header (Student Name, Mother Name…) was found. Legacy 9-column sheets are not supported.');
  const cols = {};
  sheet.getRow(headerRow).eachCell((c, n) => { const f = HEADERS[key(cellText(c))]; if (f) cols[f] = n; });
  const rows = [];
  for (let r = headerRow + 1; r <= sheet.rowCount; r += 1) {
    const row = sheet.getRow(r);
    const rec = Object.fromEntries(Object.entries(cols).map(([f, n]) => [f, cellText(row.getCell(n))]));
    if (!rec.fullName && !rec.motherName) continue; // blank/template row
    rows.push({ row: r, sheet: sheet.name, rec });
  }
  return { sheet: sheet.name, rows };
}

async function buildContext() {
  const [universities, faculties, departments, programs, degrees, years, semesters, users] = await Promise.all([
    University.find(), Faculty.find(), Department.find(), Program.find(), Degree.find(), AcademicYear.find(), Semester.find(), User.find({ status: 'active' }).select('fullName username'),
  ]);
  return { universities, faculties, departments, programs, degrees, years, semesters, users };
}

const byName = (list, v, f = 'name') => list.find((x) => key(x[f]) === key(v) || key(x.code) === key(v));

/** Converts one sheet row to a createable student payload or a list of problems. */
async function mapRow({ rec }, ctx) {
  const errors = []; const warnings = [];
  const faculty = byName(ctx.faculties, rec.faculty);
  const department = ctx.departments.find((d) => key(d.name) === key(rec.department) && (!faculty || String(d.faculty) === String(faculty._id)));
  if (!faculty) errors.push(`Unknown faculty "${rec.faculty}"`);
  if (!department) errors.push(`Unknown department "${rec.department}"`);
  let program = department && ctx.programs.find((p) => String(p.department) === String(department._id) && (key(p.name) === key(rec.program) || p.legacyAliases.some((a) => key(a) === key(rec.program))));
  if (department && !program) { const inDept = ctx.programs.filter((p) => String(p.department) === String(department._id)); if (inDept.length === 1) program = inDept[0]; }
  if (department && !program) errors.push(`No program "${rec.program}" in department ${department.name}`);
  const year = ctx.years.find((y) => key(y.label) === key(rec.academicYear));
  if (!year) errors.push(`Unknown academic year "${rec.academicYear}"`);
  const semNo = SEM_NO[key(rec.semester).replace('semester', '')];
  const semester = year && ctx.semesters.find((s) => String(s.academicYear) === String(year._id) && s.number === semNo);
  if (year && !semester) errors.push(`Unknown semester "${rec.semester}" for ${year.label}`);
  const classYear = await lookups.canonical('classYear', rec.classYear);
  if (!classYear) errors.push(`Unknown class year "${rec.classYear}"`);

  const dob = parseDate(rec.dob);
  if (rec.dob && !dob) errors.push(`Unreadable date of birth "${rec.dob}" (use d/m/yyyy)`);
  let enrollmentDate = parseDate(rec.enrollmentDate);
  if (!enrollmentDate && year) { enrollmentDate = year.startDate; warnings.push('Enrollment date missing — academic year start date used'); }

  // Excel "Learning" means Active. Active needs a date of birth, so students without one are imported as Admitted.
  let status = { learning: 'Active', active: 'Active', admitted: 'Admitted', applicant: 'Applicant' }[key(rec.status)] || 'Admitted';
  if (!rec.status) warnings.push('No status — imported as Admitted');
  if (status === 'Active' && !dob) { status = 'Admitted'; warnings.push('Date of birth missing — imported as Admitted (cannot be Active without it)'); }

  const verifier = rec.verifiedBy && ctx.users.find((u) => key(u.username) === key(rec.verifiedBy) || key(u.fullName).startsWith(key(rec.verifiedBy)));
  const sex = ['male', 'female'].includes(key(rec.sex)) ? (key(rec.sex) === 'male' ? 'Male' : 'Female') : null;
  if (!sex) errors.push(`Invalid sex "${rec.sex}"`);

  const phones = rec.guardianPhone ? rec.guardianPhone.split(/[/,;]/).map((p) => p.trim()).filter(Boolean) : [];
  const payload = {
    ...(rec.studentId ? { studentId: rec.studentId.toUpperCase() } : {}),
    status, fullName: rec.fullName, motherName: rec.motherName, sex, dateOfBirth: dob || undefined,
    nationality: (await lookups.canonical('nationality', rec.nationality)) || rec.nationality || 'Somali',
    address: { district: (await lookups.canonical('district', rec.district)) || rec.district, street: rec.street || undefined },
    phone: rec.phone || undefined, email: rec.email || undefined,
    guardians: phones.length || rec.relationship ? [{ relationship: (await lookups.canonical('guardianRelationship', rec.relationship)) || undefined, phones, isPrimary: true }] : [],
    emergencyContact: { name: rec.ecName || undefined, phone: rec.ecPhone || undefined },
    admission: {
      sourceOfInformation: (await lookups.canonical('sourceOfInformation', rec.source)) || undefined, verifiedBy: verifier?._id, verifiedByText: verifier ? undefined : rec.verifiedBy || undefined,
      enrollmentDate, certificate: { type: (await lookups.canonical('certificateType', rec.certType)) || undefined, schoolRollNumber: rec.roll || undefined },
    },
    faculty: faculty?._id, department: department?._id, program: program?._id, degree: program?.degree, academicYear: year?._id, semester: semester?._id,
    classYear, modeOfStudy: (await lookups.canonical('modeOfStudy', rec.mode)) || rec.mode, languageOfInstruction: (await lookups.canonical('languageOfInstruction', rec.language)) || rec.language,
  };
  return { payload, errors, warnings };
}

/** Validate every row without writing anything. */
async function dryRun(req, buffer) {
  const { sheet, rows } = await readRows(buffer);
  const ctx = await buildContext();
  const out = [];
  for (const r of rows) {
    const { payload, errors, warnings } = await mapRow(r, ctx);
    let duplicate = null;
    if (!errors.length) {
      const parsed = createSchema.safeParse(payload);
      if (!parsed.success) parsed.error.issues.forEach((i) => errors.push(`${i.path.join('.')}: ${i.message}`));
      else {
        const d = await studentService.findDuplicates(parsed.data);
        if (d.exact.length) duplicate = `Already exists: ${d.exact[0].studentId}`;
        else if (d.suspected.length) duplicate = `Possible duplicate of ${d.suspected[0].studentId}`;
      }
    }
    out.push({ row: r.row, name: r.rec.fullName, errors, warnings, duplicate, status: errors.length ? 'error' : duplicate ? 'duplicate' : 'ready' });
  }
  const summary = { sheet, total: out.length, ready: out.filter((o) => o.status === 'ready').length, duplicates: out.filter((o) => o.status === 'duplicate').length, errors: out.filter((o) => o.status === 'error').length };
  return { summary, rows: out };
}

/** Imports only rows that validate and are not duplicates; each row is its own transaction so one bad row never blocks others. */
async function commit(req, buffer) {
  const { rows } = await readRows(buffer);
  const ctx = await buildContext();
  const results = [];
  for (const r of rows) {
    const { payload, errors } = await mapRow(r, ctx);
    if (errors.length) { results.push({ row: r.row, name: r.rec.fullName, result: 'skipped', reason: errors.join('; ') }); continue; }
    const parsed = createSchema.safeParse(payload);
    if (!parsed.success) { results.push({ row: r.row, name: r.rec.fullName, result: 'skipped', reason: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') }); continue; }
    try {
      const s = await studentService.create(req, parsed.data, { sourceType: 'import', reason: 'Imported from admissions Excel form' });
      results.push({ row: r.row, name: r.rec.fullName, result: 'imported', studentId: s.studentId });
    } catch (e) {
      results.push({ row: r.row, name: r.rec.fullName, result: e.code === 'DUPLICATE' || e.code === 'DUPLICATE_SUSPECTED' ? 'duplicate' : 'skipped', reason: e.message });
    }
  }
  const summary = ['imported', 'duplicate', 'skipped'].reduce((a, k) => ({ ...a, [k]: results.filter((x) => x.result === k).length }), { total: results.length });
  await audit.record(req, { action: 'student.import', entityType: 'Student', after: summary });
  return { summary, results };
}

module.exports = { dryRun, commit, parseDate, readRows };
