/**
 * Mongoose plugin for the approval-case models: after every save it notifies the people who must act next, and
 * tells the requester/student about the outcome. Notices are written with the document's own session, so they are
 * committed or rolled back together with the decision.
 */
const LABEL = { StudySuspension: 'Suspension', StudyResumption: 'Resumption', StudentDropout: 'Dropout', StudentTransfer: 'Transfer', GraduationRecord: 'Graduation' };
const PATH = { StudySuspension: '/suspensions', StudyResumption: '/suspensions', StudentDropout: '/dropouts', StudentTransfer: '/transfers', GraduationRecord: '/graduation' };
const STEP_TEXT = { dean: 'Dean recommendation', receiving: 'receiving faculty acceptance', registrar: 'Registrar approval' };

module.exports = function notifyPlugin(schema) {
  schema.pre('save', function mark() {
    this.$locals.nt = { isNew: this.isNew, approvals: this.isModified('approvals'), status: this.isModified('status') };
  });
  schema.post('save', async function notifyAfterSave(doc) {
    const flags = doc.$locals.nt;
    if (!flags || !(flags.isNew || flags.approvals || flags.status)) return;
    try {
      const mongoose = require('mongoose');
      const svc = require('../services/notification.service');
      const session = doc.$session();
      const name = doc.constructor.modelName;
      const kind = doc.kind || doc.type || '';
      const student = await mongoose.model('Student').findById(doc.student).session(session).select('faculty fullName studentId');
      if (!student) return;
      const who = `${student.fullName} (${student.studentId})`;
      const label = `${LABEL[name]}${kind && kind !== 'suspension' ? ` ${kind}` : ''}`;
      const link = PATH[name];
      const ctx = { studentFaculty: student.faculty, destinationFaculty: doc.internal?.to?.faculty };
      if (['submitted', 'in_review'].includes(doc.status) && (flags.isNew || flags.approvals)) {
        const next = (doc.steps || []).find((s) => !(doc.approvals || []).some((a) => a.step === s));
        if (next) await svc.notify(await svc.approversFor(next, ctx, session), { type: 'workflow.pending', title: `${label} awaiting your action`, body: `${who}: ${STEP_TEXT[next]} needed.`, link }, { session });
      }
      if (!flags.isNew && flags.status && (flags.approvals || doc.status === 'rejected') && ['approved', 'active', 'completed', 'rejected'].includes(doc.status)) {
        const outcome = doc.status === 'rejected' ? 'rejected' : 'approved';
        const studentUsers = await mongoose.model('User').find({ studentId: student._id }).session(session).distinct('_id');
        const text = outcome === 'approved' ? 'was approved' : `was rejected${doc.rejection?.reason ? `: ${doc.rejection.reason}` : ''}`;
        await svc.notify([doc.requestedBy], { type: `workflow.${outcome}`, title: `${label} ${outcome}`, body: `${who}: the request ${text}.`, link }, { session });
        await svc.notify(studentUsers.filter((u) => String(u) !== String(doc.requestedBy)), { type: `workflow.${outcome}`, title: `Your ${label.toLowerCase()} application ${outcome}`, body: `Your application ${text}.`, link: '/portal/applications' }, { session });
      }
    } catch (err) { require('../utilities/logger').warn({ err: err.message }, 'Workflow notification failed'); }
  });
};
