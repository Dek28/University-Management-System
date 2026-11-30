const { CourseOffering, Classroom, SchoolClass, Staff, TimetableSlot, TimetableLock, Enrollment } = require('../models/operations');
const AppError = require('../utilities/AppError');
const { withTransaction } = require('../utilities/helpers');
const { assignedOfferingIds } = require('./scope.service');
const audit = require('./audit.service');

const UNIT = 15; // minutes
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

const POPULATE = [
  { path: 'offering', select: 'section course', populate: { path: 'course', select: 'code title' } },
  { path: 'room', select: 'code building' }, { path: 'lecturers', select: 'fullName' }, { path: 'classGroup', select: 'name' },
];

function validateTimes(startMin, endMin) {
  if (startMin % UNIT || endMin % UNIT) throw AppError.badRequest('Validation failed', [{ field: 'startMin', message: `Times must be multiples of ${UNIT} minutes` }]);
  if (endMin <= startMin) throw AppError.badRequest('Validation failed', [{ field: 'endMin', message: 'End time must be after start time' }]);
}

/** One lock row per resource per 15-minute unit; the unique index makes double-booking impossible even under concurrent requests. */
function buildLocks(slot) {
  const locks = [];
  const resources = [['room', slot.room], ...(slot.lecturers || []).map((l) => ['lecturer', l]), ...(slot.classGroup ? [['group', slot.classGroup]] : [])];
  for (let u = slot.startMin / UNIT; u < slot.endMin / UNIT; u += 1) {
    resources.forEach(([resourceType, resourceId]) => locks.push({ resourceType, resourceId, semester: slot.semester, day: slot.day, unit: u, slot: slot._id }));
  }
  return locks;
}

async function describeConflict(keyValue = {}) {
  const k = keyValue;
  const model = { room: Classroom, lecturer: Staff, group: SchoolClass }[k.resourceType];
  const res = model ? await model.findById(k.resourceId) : null;
  const label = { room: 'Room', lecturer: 'Lecturer', group: 'Class' }[k.resourceType] || 'Resource';
  const name = res?.code || res?.fullName || res?.name || 'unknown';
  const when = `${DAYS[k.day]} at ${hhmm((k.unit ?? 0) * UNIT)}`;
  return AppError.conflict(`${label} ${name} is already booked on ${when}`, 'SCHEDULE_CONFLICT', [{ field: k.resourceType, message: `${name} — ${when}` }]);
}

async function writeSlot(req, existing, data) {
  const offering = await CourseOffering.findById(data.offering ?? existing?.offering);
  if (!offering) throw AppError.badRequest('Validation failed', [{ field: 'offering', message: 'Offering not found' }]);
  const room = await Classroom.findOne({ _id: data.room ?? existing?.room, active: true });
  if (!room) throw AppError.badRequest('Validation failed', [{ field: 'room', message: 'Room not found or inactive' }]);
  const payload = {
    offering: offering._id, semester: offering.semester, day: data.day ?? existing?.day, startMin: data.startMin ?? existing?.startMin, endMin: data.endMin ?? existing?.endMin,
    room: room._id, lecturers: offering.lecturers, classGroup: offering.classGroup,
  };
  validateTimes(payload.startMin, payload.endMin);
  if (!payload.lecturers.length) throw AppError.businessRule('Assign a lecturer to the course offering before scheduling it');
  if (offering.classGroup) {
    const cls = await SchoolClass.findById(offering.classGroup);
    if (cls.students.length > room.capacity) throw AppError.businessRule(`Room ${room.code} (capacity ${room.capacity}) is too small for class ${cls.name} (${cls.students.length} students)`);
  } else if (offering.capacity > room.capacity) {
    throw AppError.businessRule(`Room ${room.code} (capacity ${room.capacity}) is smaller than the offering capacity (${offering.capacity})`);
  }
  try {
    return await withTransaction(async (session) => {
      let slot;
      if (existing) {
        await TimetableLock.deleteMany({ slot: existing._id }, { session });
        slot = await TimetableSlot.findById(existing._id).session(session);
        slot.set(payload);
        await slot.save({ session });
      } else {
        [slot] = await TimetableSlot.create([payload], { session });
      }
      await TimetableLock.insertMany(buildLocks(slot), { session, ordered: true });
      await audit.record(req, { action: existing ? 'timetable.slot.update' : 'timetable.slot.create', entityType: 'TimetableSlot', entityId: slot._id, after: payload, session });
      return slot;
    });
  } catch (err) {
    if (err.code === 11000 || /E11000/.test(err.message || '')) throw await describeConflict(err.keyValue || err.writeErrors?.[0]?.err?.keyValue || parseDupKey(err.message));
    throw err;
  }
}

/** Fallback: extract the duplicate-key document from an E11000 message when keyValue is missing. */
function parseDupKey(message = '') {
  const m = /dup key: (\{.*\})/.exec(message);
  if (!m) return {};
  const pick = (k) => new RegExp(`${k}: (?:ObjectId\\('([a-f0-9]+)'\\)|"?([^,"}\\s]+)"?)`).exec(m[1]);
  const val = (k) => { const r = pick(k); return r ? (r[1] || r[2]) : undefined; };
  return { resourceType: val('resourceType'), resourceId: val('resourceId'), day: Number(val('day')), unit: Number(val('unit')) };
}

const createSlot = async (req, data) => TimetableSlot.findById((await writeSlot(req, null, data))._id).populate(POPULATE);

async function updateSlot(req, id, data) {
  const slot = await TimetableSlot.findById(id);
  if (!slot) throw AppError.notFound('Timetable slot not found');
  return TimetableSlot.findById((await writeSlot(req, slot, data))._id).populate(POPULATE);
}

async function removeSlot(req, id) {
  const slot = await TimetableSlot.findById(id);
  if (!slot) throw AppError.notFound('Timetable slot not found');
  await withTransaction(async (session) => {
    await TimetableLock.deleteMany({ slot: id }, { session });
    await TimetableSlot.deleteOne({ _id: id }, { session });
    await audit.record(req, { action: 'timetable.slot.delete', entityType: 'TimetableSlot', entityId: id, before: slot, session });
  });
}

/** Views by semester + (room | lecturer | class | student). Lecturers (assigned scope) only see their own slots. */
async function list(req, query) {
  const filter = {};
  if (query.semester) filter.semester = query.semester;
  if (query.room) filter.room = query.room;
  if (query.lecturer) filter.lecturers = query.lecturer;
  if (query.classGroup) filter.classGroup = query.classGroup;
  if (query.student) {
    const offerings = await Enrollment.find({ student: query.student, status: 'registered', ...(query.semester ? { semester: query.semester } : {}) }).distinct('offering');
    filter.offering = { $in: offerings };
  }
  if (req.user.role.scopeType === 'assigned') filter.offering = { $in: await assignedOfferingIds(req.user) };
  return TimetableSlot.find(filter).populate(POPULATE).sort({ day: 1, startMin: 1 });
}

/** Slots for a set of offerings (used by the student portal). */
const forOfferings = (offerings, semester) => TimetableSlot.find({ offering: { $in: offerings }, ...(semester ? { semester } : {}) }).populate(POPULATE).sort({ day: 1, startMin: 1 });

module.exports = { createSlot, updateSlot, removeSlot, list, forOfferings, DAYS, UNIT };
