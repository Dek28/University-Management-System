const multer = require('multer');
const suspensions = require('../services/suspension.service');
const dropouts = require('../services/dropout.service');
const transfers = require('../services/transfer.service');
const graduation = require('../services/graduation.service');
const affairs = require('../services/affairs.service');
const events = require('../services/event.service');
const certificates = require('../services/certificate-documents.service');
const docs = require('../services/documents.service');
const AppError = require('../utilities/AppError');
const { asyncHandler } = require('../utilities/helpers');
const { hasPermission } = require('../services/permission.service');

const ok = (res, data, meta, status = 200) => res.status(status).json({ success: true, data, ...(meta && { meta }) });
const sendPdf = (res, { buffer, name }) => { res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `inline; filename="${name}"`); res.setHeader('Cache-Control', 'private, no-store'); return res.send(buffer); };
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
const uploadSingle = (req, res, next) => upload.single('file')(req, res, (err) => (err?.code === 'LIMIT_FILE_SIZE' ? next(new AppError(413, 'FILE_TOO_LARGE', 'File exceeds 5 MB')) : next(err)));
const can = (req, key) => hasPermission(req.permissions, key);
const paged = (fn) => asyncHandler(async (req, res) => { const { items, meta } = await fn(req); ok(res, items, meta); });
const one = (fn, status = 200) => asyncHandler(async (req, res) => ok(res, await fn(req), null, status));

