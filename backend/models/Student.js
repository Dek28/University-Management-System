const mongoose = require('mongoose');

const { Schema } = mongoose;
const ref = (name, required = false) => ({ type: Schema.Types.ObjectId, ref: name, required });

const STATUSES = ['Applicant', 'Admitted', 'Active', 'Suspended', 'Graduated', 'Transferred', 'DroppedOut'];

const guardianSchema = new Schema({
  name: { type: String, trim: true, maxlength: 120 },
  relationship: { type: String, trim: true, maxlength: 40 },
  phones: { type: [String], default: [] },
  isPrimary: { type: Boolean, default: false },
}, { _id: false });

const placementSchema = new Schema({
  faculty: ref('Faculty'), department: ref('Department'), program: ref('Program'),
  classYear: String, academicYear: ref('AcademicYear'), semester: ref('Semester'),
  from: Date, to: Date, reason: String, transferId: Schema.Types.ObjectId,
}, { _id: false });

const studentSchema = new Schema({
  studentId: { type: String, required: true, unique: true, match: /^STU\d{7,9}$/ },
  status: { type: String, enum: STATUSES, required: true, default: 'Applicant' },
  statusSince: { type: Date, default: Date.now },

  // Personal information (form fields 1-9)
  fullName: { type: String, required: true, trim: true, maxlength: 150 },
  motherName: { type: String, required: true, trim: true, maxlength: 150 },
  sex: { type: String, enum: ['Male', 'Female'], required: true },
  dateOfBirth: Date,
  photo: ref('FileAsset'),
  nationality: { type: String, required: true, trim: true },
  address: { district: { type: String, required: true, trim: true }, street: { type: String, trim: true, maxlength: 200 } },

  // Contact information (10-15)
  phone: { type: String, trim: true },
  email: { type: String, lowercase: true, trim: true, match: /^\S+@\S+\.\S+$/ },
  guardians: { type: [guardianSchema], validate: [(v) => v.length <= 3, 'At most 3 guardians'] },
  emergencyContact: { name: { type: String, trim: true }, phone: { type: String, trim: true } },

  // Admission information (16-21)
  admission: {
    sourceOfInformation: { type: String, trim: true },
    verifiedBy: ref('User'), verifiedByText: { type: String, trim: true },
    enrollmentDate: { type: Date, required: true },
    certificate: { type: { type: String, trim: true }, schoolRollNumber: { type: String, trim: true }, file: ref('FileAsset') },
    previousInstitution: String,
  },

  // Academic information (22-31)
  university: ref('University', true),
  faculty: ref('Faculty', true),
  department: ref('Department', true),
  program: ref('Program', true),
  degree: ref('Degree', true),
  academicYear: ref('AcademicYear', true),
  classYear: { type: String, required: true, trim: true },
  semester: ref('Semester', true),
  modeOfStudy: { type: String, required: true, trim: true },
  languageOfInstruction: { type: String, required: true, trim: true },
  placements: [placementSchema],
  // Maintained only by the results service when results are published.
  cgpa: { type: Number, min: 0 },
  creditsEarned: { type: Number, min: 0, default: 0 },

  searchKey: { type: String, index: true },
  createdBy: ref('User'), updatedBy: ref('User'),
}, { timestamps: true, optimisticConcurrency: true });

studentSchema.index({ phone: 1 }, { unique: true, partialFilterExpression: { phone: { $type: 'string' } } });
studentSchema.index({ email: 1 }, { unique: true, partialFilterExpression: { email: { $type: 'string' } } });
studentSchema.index({ status: 1, faculty: 1, department: 1, program: 1, academicYear: 1 });
studentSchema.index({ searchKey: 1, dateOfBirth: 1 });
studentSchema.index({ 'admission.enrollmentDate': -1 });

studentSchema.pre('validate', function () {
  this.searchKey = [this.fullName, this.motherName].join(' ').toLowerCase().replace(/\s+/g, ' ').trim();
});

module.exports = mongoose.model('Student', studentSchema);
module.exports.STATUSES = STATUSES;


