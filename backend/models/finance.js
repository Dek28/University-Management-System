const mongoose = require('mongoose');

const { Schema } = mongoose;
const ref = (name, required = false) => ({ type: Schema.Types.ObjectId, ref: name, required });
const base = { timestamps: true };
const cents = { type: Number, required: true, min: 0, validate: { validator: Number.isInteger, message: 'Amounts must be whole cents' } };

const FeeCategory = mongoose.model('FeeCategory', new Schema({
  code: { type: String, required: true, unique: true, uppercase: true, trim: true }, name: { type: String, required: true, trim: true }, active: { type: Boolean, default: true },
}, base));

const feeStructureSchema = new Schema({
  program: ref('Program', true), academicYear: ref('AcademicYear', true), classYear: { type: String, required: true }, semester: ref('Semester'),
  items: { type: [{ category: ref('FeeCategory', true), description: String, amount: cents, _id: false }], validate: [(v) => v.length > 0, 'At least one fee item is required'] },
  dueDate: Date, active: { type: Boolean, default: true },
}, base);
feeStructureSchema.index({ program: 1, academicYear: 1, classYear: 1, semester: 1 }, { unique: true });
const FeeStructure = mongoose.model('FeeStructure', feeStructureSchema);

const invoiceSchema = new Schema({
  invoiceNo: { type: String, required: true, unique: true }, student: ref('Student', true), academicYear: ref('AcademicYear'), semester: ref('Semester'),
  feeStructure: ref('FeeStructure'),
  lines: [{ category: ref('FeeCategory', true), description: String, amount: cents, _id: false }],
  credits: [{ type: { type: String, enum: ['scholarship'], default: 'scholarship' }, award: ref('ScholarshipAward'), description: String, amount: cents, _id: false }],
  gross: cents, creditTotal: { type: Number, default: 0 }, total: cents, paidAmount: { type: Number, default: 0 }, balance: cents,
  status: { type: String, enum: ['issued', 'partially_paid', 'paid', 'cancelled'], default: 'issued' }, dueDate: Date, issuedBy: ref('User'),
  cancelled: { by: ref('User'), reason: String, at: Date },
}, { ...base, optimisticConcurrency: true });
invoiceSchema.index({ student: 1, status: 1 });
invoiceSchema.index({ status: 1, dueDate: 1 });
invoiceSchema.index({ student: 1, feeStructure: 1 }, { unique: true, partialFilterExpression: { feeStructure: { $type: 'objectId' }, status: { $in: ['issued', 'partially_paid', 'paid'] } } });
const Invoice = mongoose.model('Invoice', invoiceSchema);

const paymentSchema = new Schema({
  receiptNo: { type: String, required: true, unique: true }, student: ref('Student', true), amount: { ...cents, min: 1 },
  method: { type: String, enum: ['cash', 'bank_transfer', 'mobile_money', 'other'], required: true }, externalReference: { type: String, trim: true, maxlength: 80 },
  idempotencyKey: { type: String, trim: true, maxlength: 100 }, paidAt: { type: Date, default: Date.now },
  status: { type: String, enum: ['recorded', 'verified', 'reversed'], default: 'recorded' },
  recordedBy: ref('User', true), verifiedBy: ref('User'), verifiedAt: Date, reversal: { by: ref('User'), reason: String, at: Date },
  allocatedAmount: { type: Number, default: 0 }, creditRemaining: { type: Number, default: 0 }, note: String,
}, base);
paymentSchema.index({ idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } });
paymentSchema.index({ method: 1, externalReference: 1 }, { unique: true, partialFilterExpression: { externalReference: { $type: 'string' } } });
paymentSchema.index({ student: 1, paidAt: -1 });
const Payment = mongoose.model('Payment', paymentSchema);

