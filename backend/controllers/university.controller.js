const multer = require('multer');
const academic = require('../services/academic.service');
const students = require('../services/student.service');
const exportSvc = require('../services/student.export.service');
const importSvc = require('../services/student.import.service');
const staffSvc = require('../services/staff.service');
const offerings = require('../services/offering.service');
const timetable = require('../services/timetable.service');
const attendance = require('../services/attendance.service');
const dashboard = require('../services/dashboard.service');
const portal = require('../services/portal.service');
const lookups = require('../services/lookup.service');
const files = require('../services/file.service');
const FileAsset = require('../models/FileAsset');
const Student = require('../models/Student');
const AppError = require('../utilities/AppError');
const { asyncHandler } = require('../utilities/helpers');
const { studentScope, scoped } = require('../services/scope.service');
const { hasPermission } = require('../services/permission.service');

const ok = (res, data, meta, status = 200) => res.status(status).json({ success: true, data, ...(meta && { meta }) });

// Files are buffered in memory (max 5 MB) and validated by content before anything is written to disk.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
const uploadSingle = (req, res, next) => upload.single('file')(req, res, (err) => {
  if (err?.code === 'LIMIT_FILE_SIZE') return next(new AppError(413, 'FILE_TOO_LARGE', 'File exceeds 5 MB'));
  return next(err);
});

// ---- Academic structure (generic CRUD over the entity registry) ----
const slugOf = (req) => req.params.slug;
const A = {
  list: asyncHandler(async (req, res) => { const { items, meta } = await academic.list(slugOf(req), req.query); ok(res, items, meta); }),
  get: asyncHandler(async (req, res) => ok(res, await academic.get(slugOf(req), req.params.id))),
  create: asyncHandler(async (req, res) => ok(res, await academic.create(req, slugOf(req), req.body), null, 201)),
  update: asyncHandler(async (req, res) => ok(res, await academic.update(req, slugOf(req), req.params.id, req.body))),
  remove: asyncHandler(async (req, res) => { await academic.remove(req, slugOf(req), req.params.id); res.status(204).end(); }),
  curriculum: asyncHandler(async (req, res) => ok(res, await academic.getCurriculum(req.params.id))),
  addCurriculum: asyncHandler(async (req, res) => ok(res, await academic.addCurriculumItem(req, req.params.id, req.body), null, 201)),
  removeCurriculum: asyncHandler(async (req, res) => { await academic.removeCurriculumItem(req, req.params.id, req.params.itemId); res.status(204).end(); }),
};

// ---- Lookups ----
const L = {
  list: asyncHandler(async (req, res) => ok(res, await lookups.list(req.query.type, { includeInactive: req.query.all === 'true' && hasPermission(req.permissions, 'settings.manage') }))),
  create: asyncHandler(async (req, res) => ok(res, await lookups.create(req, req.body), null, 201)),
  update: asyncHandler(async (req, res) => ok(res, await lookups.update(req, req.params.id, req.body))),
};

// ---- Students ----
const S = {
  list: asyncHandler(async (req, res) => {
    if (req.query.format === 'xlsx') {
      const { buffer, count } = await exportSvc.toExcel(req, req.query);
      await require('../services/audit.service').record(req, { action: 'student.export', entityType: 'Student', after: { count, format: 'xlsx' } });
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="students.xlsx"');
      return res.send(Buffer.from(buffer));
    }
    const { items, meta } = await students.list(req, req.query);
    return ok(res, items, meta);
  }),
  get: asyncHandler(async (req, res) => ok(res, await students.get(req, req.params.id))),
  create: asyncHandler(async (req, res) => ok(res, await students.create(req, req.body), null, 201)),
  update: asyncHandler(async (req, res) => ok(res, await students.update(req, req.params.id, req.body))),
  checkDuplicate: asyncHandler(async (req, res) => ok(res, await students.checkDuplicate(req, req.body))),
  admit: asyncHandler(async (req, res) => ok(res, await students.admit(req, req.params.id, req.body.reason))),
  activate: asyncHandler(async (req, res) => ok(res, await students.activate(req, req.params.id, req.body.reason))),
  history: asyncHandler(async (req, res) => ok(res, await students.statusHistory(req, req.params.id))),
  summary: asyncHandler(async (req, res) => ok(res, await students.profileSummary(req, req.params.id))),
  photo: asyncHandler(async (req, res) => ok(res, await students.setPhoto(req, req.params.id, req.file))),
  addDocument: asyncHandler(async (req, res) => ok(res, await students.addDocument(req, req.params.id, req.file, req.body), null, 201)),
  documents: asyncHandler(async (req, res) => ok(res, await students.listDocuments(req, req.params.id))),
  removeDocument: asyncHandler(async (req, res) => { await students.removeDocument(req, req.params.id, req.params.docId); res.status(204).end(); }),
  account: asyncHandler(async (req, res) => ok(res, await students.createAccount(req, req.params.id, req.body.password), null, 201)),
  print: asyncHandler(async (req, res) => {
    const { buffer, studentId } = await exportSvc.profilePdf(req, req.params.id);
    await require('../services/audit.service').record(req, { action: 'student.print', entityType: 'Student', entityId: req.params.id });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${studentId}.pdf"`);
    res.send(buffer);
  }),
  importDry: asyncHandler(async (req, res) => ok(res, await importSvc.dryRun(req, req.file?.buffer || Buffer.alloc(0)))),
  importCommit: asyncHandler(async (req, res) => ok(res, await importSvc.commit(req, req.file?.buffer || Buffer.alloc(0)))),
};

