const Student = require('../models/Student');
const AppError = require('../utilities/AppError');
const { parsePagination, pageMeta } = require('../utilities/helpers');
const { studentScope, scoped } = require('./scope.service');
const files = require('./file.service');
const audit = require('./audit.service');
const workflow = require('./workflow.service');

const STUDENT_FIELDS = 'studentId fullName status faculty department program classYear';
const POPULATE = [
  { path: 'student', select: STUDENT_FIELDS, populate: [{ path: 'faculty', select: 'name' }, { path: 'program', select: 'name' }] },
  { path: 'requestedBy', select: 'fullName' }, { path: 'approvals.by', select: 'fullName' },
];

/** Cases are only visible for students the user may see (same data scope as the student list). */
async function listCases(req, Model, query, { populate = [], extra = {}, defaultSort = '-createdAt' } = {}) {
  const { page, limit, skip } = parsePagination(query, { defaultSort, allowedSort: ['createdAt', 'applicationDate'] });
  const scope = await studentScope(req.user);
  const filter = { ...extra };
  if (Object.keys(scope).length) {
    const allowed = await Student.find(scope).distinct('_id');
    const own = { $in: query.student ? allowed.filter((a) => String(a) === query.student) : allowed };
    // A faculty Dean also sees internal transfers INTO their faculty (they must accept the student).
    const incoming = receivingFaculties(req.user);
    if (incoming.length && !query.student) filter.$or = [{ student: own }, { 'internal.to.faculty': { $in: incoming } }];
    else filter.student = own;
  } else if (query.student) filter.student = query.student;
  if (query.status) filter.status = query.status;
  if (query.kind) filter.kind = query.kind;
  if (query.type) filter.type = query.type;
  const [items, total] = await Promise.all([Model.find(filter).populate([...POPULATE, ...populate]).sort({ createdAt: -1 }).skip(skip).limit(limit), Model.countDocuments(filter)]);
  return { items, meta: pageMeta(page, limit, total) };
}

async function getCase(req, Model, id, populate = []) {
  const doc = await Model.findById(id).populate([...POPULATE, ...populate]);
  if (!doc) throw AppError.notFound('Case not found');
  const scope = await studentScope(req.user);
  const inScope = await Student.exists(scoped({ _id: doc.student._id || doc.student }, scope));
  const incoming = doc.internal?.to?.faculty && receivingFaculties(req.user).includes(String(doc.internal.to.faculty._id || doc.internal.to.faculty));
  if (!inScope && !incoming) throw AppError.notFound('Case not found');
  return doc;
}

const receivingFaculties = (user) => (user.role.scopeType === 'faculty' ? (user.scope?.facultyIds || []).map(String) : []);

const actionFor = async (req, doc, kind) => workflow.nextActionFor(req, doc, kind, { studentFaculty: doc.student?.faculty?._id || doc.student?.faculty, destinationFaculty: doc.internal?.to?.faculty });

/** Supporting document upload (PDF/JPG/PNG): only while the case is open, by the requester or an administrator. */
async function addDocument(req, doc, file, { canManage, label }) {
  if (!workflow.OPEN.includes(doc.status)) throw AppError.conflict('Documents can only be added while the case is open', 'INVALID_STATE');
  if (String(doc.requestedBy) !== String(req.user._id) && !canManage) throw AppError.forbidden();
  const asset = await files.save(file, { kind: 'document', category: 'workflow-document', owner: { type: 'Student', id: doc.student._id || doc.student }, uploadedBy: req.user });
  doc.documents.push(asset._id);
  await doc.save();
  await audit.record(req, { action: `${label}.document.add`, entityType: label, entityId: doc._id, after: { file: asset._id } });
  return asset;
}

module.exports = { listCases, getCase, actionFor, addDocument, POPULATE };
