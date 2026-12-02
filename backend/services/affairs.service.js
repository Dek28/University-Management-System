const crypto = require('crypto');
const env = require('../config/env');
const Student = require('../models/Student');
const User = require('../models/User');
const Counter = require('../models/Counter');
const { Staff } = require('../models/operations');
const { AffairsCase, CounselingNote, DisciplinaryRecord, StudentClub, ClubMembership, StudentIdCard } = require('../models/affairs');
const AppError = require('../utilities/AppError');
const { parsePagination, pageMeta, escapeRegex, withTransaction } = require('../utilities/helpers');
const { encrypt, decrypt } = require('../utilities/fieldCrypto');
const { studentScope, scoped } = require('./scope.service');
const { hasPermission } = require('./permission.service');
const files = require('./file.service');
const audit = require('./audit.service');

const CONFIDENTIAL_BY_DEFAULT = ['counseling', 'welfare', 'disciplinary'];
const STUDENT_VISIBLE_TYPES = ['complaint', 'suggestion', 'feedback', 'welfare'];
const POPULATE = [{ path: 'student', select: 'studentId fullName status' }, { path: 'submittedBy', select: 'fullName' }, { path: 'assignedTo', select: 'fullName' }, { path: 'timeline.by', select: 'fullName' }];

const canSeeConfidential = (req) => hasPermission(req.permissions, 'affairs.counseling.view');
/** Confidential cases are visible to the assigned officer and to holders of the (explicit-only) counseling permission. */
const visible = (req, c) => !c.confidential || canSeeConfidential(req) || String(c.assignedTo?._id || c.assignedTo) === String(req.user._id);

async function nextCaseNo(session) {
  const year = new Date().getUTCFullYear();
  return `SA-${year}-${String(await Counter.next(`affairs:${year}`, session)).padStart(5, '0')}`;
}

/** Staff or student (portal) opens a case. Counseling, welfare and disciplinary cases are confidential by default. */
async function createCase(req, data, { portal = false } = {}) {
  let studentId = data.student;
  if (portal) {
    if (!STUDENT_VISIBLE_TYPES.includes(data.type)) throw AppError.forbidden('Students can submit complaints, suggestions, feedback or welfare requests');
    studentId = req.user.studentId;
  }
  if (studentId && !(await Student.exists(portal ? { _id: studentId } : scoped({ _id: studentId }, await studentScope(req.user))))) throw AppError.notFound('Student not found');
  if (['counseling', 'disciplinary', 'conduct'].includes(data.type) && !studentId) throw AppError.badRequest('Validation failed', [{ field: 'student', message: 'A student is required for this type of case' }]);
  if (data.type === 'counseling' && !portal && !hasPermission(req.permissions, 'affairs.counseling.manage')) throw AppError.forbidden('Counseling cases need counseling permission');
  const confidential = CONFIDENTIAL_BY_DEFAULT.includes(data.type) || !!data.confidential;
  const doc = await withTransaction(async (session) => {
    const [c] = await AffairsCase.create([{
      caseNo: await nextCaseNo(session), type: data.type, student: studentId, submittedBy: req.user._id, submittedVia: portal ? 'student' : 'staff', subject: data.subject, description: data.description,
      confidential, assignedTo: portal ? undefined : data.assignedTo, timeline: [{ by: req.user._id, action: 'opened', note: portal ? 'Submitted by the student' : undefined }],
    }], { session });
    await audit.record(req, { action: 'affairs.case.create', entityType: 'AffairsCase', entityId: c._id, after: { caseNo: c.caseNo, type: c.type, confidential }, session });
    return c;
  });
  return getCase(req, doc._id, { portal });
}

async function listCases(req, query) {
  const { page, limit, skip } = parsePagination(query, { defaultSort: '-createdAt', allowedSort: ['createdAt'] });
  const filter = {};
  ['type', 'status', 'student', 'assignedTo'].forEach((f) => { if (query[f]) filter[f] = query[f]; });
  if (query.mine === 'true') filter.assignedTo = req.user._id;
  if (query.q) { const rx = new RegExp(escapeRegex(query.q), 'i'); filter.$or = [{ caseNo: rx }, { subject: rx }]; }
  const scope = await studentScope(req.user);
  if (Object.keys(scope).length) { const ids = await Student.find(scope).distinct('_id'); filter.$and = [...(filter.$and || []), { $or: [{ student: { $in: ids } }, { student: null }] }]; }
  if (!canSeeConfidential(req)) filter.$and = [...(filter.$and || []), { $or: [{ confidential: false }, { assignedTo: req.user._id }] }];
  const [items, total] = await Promise.all([AffairsCase.find(filter).populate(POPULATE).sort({ createdAt: -1 }).skip(skip).limit(limit), AffairsCase.countDocuments(filter)]);
  return { items, meta: pageMeta(page, limit, total) };
}

