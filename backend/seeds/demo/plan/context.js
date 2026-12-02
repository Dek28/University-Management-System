/**
 * Planning context: reads the existing baseline (read-only), then collects the documents to create in memory.
 * Nothing here writes to the database.
 */
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const { createRng } = require('../rng');
const { makeNamer } = require('../names');

const MODELS_DIR = path.join(__dirname, '..', '..', '..', 'models');

/** Loads every application model so mongoose.model(name) and schema introspection see the whole system. */
function loadModels() {
  for (const f of fs.readdirSync(MODELS_DIR).filter((x) => x.endsWith('.js') && x !== 'notifyPlugin.js')) require(path.join(MODELS_DIR, f));
  return mongoose;
}

/** Creation order = dependency order (parents first). Cleanup runs it in reverse. */
const STAGE_ORDER = [
  'University', 'Degree', 'AcademicYear', 'Semester', 'Faculty', 'Department', 'Program', 'Course', 'CurriculumItem',
  'Classroom', 'Staff', 'Student', 'User', 'StudentStatusHistory', 'SchoolClass', 'CourseOffering', 'Enrollment',
  'TimetableSlot', 'TimetableLock', 'AttendanceSession', 'StudentAttendance', 'StaffAttendance',
  'AssessmentComponent', 'StudentMark', 'MarkChange', 'Result', 'SemesterResult', 'Exam', 'ExamCourse', 'EligibilityOverride',
  'FeeCategory', 'FeeStructure', 'Scholarship', 'ScholarshipAward', 'Invoice', 'Payment', 'PaymentAllocation', 'FinancialExemption',
  'ExaminationClearance', 'ClearanceApproval', 'TranscriptIssue',
  'StudySuspension', 'StudyResumption', 'StudentDropout', 'StudentTransfer', 'GraduationRecord', 'Alumni', 'Certificate',
  'AffairsCase', 'CounselingNote', 'DisciplinaryRecord', 'StudentClub', 'ClubMembership', 'StudentIdCard',
  'Event', 'EventRegistration', 'Announcement', 'Notification',
];

class PrerequisiteError extends Error {}

const DAY = 86400000;
const utc = (y, m, d) => new Date(Date.UTC(y, m, d));
const addDays = (date, n) => new Date(new Date(date).getTime() + n * DAY);
const pad = (n, w = 6) => String(n).padStart(w, '0');

async function createContext(opts) {
  loadModels();
  const M = (n) => mongoose.model(n);
  const rng = createRng(opts.seed);
  const namer = makeNamer(rng);
  const asOf = opts.asOf ? new Date(`${opts.asOf}T00:00:00Z`) : new Date();
  if (Number.isNaN(asOf.getTime())) throw new PrerequisiteError('--as-of must be a date such as 2026-12-02');
  const today = utc(asOf.getUTCFullYear(), asOf.getUTCMonth(), asOf.getUTCDate());

  // ---- Baseline (read-only) ----
  const roles = Object.fromEntries((await M('Role').find().lean()).map((r) => [r.key, r]));
  const missingRoles = ['registrar', 'finance_officer', 'lecturer', 'dean', 'head_of_department', 'student', 'admissions_officer', 'academic_affairs_officer',
    'examination_officer', 'student_affairs_officer', 'event_manager', 'university_management'].filter((k) => !roles[k]);
  if (missingRoles.length) throw new PrerequisiteError(`Roles are missing (${missingRoles.join(', ')}). Run "npm run seed" first; the demo seeder never creates roles.`);
  const lookups = {};
  for (const l of await M('Lookup').find({ active: true }).sort({ order: 1 }).lean()) (lookups[l.type] ||= []).push(l.label);
  for (const t of ['sex', 'district', 'nationality', 'certificateType', 'guardianRelationship', 'modeOfStudy', 'languageOfInstruction', 'classYear', 'sourceOfInformation']) {
    if (!lookups[t]?.length) throw new PrerequisiteError(`Lookup list "${t}" is empty. Run "npm run seed" first.`);
  }
  for (const label of ['Year One', 'Year Two']) if (!lookups.classYear.includes(label)) throw new PrerequisiteError(`Class year "${label}" is missing from the lookups.`);
  const scheme = await M('GradingScheme').findOne({ isActive: true });
  if (!scheme) throw new PrerequisiteError('No active grading scheme. Run "npm run seed" first.');
  const assessmentTypes = Object.fromEntries((await M('AssessmentType').find().lean()).map((t) => [t.code, t]));
  if (!assessmentTypes.midterm || !assessmentTypes.final) throw new PrerequisiteError('Assessment types midterm/final are missing. Run "npm run seed" first.');
  const clearanceType = await M('ClearanceType').findOne({ assessmentType: assessmentTypes.final._id, active: true }).lean();
  const clearancePolicy = clearanceType && await M('ClearancePolicy').findOne({ clearanceType: clearanceType._id, isActive: true }).lean();
  if (!clearanceType || !clearancePolicy) throw new PrerequisiteError('No clearance policy for final examinations. Run "npm run seed" first.');

  const counterRows = await M('Counter').find().lean();
  const counterSeq = new Map(counterRows.map((c) => [c.key, c.seq]));

  const stages = new Map();
  const counters = new Map();
  const ctx = {
    opts, rng, namer, asOf, today, M, roles, lookups, scheme, assessmentTypes, clearanceType, clearancePolicy, stages, counters,
    s: {}, // shared state between plan modules
    oid: () => new mongoose.Types.ObjectId(),
    add(model, doc) {
      if (!doc._id) doc._id = new mongoose.Types.ObjectId();
      if (!stages.has(model)) stages.set(model, []);
      stages.get(model).push(doc);
      return doc;
    },
    /** Next number of a Counter key (virtual: really reserved later with a compare-and-set). */
    next(key) {
      if (!counters.has(key)) counters.set(key, { key, read: counterSeq.get(key) || 0, used: 0 });
      const c = counters.get(key);
      c.used += 1;
      return c.read + c.used;
    },
    nextNo(prefix, key, year, width = 6) { return `${prefix}-${year}-${pad(ctx.next(`${key}:${year}`), width)}`; },
    pad, utc, addDays,
    count: (n) => (stages.get(n) || []).length,
  };
  return ctx;
}

function finalizeStages(ctx) {
  const extra = [...ctx.stages.keys()].filter((k) => !STAGE_ORDER.includes(k));
  if (extra.length) throw new Error(`Stage order is missing models: ${extra.join(', ')}`);
  return STAGE_ORDER.filter((m) => ctx.stages.has(m)).map((m) => ({ model: m, docs: ctx.stages.get(m) }));
}

module.exports = { createContext, finalizeStages, loadModels, STAGE_ORDER, PrerequisiteError, DAY };
