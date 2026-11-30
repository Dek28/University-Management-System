const {
  University, Faculty, Department, Degree, Program, Course, CurriculumItem, AcademicYear, Semester,
} = require('../models/academic');
const Student = require('../models/Student');
const { Staff, Classroom, SchoolClass, CourseOffering, TimetableSlot } = require('../models/operations');
const AppError = require('../utilities/AppError');
const { parsePagination, pageMeta, escapeRegex, withTransaction } = require('../utilities/helpers');
const audit = require('./audit.service');

const count = (model, filter) => model.countDocuments(filter);

/**
 * Entity registry: URL slug -> model, populate, searchable fields, allowed filters, and dependents
 * (anything that blocks hard deletion; deactivate with `active:false` instead).
 */
const ENTITIES = {
  universities: { model: University, label: 'University', search: ['name', 'code'], filters: ['active'], dependents: (id) => [count(Faculty, { university: id }), count(Student, { university: id })] },
  faculties: {
    model: Faculty, label: 'Faculty', search: ['name', 'code'], filters: ['university', 'active'],
    populate: [{ path: 'university', select: 'code name' }, { path: 'dean', select: 'fullName employeeId' }],
    dependents: (id) => [count(Department, { faculty: id }), count(Student, { faculty: id })],
  },
  departments: {
    model: Department, label: 'Department', search: ['name', 'code'], filters: ['faculty', 'active'],
    populate: [{ path: 'faculty', select: 'code name' }, { path: 'head', select: 'fullName employeeId' }],
    dependents: (id) => [count(Program, { department: id }), count(Course, { department: id }), count(Staff, { 'employment.department': id }), count(Student, { department: id })],
  },
  degrees: { model: Degree, label: 'Degree', search: ['name', 'code'], filters: ['active'], dependents: (id) => [count(Program, { degree: id }), count(Student, { degree: id })] },
  programs: {
    model: Program, label: 'Program', search: ['name', 'code'], filters: ['department', 'degree', 'active'],
    populate: [{ path: 'department', select: 'code name faculty' }, { path: 'degree', select: 'code name' }],
    dependents: (id) => [count(Student, { program: id }), count(CurriculumItem, { program: id }), count(SchoolClass, { program: id })],
  },
  courses: {
    model: Course, label: 'Course', search: ['title', 'code'], filters: ['department', 'active', 'type'],
    populate: [{ path: 'department', select: 'code name' }, { path: 'prerequisites', select: 'code title' }],
    dependents: (id) => [count(CurriculumItem, { course: id }), count(CourseOffering, { course: id }), count(Course, { prerequisites: id })],
  },
  'academic-years': {
    model: AcademicYear, label: 'Academic year', search: ['label'], filters: [], defaultSort: '-label',
    dependents: (id) => [count(Semester, { academicYear: id }), count(Student, { academicYear: id }), count(SchoolClass, { academicYear: id })],
  },
  semesters: {
    model: Semester, label: 'Semester', search: ['name'], filters: ['academicYear'], populate: [{ path: 'academicYear', select: 'label' }], defaultSort: '-startDate',
    dependents: (id) => [count(CourseOffering, { semester: id }), count(Student, { semester: id })],
  },
  classrooms: { model: Classroom, label: 'Classroom', search: ['code', 'building'], filters: ['active', 'type'], dependents: (id) => [count(TimetableSlot, { room: id })] },
};

const exists = async (model, id, label, extra = {}) => {
  if (!id) return null;
  const doc = await model.findOne({ _id: id, ...extra });
  if (!doc) throw AppError.badRequest(`${label} not found`, [{ field: label.toLowerCase(), message: 'does not exist' }]);
  return doc;
};

/** Cross-field/referential rules per entity. `current` is the existing doc on update. */
const RULES = {
  async faculties(d) { await exists(University, d.university, 'University'); if (d.dean) await exists(Staff, d.dean, 'Dean'); },
  async departments(d) { await exists(Faculty, d.faculty, 'Faculty', { active: true }); if (d.head) await exists(Staff, d.head, 'Head'); },
  async programs(d) { await exists(Department, d.department, 'Department', { active: true }); await exists(Degree, d.degree, 'Degree', { active: true }); },
  async courses(d, current) {
    await exists(Department, d.department, 'Department', { active: true });
    const prereqs = (d.prerequisites || []).map(String);
    if (prereqs.length) {
      const found = await Course.find({ _id: { $in: prereqs } }).select('prerequisites');
      if (found.length !== new Set(prereqs).size) throw AppError.badRequest('A prerequisite course does not exist', [{ field: 'prerequisites', message: 'unknown course' }]);
      if (current && prereqs.includes(String(current._id))) throw AppError.businessRule('A course cannot be its own prerequisite');
      if (current) await assertAcyclic(String(current._id), prereqs);
    }
  },
  async semesters(d) {
    const year = await exists(AcademicYear, d.academicYear, 'Academic year');
    if (d.startDate < year.startDate || d.endDate > year.endDate) {
      throw AppError.businessRule('Semester dates must fall within the academic year', [{ field: 'startDate', message: `${year.label} runs ${year.startDate.toISOString().slice(0, 10)} – ${year.endDate.toISOString().slice(0, 10)}` }]);
    }
  },
};

