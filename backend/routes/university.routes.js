const express = require('express');
const { authorize, authorizeAny } = require('../middleware/auth');
const validate = require('../middleware/validate');
const AppError = require('../utilities/AppError');
const { z, idParams, objectId, listQuery } = require('../validators/common');
const academicV = require('../validators/academic.validators');
const studentV = require('../validators/student.validators');
const opsV = require('../validators/operations.validators');
const c = require('../controllers/university.controller');

const router = express.Router();

// ---------- Dashboard ----------
router.get('/dashboard/summary', authorize('dashboard.view'), c.D.summary);

// ---------- Lookups & files ----------
router.get('/lookups', validate(opsV.lookup.list), c.L.list);
router.post('/lookups', authorize('settings.manage'), validate(opsV.lookup.create), c.L.create);
router.patch('/lookups/:id', authorize('settings.manage'), validate(opsV.lookup.update), c.L.update);
router.get('/files/:id', validate({ params: idParams }), c.getFile);

// ---------- Academic structure ----------
const slugPerm = (action) => (req, res, next) => {
  const room = req.params.slug === 'classrooms';
  return authorize(room ? `timetable.${action}` : `academic.structure.${action}`)(req, res, next);
};
const known = (req, _res, next) => (academicV.schemas[req.params.slug] ? next() : next(AppError.notFound('Unknown resource')));
const bodyFor = (partial) => (req, res, next) => {
  const s = academicV.schemas[req.params.slug];
  return require('../middleware/validate')({ body: partial ? s.partial() : s })(req, res, next);
};
const slugList = z.object({ slug: z.string().max(30) });
const listFilters = listQuery.extend({
  university: objectId.optional(), faculty: objectId.optional(), department: objectId.optional(), degree: objectId.optional(), academicYear: objectId.optional(),
  active: z.enum(['true', 'false']).optional(), type: z.string().max(20).optional(),
});
router.get('/academic/:slug', known, slugPerm('view'), validate({ query: listFilters }), c.A.list);
router.post('/academic/:slug', known, slugPerm('manage'), bodyFor(false), c.A.create);
router.get('/academic/:slug/:id', known, slugPerm('view'), validate({ params: idParams.extend(slugList.shape) }), c.A.get);
router.patch('/academic/:slug/:id', known, slugPerm('manage'), validate({ params: idParams.extend(slugList.shape) }), bodyFor(true), c.A.update);
router.delete('/academic/:slug/:id', known, slugPerm('manage'), validate({ params: idParams.extend(slugList.shape) }), c.A.remove);

router.get('/programs/:id/curriculum', authorize('academic.structure.view'), validate({ params: idParams }), c.A.curriculum);
router.post('/programs/:id/curriculum', authorize('academic.structure.manage'), validate({ params: idParams, body: academicV.curriculumItem }), c.A.addCurriculum);
router.delete('/programs/:id/curriculum/:itemId', authorize('academic.structure.manage'), validate({ params: idParams.extend({ itemId: objectId }) }), c.A.removeCurriculum);

// ---------- Students ----------
const mp = (field) => [c.uploadSingle];
router.get('/students', authorize('student.record.view'), validate(studentV.list), c.S.list);
router.post('/students', authorize('student.record.create'), validate(studentV.create), c.S.create);
router.post('/students/check-duplicate', authorize('student.record.create'), validate(studentV.checkDuplicate), c.S.checkDuplicate);
router.post('/students/import/dry-run', authorize('student.import'), c.uploadSingle, c.S.importDry);
router.post('/students/import', authorize('student.import'), c.uploadSingle, c.S.importCommit);
router.get('/students/:id', authorize('student.record.view'), validate({ params: idParams }), c.S.get);
router.patch('/students/:id', authorize('student.record.update'), validate(studentV.update), c.S.update);
router.get('/students/:id/summary', authorize('student.record.view'), validate({ params: idParams }), c.S.summary);
router.get('/students/:id/status-history', authorize('student.record.view'), validate({ params: idParams }), c.S.history);
router.post('/students/:id/admit', authorize('student.admission.approve'), validate(studentV.admit), c.S.admit);
router.post('/students/:id/activate', authorize('student.admission.approve'), validate(studentV.admit), c.S.activate);
router.get('/students/:id/print', authorize('student.record.export'), validate({ params: idParams }), c.S.print);
router.post('/students/:id/photo', authorize('student.record.update'), c.uploadSingle, c.S.photo);
router.get('/students/:id/documents', authorize('student.document.view'), validate({ params: idParams }), c.S.documents);
router.post('/students/:id/documents', authorize('student.document.manage'), c.uploadSingle, validate(studentV.documentUpload), c.S.addDocument);
router.delete('/students/:id/documents/:docId', authorize('student.document.manage'), validate({ params: idParams.extend({ docId: objectId }) }), c.S.removeDocument);
router.post('/students/:id/account', authorize('auth.user.manage'), validate(studentV.account), c.S.account);

