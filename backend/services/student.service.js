const Student = require('../models/Student');
const User = require('../models/User');
const Role = require('../models/Role');
const Counter = require('../models/Counter');
const { Faculty, Department, Program, AcademicYear, Semester, University } = require('../models/academic');
const { StudentStatusHistory, StudentDocument, Enrollment, StudentAttendance } = require('../models/operations');
const AppError = require('../utilities/AppError');
const { parsePagination, pageMeta, escapeRegex, withTransaction } = require('../utilities/helpers');
const { studentScope, scoped } = require('./scope.service');
const lifecycle = require('./lifecycle.service');
const lookups = require('./lookup.service');
const files = require('./file.service');
const audit = require('./audit.service');
const { hashPassword } = require('./auth.service');

const LIST_POPULATE = [
  { path: 'faculty', select: 'name code' }, { path: 'department', select: 'name code' },
  { path: 'program', select: 'name code' }, { path: 'academicYear', select: 'label' }, { path: 'photo', select: '_id' },
];
const DETAIL_POPULATE = [
  ...LIST_POPULATE, { path: 'university', select: 'name code' }, { path: 'degree', select: 'name code' }, { path: 'semester', select: 'name number' },
  { path: 'admission.verifiedBy', select: 'fullName username' }, { path: 'admission.certificate.file', select: 'originalName mime size' },
  { path: 'placements.faculty', select: 'name' }, { path: 'placements.department', select: 'name' }, { path: 'placements.program', select: 'name' },
];

const ACADEMIC_FIELDS = ['faculty', 'department', 'program', 'degree', 'academicYear', 'semester', 'classYear'];

/** Verifies the academic placement is internally consistent (prevents invalid academic assignments). */
async function validatePlacement(d) {
  const [faculty, department, program, year, semester] = await Promise.all([
    Faculty.findOne({ _id: d.faculty, active: true }), Department.findOne({ _id: d.department, active: true }),
    Program.findOne({ _id: d.program, active: true }), AcademicYear.findById(d.academicYear), Semester.findById(d.semester),
  ]);
  const bad = [];
  if (!faculty) bad.push(['faculty', 'Faculty not found or inactive']);
  if (!department) bad.push(['department', 'Department not found or inactive']);
  if (!program) bad.push(['program', 'Program not found or inactive']);
  if (!year) bad.push(['academicYear', 'Academic year not found']);
  if (!semester) bad.push(['semester', 'Semester not found']);
  if (!bad.length) {
    if (String(department.faculty) !== String(faculty._id)) bad.push(['department', 'Department does not belong to the selected faculty']);
    if (String(program.department) !== String(department._id)) bad.push(['program', 'Program does not belong to the selected department']);
    if (String(program.degree) !== String(d.degree)) bad.push(['degree', 'Degree does not match the selected program']);
    if (String(semester.academicYear) !== String(year._id)) bad.push(['semester', 'Semester does not belong to the selected academic year']);
    if (program.classYears.length && !program.classYears.includes(d.classYear)) bad.push(['classYear', `Class year must be one of: ${program.classYears.join(', ')}`]);
  }
  if (bad.length) throw AppError.badRequest('Validation failed', bad.map(([field, message]) => ({ field, message })));
  return { university: faculty.university };
}

async function validateLookups(d) {
  await lookups.assertValue('nationality', d.nationality, 'nationality');
  await lookups.assertValue('district', d.address?.district, 'address.district');
  await lookups.assertValue('sourceOfInformation', d.admission?.sourceOfInformation, 'admission.sourceOfInformation');
  await lookups.assertValue('certificateType', d.admission?.certificate?.type, 'admission.certificate.type');
  await lookups.assertValue('modeOfStudy', d.modeOfStudy, 'modeOfStudy');
  await lookups.assertValue('languageOfInstruction', d.languageOfInstruction, 'languageOfInstruction');
  await lookups.assertValue('classYear', d.classYear, 'classYear');
  for (const [i, g] of (d.guardians || []).entries()) await lookups.assertValue('guardianRelationship', g.relationship, `guardians.${i}.relationship`);
  if (d.admission?.verifiedBy && !(await User.exists({ _id: d.admission.verifiedBy, status: 'active' }))) {
    throw AppError.badRequest('Validation failed', [{ field: 'admission.verifiedBy', message: 'Verifying user not found' }]);
  }
}

