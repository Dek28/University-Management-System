const mongoose = require('mongoose');

const { Schema } = mongoose;
const ref = (name, required = false) => ({ type: Schema.Types.ObjectId, ref: name, required });
const base = { timestamps: true };

const eventSchema = new Schema({
  title: { type: String, required: true, trim: true, maxlength: 150 },
  type: { type: String, enum: ['seminar', 'conference', 'workshop', 'training', 'graduation', 'orientation', 'celebration', 'academic', 'other'], required: true },
  description: { type: String, maxlength: 3000 }, venue: { type: String, trim: true, maxlength: 150 },
  startAt: { type: Date, required: true }, endAt: { type: Date, required: true }, registrationDeadline: Date, capacity: { type: Number, min: 1 },
  audience: { all: { type: Boolean, default: true }, students: { type: Boolean, default: true }, staff: { type: Boolean, default: true }, faculties: [ref('Faculty')] },
  status: { type: String, enum: ['draft', 'published', 'cancelled', 'completed'], default: 'draft' },
  cancelReason: String, createdBy: ref('User', true),
}, base);
eventSchema.pre('validate', function () { if (this.endAt < this.startAt) this.invalidate('endAt', 'End must not be before the start'); });
eventSchema.index({ status: 1, startAt: 1 });
const Event = mongoose.model('Event', eventSchema);

const regSchema = new Schema({
  event: ref('Event', true), participantType: { type: String, enum: ['student', 'staff'], required: true }, participant: { type: Schema.Types.ObjectId, required: true },
  status: { type: String, enum: ['registered', 'cancelled'], default: 'registered' }, attended: { type: Boolean, default: false }, checkedInAt: Date, registeredBy: ref('User'),
}, base);
regSchema.index({ event: 1, participantType: 1, participant: 1 }, { unique: true });
const EventRegistration = mongoose.model('EventRegistration', regSchema);

const Announcement = mongoose.model('Announcement', new Schema({
  title: { type: String, required: true, trim: true, maxlength: 150 }, body: { type: String, required: true, maxlength: 3000 },
  audience: { students: { type: Boolean, default: true }, staff: { type: Boolean, default: true } },
  publishAt: { type: Date, default: Date.now }, expiresAt: Date, createdBy: ref('User', true),
}, base));

module.exports = { Event, EventRegistration, Announcement };
