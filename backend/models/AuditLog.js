const mongoose = require('mongoose');

const { Schema } = mongoose;

const auditLogSchema = new Schema(
  {
    ts: { type: Date, default: Date.now, immutable: true },
    actor: { type: Schema.Types.ObjectId, ref: 'User', immutable: true },
    actorUsername: { type: String, immutable: true },
    actorRole: { type: String, immutable: true },
    action: { type: String, required: true, immutable: true },
    entityType: { type: String, immutable: true },
    entityId: { type: String, immutable: true },
    before: { type: Schema.Types.Mixed, immutable: true },
    after: { type: Schema.Types.Mixed, immutable: true },
    reason: { type: String, immutable: true },
    outcome: { type: String, enum: ['success', 'failure'], default: 'success', immutable: true },
    ip: { type: String, immutable: true },
    requestId: { type: String, immutable: true },
  },
  { versionKey: false },
);

auditLogSchema.index({ entityType: 1, entityId: 1, ts: -1 });
auditLogSchema.index({ actor: 1, ts: -1 });
auditLogSchema.index({ action: 1, ts: -1 });

// Append-only: block every update/delete path at the ODM level.
const blocked = function () {
  throw new Error('Audit logs are append-only');
};
['updateOne', 'updateMany', 'findOneAndUpdate', 'findOneAndDelete', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'replaceOne']
  .forEach((op) => auditLogSchema.pre(op, blocked));
auditLogSchema.pre('save', function () {
  if (!this.isNew) throw new Error('Audit logs are append-only');
});

module.exports = mongoose.model('AuditLog', auditLogSchema);
