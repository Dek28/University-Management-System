const { z, objectId, idParams, listQuery } = require('./common');

const cents = z.number().int().min(0).max(100_000_000_00);
const optText = (max) => z.string().trim().max(max).optional();
const reason = z.string().trim().min(5).max(300);
const longReason = z.string().trim().min(10).max(500);
const date = z.coerce.date();

const exam = {
  create: { body: z.object({ name: z.string().trim().min(3).max(120), assessmentType: objectId, academicYear: objectId, semester: objectId, startDate: date, endDate: date }).strict() },
  update: { params: idParams, body: z.object({ name: z.string().trim().min(3).max(120).optional(), startDate: date.optional(), endDate: date.optional() }).strict() },
  status: { params: idParams, body: z.object({ status: z.enum(['draft', 'scheduled', 'ongoing', 'closed']) }).strict() },
  list: { query: listQuery.extend({ semester: objectId.optional(), assessmentType: objectId.optional(), academicYear: objectId.optional(), status: z.enum(['draft', 'scheduled', 'ongoing', 'closed']).optional() }) },
  schedule: z.object({ date, startMin: z.number().int().min(0).max(1439), endMin: z.number().int().min(1).max(1440), room: objectId.optional(), invigilators: z.array(objectId).max(10).optional() }).strict(),
};
exam.addCourse = { params: idParams, body: z.object({ offering: objectId, schedule: exam.schedule.optional() }).strict() };
exam.updateCourse = { params: idParams.extend({ cid: objectId }), body: z.object({ schedule: exam.schedule }).strict() };
exam.removeCourse = { params: idParams.extend({ cid: objectId }) };

const marks = {
  components: { params: idParams, body: z.object({ components: z.array(z.object({ name: z.string().trim().min(2).max(60), maxMark: z.number().min(1).max(1000), weight: z.number().min(0.01).max(100) }).strict()).min(1).max(8) }).strict() },
  enter: { params: idParams, body: z.object({ entries: z.array(z.object({ student: objectId, component: objectId, mark: z.number().min(0).max(1000) }).strict()).min(1).max(2000) }).strict() },
  reject: { params: idParams, body: z.object({ reason }).strict() },
  amend: { params: idParams, body: z.object({ marks: z.array(z.object({ component: objectId, mark: z.number().min(0).max(1000) }).strict()).min(1).max(8), reason: longReason }).strict() },
  results: { query: z.object({ offering: objectId.optional(), student: objectId.optional(), semester: objectId.optional(), status: z.enum(['draft', 'submitted', 'approved', 'published']).optional() }) },
};

const grading = {
  create: { body: z.object({
    name: z.string().trim().min(2).max(80), scale: z.number().min(1).max(10), passMark: z.number().min(0).max(100), retakePolicy: z.enum(['latest', 'best']).optional(),
    bands: z.array(z.object({ min: z.number().min(0).max(100), max: z.number().min(0).max(100), letter: z.string().trim().min(1).max(3), points: z.number().min(0).max(10), remark: optText(40) }).strict()).min(2).max(15),
  }).strict() },
};

const finance = {
  category: { create: { body: z.object({ code: z.string().trim().min(2).max(20).regex(/^[A-Za-z0-9_-]+$/), name: z.string().trim().min(2).max(60) }).strict() },
    update: { params: idParams, body: z.object({ name: z.string().trim().min(2).max(60).optional(), active: z.boolean().optional() }).strict() } },
  structure: {
    body: z.object({ program: objectId, academicYear: objectId, classYear: z.string().trim().min(2).max(40), semester: objectId.optional(), dueDate: date.optional(), active: z.boolean().optional(),
      items: z.array(z.object({ category: objectId, description: optText(120), amount: cents.refine((n) => n > 0, 'Amount must be above zero') }).strict()).min(1).max(20) }).strict(),
    list: { query: z.object({ program: objectId.optional(), academicYear: objectId.optional(), semester: objectId.optional() }) },
  },
  invoice: {
    create: { body: z.object({ student: objectId, feeStructure: objectId.optional(), dueDate: date.optional(), academicYear: objectId.optional(), semester: objectId.optional(),
      lines: z.array(z.object({ category: objectId, description: optText(120), amount: cents.refine((n) => n > 0, 'Amount must be above zero') }).strict()).min(1).max(20).optional() }).strict()
      .refine((b) => b.feeStructure || b.lines, { message: 'Provide a fee structure or invoice lines' }) },
    generate: { body: z.object({ feeStructure: objectId, dueDate: date.optional() }).strict() },
    cancel: { params: idParams, body: z.object({ reason }).strict() },
    list: { query: listQuery.extend({ student: objectId.optional(), status: z.enum(['issued', 'partially_paid', 'paid', 'cancelled']).optional(), semester: objectId.optional(), academicYear: objectId.optional() }) },
  },
  payment: {
    create: { body: z.object({
      student: objectId, amount: z.number().int().min(1).max(100_000_000_00), method: z.enum(['cash', 'bank_transfer', 'mobile_money', 'other']),
      externalReference: z.string().trim().min(3).max(80).optional(), paidAt: date.optional(), note: optText(300), idempotencyKey: z.string().trim().min(8).max(100).optional(),
      allocations: z.array(z.object({ invoice: objectId, amount: z.number().int().min(1) }).strict()).max(20).optional(),
    }).strict() },
    reverse: { params: idParams, body: z.object({ reason: longReason }).strict() },
    list: { query: listQuery.extend({ student: objectId.optional(), status: z.enum(['recorded', 'verified', 'reversed']).optional(), method: z.enum(['cash', 'bank_transfer', 'mobile_money', 'other']).optional() }) },
  },
  scholarship: {
    create: { body: z.object({ name: z.string().trim().min(2).max(80), type: z.enum(['percent', 'fixed', 'full']), value: z.number().min(0).optional(), appliesToCategories: z.array(objectId).max(20).optional() }).strict() },
    award: { body: z.object({ student: objectId, scholarship: objectId, from: date.optional(), to: date.optional() }).strict() },
  },
  exemption: { create: { body: z.object({ student: objectId, exam: objectId.optional(), reason: longReason, validTo: date.optional() }).strict() } },
};

const clearance = {
  policy: { params: idParams, body: z.object({ requiredPercent: z.number().min(0).max(100).optional(), countScholarshipAsPaid: z.boolean().optional(), requireVerifiedPayment: z.boolean().optional(), allowExemptions: z.boolean().optional(), isActive: z.boolean().optional() }).strict() },
  run: { body: z.object({ exam: objectId }).strict() },
  approve: { body: z.object({ exam: objectId, students: z.array(objectId).min(1).max(1000) }).strict() },
  exception: { body: z.object({ student: objectId, exam: objectId, reason: longReason }).strict() },
  revoke: { params: idParams, body: z.object({ reason: longReason }).strict() },
  list: { query: listQuery.extend({ exam: objectId.optional(), status: z.enum(['Cleared', 'ClearedByException', 'Revoked']).optional(), student: objectId.optional() }) },
  check: { body: z.object({ verificationNo: z.string().trim().max(30).optional(), studentId: z.string().trim().max(20).optional(), exam: objectId.optional(), examCourse: objectId.optional() }).strict()
    .refine((b) => b.verificationNo || b.studentId, { message: 'Provide a clearance reference or a student ID' }) },
  override: { body: z.object({ student: objectId, examCourse: objectId, reason: longReason }).strict() },
  verify: { params: z.object({ no: z.string().trim().min(6).max(30) }), query: z.object({ s: z.string().max(40).optional() }) },
};

module.exports = { exam, marks, grading, finance, clearance };
