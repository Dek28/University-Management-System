const express = require('express');
const { authorize, authorizeAny } = require('../middleware/auth');
const validate = require('../middleware/validate');
const AppError = require('../utilities/AppError');
const { idParams, z, objectId } = require('../validators/common');
const v = require('../validators/phase6.validators');
const c = require('../controllers/phase6.controller');

const router = express.Router();
const doc = c.uploadSingle;
const requireStudent = (req, _res, next) => (req.user.role.scopeType === 'self' && req.user.studentId ? next() : next(AppError.forbidden('Student accounts only')));
const linked = (req, _res, next) => (req.user.studentId || req.user.staffId ? next() : next(AppError.forbidden('Your account is not linked to a student or staff record')));
const seeSusp = authorizeAny('suspension.manage', 'suspension.approve', 'workflow.recommend');
const actSusp = authorizeAny('suspension.approve', 'workflow.recommend');

// ---------- Suspensions, extensions, resumptions ----------
router.get('/suspensions', seeSusp, validate(v.suspension.list), c.S.list);
router.post('/suspensions', authorize('suspension.manage'), validate(v.suspension.apply), c.S.apply);
router.post('/suspensions/run-due', authorize('suspension.approve'), c.S.runDue);
router.get('/suspensions/:id', seeSusp, validate(v.idOnly), c.S.get);
router.post('/suspensions/:id/approve', actSusp, validate(v.decision), c.S.approve);
router.post('/suspensions/:id/reject', actSusp, validate(v.rejectBody), c.S.reject);
router.post('/suspensions/:id/cancel', authorize('suspension.manage'), validate(v.idOnly), c.S.cancel);
router.post('/suspensions/:id/extend', authorize('suspension.manage'), validate(v.suspension.extend), c.S.extend);
router.post('/suspensions/:id/documents', authorize('suspension.manage'), doc, validate(v.idOnly), c.S.doc);
router.get('/resumptions', seeSusp, validate(v.resumption.list), c.S.rList);
router.post('/resumptions', authorize('suspension.manage'), validate(v.resumption.apply), c.S.rApply);
router.post('/resumptions/:id/approve', actSusp, validate(v.decision), c.S.rApprove);
router.post('/resumptions/:id/reject', actSusp, validate(v.rejectBody), c.S.rReject);

// ---------- Dropouts ----------
const seeDrop = authorizeAny('dropout.manage', 'dropout.approve', 'workflow.recommend');
router.get('/dropouts', seeDrop, validate(v.dropout.list), c.D.list);
router.get('/dropouts/stats', authorizeAny('dropout.manage', 'dropout.approve', 'report.institutional.view'), c.D.stats);
router.post('/dropouts', authorize('dropout.manage'), validate(v.dropout.apply), c.D.apply);
router.get('/dropouts/:id', seeDrop, validate(v.idOnly), c.D.get);
router.post('/dropouts/:id/approve', authorizeAny('dropout.approve', 'workflow.recommend'), validate(v.decision), c.D.approve);
router.post('/dropouts/:id/reject', authorizeAny('dropout.approve', 'workflow.recommend'), validate(v.rejectBody), c.D.reject);
router.post('/dropouts/:id/cancel', authorize('dropout.manage'), validate(v.idOnly), c.D.cancel);
router.post('/dropouts/:id/documents', authorize('dropout.manage'), doc, validate(v.idOnly), c.D.doc);

// ---------- Transfers ----------
const seeTr = authorizeAny('transfer.apply', 'transfer.approve', 'workflow.recommend');
router.get('/transfers', seeTr, validate(v.transfer.list), c.T.list);
router.post('/transfers', authorize('transfer.apply'), validate(v.transfer.apply), c.T.apply);
router.get('/transfers/:id', seeTr, validate(v.idOnly), c.T.get);
router.post('/transfers/:id/approve', authorizeAny('transfer.approve', 'workflow.recommend'), validate(v.decision), c.T.approve);
router.post('/transfers/:id/reject', authorizeAny('transfer.approve', 'workflow.recommend'), validate(v.rejectBody), c.T.reject);
router.post('/transfers/:id/cancel', authorize('transfer.apply'), validate(v.idOnly), c.T.cancel);
router.post('/transfers/:id/waive-balance', authorize('finance.exemption.approve'), validate(v.transfer.waive), c.T.waive);
router.post('/transfers/:id/documents', authorize('transfer.apply'), doc, validate(v.idOnly), c.T.doc);