/** Authorised file download: access follows the student the file belongs to (scope), the file's confidentiality and the viewer's permissions. */
const getFile = asyncHandler(async (req, res) => {
  const asset = await FileAsset.findById(req.params.id);
  if (!asset) throw AppError.notFound('File not found');
  let allowed = false;
  if (asset.ownerType === 'Student') {
    if (req.user.studentId && String(req.user.studentId) === String(asset.ownerId)) allowed = !asset.confidential;
    else {
      const canDocs = hasPermission(req.permissions, 'student.document.view');
      const canRecords = hasPermission(req.permissions, 'student.record.view');
      const permitted = asset.confidential ? canDocs : (canDocs || (canRecords && asset.category === 'student-photo'));
      allowed = permitted && !!(await Student.exists(scoped({ _id: asset.ownerId }, await studentScope(req.user))));
    }
  }
  if (!allowed) throw AppError.notFound('File not found');
  res.setHeader('Content-Type', asset.mime);
  res.setHeader('Content-Disposition', `inline; filename="${asset.originalName.replace(/["\r\n]/g, '')}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=300');
  (await files.open(asset)).pipe(res);
});

// ---- Staff ----
const ST = {
  list: asyncHandler(async (req, res) => { const { items, meta } = await staffSvc.list(req.query); ok(res, items, meta); }),
  get: asyncHandler(async (req, res) => ok(res, await staffSvc.get(req.params.id))),
  create: asyncHandler(async (req, res) => ok(res, await staffSvc.create(req, req.body), null, 201)),
  update: asyncHandler(async (req, res) => ok(res, await staffSvc.update(req, req.params.id, req.body))),
  workload: asyncHandler(async (req, res) => ok(res, await staffSvc.workload(req.params.id, req.query.semester))),
  account: asyncHandler(async (req, res) => ok(res, await staffSvc.createAccount(req, req.params.id, req.body), null, 201)),
};

// ---- Offerings, enrollment, classes, timetable, attendance ----
const O = {
  list: asyncHandler(async (req, res) => { const { items, meta } = await offerings.list(req, req.query); ok(res, items, meta); }),
  create: asyncHandler(async (req, res) => ok(res, await offerings.create(req, req.body), null, 201)),
  update: asyncHandler(async (req, res) => ok(res, await offerings.update(req, req.params.id, req.body))),
  enroll: asyncHandler(async (req, res) => ok(res, await offerings.enroll(req, req.body), null, 201)),
  enrollBulk: asyncHandler(async (req, res) => {
    const results = [];
    for (const offering of req.body.offerings) {
      try { results.push({ offering, ok: true, enrollment: await offerings.enroll(req, { student: req.body.student, offering }) }); }
      catch (e) { results.push({ offering, ok: false, code: e.code, message: e.message }); }
    }
    ok(res, results, null, 207);
  }),
  drop: asyncHandler(async (req, res) => ok(res, await offerings.drop(req, req.params.id))),
  enrollments: asyncHandler(async (req, res) => { const { items, meta } = await offerings.listEnrollments(req, req.query); ok(res, items, meta); }),
  classes: asyncHandler(async (req, res) => { const { items, meta } = await offerings.listClasses(req.query); ok(res, items, meta); }),
  getClass: asyncHandler(async (req, res) => ok(res, await offerings.getClass(req.params.id))),
  createClass: asyncHandler(async (req, res) => ok(res, await offerings.createClass(req, req.body), null, 201)),
  classStudents: asyncHandler(async (req, res) => ok(res, await offerings.setClassStudents(req, req.params.id, req.body))),
};
const T = {
  list: asyncHandler(async (req, res) => ok(res, await timetable.list(req, req.query))),
  create: asyncHandler(async (req, res) => ok(res, await timetable.createSlot(req, req.body), null, 201)),
  update: asyncHandler(async (req, res) => ok(res, await timetable.updateSlot(req, req.params.id, req.body))),
  remove: asyncHandler(async (req, res) => { await timetable.removeSlot(req, req.params.id); res.status(204).end(); }),
};
const AT = {
  createSession: asyncHandler(async (req, res) => ok(res, await attendance.createSession(req, req.body), null, 201)),
  sessions: asyncHandler(async (req, res) => { const { items, meta } = await attendance.listSessions(req, req.query); ok(res, items, meta); }),
  roster: asyncHandler(async (req, res) => ok(res, await attendance.roster(req, req.params.id))),
  save: asyncHandler(async (req, res) => ok(res, await attendance.saveRecords(req, req.params.id, req.body.records))),
  summary: asyncHandler(async (req, res) => ok(res, await attendance.summary(req, req.query))),
};

const D = { summary: asyncHandler(async (req, res) => ok(res, await dashboard.summary(req))) };

const P = {
  me: asyncHandler(async (req, res) => ok(res, await portal.me(req))),
  contact: asyncHandler(async (req, res) => ok(res, await portal.updateContact(req, req.body))),
  courses: asyncHandler(async (req, res) => ok(res, await portal.courses(req))),
  timetable: asyncHandler(async (req, res) => ok(res, await portal.myTimetable(req))),
  attendance: asyncHandler(async (req, res) => ok(res, await portal.attendance(req))),
};

module.exports = { A, L, S, ST, O, T, AT, D, P, getFile, uploadSingle };
