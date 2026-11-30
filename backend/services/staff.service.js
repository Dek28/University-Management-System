const { Staff, CourseOffering, TimetableSlot } = require('../models/operations');
const { Faculty, Department } = require('../models/academic');
const User = require('../models/User');
const Counter = require('../models/Counter');
const AppError = require('../utilities/AppError');
const { parsePagination, pageMeta, escapeRegex, withTransaction } = require('../utilities/helpers');
const audit = require('./audit.service');

const POPULATE = [{ path: 'employment.faculty', select: 'name' }, { path: 'employment.department', select: 'name' }];

async function checkEmployment(emp = {}) {
  if (emp.department) {
    const dept = await Department.findById(emp.department);
    if (!dept) throw AppError.badRequest('Validation failed', [{ field: 'employment.department', message: 'Department not found' }]);
    if (emp.faculty && String(dept.faculty) !== String(emp.faculty)) {
      throw AppError.badRequest('Validation failed', [{ field: 'employment.department', message: 'Department does not belong to the selected faculty' }]);
    }
  } else if (emp.faculty && !(await Faculty.exists({ _id: emp.faculty }))) {
    throw AppError.badRequest('Validation failed', [{ field: 'employment.faculty', message: 'Faculty not found' }]);
  }
}

async function create(req, data) {
  await checkEmployment(data.employment);
  if (data.contact?.email && (await Staff.exists({ 'contact.email': data.contact.email.toLowerCase() }))) throw AppError.conflict('Email already belongs to another staff member', 'DUPLICATE');
  const staff = await withTransaction(async (session) => {
    const employeeId = `EMP${String(await Counter.next('employee', session)).padStart(4, '0')}`;
    const [doc] = await Staff.create([{ ...data, employeeId }], { session });
    await audit.record(req, { action: 'staff.create', entityType: 'Staff', entityId: doc._id, after: { employeeId, fullName: doc.fullName, type: doc.type }, session });
    return doc;
  });
  return get(staff._id);
}

async function list(query) {
  const { page, limit, skip, sort } = parsePagination(query, { defaultSort: 'fullName', allowedSort: ['fullName', 'employeeId', 'createdAt'] });
  const filter = {};
  if (query.type) filter.type = query.type;
  if (query.department) filter['employment.department'] = query.department;
  if (query.faculty) filter['employment.faculty'] = query.faculty;
  if (query.status) filter['employment.status'] = query.status;
  if (query.q) { const rx = new RegExp(escapeRegex(query.q), 'i'); filter.$or = [{ fullName: rx }, { employeeId: rx }, { 'contact.email': rx }]; }
  const [items, total] = await Promise.all([Staff.find(filter).populate(POPULATE).sort(sort).skip(skip).limit(limit), Staff.countDocuments(filter)]);
  return { items, meta: pageMeta(page, limit, total) };
}

async function get(id) {
  const s = await Staff.findById(id).populate(POPULATE);
  if (!s) throw AppError.notFound('Staff member not found');
  return s;
}

async function update(req, id, data) {
  const staff = await Staff.findById(id);
  if (!staff) throw AppError.notFound('Staff member not found');
  const before = staff.toObject();
  if (data.employment) await checkEmployment({ ...before.employment, ...data.employment });
  if (data.contact?.email && (await Staff.exists({ _id: { $ne: id }, 'contact.email': data.contact.email.toLowerCase() }))) throw AppError.conflict('Email already belongs to another staff member', 'DUPLICATE');
  const { employment, contact, lecturer, ...rest } = data;
  staff.set(rest);
  if (employment) Object.entries(employment).forEach(([k, v]) => staff.set(`employment.${k}`, v));
  if (contact) Object.entries(contact).forEach(([k, v]) => staff.set(`contact.${k}`, v));
  if (lecturer) Object.entries(lecturer).forEach(([k, v]) => staff.set(`lecturer.${k}`, v));
  await staff.save();
  await audit.record(req, { action: 'staff.update', entityType: 'Staff', entityId: id, before: { employment: before.employment, contact: before.contact, fullName: before.fullName }, after: { employment: staff.employment, contact: staff.contact, fullName: staff.fullName } });
  return get(id);
}

/** Teaching workload: assigned offerings and weekly timetable hours for a semester vs the lecturer's maximum. */
async function workload(id, semester) {
  const staff = await get(id);
  const offerings = await CourseOffering.find({ lecturers: id, ...(semester ? { semester } : {}) }).populate('course', 'code title creditHours').populate('semester', 'name');
  const slots = await TimetableSlot.find({ lecturers: id, ...(semester ? { semester } : {}) });
  const weeklyMinutes = slots.reduce((a, s) => a + (s.endMin - s.startMin), 0);
  return {
    staff: { _id: staff._id, fullName: staff.fullName, employeeId: staff.employeeId },
    offerings: offerings.map((o) => ({ _id: o._id, course: o.course, semester: o.semester, section: o.section })),
    totalCreditHours: offerings.reduce((a, o) => a + (o.course?.creditHours || 0), 0),
    weeklyHours: Math.round((weeklyMinutes / 60) * 10) / 10, maxWeeklyHours: staff.lecturer?.maxWeeklyHours ?? null,
    overloaded: staff.lecturer?.maxWeeklyHours ? weeklyMinutes / 60 > staff.lecturer.maxWeeklyHours : false,
  };
}

async function createAccount(req, id, { username, password, role }) {
  const staff = await get(id);
  const Role = require('../models/Role');
  const r = await Role.findOne({ key: role });
  if (!r || r.key === 'student' || r.key === 'super_admin') throw AppError.badRequest('Validation failed', [{ field: 'role', message: 'Role not allowed for staff accounts' }]);
  if (await User.exists({ staffId: staff._id })) throw AppError.conflict('This staff member already has an account', 'DUPLICATE');
  const { hashPassword } = require('./auth.service');
  const user = await User.create({ username, fullName: staff.fullName, email: staff.contact?.email, passwordHash: await hashPassword(password), role: r._id, staffId: staff._id, mustChangePassword: true });
  await audit.record(req, { action: 'auth.user.create', entityType: 'User', entityId: user._id, after: { username, role, staff: staff.employeeId } });
  return { username: user.username };
}

module.exports = { create, list, get, update, workload, createAccount };
