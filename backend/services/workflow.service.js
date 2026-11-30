const AppError = require('../utilities/AppError');
const { hasPermission } = require('./permission.service');
const { getSetting } = require('./settings.helper');

/**
 * Shared approval engine for suspensions, resumptions, dropouts, transfers and graduation.
 * University policy (confirmed): the Dean recommends, then the Registrar gives the final approval that changes the
 * student's status. Internal transfers across faculties also need the receiving Dean. Resumptions need only the Registrar.
 * Nobody may approve a case they requested, and nobody may approve two steps of the same case.
 */
const STEPS = {
  suspension: ['dean', 'registrar'], extension: ['dean', 'registrar'], resumption: ['registrar'], dropout: ['dean', 'registrar'],
  transfer_external: ['dean', 'registrar'], transfer_internal: ['dean', 'receiving', 'registrar'], graduation: ['dean', 'registrar'],
};
const FINAL_PERMISSION = {
  suspension: 'suspension.approve', extension: 'suspension.approve', resumption: 'suspension.approve', dropout: 'dropout.approve',
  transfer_external: 'transfer.approve', transfer_internal: 'transfer.approve', graduation: 'graduation.approve',
};
const OPEN = ['submitted', 'in_review'];
const LABEL = { dean: 'Dean recommendation', receiving: 'Receiving faculty acceptance', registrar: 'Registrar approval' };

const stepsFor = (kind, { sameFaculty } = {}) => (kind === 'transfer_internal' && sameFaculty ? ['dean', 'registrar'] : [...STEPS[kind]]);
const nextStep = (doc) => (doc.steps || []).find((s) => !doc.approvals.some((a) => a.step === s));

const facultyIds = (user) => (user.scope?.facultyIds || []).map(String);

/** Throws unless the user may perform `step` on this case. */
async function assertEligible(req, kind, step, { studentFaculty, destinationFaculty, doc }) {
  const user = req.user;
  if (String(doc.requestedBy) === String(user._id) && !(await getSetting('workflow.allowRequesterApproval', false))) {
    throw new AppError(403, 'SEPARATION_OF_DUTIES', 'You cannot approve a case that you requested yourself');
  }
  if (doc.approvals.some((a) => String(a.by) === String(user._id)) && !(await getSetting('workflow.allowSamePerson', false))) {
    throw new AppError(403, 'SEPARATION_OF_DUTIES', 'Each approval step of a case must be done by a different person');
  }
  if (step === 'dean' || step === 'receiving') {
    if (!hasPermission(req.permissions, 'workflow.recommend')) throw AppError.forbidden(`${LABEL[step]} is done by a Dean`);
    const faculty = step === 'receiving' ? destinationFaculty : studentFaculty;
    if (user.role.scopeType !== 'global' && !facultyIds(user).includes(String(faculty))) throw AppError.forbidden('This case belongs to another faculty');
    return;
  }
  const finalRoles = await getSetting('workflow.finalApproverRoles', ['registrar', 'super_admin']);
  if (!hasPermission(req.permissions, FINAL_PERMISSION[kind]) || !finalRoles.includes(user.roleKey)) throw AppError.forbidden('Final approval is done by the Registrar');
}

/** Records the next approval. Returns { step, done } — done means every required step has now been approved. */
async function advance(req, doc, kind, ctx) {
  if (!OPEN.includes(doc.status)) throw AppError.conflict(`This case is ${doc.status} and can no longer be approved`, 'INVALID_STATE');
  const step = nextStep(doc);
  if (!step) throw AppError.conflict('All approval steps are already complete', 'INVALID_STATE');
  await assertEligible(req, kind, step, { ...ctx, doc });
  doc.approvals.push({ step, by: req.user._id, at: new Date(), comment: ctx.comment });
  const done = !nextStep(doc);
  doc.status = done ? 'approved' : 'in_review';
  return { step, done };
}

async function reject(req, doc, kind, ctx) {
  if (!OPEN.includes(doc.status)) throw AppError.conflict(`This case is ${doc.status} and cannot be rejected`, 'INVALID_STATE');
  await assertEligible(req, kind, nextStep(doc), { ...ctx, doc });
  doc.status = 'rejected';
  doc.rejection = { by: req.user._id, reason: ctx.reason, at: new Date() };
}

/** The requester or a user with the module's manage permission may withdraw an open case. */
function cancel(req, doc, { canManage }) {
  if (!OPEN.includes(doc.status) && doc.status !== 'candidate') throw AppError.conflict(`This case is ${doc.status} and cannot be cancelled`, 'INVALID_STATE');
  if (String(doc.requestedBy) !== String(req.user._id) && !canManage) throw AppError.forbidden('Only the requester or an administrator can cancel this case');
  doc.status = 'cancelled';
  doc.cancelledBy = req.user._id;
}

/** What the current user would be doing next (for the UI): the step label, and whether they are eligible. */
async function nextActionFor(req, doc, kind, ctx) {
  const step = nextStep(doc);
  if (!step || !OPEN.includes(doc.status)) return null;
  try { await assertEligible(req, kind, step, { ...ctx, doc }); return { step, label: LABEL[step], allowed: true }; } catch { return { step, label: LABEL[step], allowed: false }; }
}

module.exports = { STEPS, OPEN, LABEL, stepsFor, nextStep, advance, reject, cancel, assertEligible, nextActionFor };