// ---------- Staff ----------
router.get('/staff', authorize('staff.record.view'), validate(opsV.staff.list), c.ST.list);
router.post('/staff', authorize('staff.record.manage'), validate(opsV.staff.create), c.ST.create);
router.get('/staff/:id', authorize('staff.record.view'), validate({ params: idParams }), c.ST.get);
router.patch('/staff/:id', authorize('staff.record.manage'), validate(opsV.staff.update), c.ST.update);
router.get('/staff/:id/workload', authorize('staff.record.view'), validate(opsV.staff.workload), c.ST.workload);
router.post('/staff/:id/account', authorize('auth.user.manage'), validate(opsV.staff.account), c.ST.account);

// ---------- Offerings, enrollment, classes ----------
router.get('/offerings', authorizeAny('academic.structure.view', 'attendance.record', 'timetable.view'), validate(opsV.offering.list), c.O.list);
router.post('/offerings', authorize('academic.structure.manage'), validate(opsV.offering.create), c.O.create);
router.patch('/offerings/:id', authorize('academic.structure.manage'), validate(opsV.offering.update), c.O.update);
router.get('/enrollments', authorize('enrollment.view'), validate(opsV.enrollment.list), c.O.enrollments);
router.post('/enrollments', authorize('enrollment.register'), validate(opsV.enrollment.create), c.O.enroll);
router.post('/enrollments/bulk', authorize('enrollment.register'), validate(opsV.enrollment.bulk), c.O.enrollBulk);
router.post('/enrollments/:id/drop', authorize('enrollment.register'), validate({ params: idParams }), c.O.drop);
router.get('/classes', authorize('timetable.view'), validate(opsV.schoolClass.list), c.O.classes);
router.post('/classes', authorize('timetable.manage'), validate(opsV.schoolClass.create), c.O.createClass);
router.get('/classes/:id', authorize('timetable.view'), validate({ params: idParams }), c.O.getClass);
router.post('/classes/:id/students', authorize('timetable.manage'), validate(opsV.schoolClass.students), c.O.classStudents);

// ---------- Timetable ----------
router.get('/timetable', authorize('timetable.view'), validate(opsV.slot.list), c.T.list);
router.post('/timetable/slots', authorize('timetable.manage'), validate(opsV.slot.create), c.T.create);
router.patch('/timetable/slots/:id', authorize('timetable.manage'), validate(opsV.slot.update), c.T.update);
router.delete('/timetable/slots/:id', authorize('timetable.manage'), validate({ params: idParams }), c.T.remove);

// ---------- Attendance ----------
router.post('/attendance/sessions', authorize('attendance.record'), validate(opsV.attendance.session), c.AT.createSession);
router.get('/attendance/sessions', authorize('attendance.view'), validate(opsV.attendance.sessions), c.AT.sessions);
router.get('/attendance/sessions/:id', authorize('attendance.view'), validate({ params: idParams }), c.AT.roster);
router.put('/attendance/sessions/:id/records', authorize('attendance.record'), validate(opsV.attendance.records), c.AT.save);
router.get('/attendance/summary', authorize('attendance.view'), validate(opsV.attendance.summary), c.AT.summary);

// ---------- Student Portal (identity comes from the token, never from a parameter) ----------
const requireStudent = (req, _res, next) => (req.user.role.scopeType === 'self' && req.user.studentId ? next() : next(AppError.forbidden('Student accounts only')));
router.get('/portal/me', requireStudent, c.P.me);
router.patch('/portal/me/contact', requireStudent, validate(opsV.portal.contact), c.P.contact);
router.get('/portal/courses', requireStudent, c.P.courses);
router.get('/portal/timetable', requireStudent, c.P.timetable);
router.get('/portal/attendance', requireStudent, c.P.attendance);

module.exports = router;