const allocSchema = new Schema({
  payment: ref('Payment', true), invoice: ref('Invoice', true), student: ref('Student', true), amount: { ...cents, min: 1 }, reversedAt: Date,
}, base);
allocSchema.index({ invoice: 1 });
allocSchema.index({ payment: 1 });
const PaymentAllocation = mongoose.model('PaymentAllocation', allocSchema);

const Scholarship = mongoose.model('Scholarship', new Schema({
  name: { type: String, required: true, trim: true }, type: { type: String, enum: ['percent', 'fixed', 'full'], required: true },
  value: { type: Number, min: 0, default: 0 }, appliesToCategories: [ref('FeeCategory')], active: { type: Boolean, default: true },
}, base));

const ScholarshipAward = mongoose.model('ScholarshipAward', new Schema({
  student: ref('Student', true), scholarship: ref('Scholarship', true), from: { type: Date, default: Date.now }, to: Date,
  status: { type: String, enum: ['active', 'ended'], default: 'active' }, approvedBy: ref('User', true),
}, base));

const FinancialExemption = mongoose.model('FinancialExemption', new Schema({
  student: ref('Student', true), scope: { type: String, enum: ['clearance'], default: 'clearance' }, exam: ref('Exam'),
  reason: { type: String, required: true, minlength: 10 }, validFrom: { type: Date, default: Date.now }, validTo: Date,
  status: { type: String, enum: ['active', 'revoked'], default: 'active' }, approvedBy: ref('User', true),
}, base));

const ClearanceType = mongoose.model('ClearanceType', new Schema({
  code: { type: String, required: true, unique: true, lowercase: true, trim: true }, name: { type: String, required: true }, assessmentType: ref('AssessmentType'), active: { type: Boolean, default: true },
}, base));

const ClearancePolicy = mongoose.model('ClearancePolicy', new Schema({
  clearanceType: ref('ClearanceType', true), requiredPercent: { type: Number, required: true, min: 0, max: 100 },
  countScholarshipAsPaid: { type: Boolean, default: true }, requireVerifiedPayment: { type: Boolean, default: true }, allowExemptions: { type: Boolean, default: true },
  isActive: { type: Boolean, default: true }, version: { type: Number, default: 1 }, updatedBy: ref('User'),
}, base));

const clearanceSchema = new Schema({
  student: ref('Student', true), exam: ref('Exam', true), clearanceType: ref('ClearanceType', true),
  status: { type: String, enum: ['Cleared', 'ClearedByException', 'Revoked'], required: true },
  evaluation: { grossDue: Number, paid: Number, credits: Number, paidPercent: Number, requiredPercent: Number, outstanding: Number, reasons: [String], exemption: ref('FinancialExemption') },
  policy: ref('ClearancePolicy'), verificationNo: { type: String, required: true, unique: true }, issueDate: { type: Date, default: Date.now }, issuedBy: ref('User', true),
  supersedes: ref('ExaminationClearance'), revoked: { by: ref('User'), reason: String, at: Date }, exceptionReason: String,
}, base);
// One ACTIVE clearance per student and examination period: duplicate cards are impossible.
clearanceSchema.index({ student: 1, exam: 1 }, { unique: true, partialFilterExpression: { status: { $in: ['Cleared', 'ClearedByException'] } } });
clearanceSchema.index({ exam: 1, status: 1 });
const ExaminationClearance = mongoose.model('ExaminationClearance', clearanceSchema);

const ClearanceApproval = mongoose.model('ClearanceApproval', new Schema({
  clearance: ref('ExaminationClearance', true), action: { type: String, enum: ['approve', 'exception', 'revoke', 'reissue'], required: true }, by: ref('User', true), reason: String,
}, { timestamps: { createdAt: 'at', updatedAt: false } }));

module.exports = { FeeCategory, FeeStructure, Invoice, Payment, PaymentAllocation, Scholarship, ScholarshipAward, FinancialExemption, ClearanceType, ClearancePolicy, ExaminationClearance, ClearanceApproval };