async function getCase(req, id, { portal = false } = {}) {
  const c = await AffairsCase.findById(id).populate(POPULATE);
  if (!c) throw AppError.notFound('Case not found');
  if (portal) {
    if (String(c.student?._id) !== String(req.user.studentId)) throw AppError.notFound('Case not found');
    const o = c.toObject(); o.timeline = o.timeline.filter((t) => !t.internal); delete o.assignedTo; return o;
  }
  if (!visible(req, c)) throw AppError.notFound('Case not found'); // existence of confidential cases is not revealed
  if (c.student && !(await Student.exists(scoped({ _id: c.student._id }, await studentScope(req.user))))) throw AppError.notFound('Case not found');
  if (c.confidential && c.type === 'counseling') await audit.record(req, { action: 'affairs.confidential.view', entityType: 'AffairsCase', entityId: id });
  return c.toObject();
}

async function updateCase(req, id, data) {
  const c = await AffairsCase.findById(id);
  if (!c) throw AppError.notFound('Case not found');
  if (!visible(req, await c.populate(POPULATE))) throw AppError.notFound('Case not found');
  const before = { status: c.status, assignedTo: c.assignedTo };
  if (data.assignedTo) { if (!(await User.exists({ _id: data.assignedTo, status: 'active' }))) throw AppError.badRequest('Validation failed', [{ field: 'assignedTo', message: 'User not found' }]); c.assignedTo = data.assignedTo; c.timeline.push({ by: req.user._id, action: 'assigned', internal: true }); }
  if (data.status && data.status !== c.status) { c.timeline.push({ by: req.user._id, action: `status:${data.status}`, note: data.note, internal: false }); c.status = data.status; }
  await c.save();
  await audit.record(req, { action: 'affairs.case.update', entityType: 'AffairsCase', entityId: id, before, after: { status: c.status, assignedTo: c.assignedTo } });
  return getCase(req, id);
}

async function addNote(req, id, { note, internal }) {
  const c = await AffairsCase.findById(id);
  if (!c || !visible(req, c)) throw AppError.notFound('Case not found');
  c.timeline.push({ by: req.user._id, action: 'note', note, internal: !!internal });
  await c.save();
  return getCase(req, id);
}

async function addAttachment(req, id, file) {
  const c = await AffairsCase.findById(id);
  if (!c || !visible(req, c)) throw AppError.notFound('Case not found');
  const asset = await files.save(file, { kind: 'document', category: 'affairs-attachment', owner: c.student ? { type: 'Student', id: c.student } : undefined, uploadedBy: req.user, confidential: c.confidential });
  c.attachments.push(asset._id); await c.save();
  await audit.record(req, { action: 'affairs.attachment.add', entityType: 'AffairsCase', entityId: id });
  return asset;
}

// ---------- Counseling notes (encrypted, access logged) ----------
async function addCounselingNote(req, id, text) {
  const c = await AffairsCase.findById(id);
  if (!c || !['counseling', 'welfare'].includes(c.type)) throw AppError.notFound('Counseling case not found');
  if (!canSeeConfidential(req) && String(c.assignedTo) !== String(req.user._id)) throw AppError.forbidden('Only the assigned counselor can write notes on this case');
  const n = await CounselingNote.create({ case: id, author: req.user._id, ...encrypt(text) });
  await audit.record(req, { action: 'affairs.counseling.note.add', entityType: 'AffairsCase', entityId: id, after: { note: n._id } });
  return { _id: n._id, createdAt: n.createdAt };
}

async function readCounselingNotes(req, id) {
  const c = await AffairsCase.findById(id);
  if (!c || !['counseling', 'welfare'].includes(c.type)) throw AppError.notFound('Counseling case not found');
  const notes = await CounselingNote.find({ case: id }).sort({ createdAt: 1 }).populate('author', 'fullName');
  const mine = (n) => String(n.author._id) === String(req.user._id);
  const allowed = canSeeConfidential(req) ? notes : notes.filter(mine);
  if (!allowed.length && notes.length) throw AppError.forbidden('Counseling notes are restricted to their author and authorised counselors');
  await audit.record(req, { action: 'affairs.counseling.read', entityType: 'AffairsCase', entityId: id, after: { notes: allowed.length } }); // every read of confidential notes is logged
  return allowed.map((n) => ({ _id: n._id, author: n.author.fullName, createdAt: n.createdAt, text: decrypt(n) }));
}