const S = {
  list: paged((req) => suspensions.list(req, req.query)), get: one((req) => suspensions.get(req, req.params.id)),
  apply: one((req) => suspensions.apply(req, req.body), 201), approve: one((req) => suspensions.approve(req, req.params.id, req.body.comment)),
  reject: one((req) => suspensions.reject(req, req.params.id, req.body.reason)), cancel: one((req) => suspensions.cancel(req, req.params.id, { canManage: can(req, 'suspension.manage') })),
  extend: one((req) => suspensions.extend(req, req.params.id, req.body), 201), runDue: one((req) => suspensions.activateDue(req)),
  doc: one((req) => suspensions.addDocument(req, req.params.id, req.file, can(req, 'suspension.manage')), 201),
  rList: paged((req) => suspensions.listResumptions(req, req.query)), rApply: one((req) => suspensions.applyResumption(req, req.body), 201),
  rApprove: one((req) => suspensions.approveResumption(req, req.params.id, req.body.comment)), rReject: one((req) => suspensions.rejectResumption(req, req.params.id, req.body.reason)),
};
const D = {
  list: paged((req) => dropouts.list(req, req.query)), get: one((req) => dropouts.get(req, req.params.id)), apply: one((req) => dropouts.apply(req, req.body), 201),
  approve: one((req) => dropouts.approve(req, req.params.id, req.body.comment)), reject: one((req) => dropouts.reject(req, req.params.id, req.body.reason)),
  cancel: one((req) => dropouts.cancel(req, req.params.id, can(req, 'dropout.manage'))), stats: one((req) => dropouts.stats(req)),
  doc: one((req) => dropouts.addDocument(req, req.params.id, req.file, can(req, 'dropout.manage')), 201),
};
const T = {
  list: paged((req) => transfers.list(req, req.query)), get: one((req) => transfers.get(req, req.params.id)), apply: one((req) => transfers.apply(req, req.body), 201),
  approve: one((req) => transfers.approve(req, req.params.id, req.body.comment)), reject: one((req) => transfers.reject(req, req.params.id, req.body.reason)),
  cancel: one((req) => transfers.cancel(req, req.params.id, can(req, 'transfer.apply'))), waive: one((req) => transfers.waiveBalance(req, req.params.id, req.body.reason)),
  doc: one((req) => transfers.addDocument(req, req.params.id, req.file, can(req, 'transfer.apply')), 201),
};
const G = {
  list: paged((req) => graduation.list(req, req.query)), candidates: paged((req) => graduation.candidates(req, req.query)), get: one((req) => graduation.get(req, req.params.id)),
  assess: one((req) => graduation.assess(req, req.body.student), 201), checklist: one((req) => graduation.setChecklist(req, req.params.id, req.body)),
  submit: one((req) => graduation.submit(req, req.params.id)), approve: one((req) => graduation.approve(req, req.params.id, req.body.comment)),
  reject: one((req) => graduation.reject(req, req.params.id, req.body.reason)), cancel: one((req) => graduation.cancel(req, req.params.id, can(req, 'graduation.assess'))),
  alumniList: paged((req) => graduation.listAlumni(req, req.query)), alumniGet: one((req) => graduation.getAlumni(req, req.params.id)), alumniUpdate: one((req) => graduation.updateAlumni(req, req.params.id, req.body)),
  certs: one((req) => graduation.certificatesFor(req, req.params.id)), revoke: one((req) => graduation.revokeCertificate(req, req.params.id, req.body.reason)),
  pdf: asyncHandler(async (req, res) => { const { buffer, name } = await certificates.certificatePdf(req, req.params.id); res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `inline; filename="${name}"`); res.setHeader('Cache-Control', 'private, no-store'); res.send(buffer); }),
  verify: one((req) => graduation.verifyPublic(req.params.code)),
};
const A = {
  list: paged((req) => affairs.listCases(req, req.query)), get: one((req) => affairs.getCase(req, req.params.id)), create: one((req) => affairs.createCase(req, req.body), 201),
  update: one((req) => affairs.updateCase(req, req.params.id, req.body)), note: one((req) => affairs.addNote(req, req.params.id, req.body), 201), attach: one((req) => affairs.addAttachment(req, req.params.id, req.file), 201),
  cNote: one((req) => affairs.addCounselingNote(req, req.params.id, req.body.text), 201), cRead: one((req) => affairs.readCounselingNotes(req, req.params.id)),
  dAdd: one((req) => affairs.addDisciplinary(req, req.body), 201), dList: one((req) => affairs.listDisciplinary(req, req.query.student)),
  clubs: one(() => affairs.listClubs()), clubCreate: one((req) => affairs.createClub(req, req.body), 201), clubUpdate: one((req) => affairs.updateClub(req, req.params.id, req.body)),
  members: one((req) => affairs.clubMembers(req.params.id)), join: one((req) => affairs.joinClub(req, req.params.id, req.body.student), 201),
  leave: asyncHandler(async (req, res) => { await affairs.leaveClub(req, req.params.id, req.params.sid); res.status(204).end(); }), leader: one((req) => affairs.setLeader(req, req.params.id, req.body)),
  cards: one((req) => affairs.listIdCards(req.query.student)),
  cardPdf: asyncHandler(async (req, res) => { const card = await affairs.getIdCard(req, req.params.id); return sendPdf(res, await docs.idCard(card, affairs.idCardVerifyUrl(card.cardNo))); }),
  verifyCard: one((req) => affairs.verifyIdCardPublic(req.params.no, req.query.s)),
  portalCards: one(async (req) => (await affairs.listIdCards(req.user.studentId)).map((c) => ({ _id: c._id, cardNo: c.cardNo, status: c.status, issuedAt: c.issuedAt, expiresAt: c.expiresAt }))),
  portalCardPdf: asyncHandler(async (req, res) => { // the student's own active card, identity from the token only
    const card = (await affairs.listIdCards(req.user.studentId)).find((x) => x.status === 'active');
    if (!card) throw AppError.notFound('You do not have an active ID card yet. Please contact Student Affairs.');
    const own = await affairs.getIdCard(req, card._id, { portal: true });
    return sendPdf(res, await docs.idCard(own, affairs.idCardVerifyUrl(own.cardNo)));
  }), issue: one((req) => affairs.issueIdCard(req, req.params.id, req.body), 201), report: one((req) => affairs.report(req)),
  portalList: one((req) => affairs.myCases(req)), portalCreate: one((req) => affairs.createCase(req, req.body, { portal: true }), 201), portalGet: one((req) => affairs.getCase(req, req.params.id, { portal: true })),
};
const E = {
  list: paged((req) => events.list(req.query)), create: one((req) => events.create(req, req.body), 201), update: one((req) => events.update(req, req.params.id, req.body)),
  status: one((req) => events.setStatus(req, req.params.id, req.body.status, req.body.reason)), open: one((req) => events.visibleTo(req)),
  register: one((req) => events.register(req, req.params.id), 201), unregister: one((req) => events.cancelRegistration(req, req.params.id)),
  participants: one((req) => events.participants(req.params.id)), checkin: one((req) => events.checkIn(req, req.params.id, req.params.rid, req.body.attended)), report: one((req) => events.report(req.params.id)),
  annCreate: one((req) => events.createAnnouncement(req, req.body), 201), annList: one((req) => events.listAnnouncements(req, { forPortal: !!req.user.studentId })),
};
const P = {
  suspensions: one((req) => suspensions.mine(req)), sApply: one((req) => suspensions.apply(req, req.body, { portal: true }), 201), sExtend: one((req) => suspensions.extend(req, req.params.id, req.body, { portal: true }), 201),
  rApply: one((req) => suspensions.applyResumption(req, req.body, { portal: true }), 201), transfers: one((req) => transfers.mine(req)), tApply: one((req) => transfers.apply(req, req.body, { portal: true }), 201),
};

module.exports = { S, D, T, G, A, E, P, uploadSingle };