/** Prevents prerequisite cycles: walking prerequisites of `prereqs` must never reach `courseId`. */
async function assertAcyclic(courseId, prereqs) {
  const seen = new Set();
  const stack = [...prereqs];
  while (stack.length) {
    const id = stack.pop();
    if (id === courseId) throw AppError.businessRule('Circular prerequisite detected');
    if (seen.has(id)) continue;
    seen.add(id);
    const c = await Course.findById(id).select('prerequisites');
    (c?.prerequisites || []).forEach((p) => stack.push(String(p)));
  }
}

const cfg = (slug) => {
  const e = ENTITIES[slug];
  if (!e) throw AppError.notFound('Unknown resource');
  return e;
};

async function list(slug, query) {
  const e = cfg(slug);
  const { page, limit, skip, sort } = parsePagination(query, { defaultSort: e.defaultSort || 'name', allowedSort: ['name', 'code', 'title', 'label', 'createdAt', 'startDate'] });
  const filter = {};
  e.filters.forEach((f) => { if (query[f] !== undefined && query[f] !== '') filter[f] = query[f] === 'true' ? true : query[f] === 'false' ? false : query[f]; });
  if (query.q) { const rx = new RegExp(escapeRegex(query.q), 'i'); filter.$or = e.search.map((f) => ({ [f]: rx })); }
  let q = e.model.find(filter).sort(sort).skip(skip).limit(limit);
  (e.populate || []).forEach((p) => { q = q.populate(p); });
  const [items, total] = await Promise.all([q, e.model.countDocuments(filter)]);
  return { items, meta: pageMeta(page, limit, total) };
}

async function get(slug, id) {
  const e = cfg(slug);
  let q = e.model.findById(id);
  (e.populate || []).forEach((p) => { q = q.populate(p); });
  const doc = await q;
  if (!doc) throw AppError.notFound(`${e.label} not found`);
  return doc;
}

async function create(req, slug, data) {
  const e = cfg(slug);
  if (RULES[slug]) await RULES[slug](data);
  const doc = slug === 'academic-years' && data.isCurrent
    ? await withTransaction(async (session) => { await AcademicYear.updateMany({}, { isCurrent: false }, { session }); return (await AcademicYear.create([data], { session }))[0]; })
    : await e.model.create(data);
  await audit.record(req, { action: `academic.${slug}.create`, entityType: e.label, entityId: doc._id, after: doc });
  return get(slug, doc._id);
}

async function update(req, slug, id, data) {
  const e = cfg(slug);
  const doc = await e.model.findById(id);
  if (!doc) throw AppError.notFound(`${e.label} not found`);
  const before = doc.toObject();
  const merged = { ...before, ...data };
  if (RULES[slug]) await RULES[slug](merged, doc);
  doc.set(data);
  if (slug === 'academic-years' && data.isCurrent) {
    await withTransaction(async (session) => { await AcademicYear.updateMany({ _id: { $ne: doc._id } }, { isCurrent: false }, { session }); await doc.save({ session }); });
  } else await doc.save();
  await audit.record(req, { action: `academic.${slug}.update`, entityType: e.label, entityId: id, before, after: doc });
  return get(slug, id);
}

async function remove(req, slug, id) {
  const e = cfg(slug);
  const doc = await e.model.findById(id);
  if (!doc) throw AppError.notFound(`${e.label} not found`);
  const counts = await Promise.all(e.dependents(id));
  if (counts.some((c) => c > 0)) {
    throw AppError.conflict(`${e.label} is in use and cannot be deleted. Deactivate it instead.`, 'HAS_DEPENDENTS');
  }
  await doc.deleteOne();
  await audit.record(req, { action: `academic.${slug}.delete`, entityType: e.label, entityId: id, before: doc });
}

// ---- Curriculum ----
async function getCurriculum(programId) {
  await exists(Program, programId, 'Program');
  return CurriculumItem.find({ program: programId }).populate('course', 'code title creditHours').sort({ classYear: 1, semesterNo: 1 });
}

async function addCurriculumItem(req, programId, data) {
  const program = await exists(Program, programId, 'Program');
  await exists(Course, data.course, 'Course', { active: true });
  if (program.classYears.length && !program.classYears.includes(data.classYear)) {
    throw AppError.businessRule(`Class year "${data.classYear}" is not part of this program`, [{ field: 'classYear', message: `Allowed: ${program.classYears.join(', ')}` }]);
  }
  if (data.semesterNo > program.semestersPerYear) throw AppError.businessRule(`This program has ${program.semestersPerYear} semesters per year`);
  const item = await CurriculumItem.create({ ...data, program: programId });
  await audit.record(req, { action: 'academic.curriculum.add', entityType: 'Program', entityId: programId, after: item });
  return item.populate('course', 'code title creditHours');
}

async function removeCurriculumItem(req, programId, itemId) {
  const item = await CurriculumItem.findOne({ _id: itemId, program: programId });
  if (!item) throw AppError.notFound('Curriculum item not found');
  await item.deleteOne();
  await audit.record(req, { action: 'academic.curriculum.remove', entityType: 'Program', entityId: programId, before: item });
}

module.exports = { ENTITIES, list, get, create, update, remove, getCurriculum, addCurriculumItem, removeCurriculumItem };
