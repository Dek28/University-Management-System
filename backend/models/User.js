const mongoose = require('mongoose');

const { Schema } = mongoose;

const userSchema = new Schema(
  {
    username: { type: String, required: true, unique: true, lowercase: true, trim: true, match: /^[a-z0-9._-]{3,40}$/i },
    fullName: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, lowercase: true, trim: true, match: /^\S+@\S+\.\S+$/ },
    passwordHash: { type: String, required: true, select: false },
    role: { type: Schema.Types.ObjectId, ref: 'Role', required: true },
    extraPermissions: { type: [String], default: [] },
    deniedPermissions: { type: [String], default: [] },
    // Linked identity (Phase 4+): at most one of these.
    staffId: { type: Schema.Types.ObjectId, ref: 'Staff' },
    studentId: { type: Schema.Types.ObjectId, ref: 'Student' },
    scope: {
      facultyIds: [{ type: Schema.Types.ObjectId, ref: 'Faculty' }],
      departmentIds: [{ type: Schema.Types.ObjectId, ref: 'Department' }],
    },
    status: { type: String, enum: ['active', 'locked', 'disabled'], default: 'active' },
    mustChangePassword: { type: Boolean, default: true },
    passwordChangedAt: Date,
    failedLogins: { type: Number, default: 0 },
    lockUntil: Date,
    lastLoginAt: Date,
  },
  { timestamps: true },
);

userSchema.index({ email: 1 }, { unique: true, partialFilterExpression: { email: { $type: 'string' } } });
userSchema.index({ staffId: 1 }, { unique: true, partialFilterExpression: { staffId: { $type: 'objectId' } } });
userSchema.index({ studentId: 1 }, { unique: true, partialFilterExpression: { studentId: { $type: 'objectId' } } });
userSchema.index({ fullName: 'text', username: 'text' });

userSchema.pre('validate', function () {
  if (this.staffId && this.studentId) this.invalidate('studentId', 'A user cannot be linked to both staff and student');
});

userSchema.set('toJSON', {
  transform(_doc, ret) {
    delete ret.passwordHash;
    delete ret.__v;
    return ret;
  },
});

module.exports = mongoose.model('User', userSchema);
