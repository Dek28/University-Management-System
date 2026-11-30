const mongoose = require('mongoose');

const { Schema } = mongoose;
const notifyPlugin = require('./notifyPlugin');
const ref = (name, required = false) => ({ type: Schema.Types.ObjectId, ref: name, required });
const base = { timestamps: true };

// Every approval step is recorded; documents are never edited after the decision.
const approvalSchema = new Schema({ step: { type: String, required: true }, by: ref('User', true), at: { type: Date, default: Date.now }, comment: String }, { _id: false });
const rejectionSchema = { by: ref('User'), reason: String, at: Date };
const OPEN = ['submitted', 'in_review', 'approved', 'active'];

const workflowFields = {
  student: ref('Student', true),
  steps: [String], // approval steps required for this case, fixed when it is created
  applicationDate: { type: Date, default: Date.now },
  approvals: [approvalSchema],
  requestedBy: ref('User', true),
  requestedVia: { type: String, enum: ['staff', 'student'], default: 'staff' },
  rejection: rejectionSchema,
  cancelledBy: ref('User'),
  documents: [ref('FileAsset')],
};

const suspensionSchema = new Schema({
  ...workflowFields,
  kind: { type: String, enum: ['suspension', 'extension'], default: 'suspension' },
  extends: ref('StudySuspension'),
  reason: { category: { type: String, enum: ['financial', 'health', 'personal', 'family', 'academic', 'employment', 'other'], required: true }, notes: { type: String, maxlength: 1000 } },
  startDate: { type: Date, required: true },
  expectedReturnDate: { type: Date, required: true },
  originalExpectedReturnDate: Date,
  status: { type: String, enum: ['submitted', 'in_review', 'approved', 'rejected', 'cancelled', 'active', 'completed'], default: 'submitted' },
  approvedAt: Date, activatedAt: Date, completedAt: Date, actualResumptionDate: Date,
}, base);
// A student can have only one open suspension, and one open extension request per suspension.
suspensionSchema.index({ student: 1 }, { unique: true, partialFilterExpression: { kind: 'suspension', status: { $in: OPEN } } });
suspensionSchema.index({ extends: 1 }, { unique: true, partialFilterExpression: { kind: 'extension', status: { $in: ['submitted', 'in_review'] } } });
suspensionSchema.index({ status: 1, expectedReturnDate: 1 });
suspensionSchema.plugin(notifyPlugin);
const StudySuspension = mongoose.model('StudySuspension', suspensionSchema);

const resumptionSchema = new Schema({
  ...workflowFields,
  suspension: ref('StudySuspension', true),
  requestedDate: { type: Date, required: true },
  notes: { type: String, maxlength: 1000 },
  status: { type: String, enum: ['submitted', 'in_review', 'approved', 'rejected', 'cancelled'], default: 'submitted' },
  actualResumptionDate: Date,
}, base);
resumptionSchema.index({ suspension: 1 }, { unique: true, partialFilterExpression: { status: { $in: ['submitted', 'in_review', 'approved'] } } });
resumptionSchema.plugin(notifyPlugin);
const StudyResumption = mongoose.model('StudyResumption', resumptionSchema);

const dropoutSchema = new Schema({
  ...workflowFields,
  kind: { type: String, enum: ['voluntary_withdrawal', 'administrative'], required: true },
  reason: { category: { type: String, enum: ['financial', 'personal', 'academic', 'employment', 'relocation', 'other'], required: true }, notes: { type: String, maxlength: 1000 } },
  lastAcademicYear: ref('AcademicYear'), lastSemester: ref('Semester'),
  discontinuationDate: { type: Date, required: true },
  outstandingBalance: { type: Number, default: 0 }, // cents, snapshot taken when the case is opened
  status: { type: String, enum: ['submitted', 'in_review', 'approved', 'rejected', 'cancelled'], default: 'submitted' },
}, base);
dropoutSchema.index({ student: 1 }, { unique: true, partialFilterExpression: { status: { $in: ['submitted', 'in_review'] } } });
dropoutSchema.plugin(notifyPlugin);
const StudentDropout = mongoose.model('StudentDropout', dropoutSchema);

