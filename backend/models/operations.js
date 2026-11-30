const mongoose = require('mongoose');

const { Schema } = mongoose;
const ref = (name, required = false) => ({ type: Schema.Types.ObjectId, ref: name, required });
const base = { timestamps: true };

const StudentStatusHistory = mongoose.model('StudentStatusHistory', new Schema({
  student: ref('Student', true), studentId: { type: String, required: true },
  from: { type: String, default: null }, to: { type: String, required: true },
  reason: { type: String, required: true }, effectiveDate: { type: Date, required: true },
  initiatedBy: ref('User', true), approvedBy: ref('User'),
  sourceType: { type: String, enum: ['admission', 'registration', 'suspension', 'resumption', 'transfer', 'dropout', 'graduation', 'import', 'manual'], default: 'manual' },
  sourceId: Schema.Types.ObjectId, documents: [ref('FileAsset')],
}, { timestamps: { createdAt: 'at', updatedAt: false } }));
StudentStatusHistory.schema.index({ student: 1, effectiveDate: -1 });

const StudentDocument = mongoose.model('StudentDocument', new Schema({
  student: ref('Student', true), type: { type: String, enum: ['certificate', 'id', 'transfer_letter', 'medical', 'other'], default: 'other' },
  file: ref('FileAsset', true), description: { type: String, maxlength: 300 }, confidential: { type: Boolean, default: false },
  uploadedBy: ref('User'), removedAt: Date,
}, base));
StudentDocument.schema.index({ student: 1, type: 1 });

const staffSchema = new Schema({
  employeeId: { type: String, required: true, unique: true },
  type: { type: String, enum: ['lecturer', 'administrative', 'technical'], required: true },
  fullName: { type: String, required: true, trim: true }, sex: { type: String, enum: ['Male', 'Female'], required: true },
  dateOfBirth: Date,
  contact: { phone: String, email: { type: String, lowercase: true, trim: true }, address: String },
  qualifications: [{ degree: String, field: String, institution: String, year: Number, _id: false }],
  employment: {
    hireDate: Date, contractType: { type: String, enum: ['full_time', 'part_time', 'contract', 'visiting'], default: 'full_time' },
    position: String, status: { type: String, enum: ['active', 'on_leave', 'terminated'], default: 'active' },
    faculty: ref('Faculty'), department: ref('Department'),
  },
  lecturer: { rank: String, specialization: String, maxWeeklyHours: { type: Number, default: 24 } },
  photo: ref('FileAsset'),
}, base);
staffSchema.index({ 'contact.email': 1 }, { unique: true, partialFilterExpression: { 'contact.email': { $type: 'string' } } });
staffSchema.index({ 'employment.department': 1, 'employment.status': 1 });
staffSchema.index({ fullName: 'text' });
const Staff = mongoose.model('Staff', staffSchema);

const StaffAttendance = mongoose.model('StaffAttendance', (() => {
  const s = new Schema({ staff: ref('Staff', true), date: { type: Date, required: true }, status: { type: String, enum: ['present', 'absent', 'late', 'leave'], required: true }, note: String, recordedBy: ref('User') }, base);
  s.index({ staff: 1, date: 1 }, { unique: true });
  return s;
})());

const Classroom = mongoose.model('Classroom', new Schema({
  code: { type: String, required: true, unique: true, uppercase: true, trim: true }, building: String,
  capacity: { type: Number, required: true, min: 1 }, type: { type: String, enum: ['lecture', 'lab', 'skills_lab', 'hall', 'other'], default: 'lecture' },
  active: { type: Boolean, default: true },
}, base));

const classSchema = new Schema({
  name: { type: String, required: true, trim: true }, program: ref('Program', true), classYear: { type: String, required: true },
  academicYear: ref('AcademicYear', true), students: [ref('Student')], advisor: ref('Staff'),
}, base);
classSchema.index({ name: 1, academicYear: 1 }, { unique: true });
const SchoolClass = mongoose.model('SchoolClass', classSchema);

const offeringSchema = new Schema({
  course: ref('Course', true), semester: ref('Semester', true), section: { type: String, default: 'A', trim: true },
  lecturers: [ref('Staff')], classGroup: ref('SchoolClass'), capacity: { type: Number, min: 1, default: 60 },
}, base);
offeringSchema.index({ course: 1, semester: 1, section: 1 }, { unique: true });
const CourseOffering = mongoose.model('CourseOffering', offeringSchema);

const enrollmentSchema = new Schema({
  student: ref('Student', true), offering: ref('CourseOffering', true), course: ref('Course', true), semester: ref('Semester', true),
  status: { type: String, enum: ['registered', 'dropped', 'completed', 'withdrawn'], default: 'registered' },
  registeredBy: ref('User'), droppedAt: Date,
}, base);
enrollmentSchema.index({ student: 1, offering: 1 }, { unique: true });
enrollmentSchema.index({ student: 1, semester: 1 });
enrollmentSchema.index({ offering: 1, status: 1 });
const Enrollment = mongoose.model('Enrollment', enrollmentSchema);

const slotSchema = new Schema({
  offering: ref('CourseOffering', true), semester: ref('Semester', true),
  day: { type: Number, min: 0, max: 6, required: true }, // 0 = Sunday
  startMin: { type: Number, min: 0, max: 1439, required: true }, endMin: { type: Number, min: 1, max: 1440, required: true },
  room: ref('Classroom', true), lecturers: [ref('Staff')], classGroup: ref('SchoolClass'),
}, base);
slotSchema.index({ semester: 1, day: 1 });
slotSchema.index({ offering: 1 });
const TimetableSlot = mongoose.model('TimetableSlot', slotSchema);

const lockSchema = new Schema({
  resourceType: { type: String, enum: ['room', 'lecturer', 'group'], required: true }, resourceId: { type: Schema.Types.ObjectId, required: true },
  semester: ref('Semester', true), day: Number, unit: Number, slot: ref('TimetableSlot', true),
});
lockSchema.index({ resourceType: 1, resourceId: 1, semester: 1, day: 1, unit: 1 }, { unique: true });
lockSchema.index({ slot: 1 });
const TimetableLock = mongoose.model('TimetableLock', lockSchema);

const sessionSchema = new Schema({
  offering: ref('CourseOffering', true), date: { type: Date, required: true }, slotLabel: { type: String, default: '' },
  takenBy: ref('User'), topic: String,
}, base);
sessionSchema.index({ offering: 1, date: 1, slotLabel: 1 }, { unique: true });
const AttendanceSession = mongoose.model('AttendanceSession', sessionSchema);

const attSchema = new Schema({
  session: ref('AttendanceSession', true), offering: ref('CourseOffering', true), student: ref('Student', true), date: Date,
  status: { type: String, enum: ['Present', 'Absent', 'Late', 'Excused'], required: true }, note: String, recordedBy: ref('User'),
}, base);
attSchema.index({ session: 1, student: 1 }, { unique: true });
attSchema.index({ student: 1, offering: 1 });
attSchema.index({ offering: 1, date: 1 });
const StudentAttendance = mongoose.model('StudentAttendance', attSchema);

module.exports = {
  StudentStatusHistory, StudentDocument, Staff, StaffAttendance, Classroom, SchoolClass, CourseOffering, Enrollment,
  TimetableSlot, TimetableLock, AttendanceSession, StudentAttendance,
};
