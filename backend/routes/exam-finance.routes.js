const express = require('express');
const { authorize, authorizeAny } = require('../middleware/auth');
const validate = require('../middleware/validate');
const AppError = require('../utilities/AppError');
const { idParams, z, objectId } = require('../validators/common');
const v = require('../validators/exam-finance.validators');
const c = require('../controllers/exam-finance.controller');

const router = express.Router();
const examAny = authorizeAny('exam.period.manage', 'exam.marks.enter', 'exam.result.view', 'exam.result.approve', 'exam.result.publish', 'clearance.view', 'finance.fee.manage');

// ---------- Examination periods ----------
router.get('/assessment-types', examAny, c.E.types);
router.get('/exams', examAny, validate(v.exam.list), c.E.list);
router.post('/exams', authorize('exam.period.manage'), validate(v.exam.create), c.E.create);
router.get('/exams/:id', examAny, validate({ params: idParams }), c.E.get);
router.patch('/exams/:id', authorize('exam.period.manage'), validate(v.exam.update), c.E.update);
router.post('/exams/:id/status', authorize('exam.period.manage'), validate(v.exam.status), c.E.status);
router.post('/exams/:id/courses', authorize('exam.period.manage'), validate(v.exam.addCourse), c.E.addCourse);
router.patch('/exams/:id/courses/:cid', authorize('exam.period.manage'), validate(v.exam.updateCourse), c.E.updateCourse);
router.delete('/exams/:id/courses/:cid', authorize('exam.period.manage'), validate(v.exam.removeCourse), c.E.removeCourse);
router.get('/exams/:id/students', authorize('exam.period.manage'), validate({ params: idParams }), c.E.students);

// ---------- Marks and results ----------
router.get('/offerings/:id/components', authorizeAny('exam.marks.enter', 'exam.period.manage', 'exam.result.view'), validate({ params: idParams }), c.M.components);
router.put('/offerings/:id/components', authorizeAny('exam.marks.enter', 'exam.period.manage'), validate(v.marks.components), c.M.setComponents);
router.get('/offerings/:id/marks', authorizeAny('exam.marks.enter', 'exam.result.view'), validate({ params: idParams }), c.M.get);
router.put('/offerings/:id/marks', authorize('exam.marks.enter'), validate(v.marks.enter), c.M.enter);
router.post('/offerings/:id/results/submit', authorize('exam.marks.enter'), validate({ params: idParams }), c.M.submit);
router.post('/offerings/:id/results/reject', authorize('exam.result.approve'), validate(v.marks.reject), c.M.reject);
router.post('/offerings/:id/results/approve', authorize('exam.result.approve'), validate({ params: idParams }), c.M.approve);
router.post('/offerings/:id/results/publish', authorize('exam.result.publish'), validate({ params: idParams }), c.M.publish);
router.get('/results', authorize('exam.result.view'), validate(v.marks.results), c.M.results);
router.post('/results/:id/amendments', authorize('exam.result.approve'), validate(v.marks.amend), c.M.amend);
router.get('/students/:id/results', authorize('exam.result.view'), validate({ params: idParams }), c.M.studentResults);
router.get('/students/:id/transcript', authorize('exam.result.view'), validate({ params: idParams }), c.M.transcript);

router.get('/grading/schemes', authorizeAny('exam.grading.configure', 'exam.result.view', 'exam.marks.enter'), c.G.list);
router.post('/grading/schemes', authorize('exam.grading.configure'), validate(v.grading.create), c.G.create);
router.post('/grading/schemes/:id/activate', authorize('exam.grading.configure'), validate({ params: idParams }), c.G.activate);

router.post('/exam-admission/check', authorize('exam.admission.check'), validate(v.clearance.check), c.C.check);
router.post('/exam-admission/override', authorize('exam.period.manage'), validate(v.clearance.override), c.C.override);

