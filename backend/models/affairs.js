const mongoose = require('mongoose');

const { Schema } = mongoose;
const ref = (name, required = false) => ({ type: Schema.Types.ObjectId, ref: name, required });
const base = { timestamps: true };

const caseSchema = new Schema({
  caseNo: { type: String, required: true, unique: true },
  type: { type: String, enum: ['complaint', 'suggestion', 'feedback', 'welfare', 'disciplinary', 'conduct', 'counseling'], required: true },
  student: ref('Student'), submittedBy: ref('User', true), submittedVia: { type: String, enum: ['staff', 'student'], default: 'staff' },
  subject: { type: String, required: true, trim: true, maxlength: 150 }, description: { type: String, trim: true, maxlength: 3000 },
  status: { type: String, enum: ['open', 'in_progress', 'resolved', 'closed'], default: 'open' },
  assignedTo: ref('User'), confidential: { type: Boolean, default: false },
  attachments: [ref('FileAsset')],
  // `internal` entries are staff-only; students see the rest.
  timeline: [{ at: { type: Date, default: Date.now }, by: ref('User'), action: String, note: String, internal: { type: Boolean, default: false }, _id: false }],
}, base);
caseSchema.index({ type: 1, status: 1 });
caseSchema.index({ student: 1 });
caseSchema.index({ assignedTo: 1, status: 1 });
const AffairsCase = mongoose.model('AffairsCase', caseSchema);

// Counseling notes are encrypted at rest (AES-256-GCM); only the author or holders of the counseling permission can read them.
const CounselingNote = mongoose.model('CounselingNote', new Schema({
  case: ref('AffairsCase', true), author: ref('User', true), ciphertext: { type: String, required: true }, iv: { type: String, required: true }, tag: { type: String, required: true },
}, base));

const DisciplinaryRecord = mongoose.model('DisciplinaryRecord', new Schema({
  student: ref('Student', true), case: ref('AffairsCase'), offence: { type: String, required: true, maxlength: 300 }, sanction: { type: String, required: true, maxlength: 300 },
  startDate: Date, endDate: Date, examBan: { type: Boolean, default: false }, decidedBy: ref('User', true),
}, base));

const clubSchema = new Schema({
  name: { type: String, required: true, trim: true, unique: true, maxlength: 100 }, description: String, advisor: ref('Staff'),
  leaders: [{ student: ref('Student'), role: String, from: Date, to: Date, _id: false }], active: { type: Boolean, default: true },
}, base);
const StudentClub = mongoose.model('StudentClub', clubSchema);

const membershipSchema = new Schema({ club: ref('StudentClub', true), student: ref('Student', true), joinedAt: { type: Date, default: Date.now }, leftAt: Date }, base);
membershipSchema.index({ club: 1, student: 1 }, { unique: true });
const ClubMembership = mongoose.model('ClubMembership', membershipSchema);

const cardSchema = new Schema({
  student: ref('Student', true), cardNo: { type: String, required: true, unique: true }, issuedAt: { type: Date, default: Date.now }, expiresAt: Date,
  status: { type: String, enum: ['active', 'replaced', 'lost', 'expired'], default: 'active' }, reason: String, issuedBy: ref('User', true),
}, base);
cardSchema.index({ student: 1 }, { unique: true, partialFilterExpression: { status: 'active' } }); // one active ID card per student
const StudentIdCard = mongoose.model('StudentIdCard', cardSchema);

module.exports = { AffairsCase, CounselingNote, DisciplinaryRecord, StudentClub, ClubMembership, StudentIdCard };