const generateId = async (year, session) => `STU${year}${String(await Counter.next(`studentId:${year}`, session)).padStart(4, '0')}`;

/** Hard duplicates (ID/email/phone) always block; suspected duplicates (same name + mother, compatible DOB) need an override reason. */
async function findDuplicates(d, { excludeId } = {}) {
  const not = excludeId ? { _id: { $ne: excludeId } } : {};
  const hard = [];
  if (d.studentId) hard.push({ studentId: d.studentId });
  if (d.email) hard.push({ email: d.email.toLowerCase() });
  if (d.phone) hard.push({ phone: d.phone });
  const exact = hard.length ? await Student.find({ ...not, $or: hard }).select('studentId fullName email phone status') : [];
  const key = [d.fullName, d.motherName].join(' ').toLowerCase().replace(/\s+/g, ' ').trim();
  const candidates = await Student.find({ ...not, searchKey: key }).select('studentId fullName dateOfBirth status');
  const suspected = candidates.filter((c) => !d.dateOfBirth || !c.dateOfBirth || c.dateOfBirth.getTime() === new Date(d.dateOfBirth).getTime());
  return { exact, suspected };
}

async function create(req, data, { sourceType = 'admission', reason = 'Student registered' } = {}) {
  const { overrideReason, status = 'Applicant', ...d } = data;
  await validateLookups(d);
  const { university } = await validatePlacement(d);
  if (status === 'Active' && !d.dateOfBirth) throw AppError.businessRule('Date of birth is required to register an Active student', [{ field: 'dateOfBirth', message: 'required' }]);

  const dup = await findDuplicates(d);
  if (dup.exact.length) throw AppError.conflict('A student with the same ID, email or phone already exists', 'DUPLICATE', dup.exact.map((s) => ({ field: 'studentId', message: `${s.studentId} — ${s.fullName}` })));
  if (dup.suspected.length && !overrideReason) {
    throw AppError.conflict('A student with the same name and mother\'s name already exists. Provide an override reason if this is a different person.', 'DUPLICATE_SUSPECTED',
      dup.suspected.map((s) => ({ studentId: s.studentId, fullName: s.fullName, status: s.status })));
  }

  const student = await withTransaction(async (session) => {
    const year = new Date(d.admission.enrollmentDate).getUTCFullYear();
    const studentId = d.studentId || await generateId(year, session);
    const [doc] = await Student.create([{
      ...d, studentId, university, status, statusSince: d.admission.enrollmentDate, createdBy: req.user._id,
      placements: [{ faculty: d.faculty, department: d.department, program: d.program, classYear: d.classYear, academicYear: d.academicYear, semester: d.semester, from: d.admission.enrollmentDate, reason: 'Initial placement' }],
    }], { session });
    await lifecycle.recordInitial(doc, { initiatedBy: req.user, reason, sourceType, session });
    await audit.record(req, { action: 'student.create', entityType: 'Student', entityId: doc._id, after: { studentId, fullName: doc.fullName, status }, reason: overrideReason, session });
    return doc;
  });
  return get(req, student._id);
}

async function list(req, query, { forExport = false } = {}) {
  const scope = await studentScope(req.user);
  const { page, limit, skip, sort } = parsePagination(query, { defaultSort: '-createdAt', allowedSort: ['createdAt', 'fullName', 'studentId', 'status', 'admission.enrollmentDate'] });
  const requested = {};
  ['faculty', 'department', 'program', 'academicYear', 'status', 'sex', 'classYear'].forEach((f) => { if (query[f]) requested[f] = query[f]; });
  if (query.q) {
    const rx = new RegExp(escapeRegex(query.q.trim()), 'i');
    requested.$or = [{ studentId: rx }, { searchKey: rx }, { phone: rx }, { email: rx }];
  }
  const filter = scoped(requested, scope); // user-supplied filters can never widen the scope
  let q = Student.find(filter).sort(sort).populate(LIST_POPULATE);
  if (!forExport) q = q.skip(skip).limit(limit);
  else q = q.limit(20000).populate(DETAIL_POPULATE);
  const [items, total] = await Promise.all([q, Student.countDocuments(filter)]);
  return { items, meta: pageMeta(page, limit, total) };
}