// ---------- Finance ----------
router.get('/finance/dashboard', authorize('finance.payment.view'), c.F.dashboard);
router.get('/finance/categories', authorizeAny('finance.fee.manage', 'finance.invoice.view', 'finance.invoice.create'), c.F.categories);
router.post('/finance/categories', authorize('finance.fee.manage'), validate(v.finance.category.create), c.F.createCategory);
router.patch('/finance/categories/:id', authorize('finance.fee.manage'), validate(v.finance.category.update), c.F.updateCategory);
router.get('/finance/structures', authorizeAny('finance.fee.manage', 'finance.invoice.view', 'finance.invoice.create'), validate(v.finance.structure.list), c.F.structures);
router.post('/finance/structures', authorize('finance.fee.manage'), validate({ body: v.finance.structure.body }), c.F.createStructure);
router.patch('/finance/structures/:id', authorize('finance.fee.manage'), validate({ params: idParams, body: v.finance.structure.body.partial() }), c.F.updateStructure);
router.get('/finance/invoices', authorize('finance.invoice.view'), validate(v.finance.invoice.list), c.F.invoices);
router.post('/finance/invoices', authorize('finance.invoice.create'), validate(v.finance.invoice.create), c.F.createInvoice);
router.post('/finance/invoices/generate', authorize('finance.invoice.create'), validate(v.finance.invoice.generate), c.F.generate);
router.get('/finance/invoices/:id', authorize('finance.invoice.view'), validate({ params: idParams }), c.F.invoice);
router.post('/finance/invoices/:id/cancel', authorize('finance.invoice.create'), validate(v.finance.invoice.cancel), c.F.cancelInvoice);
router.get('/finance/payments', authorize('finance.payment.view'), validate(v.finance.payment.list), c.F.payments);
router.post('/finance/payments', authorize('finance.payment.record'), validate(v.finance.payment.create), c.F.record);
router.get('/finance/payments/:id', authorize('finance.payment.view'), validate({ params: idParams }), c.F.payment);
router.post('/finance/payments/:id/verify', authorize('finance.payment.verify'), validate({ params: idParams }), c.F.verify);
router.post('/finance/payments/:id/reverse', authorize('finance.payment.reverse'), validate(v.finance.payment.reverse), c.F.reverse);
router.get('/finance/payments/:id/receipt', authorize('finance.payment.view'), validate({ params: idParams }), c.F.receipt);
router.get('/students/:id/statement', authorize('finance.payment.view'), validate({ params: idParams }), c.F.statement);
router.get('/finance/scholarships', authorizeAny('finance.scholarship.manage', 'finance.invoice.view'), c.F.scholarships);
router.post('/finance/scholarships', authorize('finance.scholarship.manage'), validate(v.finance.scholarship.create), c.F.createScholarship);
router.get('/finance/awards', authorize('finance.scholarship.manage'), validate({ query: z.object({ student: objectId.optional() }) }), c.F.awards);
router.post('/finance/awards', authorize('finance.scholarship.manage'), validate(v.finance.scholarship.award), c.F.award);
router.post('/finance/awards/:id/end', authorize('finance.scholarship.manage'), validate({ params: idParams }), c.F.endAward);
router.get('/finance/exemptions', authorize('finance.exemption.approve'), validate({ query: z.object({ student: objectId.optional() }) }), c.F.exemptions);
router.post('/finance/exemptions', authorize('finance.exemption.approve'), validate(v.finance.exemption.create), c.F.createExemption);
router.post('/finance/exemptions/:id/revoke', authorize('finance.exemption.approve'), validate({ params: idParams }), c.F.revokeExemption);

// ---------- Examination clearance ----------
router.get('/clearance/types', authorize('clearance.view'), c.C.types);
router.get('/clearance/policies', authorize('clearance.view'), c.C.policies);
router.patch('/clearance/policies/:id', authorize('clearance.policy.manage'), validate(v.clearance.policy), c.C.updatePolicy);
router.post('/clearance/runs', authorize('clearance.run'), validate(v.clearance.run), c.C.run);
router.post('/clearance/approve', authorize('clearance.approve'), validate(v.clearance.approve), c.C.approve);
router.post('/clearance/exceptions', authorize('clearance.exception'), validate(v.clearance.exception), c.C.exception);
router.get('/clearance', authorize('clearance.view'), validate(v.clearance.list), c.C.list);
router.get('/clearance/:id', authorize('clearance.view'), validate({ params: idParams }), c.C.get);
router.get('/clearance/:id/card.pdf', authorize('clearance.view'), validate({ params: idParams }), c.C.card);
router.post('/clearance/:id/revoke', authorize('clearance.revoke'), validate(v.clearance.revoke), c.C.revoke);
router.post('/clearance/:id/reissue', authorize('clearance.revoke'), validate({ params: idParams }), c.C.reissue);

// ---------- Student portal ----------
const requireStudent = (req, _res, next) => (req.user.role.scopeType === 'self' && req.user.studentId ? next() : next(AppError.forbidden('Student accounts only')));
router.get('/portal/results', requireStudent, c.P.results);
router.get('/portal/exams', requireStudent, c.P.exams);
router.get('/portal/finance', requireStudent, c.P.finance);
router.get('/portal/payments/:id/receipt', requireStudent, validate({ params: idParams }), c.P.receipt);
router.get('/portal/clearance', requireStudent, c.P.clearance);
router.get('/portal/clearance/:id/card.pdf', requireStudent, validate({ params: idParams }), c.P.card);
router.get('/portal/transcript', requireStudent, c.P.transcript);

module.exports = router;