// ---------- Disciplinary & conduct ----------
async function addDisciplinary(req, data) {
  const student = await Student.findOne(scoped({ _id: data.student }, await studentScope(req.user)));
  if (!student) throw AppError.notFound('Student not found');
  if (data.endDate && data.startDate && data.endDate < data.startDate) throw AppError.badRequest('Validation failed', [{ field: 'endDate', message: 'End must not be before the start' }]);
  const r = await DisciplinaryRecord.create({ ...data, decidedBy: req.user._id });
  await audit.record(req, { action: 'affairs.disciplinary.create', entityType: 'DisciplinaryRecord', entityId: r._id, after: { student: student.studentId, offence: data.offence, sanction: data.sanction, examBan: !!data.examBan } });
  return r;
}
async function listDisciplinary(req, studentId) {
  if (!canSeeConfidential(req)) throw AppError.forbidden('Disciplinary records are confidential');
  return DisciplinaryRecord.find(studentId ? { student: studentId } : {}).populate('student', 'studentId fullName').sort({ createdAt: -1 }).limit(200);
}

// ---------- Clubs ----------
async function createClub(req, data) {
  if (await StudentClub.exists({ name: new RegExp(`^${escapeRegex(data.name)}$`, 'i') })) throw AppError.conflict('A club with this name already exists', 'DUPLICATE');
  if (data.advisor && !(await Staff.exists({ _id: data.advisor }))) throw AppError.badRequest('Validation failed', [{ field: 'advisor', message: 'Staff member not found' }]);
  const c = await StudentClub.create(data);
  await audit.record(req, { action: 'affairs.club.create', entityType: 'StudentClub', entityId: c._id, after: { name: c.name } });
  return c;
}
const listClubs = async () => {
  const clubs = await StudentClub.find().populate('advisor', 'fullName').populate('leaders.student', 'studentId fullName').sort({ name: 1 });
  const counts = Object.fromEntries((await ClubMembership.aggregate([{ $match: { leftAt: null } }, { $group: { _id: '$club', n: { $sum: 1 } } }])).map((c) => [String(c._id), c.n]));
  return clubs.map((c) => ({ ...c.toObject(), members: counts[String(c._id)] || 0 }));
};
async function updateClub(req, id, data) {
  const c = await StudentClub.findById(id);
  if (!c) throw AppError.notFound('Club not found');
  c.set(data); await c.save();
  await audit.record(req, { action: 'affairs.club.update', entityType: 'StudentClub', entityId: id, after: data });
  return c;
}
async function joinClub(req, id, studentId) {
  const [club, student] = await Promise.all([StudentClub.findOne({ _id: id, active: true }), Student.findOne(scoped({ _id: studentId }, await studentScope(req.user)))]);
  if (!club || !student) throw AppError.notFound('Club or student not found');
  if (!['Admitted', 'Active'].includes(student.status)) throw AppError.businessRule('Only Admitted or Active students can join clubs');
  try { const m = await ClubMembership.findOneAndUpdate({ club: id, student: studentId }, { $set: { leftAt: null } }, { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }); return m; }
  catch (e) { if (e.code === 11000) throw AppError.conflict('Already a member', 'DUPLICATE'); throw e; }
}
async function clubMembers(id) { return ClubMembership.find({ club: id, leftAt: null }).populate('student', 'studentId fullName'); }
async function leaveClub(req, id, studentId) { await ClubMembership.updateOne({ club: id, student: studentId }, { leftAt: new Date() }); await audit.record(req, { action: 'affairs.club.leave', entityType: 'StudentClub', entityId: id, after: { student: studentId } }); }
async function setLeader(req, id, { student, role }) {
  const club = await StudentClub.findById(id);
  if (!club) throw AppError.notFound('Club not found');
  if (!(await ClubMembership.exists({ club: id, student, leftAt: null }))) throw AppError.businessRule('A club leader must be a current member');
  club.leaders = club.leaders.filter((l) => String(l.student) !== String(student) || l.to); club.leaders.push({ student, role, from: new Date() });
  await club.save();
  await audit.record(req, { action: 'affairs.club.leader', entityType: 'StudentClub', entityId: id, after: { student, role } });
  return club;
}

