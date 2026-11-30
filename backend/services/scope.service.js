const mongoose = require('mongoose');
const { CourseOffering, Enrollment } = require('../models/operations');
const AppError = require('../utilities/AppError');

const NOTHING = { _id: { $in: [] } };
const ids = (arr = []) => arr.map((i) => new mongoose.Types.ObjectId(String(i)));

/** Offerings a lecturer is assigned to. */
async function assignedOfferingIds(user) {
  if (!user.staffId) return [];
  return CourseOffering.find({ lecturers: user.staffId }).distinct('_id');
}

/**
 * Mongo filter limiting which STUDENTS the user may see, derived from the role's scope type:
 *   global -> all · faculty/department -> own faculties/departments · assigned -> students in own offerings · self -> own record.
 * Enforced inside services so no route can forget it.
 */
async function studentScope(user) {
  switch (user.role.scopeType) {
    case 'global': return {};
    case 'faculty': return user.scope?.facultyIds?.length ? { faculty: { $in: ids(user.scope.facultyIds) } } : NOTHING;
    case 'department': return user.scope?.departmentIds?.length ? { department: { $in: ids(user.scope.departmentIds) } } : NOTHING;
    case 'assigned': {
      const offerings = await assignedOfferingIds(user);
      const students = await Enrollment.find({ offering: { $in: offerings }, status: 'registered' }).distinct('student');
      return { _id: { $in: students } };
    }
    case 'self': return user.studentId ? { _id: user.studentId } : NOTHING;
    default: return NOTHING;
  }
}

/**
 * Combines a lookup filter with a scope filter. NEVER spread a scope next to `_id` (`{ _id: id, ...scope }`):
 * scopes such as "assigned"/"self" constrain `_id` themselves and would silently replace the requested id.
 */
const scoped = (filter, scope) => (Object.keys(scope).length ? { $and: [filter, scope] } : filter);

/** Throws 403 unless the lecturer (assigned scope) teaches the offering; other scopes pass through. */
async function assertOfferingAccess(user, offeringId) {
  if (user.role.scopeType === 'global') return;
  if (user.role.scopeType !== 'assigned') throw AppError.forbidden();
  const ok = await CourseOffering.exists({ _id: offeringId, lecturers: user.staffId });
  if (!ok) throw AppError.forbidden('You are not assigned to this course offering');
}

module.exports = { studentScope, assignedOfferingIds, assertOfferingAccess, scoped, NOTHING };
