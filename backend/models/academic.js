const mongoose = require('mongoose');

const { Schema } = mongoose;
const ref = (name, required = false) => ({ type: Schema.Types.ObjectId, ref: name, required });
const code = { type: String, required: true, unique: true, uppercase: true, trim: true, maxlength: 30 };
const base = { timestamps: true };

const University = mongoose.model('University', new Schema({
  code, name: { type: String, required: true, trim: true }, motto: String, address: String, active: { type: Boolean, default: true },
}, base));

const Faculty = mongoose.model('Faculty', new Schema({
  university: ref('University', true), code, name: { type: String, required: true, trim: true },
  dean: ref('Staff'), active: { type: Boolean, default: true },
}, base));

const departmentSchema = new Schema({
  faculty: ref('Faculty', true), code, name: { type: String, required: true, trim: true },
  head: ref('Staff'), active: { type: Boolean, default: true },
}, base);
departmentSchema.index({ faculty: 1, name: 1 }, { unique: true });
const Department = mongoose.model('Department', departmentSchema);

const Degree = mongoose.model('Degree', new Schema({
  code, name: { type: String, required: true, trim: true }, level: { type: String, trim: true },
  durationYears: { type: Number, min: 0.5, max: 10 }, active: { type: Boolean, default: true },
}, base));

const Program = mongoose.model('Program', new Schema({
  department: ref('Department', true), degree: ref('Degree', true), code, name: { type: String, required: true, trim: true },
  durationYears: { type: Number, min: 0.5, max: 10, required: true }, totalCredits: { type: Number, min: 0 },
  semestersPerYear: { type: Number, min: 1, max: 4, default: 2 },
  classYears: { type: [String], default: [] }, // lookup labels, e.g. "Foundation Year", "Year One"
  legacyAliases: { type: [String], default: [] }, active: { type: Boolean, default: true },
}, base));

const Course = mongoose.model('Course', new Schema({
  code, title: { type: String, required: true, trim: true }, department: ref('Department', true),
  creditHours: { type: Number, required: true, min: 0.5, max: 30 }, contactHours: { type: Number, min: 0 },
  type: { type: String, enum: ['theory', 'practical', 'mixed'], default: 'theory' },
  prerequisites: [ref('Course')], active: { type: Boolean, default: true },
}, base));

const curriculumSchema = new Schema({
  program: ref('Program', true), course: ref('Course', true), classYear: { type: String, required: true },
  semesterNo: { type: Number, min: 1, max: 4, required: true }, category: { type: String, enum: ['core', 'elective'], default: 'core' },
}, base);
curriculumSchema.index({ program: 1, course: 1 }, { unique: true });
const CurriculumItem = mongoose.model('CurriculumItem', curriculumSchema);

const academicYearSchema = new Schema({
  label: { type: String, required: true, unique: true, match: /^\d{4}-\d{4}$/ },
  startDate: { type: Date, required: true }, endDate: { type: Date, required: true }, isCurrent: { type: Boolean, default: false },
}, base);
academicYearSchema.pre('validate', function () { if (this.endDate <= this.startDate) this.invalidate('endDate', 'End date must be after start date'); });
const AcademicYear = mongoose.model('AcademicYear', academicYearSchema);

const semesterSchema = new Schema({
  academicYear: ref('AcademicYear', true), number: { type: Number, required: true, min: 1, max: 4 }, name: { type: String, required: true },
  startDate: { type: Date, required: true }, endDate: { type: Date, required: true }, registrationOpen: { type: Boolean, default: true },
}, base);
semesterSchema.index({ academicYear: 1, number: 1 }, { unique: true });
semesterSchema.pre('validate', function () { if (this.endDate <= this.startDate) this.invalidate('endDate', 'End date must be after start date'); });
const Semester = mongoose.model('Semester', semesterSchema);

module.exports = { University, Faculty, Department, Degree, Program, Course, CurriculumItem, AcademicYear, Semester };
