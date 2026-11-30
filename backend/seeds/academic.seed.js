/**
 * Institutional baseline taken from the admissions Excel form (university code U144, "Faculty of Health Science",
 * departments Nursing / Midwifery / Nutrition) and the Phase 1 recommendation that each department's program is
 * "BSc in <Department>" (the legacy label "Bachelor of Health Science" is kept as an import alias).
 * Dates of the first academic year are PLACEHOLDERS: edit them under Academic Management before use.
 * Only seeds when the structure is empty, so it never overwrites the registry's own data.
 */
const { University, Faculty, Department, Degree, Program, AcademicYear, Semester } = require('../models/academic');
const SystemSetting = require('../models/SystemSetting');
const logger = require('../utilities/logger');

const CLASS_YEARS = ['Foundation Year', 'Year One', 'Year Two', 'Year Three', 'Year Four'];
const SETTINGS = [
  ['attendance.editWindowDays', 'attendance', 7], ['enrollment.enforcePrerequisites', 'enrollment', false], ['dashboard.newAdmissionDays', 'dashboard', 30],
  // Phase 6 policies confirmed by the university (editable): Dean recommends, Registrar approves; graduation rules; suspension limit.
  ['workflow.finalApproverRoles', 'workflow', ['registrar', 'super_admin']], ['suspension.maxMonths', 'suspension', 24],
  ['graduation.minCgpa', 'graduation', 2.0], ['graduation.requireFeesCleared', 'graduation', true],
  ['graduation.checklist', 'graduation', ['Library clearance', 'Documents verified', 'Student ID card returned']],
];

async function seedAcademic() {
  for (const [key, group, value] of SETTINGS) await SystemSetting.updateOne({ key }, { $setOnInsert: { group, value } }, { upsert: true });
  if (await University.exists({})) return;

  const university = await University.create({ code: 'U144', name: 'SOS University' });
  const faculty = await Faculty.create({ university: university._id, code: 'FHS', name: 'Faculty of Health Science' });
  const degree = await Degree.create({ code: 'BSC', name: 'Bachelor', level: 'Undergraduate', durationYears: 4 });
  for (const [code, name] of [['NUR', 'Nursing'], ['MID', 'Midwifery'], ['NUT', 'Nutrition']]) {
    const department = await Department.create({ faculty: faculty._id, code, name });
    await Program.create({
      department: department._id, degree: degree._id, code: `BSC-${code}`, name: `BSc in ${name}`, durationYears: 4, semestersPerYear: 2,
      classYears: CLASS_YEARS, legacyAliases: ['Bachelor of Health Science'],
    });
  }
  if (!(await AcademicYear.exists({}))) {
    const year = await AcademicYear.create({ label: '2026-2027', startDate: new Date('2026-09-01'), endDate: new Date('2027-08-31'), isCurrent: true });
    await Semester.create({ academicYear: year._id, number: 1, name: 'Semester One', startDate: new Date('2026-09-01'), endDate: new Date('2027-01-31') });
    await Semester.create({ academicYear: year._id, number: 2, name: 'Semester Two', startDate: new Date('2027-02-01'), endDate: new Date('2027-08-31') });
  }
  logger.info('Academic baseline seeded (placeholder academic-year dates — please review)');
}

module.exports = seedAcademic;
