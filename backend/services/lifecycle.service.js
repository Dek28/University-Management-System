const Student = require('../models/Student');
const { StudentStatusHistory } = require('../models/operations');
const AppError = require('../utilities/AppError');
const { withTransaction } = require('../utilities/helpers');
const audit = require('./audit.service');

/**
 * Legal lifecycle transitions (docs/WORKFLOWS_AND_BUSINESS_RULES.md §1).
 * This service is the ONLY writer of students.status. Workflow modules (admission now; suspension, transfer,
 * dropout, graduation in Phase 6) call changeStatus with their approved document as the source.
 */
const TRANSITIONS = {
  Applicant: ['Admitted'],
  Admitted: ['Active', 'DroppedOut'],
  Active: ['Suspended', 'Graduated', 'Transferred', 'DroppedOut'],
  Suspended: ['Active', 'DroppedOut', 'Transferred'],
  Graduated: [],
  Transferred: [],
  DroppedOut: [],
};

const canTransition = (from, to) => (TRANSITIONS[from] || []).includes(to);

function guards(student, to) {
  if (to === 'Active' && !student.dateOfBirth) {
    throw AppError.businessRule('Date of birth is required before a student can become Active', [{ field: 'dateOfBirth', message: 'required for activation' }]);
  }
}

/**
 * Atomically changes a student's status: validates the transition, updates the student (optimistic-version checked),
 * appends status history and writes the audit entry in the same transaction.
 */
async function changeStatus({ studentDocId, to, reason, effectiveDate = new Date(), initiatedBy, approvedBy, sourceType = 'manual', sourceId, documents = [], req, session: outer }) {
  if (!reason || String(reason).trim().length < 3) throw AppError.badRequest('A reason is required', [{ field: 'reason', message: 'required' }]);
  const run = async (session) => {
    const student = await Student.findById(studentDocId).session(session);
    if (!student) throw AppError.notFound('Student not found');
    if (!canTransition(student.status, to)) {
      throw AppError.conflict(`Cannot change status from ${student.status} to ${to}`, 'INVALID_STATUS_TRANSITION', [{ field: 'status', message: `Allowed from ${student.status}: ${TRANSITIONS[student.status].join(', ') || 'none'}` }]);
    }
    guards(student, to);
    const from = student.status;
    student.status = to;
    student.statusSince = effectiveDate;
    student.updatedBy = initiatedBy?._id;
    await student.save({ session });
    await StudentStatusHistory.create([{
      student: student._id, studentId: student.studentId, from, to, reason: String(reason).trim(), effectiveDate,
      initiatedBy: initiatedBy._id, approvedBy: approvedBy?._id, sourceType, sourceId, documents,
    }], { session });
    await audit.record(req, { action: 'student.status.change', entityType: 'Student', entityId: student._id, before: { status: from }, after: { status: to }, reason, actor: initiatedBy, session });
    return student;
  };
  return outer ? run(outer) : withTransaction(run);
}

/** Writes the first history row (from = null) when a student is registered. Call inside the creation transaction. */
async function recordInitial(student, { initiatedBy, reason, sourceType = 'admission', session }) {
  await StudentStatusHistory.create([{
    student: student._id, studentId: student.studentId, from: null, to: student.status, reason,
    effectiveDate: student.admission?.enrollmentDate || new Date(), initiatedBy: initiatedBy._id, sourceType,
  }], { session });
}

module.exports = { TRANSITIONS, canTransition, changeStatus, recordInitial };