// ---------- Student ID cards ----------
async function issueIdCard(req, studentId, { reason }) {
  const student = await Student.findOne(scoped({ _id: studentId }, await studentScope(req.user)));
  if (!student) throw AppError.notFound('Student not found');
  if (!['Admitted', 'Active'].includes(student.status)) throw AppError.businessRule(`ID cards are issued to Admitted or Active students (this student is ${student.status})`);
  const card = await withTransaction(async (session) => {
    const prior = await StudentIdCard.findOne({ student: studentId, status: 'active' }).session(session);
    if (prior && !reason) throw AppError.conflict('This student already has an active ID card. Give a reason (lost, damaged…) to replace it.', 'DUPLICATE');
    if (prior) { prior.status = reason.toLowerCase().includes('lost') ? 'lost' : 'replaced'; await prior.save({ session }); }
    const year = new Date().getUTCFullYear();
    const [c] = await StudentIdCard.create([{ student: studentId, cardNo: `IDC-${year}-${String(await Counter.next(`idcard:${year}`, session)).padStart(6, '0')}`, expiresAt: new Date(Date.UTC(year + 4, 11, 31)), reason, issuedBy: req.user._id }], { session });
    await audit.record(req, { action: prior ? 'affairs.idcard.reissue' : 'affairs.idcard.issue', entityType: 'Student', entityId: studentId, after: { cardNo: c.cardNo }, reason, session });
    return c;
  });
  return card;
}
/** An ID card with the student populated for printing. Staff are limited to their data scope; a student only sees their own card. */
async function getIdCard(req, id, { portal } = {}) {
  const card = await StudentIdCard.findById(id).populate({ path: 'student', populate: [{ path: 'program', select: 'name' }, { path: 'faculty', select: 'name' }] });
  if (!card) throw AppError.notFound('ID card not found');
  if (portal) { if (String(card.student._id) !== String(req.user.studentId)) throw AppError.notFound('ID card not found'); return card; }
  if (!(await Student.exists(scoped({ _id: card.student._id }, await studentScope(req.user))))) throw AppError.notFound('ID card not found');
  return card;
}
// The QR on the card opens a public page. The link is signed so card numbers cannot be enumerated.
const PUBLIC_URL = process.env.PUBLIC_APP_URL || 'http://localhost:5173';
const cardSignature = (no) => crypto.createHmac('sha256', `${env.JWT_ACCESS_SECRET}:idcard`).update(no).digest('hex').slice(0, 16);
const idCardVerifyUrl = (no) => `${PUBLIC_URL}/verify/idcard/${no}?s=${cardSignature(no)}`;

/** Public check: valid / replaced / lost / expired, with the minimum personal data (name, program, faculty: no student number, phone or photo). */
async function verifyIdCardPublic(no, sig) {
  const bad = { valid: false, status: 'unknown', message: 'No student ID card matches this link.' };
  const cardNo = String(no).toUpperCase();
  const given = Buffer.from(String(sig || '')); const expected = Buffer.from(cardSignature(cardNo));
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return bad;
  const card = await StudentIdCard.findOne({ cardNo }).populate({ path: 'student', select: 'fullName status', populate: [{ path: 'program', select: 'name' }, { path: 'faculty', select: 'name' }] });
  if (!card) return bad;
  const expired = card.expiresAt && new Date(card.expiresAt) <= new Date();
  const status = card.status === 'active' && expired ? 'expired' : card.status;
  const studying = ['Admitted', 'Active'].includes(card.student.status);
  return { valid: status === 'active' && studying, status: status === 'active' && !studying ? 'inactive' : status, cardNo: card.cardNo, studentName: card.student.fullName, program: card.student.program?.name, faculty: card.student.faculty?.name, issuedAt: card.issuedAt, expiresAt: card.expiresAt };
}
const listIdCards = (studentId) => StudentIdCard.find(studentId ? { student: studentId } : {}).populate('student', 'studentId fullName').sort({ createdAt: -1 }).limit(200);

// ---------- Reports ----------
async function report(req) {
  const match = canSeeConfidential(req) ? {} : { confidential: false };
  const [byType, byStatus, open, clubs, cards, dis] = await Promise.all([
    AffairsCase.aggregate([{ $match: match }, { $group: { _id: '$type', n: { $sum: 1 } } }]), AffairsCase.aggregate([{ $match: match }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
    AffairsCase.countDocuments({ ...match, status: { $in: ['open', 'in_progress'] } }), StudentClub.countDocuments({ active: true }), StudentIdCard.countDocuments({ status: 'active' }),
    canSeeConfidential(req) ? DisciplinaryRecord.countDocuments() : null,
  ]);
  return { byType: byType.map((x) => ({ type: x._id, count: x.n })), byStatus: byStatus.map((x) => ({ status: x._id, count: x.n })), openCases: open, activeClubs: clubs, activeIdCards: cards, disciplinaryRecords: dis };
}

async function myCases(req) {
  const cases = await AffairsCase.find({ student: req.user.studentId, submittedVia: 'student' }).sort({ createdAt: -1 }).populate('timeline.by', 'fullName');
  return cases.map((c) => { const o = c.toObject(); o.timeline = o.timeline.filter((t) => !t.internal); delete o.assignedTo; return o; });
}

module.exports = { createCase, listCases, getCase, updateCase, addNote, addAttachment, addCounselingNote, readCounselingNotes, addDisciplinary, listDisciplinary, createClub, listClubs, updateClub, joinClub, clubMembers, leaveClub, setLeader, issueIdCard, getIdCard, idCardVerifyUrl, verifyIdCardPublic, listIdCards, report, myCases };
