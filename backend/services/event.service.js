const Student = require('../models/Student');
const { Staff } = require('../models/operations');
const { Event, EventRegistration, Announcement } = require('../models/events');
const AppError = require('../utilities/AppError');
const { parsePagination, pageMeta, escapeRegex } = require('../utilities/helpers');
const audit = require('./audit.service');

async function create(req, data) {
  const e = await Event.create({ ...data, createdBy: req.user._id });
  await audit.record(req, { action: 'event.create', entityType: 'Event', entityId: e._id, after: { title: e.title, startAt: e.startAt } });
  return e;
}

async function update(req, id, data) {
  const e = await Event.findById(id);
  if (!e) throw AppError.notFound('Event not found');
  if (['cancelled', 'completed'].includes(e.status)) throw AppError.businessRule(`A ${e.status} event cannot be changed`);
  const before = { title: e.title, startAt: e.startAt, capacity: e.capacity };
  if (data.capacity && data.capacity < (await EventRegistration.countDocuments({ event: id, status: 'registered' }))) throw AppError.businessRule('Capacity cannot be lower than the number of registered participants');
  e.set(data); await e.save();
  await audit.record(req, { action: 'event.update', entityType: 'Event', entityId: id, before, after: { title: e.title, startAt: e.startAt, capacity: e.capacity } });
  return e;
}

async function setStatus(req, id, status, reason) {
  const e = await Event.findById(id);
  if (!e) throw AppError.notFound('Event not found');
  const allowed = { draft: ['published'], published: ['cancelled', 'completed', 'draft'], cancelled: [], completed: [] }[e.status];
  if (!allowed.includes(status)) throw AppError.conflict(`Cannot change an event from ${e.status} to ${status}`, 'INVALID_STATE');
  if (status === 'draft' && (await EventRegistration.exists({ event: id, status: 'registered' }))) throw AppError.businessRule('An event with registrations cannot go back to draft; cancel it instead');
  e.status = status; if (status === 'cancelled') e.cancelReason = reason;
  await e.save();
  await audit.record(req, { action: `event.${status}`, entityType: 'Event', entityId: id, reason });
  return e;
}

const withCounts = async (events) => {
  const counts = Object.fromEntries((await EventRegistration.aggregate([{ $match: { event: { $in: events.map((e) => e._id) }, status: 'registered' } }, { $group: { _id: '$event', n: { $sum: 1 }, attended: { $sum: { $cond: ['$attended', 1, 0] } } } }])).map((c) => [String(c._id), c]));
  return events.map((e) => ({ ...e.toObject(), registered: counts[String(e._id)]?.n || 0, attendedCount: counts[String(e._id)]?.attended || 0 }));
};

async function list(query) {
  const { page, limit, skip } = parsePagination(query, { defaultSort: '-startAt', allowedSort: ['startAt', 'createdAt'] });
  const filter = {};
  if (query.status) filter.status = query.status;
  if (query.type) filter.type = query.type;
  if (query.upcoming === 'true') { filter.startAt = { $gte: new Date() }; filter.status = 'published'; }
  if (query.q) filter.title = new RegExp(escapeRegex(query.q), 'i');
  const [items, total] = await Promise.all([Event.find(filter).sort({ startAt: query.upcoming === 'true' ? 1 : -1 }).skip(skip).limit(limit), Event.countDocuments(filter)]);
  return { items: await withCounts(items), meta: pageMeta(page, limit, total) };
}

/** Events a given participant may see and join: published, and either for everyone or for their faculty. */
async function visibleTo(req) {
  const isStudent = !!req.user.studentId;
  const student = isStudent ? await Student.findById(req.user.studentId).select('faculty') : null;
  const staff = !isStudent && req.user.staffId ? await Staff.findById(req.user.staffId).select('employment.faculty') : null;
  const faculty = student?.faculty || staff?.employment?.faculty;
  const filter = { status: 'published', endAt: { $gte: new Date() }, [isStudent ? 'audience.students' : 'audience.staff']: true, $or: [{ 'audience.all': true }, ...(faculty ? [{ 'audience.faculties': faculty }] : [])] };
  const items = await Event.find(filter).sort({ startAt: 1 }).limit(100);
  const mine = new Set((await EventRegistration.find({ event: { $in: items.map((e) => e._id) }, participantType: isStudent ? 'student' : 'staff', participant: isStudent ? req.user.studentId : req.user.staffId, status: 'registered' }).distinct('event')).map(String));
  return (await withCounts(items)).map((e) => ({ ...e, registeredByMe: mine.has(String(e._id)) }));
}

async function participantOf(req) {
  if (req.user.studentId) return { type: 'student', id: req.user.studentId };
  if (req.user.staffId) return { type: 'staff', id: req.user.staffId };
  throw AppError.businessRule('Your account is not linked to a student or staff record, so it cannot register for events');
}

