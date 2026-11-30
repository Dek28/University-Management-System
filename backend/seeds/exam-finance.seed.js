/**
 * Phase 5 baseline, using the policies confirmed by the university (all editable in the app):
 *  - assessment types Midterm / Final / Practical
 *  - grading scheme: 4.0 scale, pass mark 50 (A 80-100 = 4.0, B 70-79 = 3.0, C 60-69 = 2.0, D 50-59 = 1.0, F 0-49 = 0)
 *  - clearance: 100% of invoiced fees up to the exam period for every exam type (scholarships count as paid, verified payments only,
 *    approved exemptions allowed)
 *  - exam eligibility: minimum attendance 75%; currency USD (amounts stored in cents). No fees or fee structures are seeded.
 * Only seeds when the collections are empty, so it never overwrites the university's own configuration.
 */
const { AssessmentType, GradingScheme } = require('../models/exams');
const { ClearanceType, ClearancePolicy } = require('../models/finance');
const SystemSetting = require('../models/SystemSetting');
const logger = require('../utilities/logger');

const TYPES = [['midterm', 'Midterm Examination'], ['final', 'Final Examination'], ['practical', 'Practical Examination']];

async function seedExamFinance() {
  for (const [code, name] of TYPES) {
    const type = await AssessmentType.findOneAndUpdate({ code }, { $setOnInsert: { code, name } }, { upsert: true, returnDocument: 'after' });
    const ct = await ClearanceType.findOneAndUpdate({ code }, { $setOnInsert: { code, name: `${name.replace(' Examination', '')} Examination Clearance`, assessmentType: type._id } }, { upsert: true, returnDocument: 'after' });
    if (!(await ClearancePolicy.exists({ clearanceType: ct._id }))) await ClearancePolicy.create({ clearanceType: ct._id, requiredPercent: 100, countScholarshipAsPaid: true, requireVerifiedPayment: true, allowExemptions: true });
  }
  if (!(await GradingScheme.exists({}))) {
    await GradingScheme.create({
      name: 'Standard 4.0 scale', scale: 4, passMark: 50, retakePolicy: 'latest', isActive: true,
      bands: [
        { min: 80, max: 100, letter: 'A', points: 4, remark: 'Excellent' }, { min: 70, max: 79, letter: 'B', points: 3, remark: 'Good' },
        { min: 60, max: 69, letter: 'C', points: 2, remark: 'Satisfactory' }, { min: 50, max: 59, letter: 'D', points: 1, remark: 'Pass' }, { min: 0, max: 49, letter: 'F', points: 0, remark: 'Fail' },
      ],
    });
  }
  for (const [key, group, value] of [['exam.minAttendancePercent', 'exam', 75], ['finance.currency', 'finance', 'USD'], ['finance.allowSelfVerify', 'finance', false]]) {
    await SystemSetting.updateOne({ key }, { $setOnInsert: { group, value } }, { upsert: true });
  }
  logger.info('Exam/finance baseline checked');
}

module.exports = seedExamFinance;