async function getDoc(req, id, populate = DETAIL_POPULATE) {
  const scope = await studentScope(req.user);
  let q = Student.findOne(scoped({ _id: id }, scope));
  populate.forEach((p) => { q = q.populate(p); });
  const s = await q;
  if (!s) throw AppError.notFound('Student not found'); // 404 (not 403) so records outside scope are not revealed
  return s;
}
const get = (req, id) => getDoc(req, id);

async function update(req, id, data) {
  const student = await getDoc(req, id, []);
  const { version, ...changes } = data;
  if (version !== undefined && version !== student.__v) throw AppError.conflict('This record was changed by someone else. Reload and try again.', 'CONFLICT');
  const before = student.toObject();
  const merged = { ...before, ...changes, address: { ...before.address, ...changes.address }, admission: { ...before.admission, ...changes.admission } };
  const { admission: adm, ...flat } = changes;
  await validateLookups({ ...merged });
  const academicChanged = ACADEMIC_FIELDS.some((f) => changes[f] !== undefined && String(changes[f]) !== String(before[f]));
  if (academicChanged) { const { university } = await validatePlacement(merged); student.university = university; }
  const dup = await findDuplicates({ ...merged, studentId: undefined }, { excludeId: student._id });
  if (dup.exact.length) throw AppError.conflict('Email or phone already belongs to another student', 'DUPLICATE');

  student.set(flat);
  if (adm) Object.entries(adm).forEach(([k, v]) => { student.set(`admission.${k}`, k === 'certificate' ? { ...(before.admission.certificate || {}), ...v } : v); });
  if (academicChanged) {
    const last = student.placements[student.placements.length - 1];
    if (last && !last.to) last.to = new Date();
    student.placements.push({ faculty: student.faculty, department: student.department, program: student.program, classYear: student.classYear, academicYear: student.academicYear, semester: student.semester, from: new Date(), reason: 'Updated by registry' });
  }
  student.updatedBy = req.user._id;
  await student.save();
  await audit.record(req, { action: 'student.update', entityType: 'Student', entityId: id, before: pick(before, Object.keys(changes)), after: pick(student.toObject(), Object.keys(changes)) });
  return get(req, id);
}
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => k !== 'version').map((k) => [k, o[k]]));

const requireStatus = (student, status) => {
  if (student.status !== status) throw AppError.conflict(`Student is ${student.status}, expected ${status}`, 'INVALID_STATUS_TRANSITION');
};

/** Applicant -> Admitted (admission approval). */
async function admit(req, id, reason) {
  const s = await getDoc(req, id, []);
  requireStatus(s, 'Applicant');
  await lifecycle.changeStatus({ studentDocId: s._id, to: 'Admitted', reason, initiatedBy: req.user, approvedBy: req.user, sourceType: 'admission', req });
  return get(req, id);
}

/** Admitted -> Active (registration completed). */
async function activate(req, id, reason) {
  const s = await getDoc(req, id, []);
  requireStatus(s, 'Admitted');
  await lifecycle.changeStatus({ studentDocId: s._id, to: 'Active', reason, initiatedBy: req.user, approvedBy: req.user, sourceType: 'registration', req });
  return get(req, id);
}

const statusHistory = async (req, id) => {
  await getDoc(req, id, []);
  return StudentStatusHistory.find({ student: id }).sort({ effectiveDate: -1, at: -1 }).populate('initiatedBy approvedBy', 'fullName username');
};