// ---------- Graduation, alumni, certificates ----------
const seeGrad = authorizeAny('graduation.assess', 'graduation.approve', 'workflow.recommend');
router.get('/graduation/candidates', authorize('graduation.assess'), validate(v.graduation.candidates), c.G.candidates);
router.get('/graduation', seeGrad, validate(v.graduation.list), c.G.list);
router.post('/graduation/assess', authorize('graduation.assess'), validate(v.graduation.assess), c.G.assess);
router.get('/graduation/:id', seeGrad, validate(v.idOnly), c.G.get);
router.put('/graduation/:id/checklist', authorize('graduation.assess'), validate(v.graduation.checklist), c.G.checklist);
router.post('/graduation/:id/submit', authorize('graduation.assess'), validate(v.idOnly), c.G.submit);
router.post('/graduation/:id/approve', authorizeAny('graduation.approve', 'workflow.recommend'), validate(v.decision), c.G.approve);
router.post('/graduation/:id/reject', authorizeAny('graduation.approve', 'workflow.recommend'), validate(v.rejectBody), c.G.reject);
router.post('/graduation/:id/cancel', authorize('graduation.assess'), validate(v.idOnly), c.G.cancel);
// Alumni records are created ONLY by an approved graduation: there is deliberately no POST /alumni.
router.get('/alumni', authorize('alumni.view'), validate(v.alumni.list), c.G.alumniList);
router.get('/alumni/:id', authorize('alumni.view'), validate(v.idOnly), c.G.alumniGet);
router.patch('/alumni/:id', authorize('alumni.manage'), validate(v.alumni.update), c.G.alumniUpdate);
router.get('/students/:id/certificates', authorizeAny('alumni.view', 'graduation.assess'), validate(v.idOnly), c.G.certs);
router.get('/certificates/:id/pdf', authorizeAny('alumni.view', 'graduation.assess'), validate(v.idOnly), c.G.pdf);
router.post('/certificates/:id/revoke', authorize('graduation.approve'), validate(v.alumni.revoke), c.G.revoke);

// ---------- Student affairs ----------
router.get('/affairs/report', authorize('affairs.case.view'), c.A.report);
router.get('/affairs/cases', authorize('affairs.case.view'), validate(v.affairs.list), c.A.list);
router.post('/affairs/cases', authorize('affairs.case.manage'), validate(v.affairs.createCase), c.A.create);
router.get('/affairs/cases/:id', authorize('affairs.case.view'), validate(v.idOnly), c.A.get);
router.patch('/affairs/cases/:id', authorize('affairs.case.manage'), validate(v.affairs.updateCase), c.A.update);
router.post('/affairs/cases/:id/notes', authorize('affairs.case.manage'), validate(v.affairs.note), c.A.note);
router.post('/affairs/cases/:id/attachments', authorize('affairs.case.manage'), doc, validate(v.idOnly), c.A.attach);
router.post('/affairs/cases/:id/counseling', authorize('affairs.counseling.manage'), validate(v.affairs.counseling), c.A.cNote);
router.get('/affairs/cases/:id/counseling', authorizeAny('affairs.counseling.view', 'affairs.counseling.manage'), validate(v.idOnly), c.A.cRead);
router.get('/affairs/disciplinary', authorize('affairs.case.view'), validate({ query: z.object({ student: objectId.optional() }) }), c.A.dList);
router.post('/affairs/disciplinary', authorize('affairs.case.manage'), validate(v.affairs.disciplinary), c.A.dAdd);
router.get('/affairs/clubs', authorize('affairs.case.view'), c.A.clubs);
router.post('/affairs/clubs', authorize('affairs.case.manage'), validate(v.affairs.club), c.A.clubCreate);
router.patch('/affairs/clubs/:id', authorize('affairs.case.manage'), validate(v.affairs.clubUpdate), c.A.clubUpdate);
router.get('/affairs/clubs/:id/members', authorize('affairs.case.view'), validate(v.idOnly), c.A.members);
router.post('/affairs/clubs/:id/members', authorize('affairs.case.manage'), validate(v.affairs.member), c.A.join);
router.delete('/affairs/clubs/:id/members/:sid', authorize('affairs.case.manage'), validate({ params: idParams.extend({ sid: objectId }) }), c.A.leave);
router.post('/affairs/clubs/:id/leaders', authorize('affairs.case.manage'), validate(v.affairs.leader), c.A.leader);
router.get('/affairs/id-cards', authorize('affairs.case.view'), validate({ query: z.object({ student: objectId.optional() }) }), c.A.cards);
router.get('/affairs/id-cards/:id/pdf', authorize('affairs.case.view'), validate(v.idOnly), c.A.cardPdf);
router.post('/affairs/id-cards/:id',authorize('affairs.case.manage'), validate(v.affairs.idcard), c.A.issue);