async function register(req, eventId) {
  const who = await participantOf(req);
  const visible = (await visibleTo(req)).find((e) => String(e._id) === String(eventId));
  if (!visible) throw AppError.notFound('Event not found or not open to you');
  const event = await Event.findById(eventId);
  const already = await EventRegistration.findOne({ event: eventId, participantType: who.type, participant: who.id, status: 'registered' });
  if (already) return already; // registering twice is harmless and never uses a second place
  if (new Date() > (event.registrationDeadline || event.startAt)) throw AppError.businessRule('Registration for this event has closed');
  if (event.capacity && visible.registered >= event.capacity) throw AppError.businessRule('This event is full');
  try {
    const r = await EventRegistration.findOneAndUpdate({ event: eventId, participantType: who.type, participant: who.id }, { $set: { status: 'registered', registeredBy: req.user._id } }, { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true });
    await audit.record(req, { action: 'event.register', entityType: 'Event', entityId: eventId, after: { participantType: who.type } });
    return r;
  } catch (e) { if (e.code === 11000) throw AppError.conflict('Already registered', 'DUPLICATE'); throw e; }
}

async function cancelRegistration(req, eventId) {
  const who = await participantOf(req);
  const r = await EventRegistration.findOneAndUpdate({ event: eventId, participantType: who.type, participant: who.id, status: 'registered' }, { status: 'cancelled' }, { returnDocument: 'after' });
  if (!r) throw AppError.notFound('You are not registered for this event');
  await audit.record(req, { action: 'event.unregister', entityType: 'Event', entityId: eventId });
  return r;
}

async function participants(id) {
  const regs = await EventRegistration.find({ event: id, status: 'registered' }).sort({ createdAt: 1 });
  const studentIds = regs.filter((r) => r.participantType === 'student').map((r) => r.participant);
  const staffIds = regs.filter((r) => r.participantType === 'staff').map((r) => r.participant);
  const [students, staff] = await Promise.all([Student.find({ _id: { $in: studentIds } }).select('studentId fullName'), Staff.find({ _id: { $in: staffIds } }).select('employeeId fullName')]);
  const name = new Map([...students.map((s) => [String(s._id), { code: s.studentId, name: s.fullName }]), ...staff.map((s) => [String(s._id), { code: s.employeeId, name: s.fullName }])]);
  return regs.map((r) => ({ _id: r._id, type: r.participantType, ...(name.get(String(r.participant)) || {}), attended: r.attended, checkedInAt: r.checkedInAt }));
}

async function checkIn(req, id, registrationId, attended = true) {
  const event = await Event.findById(id);
  if (!event) throw AppError.notFound('Event not found');
  if (event.status !== 'published' && event.status !== 'completed') throw AppError.businessRule('Attendance can only be recorded for published or completed events');
  const r = await EventRegistration.findOneAndUpdate({ _id: registrationId, event: id, status: 'registered' }, { attended, checkedInAt: attended ? new Date() : null }, { returnDocument: 'after' });
  if (!r) throw AppError.notFound('Registration not found');
  await audit.record(req, { action: 'event.attendance', entityType: 'Event', entityId: id, after: { registration: registrationId, attended } });
  return r;
}

async function report(id) {
  const event = await Event.findById(id);
  if (!event) throw AppError.notFound('Event not found');
  const regs = await EventRegistration.find({ event: id });
  const reg = regs.filter((r) => r.status === 'registered');
  return {
    event: { _id: event._id, title: event.title, status: event.status, startAt: event.startAt, capacity: event.capacity || null },
    registered: reg.length, cancelled: regs.length - reg.length, attended: reg.filter((r) => r.attended).length,
    attendanceRate: reg.length ? Math.round((reg.filter((r) => r.attended).length / reg.length) * 1000) / 10 : null,
    students: reg.filter((r) => r.participantType === 'student').length, staff: reg.filter((r) => r.participantType === 'staff').length,
  };
}

async function createAnnouncement(req, data) {
  const a = await Announcement.create({ ...data, createdBy: req.user._id });
  await audit.record(req, { action: 'announcement.create', entityType: 'Announcement', entityId: a._id, after: { title: a.title } });
  return a;
}
const listAnnouncements = (req, { forPortal } = {}) => {
  const now = new Date();
  const filter = { publishAt: { $lte: now }, $or: [{ expiresAt: null }, { expiresAt: { $gte: now } }] };
  if (forPortal) filter[req.user.studentId ? 'audience.students' : 'audience.staff'] = true;
  return Announcement.find(filter).sort({ publishAt: -1 }).limit(50);
};
const upcoming = async (limit = 5) => Event.find({ status: 'published', startAt: { $gte: new Date() } }).sort({ startAt: 1 }).limit(limit).select('title type startAt venue');

module.exports = { create, update, setStatus, list, visibleTo, register, cancelRegistration, participants, checkIn, report, createAnnouncement, listAnnouncements, upcoming };