async function profileSummary(req, id) {
  const s = await getDoc(req, id, []);
  const [enrollments, att] = await Promise.all([
    Enrollment.find({ student: s._id }).populate([{ path: 'course', select: 'code title creditHours' }, { path: 'semester', select: 'name' }]).sort({ createdAt: -1 }),
    StudentAttendance.aggregate([{ $match: { student: s._id } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
  ]);
  const a = Object.fromEntries(att.map((x) => [x._id, x.n]));
  const considered = (a.Present || 0) + (a.Late || 0) + (a.Absent || 0);
  return { enrollments, attendance: { ...a, percentage: considered ? Math.round((((a.Present || 0) + (a.Late || 0)) / considered) * 1000) / 10 : null } };
}

// ---- Photo & documents ----
async function setPhoto(req, id, file) {
  const s = await getDoc(req, id, []);
  const asset = await files.save(file, { kind: 'photo', category: 'student-photo', owner: { type: 'Student', id: s._id }, uploadedBy: req.user });
  const before = s.photo;
  s.photo = asset._id; s.updatedBy = req.user._id;
  await s.save();
  await audit.record(req, { action: 'student.photo.update', entityType: 'Student', entityId: id, before: { photo: before }, after: { photo: asset._id } });
  return asset;
}

async function addDocument(req, id, file, meta) {
  const s = await getDoc(req, id, []);
  const asset = await files.save(file, { kind: 'document', category: meta.type, owner: { type: 'Student', id: s._id }, uploadedBy: req.user, confidential: !!meta.confidential });
  const doc = await StudentDocument.create({ student: s._id, type: meta.type, file: asset._id, description: meta.description, confidential: !!meta.confidential, uploadedBy: req.user._id });
  if (meta.type === 'certificate' && !s.admission.certificate?.file) { s.set('admission.certificate.file', asset._id); await s.save(); }
  await audit.record(req, { action: 'student.document.add', entityType: 'Student', entityId: id, after: { type: meta.type, file: asset._id } });
  return doc.populate('file', 'originalName mime size');
}

async function listDocuments(req, id) {
  await getDoc(req, id, []);
  return StudentDocument.find({ student: id, removedAt: null }).populate('file', 'originalName mime size').sort({ createdAt: -1 });
}

async function removeDocument(req, id, docId) {
  await getDoc(req, id, []);
  const d = await StudentDocument.findOne({ _id: docId, student: id, removedAt: null });
  if (!d) throw AppError.notFound('Document not found');
  d.removedAt = new Date(); // soft delete: the file and history are retained
  await d.save();
  await audit.record(req, { action: 'student.document.remove', entityType: 'Student', entityId: id, before: { document: d._id } });
}

/** Creates the portal login for a student (username = Student ID). Must change password at first login. */
async function createAccount(req, id, password) {
  const s = await getDoc(req, id, []);
  if (await User.exists({ studentId: s._id })) throw AppError.conflict('This student already has an account', 'DUPLICATE');
  if (!['Admitted', 'Active'].includes(s.status)) throw AppError.businessRule('Only Admitted or Active students can receive a portal account');
  const role = await Role.findOne({ key: 'student' });
  const user = await User.create({
    username: s.studentId.toLowerCase(), fullName: s.fullName, email: s.email, passwordHash: await hashPassword(password),
    role: role._id, studentId: s._id, mustChangePassword: true,
  });
  await audit.record(req, { action: 'auth.user.create', entityType: 'User', entityId: user._id, after: { username: user.username, role: 'student', student: s.studentId } });
  return { username: user.username };
}

async function checkDuplicate(req, data) {
  const { exact, suspected } = await findDuplicates({ ...data, phone: data.phone });
  return { exact, suspected };
}

module.exports = { create, list, get, getDoc, update, admit, activate, statusHistory, profileSummary, setPhoto, addDocument, listDocuments, removeDocument, createAccount, checkDuplicate, validatePlacement, validateLookups, findDuplicates, generateId, LIST_POPULATE, DETAIL_POPULATE };