const placementRef = { faculty: ref('Faculty'), department: ref('Department'), program: ref('Program'), classYear: String };
const transferSchema = new Schema({
  ...workflowFields,
  type: { type: String, enum: ['external', 'internal'], required: true },
  reason: { type: String, required: true, maxlength: 1000 },
  effectiveDate: Date,
  external: {
    destinationInstitution: String,
    financialClearance: { ok: Boolean, balance: Number, waivedBy: ref('User'), waiverReason: String },
    transcriptIssueNo: String,
  },
  internal: { kind: { type: String, enum: ['faculty', 'department', 'program'] }, from: placementRef, to: placementRef },
  status: { type: String, enum: ['submitted', 'in_review', 'approved', 'rejected', 'cancelled'], default: 'submitted' },
}, base);
transferSchema.index({ student: 1 }, { unique: true, partialFilterExpression: { status: { $in: ['submitted', 'in_review'] } } });
transferSchema.plugin(notifyPlugin);
const StudentTransfer = mongoose.model('StudentTransfer', transferSchema);

const graduationSchema = new Schema({
  student: ref('Student', true), program: ref('Program', true), degree: ref('Degree', true),
  eligibility: {
    requiredCredits: Number, creditsEarned: Number, cgpa: Number, minCgpa: Number, outstanding: Number, eligible: Boolean, reasons: [String], assessedAt: Date,
    checklist: [{ item: String, done: { type: Boolean, default: false }, by: ref('User'), at: Date, _id: false }],
  },
  status: { type: String, enum: ['candidate', 'submitted', 'in_review', 'approved', 'rejected'], default: 'candidate' },
  steps: [String], approvals: [approvalSchema], requestedBy: ref('User', true), rejection: rejectionSchema,
  graduationDate: Date, degreeNo: String,
}, base);
graduationSchema.index({ student: 1 }, { unique: true, partialFilterExpression: { status: { $in: ['candidate', 'submitted', 'in_review', 'approved'] } } });
graduationSchema.index({ degreeNo: 1 }, { unique: true, partialFilterExpression: { degreeNo: { $type: 'string' } } });
graduationSchema.plugin(notifyPlugin);
const GraduationRecord = mongoose.model('GraduationRecord', graduationSchema);

const alumniSchema = new Schema({
  student: { ...ref('Student', true), unique: true }, studentId: { type: String, required: true },
  graduationRecord: { ...ref('GraduationRecord', true), unique: true },
  snapshot: { fullName: String, email: String, phone: String, faculty: String, department: String, program: String, degree: String, graduationDate: Date, graduationYear: Number },
  employment: { employer: { type: String, trim: true, maxlength: 120 }, title: { type: String, trim: true, maxlength: 120 }, since: Date },
  membershipStatus: { type: String, enum: ['active', 'inactive'], default: 'active' },
}, base);
alumniSchema.index({ 'snapshot.graduationYear': 1 });
alumniSchema.index({ 'snapshot.fullName': 'text', studentId: 'text' });
const Alumni = mongoose.model('Alumni', alumniSchema);

const certificateSchema = new Schema({
  type: { type: String, enum: ['degree', 'certificate'], required: true }, student: ref('Student', true), graduationRecord: ref('GraduationRecord', true),
  number: { type: String, required: true, unique: true }, verificationCode: { type: String, required: true, unique: true },
  issuedAt: { type: Date, default: Date.now }, revokedAt: Date, revokedReason: String,
}, base);
certificateSchema.index({ graduationRecord: 1, type: 1 }, { unique: true });
const Certificate = mongoose.model('Certificate', certificateSchema);

module.exports = { StudySuspension, StudyResumption, StudentDropout, StudentTransfer, GraduationRecord, Alumni, Certificate };