// ---------- Events & announcements ----------
router.get('/events/open', linked, c.E.open); // events the signed-in student/staff member may join
// The full list (including drafts) is for event managers; everyone else uses /events/open (published and relevant to them).
router.get('/events', authorizeAny('event.manage', 'report.institutional.view'), validate(v.events.list), c.E.list);
router.post('/events', authorize('event.manage'), validate(v.events.create), c.E.create);
router.patch('/events/:id', authorize('event.manage'), validate(v.events.update), c.E.update);
router.post('/events/:id/status', authorize('event.manage'), validate(v.events.status), c.E.status);
router.post('/events/:id/register', linked, validate(v.idOnly), c.E.register);
router.delete('/events/:id/register', linked, validate(v.idOnly), c.E.unregister);
router.get('/events/:id/participants', authorize('event.manage'), validate(v.idOnly), c.E.participants);
router.post('/events/:id/attendance/:rid', authorize('event.manage'), validate(v.events.checkin), c.E.checkin);
router.get('/events/:id/report', authorizeAny('event.manage', 'report.institutional.view'), validate(v.idOnly), c.E.report);
router.get('/announcements', authorize('notification.view'), c.E.annList);
router.post('/announcements', authorize('event.manage'), validate(v.events.announcement), c.E.annCreate);

// ---------- Student portal ----------
router.get('/portal/suspensions', requireStudent, c.P.suspensions);
router.post('/portal/suspensions', requireStudent, validate(v.suspension.portalApply), c.P.sApply);
router.post('/portal/suspensions/:id/extend', requireStudent, validate(v.suspension.extend), c.P.sExtend);
router.post('/portal/suspensions/:id/documents', requireStudent, doc, validate(v.idOnly), c.S.doc);
router.post('/portal/resumptions', requireStudent, validate(v.resumption.apply), c.P.rApply);
router.get('/portal/transfers', requireStudent, c.P.transfers);
router.post('/portal/transfers', requireStudent, validate(v.transfer.portalApply), c.P.tApply);
router.post('/portal/transfers/:id/documents', requireStudent, doc, validate(v.idOnly), c.T.doc);
router.get('/portal/id-card', requireStudent, c.A.portalCards);
router.get('/portal/id-card.pdf', requireStudent, c.A.portalCardPdf);
router.get('/portal/affairs/cases', requireStudent, c.A.portalList);
router.post('/portal/affairs/cases', requireStudent, validate(v.affairs.portalCase), c.A.portalCreate);
router.get('/portal/affairs/cases/:id', requireStudent, validate(v.idOnly), c.A.portalGet);
router.get('/portal/announcements', requireStudent, c.E.annList);

module.exports = router;
