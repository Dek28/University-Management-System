const mongoose = require('mongoose');

const roleSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, lowercase: true, trim: true, match: /^[a-z][a-z0-9_]{1,40}$/ },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    description: { type: String, trim: true, maxlength: 300 },
    permissions: { type: [String], default: [] },
    isSystem: { type: Boolean, default: false },
    scopeType: { type: String, enum: ['global', 'faculty', 'department', 'assigned', 'self'], default: 'global' },
  },
  { timestamps: true },
);

module.exports = mongoose.model('Role', roleSchema);
