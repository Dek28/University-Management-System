const mongoose = require('mongoose');

const { Schema } = mongoose;
const ref = (name, required = false) => ({ type: Schema.Types.ObjectId, ref: name, required });
const base = { timestamps: true };

const AssessmentType = mongoose.model('AssessmentType', new Schema({
  code: { type: String, required: true, unique: true, lowercase: true, trim: true }, name: { type: String, required: true, trim: true },
  active: { type: Boolean, default: true },
}, base));

const examSchema = new Schema({
  name: { type: String, required: true, trim: true }, assessmentType: ref('AssessmentType', true), academicYear: ref('AcademicYear', true), semester: ref('Semester', true),
  startDate: { type: Date, required: true }, endDate: { type: Date, required: true },
  status: { type: String, enum: ['draft', 'scheduled', 'ongoing', 'closed'], default: 'draft' }, createdBy: ref('User'),
}, base);
examSchema.index({ semester: 1, assessmentType: 1 });
examSchema.pre('validate', function () { if (this.endDate < this.startDate) this.invalidate('endDate', 'End date must not be before the start date'); });
const Exam = mongoose.model('Exam', examSchema);

const examCourseSchema = new Schema({
  exam: ref('Exam', true), offering: ref('CourseOffering', true),
  schedule: { date: Date, startMin: { type: Number, min: 0, max: 1439 }, endMin: { type: Number, min: 1, max: 1440 }, room: ref('Classroom'), invigilators: [ref('Staff')] },
}, base);
examCourseSchema.index({ exam: 1, offering: 1 }, { unique: true });
examCourseSchema.index({ 'schedule.date': 1, 'schedule.room': 1 });
const ExamCourse = mongoose.model('ExamCourse', examCourseSchema);

const componentSchema = new Schema({
  offering: ref('CourseOffering', true), name: { type: String, required: true, trim: true, maxlength: 60 },
  maxMark: { type: Number, required: true, min: 1, max: 1000 }, weight: { type: Number, required: true, min: 0.01, max: 100 },
}, base);
componentSchema.index({ offering: 1, name: 1 }, { unique: true });
const AssessmentComponent = mongoose.model('AssessmentComponent', componentSchema);

const markSchema = new Schema({
  enrollment: ref('Enrollment', true), student: ref('Student', true), offering: ref('CourseOffering', true), component: ref('AssessmentComponent', true),
  mark: { type: Number, required: true, min: 0 }, enteredBy: ref('User'),
}, base);
markSchema.index({ enrollment: 1, component: 1 }, { unique: true });
markSchema.index({ offering: 1 });
const StudentMark = mongoose.model('StudentMark', markSchema);

// Immutable modification history for every mark entry/change.
const MarkChange = mongoose.model('MarkChange', new Schema({
  mark: ref('StudentMark'), enrollment: ref('Enrollment', true), student: ref('Student', true), component: ref('AssessmentComponent', true),
  old: Number, new: { type: Number, required: true }, reason: String, changedBy: ref('User', true), approvedBy: ref('User'),
  kind: { type: String, enum: ['entry', 'edit', 'amendment'], default: 'entry' },
}, { timestamps: { createdAt: 'at', updatedAt: false } }));

const GradingScheme = mongoose.model('GradingScheme', new Schema({
  name: { type: String, required: true, trim: true }, scale: { type: Number, required: true, min: 1, max: 10 },
  bands: [{ min: { type: Number, required: true }, max: { type: Number, required: true }, letter: { type: String, required: true }, points: { type: Number, required: true, min: 0 }, remark: String, _id: false }],
  passMark: { type: Number, required: true, min: 0, max: 100 }, retakePolicy: { type: String, enum: ['latest', 'best'], default: 'latest' },
  isActive: { type: Boolean, default: false }, createdBy: ref('User'),
}, base));

const resultSchema = new Schema({
  enrollment: { ...ref('Enrollment', true), unique: true }, student: ref('Student', true), offering: ref('CourseOffering', true), course: ref('Course', true), semester: ref('Semester', true),
  credits: { type: Number, required: true }, total: Number, letter: String, points: Number, passed: Boolean, complete: { type: Boolean, default: false },
  status: { type: String, enum: ['draft', 'submitted', 'approved', 'published'], default: 'draft' },
  gradingScheme: ref('GradingScheme'), submittedBy: ref('User'), submittedAt: Date, approvedBy: ref('User'), approvedAt: Date, publishedBy: ref('User'), publishedAt: Date,
  rejection: { by: ref('User'), reason: String, at: Date },
}, { ...base, optimisticConcurrency: true });
resultSchema.index({ student: 1, semester: 1 });
resultSchema.index({ offering: 1, status: 1 });
resultSchema.index({ student: 1, course: 1 });
const Result = mongoose.model('Result', resultSchema);

const semResSchema = new Schema({
  student: ref('Student', true), semester: ref('Semester', true), gpa: Number, cgpa: Number, credits: Number, creditsEarned: Number,
}, base);
semResSchema.index({ student: 1, semester: 1 }, { unique: true });
const SemesterResult = mongoose.model('SemesterResult', semResSchema);

const TranscriptIssue = mongoose.model('TranscriptIssue', new Schema({
  issueNo: { type: String, required: true, unique: true }, student: ref('Student', true), issuedBy: ref('User', true), purpose: String,
  snapshot: { cgpa: Number, creditsEarned: Number, courses: Number },
}, base));

const EligibilityOverride = mongoose.model('EligibilityOverride', new Schema({
  student: ref('Student', true), examCourse: ref('ExamCourse', true), reason: { type: String, required: true }, by: ref('User', true),
}, base));

module.exports = { AssessmentType, Exam, ExamCourse, AssessmentComponent, StudentMark, MarkChange, GradingScheme, Result, SemesterResult, TranscriptIssue, EligibilityOverride };
